"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveCustomer, type FormState } from "@/app/actions/customers";

type C = Record<string, unknown> & { id?: string };
const TERMS = [7, 15, 20, 30];
const ATTACH: [string, string][] = [["pod", "POD"], ["signed_bol", "Signed BOL"], ["eir", "EIR"], ["carrier_confirmation", "Carrier confirmation"], ["scale_ticket", "Scale ticket"]];

function F({ c, k, label, type = "text", req, step, placeholder }: { c: C; k: string; label: string; type?: string; req?: boolean; step?: string; placeholder?: string }) {
  const val = c[k] === null || c[k] === undefined ? "" : String(c[k]);
  return <label className="block"><span className="label">{label}{req ? " *" : ""}</span><input name={k} type={type} step={step} className="input" defaultValue={val} required={req} placeholder={placeholder} /></label>;
}

export function CustomerForm({ customer, canCredit }: { customer?: C; canCredit: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveCustomer, null);
  const c = customer ?? {};
  const terms = Number(c.payment_terms_days ?? 30);
  const [termMode, setTermMode] = useState(TERMS.includes(terms) ? String(terms) : "custom");
  const v = (k: string) => (c[k] === null || c[k] === undefined ? "" : String(c[k]));
  const attach = (c.invoice_attachments as string[] | undefined) ?? ["pod"];
  return (
    <form action={action} className="space-y-4">
      {c.id && <input type="hidden" name="id" value={c.id} />}
      {state?.error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</div>}
      <fieldset className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <h2 className="card-t sm:col-span-2 lg:col-span-4">Company</h2>
        <div className="sm:col-span-2"><F c={c} k="legal_name" label="Legal company name" req /></div>
        <F c={c} k="dba_name" label="Operating name (DBA)" />
        <F c={c} k="code" label="Customer code" placeholder="e.g. ALPHA" />
        <F c={c} k="dispatch_email" label="Dispatch email" type="email" req />
        <F c={c} k="accounting_email" label="Accounting email" type="email" req />
        <F c={c} k="phone" label="Phone" type="tel" />
        <F c={c} k="website" label="Website" />
      </fieldset>
      <fieldset className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <h2 className="card-t sm:col-span-2 lg:col-span-4">Billing address</h2>
        <div className="sm:col-span-2"><F c={c} k="billing_address_line1" label="Address" /></div>
        <F c={c} k="billing_address_line2" label="Unit / suite" />
        <F c={c} k="billing_city" label="City" />
        <F c={c} k="billing_province" label="Province / state" />
        <F c={c} k="billing_postal_code" label="Postal code" />
        <label className="block"><span className="label">Country</span><select name="billing_country" className="input" defaultValue={v("billing_country") || "CA"}><option value="CA">Canada</option><option value="US">United States</option></select></label>
        <F c={c} k="gst_hst_number" label="GST/HST #" />
      </fieldset>
      <fieldset className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <h2 className="card-t sm:col-span-2 lg:col-span-4">Terms & agreements</h2>
        <label className="block"><span className="label">Payment terms</span>
          <select name="payment_terms_days" className="input" value={termMode} onChange={(e) => setTermMode(e.target.value)}>
            {TERMS.map((t) => <option key={t} value={t}>Net {t} days</option>)}<option value="custom">Custom…</option>
          </select>
        </label>
        {termMode === "custom" && <label className="block"><span className="label">Custom terms (days)</span><input name="payment_terms_custom" type="number" min="0" max="180" className="input" defaultValue={TERMS.includes(terms) ? "" : terms} required /></label>}
        <label className="block"><span className="label">Currency</span><select name="currency" className="input" defaultValue={v("currency") || "CAD"}><option>CAD</option><option>USD</option></select></label>
        {canCredit && <F c={c} k="credit_limit" label="Credit limit" type="number" step="0.01" />}
        <F c={c} k="fuel_surcharge_pct" label="Fuel surcharge %" type="number" step="0.001" />
        <F c={c} k="waiting_free_minutes" label="Free waiting time (min)" type="number" />
        <F c={c} k="waiting_rate_hourly" label="Customer waiting $/hour" type="number" step="0.01" />
        <F c={c} k="terminal_waiting_rate_hourly" label="Terminal waiting $/hour" type="number" step="0.01" />
        <div className="sm:col-span-2">
          <span className="label">Attach to invoices by default</span>
          <div className="flex flex-wrap gap-3 text-sm">
            {ATTACH.map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="invoice_attachments" value={k} defaultChecked={attach.includes(k)} />{l}</label>)}
          </div>
        </div>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="tax_exempt" defaultChecked={!!c.tax_exempt} />Tax exempt</label>
        {c.id && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="active" defaultChecked={c.active !== false} />Active</label>}
      </fieldset>
      <fieldset className="card p-4">
        <label className="block"><span className="label">Notes</span><textarea name="notes" rows={3} className="input" defaultValue={v("notes")} /></label>
      </fieldset>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : c.id ? "Save customer" : "Create customer"}</button>
        <Link className="btn btn-secondary" href={c.id ? `/customers/${c.id}` : "/customers"}>Cancel</Link>
      </div>
    </form>
  );
}
