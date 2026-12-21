"use client";

import { useActionState } from "react";
import { addInvoiceLine, deleteDraft, markSent, recordPayment, removeInvoiceLine, updateDraft, voidInvoice, type AcctState } from "@/app/actions/accounting";
import { money, todayToronto } from "@/lib/format";
import { TaxSelect } from "../../tax-select";

const Msg = ({ s }: { s: AcctState }) => (s?.error ? <p className="w-full text-sm text-red-700" role="alert">{s.error}</p> : s?.ok ? <p className="w-full text-sm text-emerald-700" role="status">{s.ok}</p> : null);

export function PrintButton() {
  return <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>Print / save as PDF</button>;
}

type Draft = { id: string; tax_rate: number; tax_label: string | null; issue_date: string; terms_days: number; notes: string | null; email: string };

export function DraftControls({ inv }: { inv: Draft }) {
  const [u, uAct, uPend] = useActionState<AcctState, FormData>(updateDraft, null);
  const [l, lAct, lPend] = useActionState<AcctState, FormData>(addInvoiceLine, null);
  const [m, mAct, mPend] = useActionState<AcctState, FormData>(markSent, null);
  const [d, dAct, dPend] = useActionState<AcctState, FormData>(deleteDraft, null);
  return (
    <div className="no-print mt-4 grid gap-4 lg:grid-cols-2">
      <form action={uAct} className="card space-y-3 p-4">
        <h2 className="font-semibold">Invoice details</h2>
        <input type="hidden" name="id" value={inv.id} />
        <TaxSelect initial={{ rate: inv.tax_rate, label: inv.tax_label }} />
        <div className="flex flex-wrap gap-2">
          <label className="block"><span className="label">Invoice date</span><input type="date" name="issue_date" className="input" defaultValue={inv.issue_date} required /></label>
          <label className="block"><span className="label">Terms (days)</span><input type="number" name="terms_days" min={0} max={180} className="input w-24" defaultValue={inv.terms_days} required /></label>
        </div>
        <label className="block"><span className="label">Note</span><input name="notes" className="input" defaultValue={inv.notes ?? ""} maxLength={500} /></label>
        <button className="btn btn-secondary" disabled={uPend}>Save</button><Msg s={u} />
      </form>
      <form action={lAct} className="card space-y-3 p-4">
        <h2 className="font-semibold">Add a line</h2>
        <input type="hidden" name="id" value={inv.id} />
        <label className="block"><span className="label">Description</span><input name="description" className="input" required maxLength={300} /></label>
        <div className="flex gap-2">
          <label className="block"><span className="label">Qty</span><input name="quantity" type="number" step="0.01" min="0.01" defaultValue={1} className="input w-24" /></label>
          <label className="block"><span className="label">Price</span><input name="unit_price" type="number" step="0.01" className="input w-32" required /></label>
        </div>
        <p className="muted text-xs">Use a negative price for a discount. Load charges should be approved on the load instead.</p>
        <button className="btn btn-secondary" disabled={lPend}>Add line</button><Msg s={l} />
      </form>
      <form action={mAct} className="card space-y-3 p-4">
        <h2 className="font-semibold">Mark as sent</h2>
        <input type="hidden" name="id" value={inv.id} />
        <p className="muted text-sm">Only if you sent the PDF yourself (outside IFL-TMS): record who it went to. Amounts lock once sent.</p>
        <label className="block"><span className="label">Sent to</span><input name="sent_to" className="input" defaultValue={inv.email} required /></label>
        <button className="btn btn-primary" disabled={mPend}>Mark sent</button><Msg s={m} />
      </form>
      <form action={dAct} className="card space-y-3 p-4">
        <h2 className="font-semibold">Delete draft</h2>
        <input type="hidden" name="id" value={inv.id} />
        <p className="muted text-sm">Removes this draft and puts its loads back in Ready to invoice.</p>
        <button className="btn btn-secondary" disabled={dPend}>Delete draft</button><Msg s={d} />
      </form>
    </div>
  );
}

export function RemoveLine({ invoiceId, lineId }: { invoiceId: string; lineId: string }) {
  return (
    <form action={removeInvoiceLine}>
      <input type="hidden" name="invoice_id" value={invoiceId} /><input type="hidden" name="line_id" value={lineId} />
      <button className="btn btn-ghost btn-sm text-red-700" aria-label="Remove line">Remove</button>
    </form>
  );
}

export function SentControls({ id, balance, paid, status, currency }: { id: string; balance: number; paid: number; status: string; currency: string }) {
  const [p, pAct, pPend] = useActionState<AcctState, FormData>(recordPayment, null);
  const [v, vAct, vPend] = useActionState<AcctState, FormData>(voidInvoice, null);
  return (
    <div className="no-print mt-4 grid gap-4 lg:grid-cols-2">
      <form action={pAct} className="card space-y-3 p-4">
        <h2 className="font-semibold">Record a payment</h2>
        <input type="hidden" name="invoice_id" value={id} />
        <p className="muted text-sm">Balance {money(balance, currency)}.</p>
        <div className="flex flex-wrap gap-2">
          <label className="block"><span className="label">Amount</span><input name="amount" type="number" step="0.01" min="0.01" className="input w-32" defaultValue={balance > 0 ? balance.toFixed(2) : ""} required /></label>
          <label className="block"><span className="label">Received</span><input name="received_on" type="date" className="input" defaultValue={todayToronto()} required /></label>
          <label className="block"><span className="label">Method</span>
            <select name="method" className="input"><option value="eft">EFT</option><option value="cheque">Cheque</option><option value="wire">Wire</option><option value="credit_card">Credit card</option><option value="cash">Cash</option><option value="other">Other</option></select>
          </label>
          <label className="block"><span className="label">Reference</span><input name="reference" className="input w-36" /></label>
        </div>
        <label className="block"><span className="label">Notes</span><input name="notes" className="input" /></label>
        {paid > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="reversal" />This is a reversal (bounced cheque, refund)</label>}
        <button className="btn btn-primary" disabled={pPend || (balance <= 0 && paid <= 0)}>Record</button><Msg s={p} />
      </form>
      {status !== "paid" && paid === 0 && (
        <form action={vAct} className="card space-y-3 p-4">
          <h2 className="font-semibold">Void invoice</h2>
          <input type="hidden" name="id" value={id} />
          <p className="muted text-sm">For a sent invoice with a mistake. Its loads go back to Ready to invoice so you can issue a corrected one. The voided invoice stays on record.</p>
          <label className="block"><span className="label">Reason</span><input name="void_reason" className="input" required /></label>
          <button className="btn btn-secondary" disabled={vPend}>Void</button><Msg s={v} />
        </form>
      )}
    </div>
  );
}
