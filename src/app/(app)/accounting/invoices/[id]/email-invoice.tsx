"use client";

import { useActionState, useState } from "react";
import { emailInvoice, setReminderState, type SendState } from "@/app/actions/invoice-email";
import type { InvoiceDoc } from "@/lib/invoice-data";

type Doc = { id: string; doc_type: string; file_name: string; order_number: string };

/** One-click email: builds the invoice PDF here in the browser, then sends it with the chosen load documents. */
export function EmailInvoice({ inv, docs, connected, resend }: { inv: InvoiceDoc; docs: Doc[]; connected: boolean; resend: boolean }) {
  const defaults = new Set(inv.customer.invoice_attachments ?? []);
  const [state, action, pending] = useActionState<SendState, FormData>(async (prev, fd) => {
    const { invoicePdf } = await import("@/lib/invoice-pdf");
    const bytes = await invoicePdf(inv);
    fd.set("pdf", new File([bytes as BlobPart], `${inv.invoice_number}.pdf`, { type: "application/pdf" }));
    return emailInvoice(prev, fd);
  }, null);
  const [preview, setPreview] = useState(false);
  const openPdf = async () => {
    setPreview(true);
    const { invoicePdf } = await import("@/lib/invoice-pdf");
    const url = URL.createObjectURL(new Blob([(await invoicePdf(inv)) as BlobPart], { type: "application/pdf" }));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setPreview(false);
  };
  const to = [...new Set([inv.customer.dispatch_email, inv.customer.accounting_email])].join(", ");
  return (
    <form action={action} className="card space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{resend ? "Email a copy" : "Email invoice"}</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={openPdf} disabled={preview}>Preview PDF</button>
      </div>
      <input type="hidden" name="id" value={inv.id} />
      {!connected && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">Email isn&apos;t connected yet (Settings → Connections). Until then use Preview PDF, send it from your mailbox and Mark as sent.</p>}
      <label className="block"><span className="label">To (customer dispatch and accounting)</span><input name="to" className="input" defaultValue={to} required /></label>
      <fieldset>
        <legend className="label">Attach documents</legend>
        {docs.length ? docs.map((d) => (
          <label key={d.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="attach" value={d.id} defaultChecked={defaults.has(d.doc_type) || (defaults.has("pod") && d.doc_type === "signed_bol")} />
            {d.doc_type.toUpperCase().replace("_", " ")} · {d.order_number} · <span className="muted truncate">{d.file_name}</span>
          </label>
        )) : <p className="muted text-sm">No documents on these loads. The invoice can still be sent.</p>}
      </fieldset>
      <button className="btn btn-primary" disabled={pending || !connected}>{pending ? "Sending…" : resend ? "Send copy" : "Send invoice"}</button>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
    </form>
  );
}

export function ReminderControls({ id, paused, disputed, reason, count, last }: { id: string; paused: boolean; disputed: boolean; reason: string | null; count: number; last: string | null }) {
  const [state, action, pending] = useActionState<SendState, FormData>(setReminderState, null);
  return (
    <form action={action} className="card space-y-2 p-4">
      <h2 className="font-semibold">Payment reminders</h2>
      <p className="muted text-sm">{count ? `${count} sent, last ${last}.` : "None sent yet."} They start 2 days before the due date and repeat daily until paid, when turned on in Settings → Company.</p>
      <input type="hidden" name="id" value={id} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="disputed" defaultChecked={disputed} /> Customer disputes this invoice</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="paused" defaultChecked={paused} /> Payment arrangement: pause reminders</label>
      <label className="block"><span className="label">Reason</span><input name="reason" className="input" defaultValue={reason ?? ""} maxLength={300} /></label>
      <button className="btn btn-secondary btn-sm" disabled={pending}>Save</button>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
    </form>
  );
}
