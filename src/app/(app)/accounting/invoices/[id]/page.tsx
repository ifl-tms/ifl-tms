import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { Notice } from "@/components/ui";
import { fmtDate, fmtDateTime, money, titleCase } from "@/lib/format";
import { INVOICE_TONE } from "@/lib/invoices";
import { DraftControls, PrintButton, RemoveLine, SentControls } from "./controls";
import { EmailInvoice, ReminderControls } from "./email-invoice";
import { loadInvoice } from "@/lib/invoice-data";
import { emailConfigured } from "@/lib/email";

export const metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: PageProps<"/accounting/invoices/[id]">) {
  const s = await requirePerm("accounting.view");
  const { id } = await params;
  const [{ data: inv }, { data: lines }, { data: pays }, { data: co }] = await Promise.all([
    s.sb.from("invoices").select("*, customers:customer_id(id,legal_name,billing_address_line1,billing_address_line2,billing_city,billing_province,billing_postal_code,billing_country,accounting_email,gst_hst_number,tax_exempt)").eq("id", id).single(),
    s.sb.from("invoice_lines").select("id,line_type,description,quantity,unit_price,amount,order_id,orders:order_id(order_number)").eq("invoice_id", id).order("sort").order("created_at"),
    s.sb.from("payments").select("id,amount,received_on,method,reference,notes").eq("invoice_id", id).order("created_at"),
    s.sb.from("companies").select("legal_name,address_line1,city,province,postal_code,phone,email,gst_hst_number").eq("id", 1).single(),
  ]);
  if (!inv) notFound();
  const orderIds = [...new Set((lines ?? []).map((l) => l.order_id).filter(Boolean))] as string[];
  const [full, { data: docs }, { data: emails }] = await Promise.all([
    loadInvoice(s.sb, id),
    orderIds.length ? s.sb.from("documents").select("id,doc_type,file_name,order_id").in("order_id", orderIds).order("created_at") : Promise.resolve({ data: [] }),
    s.sb.from("email_logs").select("id,kind,to_addresses,subject,status,error,attachments,created_at").eq("invoice_id", id).order("created_at", { ascending: false }).limit(30),
  ]);
  const orderNo = new Map((lines ?? []).map((l) => [l.order_id, (l.orders as unknown as { order_number: string } | null)?.order_number ?? ""]));
  const docList = (docs ?? []).map((d) => ({ id: d.id, doc_type: d.doc_type, file_name: d.file_name, order_number: orderNo.get(d.order_id) ?? "" }));
  const c = inv.customers as Record<string, string | boolean | null>;
  const canEdit = s.can("accounting.edit");
  const cur = inv.currency;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <Link href="/accounting?tab=invoices" className="btn btn-secondary btn-sm">All invoices</Link>
        <span className={`pill ${INVOICE_TONE[inv.status]}`}>{titleCase(inv.status)}</span>
        {inv.sent_at && <span className="muted text-sm">Sent {fmtDateTime(inv.sent_at)} to {inv.sent_to}</span>}
        <span className="ml-auto"><PrintButton /></span>
      </div>
      {inv.status === "void" && <Notice tone="warn">Void: {inv.void_reason}</Notice>}
      {inv.status === "draft" && <div className="no-print"><Notice tone="info">Draft. Check the lines and tax, then send it with Email invoice below. Amounts lock once it is sent.</Notice></div>}
      {inv.disputed && <div className="no-print"><Notice tone="warn">Disputed: {inv.reminders_paused_reason}. Reminders are stopped.</Notice></div>}

      <article className="card p-6 sm:p-8">
        <header className="flex flex-wrap justify-between gap-6">
          <div>
            <div className="text-xl font-bold text-navy-800 dark:text-white">{co?.legal_name}</div>
            <div className="text-sm">{co?.address_line1}<br />{co?.city}, {co?.province} {co?.postal_code}<br />{co?.phone} · {co?.email}</div>
            {co?.gst_hst_number && <div className="mt-1 text-sm">GST/HST # {co.gst_hst_number}</div>}
          </div>
          <div className="text-right">
            <div className="text-2xl font-semibold tracking-tight">INVOICE</div>
            <div className="text-lg font-medium">{inv.invoice_number}</div>
            <dl className="mt-2 text-sm">
              <div>Date: {fmtDate(inv.issue_date)}</div><div>Terms: Net {inv.terms_days}</div><div className="font-semibold">Due: {fmtDate(inv.due_date)}</div>
            </dl>
          </div>
        </header>
        <section className="mt-6 text-sm">
          <div className="muted text-xs font-semibold uppercase">Bill to</div>
          <div className="font-medium">{String(c.legal_name)}</div>
          <div>{c.billing_address_line1 as string}{c.billing_address_line2 ? <>, {c.billing_address_line2 as string}</> : null}</div>
          <div>{[c.billing_city, c.billing_province, c.billing_postal_code].filter(Boolean).join(", ")}</div>
          {c.gst_hst_number && <div>GST/HST # {c.gst_hst_number as string}</div>}
        </section>
        <table className="tbl mt-6">
          <thead><tr><th>Description</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Amount</th>{inv.status === "draft" && canEdit && <th className="no-print"></th>}</tr></thead>
          <tbody>
            {(lines ?? []).map((l) => (
              <tr key={l.id}>
                <td>{l.description}</td><td className="text-right tabular-nums">{Number(l.quantity)}</td>
                <td className="text-right tabular-nums">{money(l.unit_price, cur)}</td><td className="text-right tabular-nums">{money(l.amount, cur)}</td>
                {inv.status === "draft" && canEdit && <td className="no-print">{l.line_type === "other" && <RemoveLine invoiceId={inv.id} lineId={l.id} />}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={3} className="text-right">Subtotal</td><td className="text-right tabular-nums">{money(inv.subtotal, cur)}</td></tr>
            <tr><td colSpan={3} className="text-right">{inv.tax_label ?? "Tax"}</td><td className="text-right tabular-nums">{Number(inv.tax_rate) ? money(inv.tax_amount, cur) : "Not charged"}</td></tr>
            <tr className="font-semibold"><td colSpan={3} className="text-right">Total {cur}</td><td className="text-right tabular-nums">{money(inv.total, cur)}</td></tr>
            {Number(inv.amount_paid) !== 0 && <tr><td colSpan={3} className="text-right">Paid</td><td className="text-right tabular-nums">{money(-Number(inv.amount_paid), cur)}</td></tr>}
            {inv.status !== "draft" && <tr className="font-semibold"><td colSpan={3} className="text-right">Balance due</td><td className="text-right tabular-nums">{money(inv.balance, cur)}</td></tr>}
          </tfoot>
        </table>
        {inv.notes && <p className="mt-4 text-sm">{inv.notes}</p>}
        <p className="muted mt-6 text-xs">Please quote {inv.invoice_number} with your payment. Questions: {co?.email}.</p>
      </article>

      {pays?.length ? (
        <section className="card no-print mt-4 overflow-x-auto">
          <h2 className="px-3 pt-3 font-semibold">Payments</h2>
          <table className="tbl"><thead><tr><th>Received</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th><th>Notes</th></tr></thead>
            <tbody>{pays.map((p) => <tr key={p.id}><td>{fmtDate(p.received_on)}</td><td>{titleCase(p.method)}</td><td>{p.reference}</td><td className={`text-right tabular-nums ${Number(p.amount) < 0 ? "text-red-700" : ""}`}>{money(p.amount, cur)}</td><td className="text-xs">{p.notes}</td></tr>)}</tbody>
          </table>
        </section>
      ) : null}

      {canEdit && full && ["draft", "sent", "partially_paid"].includes(inv.status) && (
        <div className="no-print mt-4 grid gap-4 lg:grid-cols-2">
          <EmailInvoice inv={full} docs={docList} connected={emailConfigured()} resend={inv.status !== "draft"} />
          {inv.status !== "draft" && <ReminderControls id={inv.id} paused={inv.reminders_paused} disputed={inv.disputed} reason={inv.reminders_paused_reason} count={inv.reminder_count} last={inv.last_reminder_at ? fmtDateTime(inv.last_reminder_at) : null} />}
        </div>
      )}
      {!!emails?.length && (
        <section className="card no-print mt-4 overflow-x-auto">
          <h2 className="px-3 pt-3 font-semibold">Email history</h2>
          <table className="tbl"><thead><tr><th>When</th><th>Type</th><th>To</th><th>Attachments</th><th>Result</th></tr></thead>
            <tbody>{emails.map((e) => <tr key={e.id}><td>{fmtDateTime(e.created_at)}</td><td>{titleCase(e.kind)}</td><td className="text-xs">{e.to_addresses.join(", ")}</td><td className="text-xs">{e.attachments.join(", ")}</td>
              <td className={e.status === "sent" ? "text-emerald-700" : "text-red-700"}>{e.status === "sent" ? "Sent" : `Failed: ${e.error}`}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      {canEdit && inv.status === "draft" && <DraftControls inv={{ id: inv.id, tax_rate: Number(inv.tax_rate), tax_label: inv.tax_label, issue_date: inv.issue_date, terms_days: inv.terms_days, notes: inv.notes, email: String(c.accounting_email) }} />}
      {canEdit && ["sent", "partially_paid", "paid"].includes(inv.status) && <SentControls id={inv.id} balance={Number(inv.balance)} paid={Number(inv.amount_paid)} status={inv.status} currency={cur} />}
    </div>
  );
}
