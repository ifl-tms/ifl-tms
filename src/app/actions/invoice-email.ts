"use server";

import { revalidatePath } from "next/cache";
import { DOCUMENTS_BUCKET, getSession, serviceClient } from "@/lib/supabase/server";
import { emailConfigured, sendEmail, type Attachment } from "@/lib/email";
import { loadInvoice } from "@/lib/invoice-data";
import { invoiceEmail } from "@/lib/invoice-email";
import { invoiceToken } from "@/lib/invoice-link";
import { siteUrl } from "@/lib/site-url";
import { todayToronto } from "@/lib/format";
import { friendlyDbError } from "@/lib/orders";

export type SendState = { error?: string; ok?: string } | null;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Emails the invoice PDF (made in the browser) plus the chosen load documents to the customer, logs the delivery,
 * and marks a draft as sent only after the email service accepts it.
 */
export async function emailInvoice(_: SendState, fd: FormData): Promise<SendState> {
  const s = await getSession();
  if (!s.can("accounting.edit")) return { error: "You don't have permission to send invoices." };
  if (!emailConfigured()) return { error: "Email isn't connected yet (Settings → Connections). Print or save the PDF and use Mark as sent instead." };
  const id = String(fd.get("id") ?? "");
  const inv = await loadInvoice(s.sb, id);
  if (!inv) return { error: "Invoice not found." };
  if (!["draft", "sent", "partially_paid"].includes(inv.status)) return { error: "Only drafts and unpaid invoices can be emailed." };
  if (inv.status === "draft" && inv.total <= 0) return { error: "The invoice total must be above zero." };

  const to = [...new Set(String(fd.get("to") ?? "").split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  if (!to.length || to.length > 10 || !to.every((x) => EMAIL.test(x))) return { error: "Enter up to 10 valid email addresses." };
  const pdf = fd.get("pdf");
  if (!(pdf instanceof File) || pdf.type !== "application/pdf" || pdf.size === 0 || pdf.size > 5 * 1024 * 1024) return { error: "The invoice PDF couldn't be prepared. Try again." };

  if (inv.status === "draft" && inv.currency !== "CAD") {
    const { data: rate } = await s.sb.from("exchange_rates").select("rate_date").eq("currency", inv.currency).lte("rate_date", inv.issue_date)
      .gt("rate_date", new Date(new Date(inv.issue_date).getTime() - 7 * 86400_000).toISOString().slice(0, 10)).limit(1).maybeSingle();
    if (!rate) return { error: `Add the ${inv.currency} exchange rate for ${inv.issue_date} (Accounting → Ledger) before sending.` };
  }

  // Only documents from this invoice's loads can be attached.
  const docIds = fd.getAll("attach").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const orderIds = [...new Set(inv.lines.map((l) => l.order_id).filter(Boolean))] as string[];
  const attachments: Attachment[] = [{ filename: `${inv.invoice_number}.pdf`, content: new Uint8Array(await pdf.arrayBuffer()) }];
  if (docIds.length) {
    const { data: docs } = await s.sb.from("documents").select("id,storage_path,file_name,doc_type,order_id").in("id", docIds).in("order_id", orderIds.length ? orderIds : ["00000000-0000-0000-0000-000000000000"]);
    for (const d of docs ?? []) {
      const { data: blob, error } = await s.sb.storage.from(DOCUMENTS_BUCKET).download(d.storage_path);
      if (error || !blob) return { error: `Couldn't read ${d.file_name} to attach it.` };
      attachments.push({ filename: `${d.doc_type.toUpperCase()}-${d.file_name}`.slice(0, 120), content: new Uint8Array(await blob.arrayBuffer()) });
    }
  }

  const token = invoiceToken(inv.id);
  const base = await siteUrl();
  const msg = invoiceEmail(inv, "invoice", token && base ? `${base}/i/${token}` : null, todayToronto());
  const first = inv.status === "draft";
  const res = await sendEmail({ to, ...msg, attachments, replyTo: inv.company.email, idempotencyKey: first ? `invoice-${inv.id}` : undefined });
  await serviceClient().from("email_logs").insert({
    kind: "invoice", invoice_id: inv.id, to_addresses: to, subject: msg.subject, attachments: attachments.map((a) => a.filename),
    status: res.ok ? "sent" : "failed", provider_id: res.ok ? res.id : null, error: res.ok ? null : res.error, created_by: s.userId,
  });
  revalidatePath(`/accounting/invoices/${inv.id}`);
  if (!res.ok) return { error: res.error };
  if (first) {
    const { error } = await s.sb.from("invoices").update({ status: "sent", sent_to: to.join(", ") }).eq("id", inv.id).eq("status", "draft");
    if (error) return { error: `The email went out, but the invoice couldn't be marked sent: ${friendlyDbError(error.message)}` };
    revalidatePath("/accounting");
  }
  return { ok: `Emailed to ${to.join(", ")}${attachments.length > 1 ? ` with ${attachments.length - 1} document(s)` : ""}.` };
}

/** Pause or resume reminders, or mark an invoice disputed (reminders stop while disputed). */
export async function setReminderState(_: SendState, fd: FormData): Promise<SendState> {
  const s = await getSession();
  if (!s.can("accounting.edit")) return { error: "You don't have permission." };
  const id = String(fd.get("id") ?? "");
  const paused = fd.get("paused") === "on", disputed = fd.get("disputed") === "on";
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 300) || null;
  if ((paused || disputed) && !reason) return { error: "Give the reason (dispute or payment arrangement)." };
  const { error } = await s.sb.from("invoices").update({ reminders_paused: paused, disputed, reminders_paused_reason: paused || disputed ? reason : null }).eq("id", id);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/accounting/invoices/${id}`);
  return { ok: paused || disputed ? "Reminders stopped for this invoice." : "Reminders are on for this invoice." };
}
