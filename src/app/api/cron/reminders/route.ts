import { NextResponse, type NextRequest } from "next/server";
import { bearerMatches } from "@/lib/bearer";
import { emailConfigured, sendEmail } from "@/lib/email";
import { loadInvoice } from "@/lib/invoice-data";
import { invoiceEmail } from "@/lib/invoice-email";
import { invoiceToken } from "@/lib/invoice-link";
import { serviceClient } from "@/lib/supabase/server";
import { todayToronto } from "@/lib/format";

/**
 * Payment reminders (Cloudflare cron, hourly). Sends between 08:00 and 18:00 Toronto time: from 2 days before the due
 * date, then every day until paid. Stops when paid, disputed or paused. At most one reminder per invoice per day.
 */
export async function POST(req: NextRequest) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.CRON_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const hour = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (hour < 8 || hour >= 18) return NextResponse.json({ skipped: "outside business hours" });
  if (!emailConfigured()) return NextResponse.json({ skipped: "email not connected" });
  const db = serviceClient();
  const { data: due, error } = await db.rpc("invoices_due_for_reminder");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const base = (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  const today = todayToronto();
  let sent = 0, failed = 0;
  for (const row of ((due ?? []) as { id: string }[]).slice(0, 40)) {   // stay within one run's limits; the rest go next hour
    const inv = await loadInvoice(db, row.id);
    if (!inv) continue;
    const to = [...new Set([inv.customer.accounting_email, inv.customer.dispatch_email].map((x) => x.toLowerCase()))];
    const token = invoiceToken(inv.id);
    const msg = invoiceEmail(inv, "reminder", token && base ? `${base}/i/${token}` : null, today);
    const res = await sendEmail({ to, ...msg, replyTo: inv.company.email, idempotencyKey: `reminder-${inv.id}-${today}` });
    const { error: logErr } = await db.from("email_logs").insert({ kind: "reminder", invoice_id: inv.id, to_addresses: to, subject: msg.subject,
      status: res.ok ? "sent" : "failed", provider_id: res.ok ? res.id : null, error: res.ok ? null : res.error });
    if (res.ok && !logErr) sent++; else failed++;
  }
  return NextResponse.json({ due: due?.length ?? 0, sent, failed });
}
