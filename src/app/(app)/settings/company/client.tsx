"use client";

import { useActionState } from "react";
import { saveCompany, type FormState } from "@/app/actions/misc";

export function CompanyForm({ c }: { c: Record<string, unknown> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveCompany, null);
  const v = (k: string) => (c[k] === null || c[k] === undefined ? "" : String(c[k]));
  const fields: [string, string, string?][] = [
    ["legal_name", "Legal name"], ["short_name", "Short name"], ["email", "Email", "email"], ["phone", "Phone", "tel"],
    ["address_line1", "Address"], ["city", "City"], ["province", "Province"], ["postal_code", "Postal code"],
    ["gst_hst_number", "GST/HST #"], ["cvor_number", "CVOR #"],
  ];
  const auto: [string, string, string][] = [
    ["terminal_free_minutes", "Terminal free time (minutes)", "Terminal waiting is billable after this, at each customer's terminal waiting rate."],
    ["waiting_increment_minutes", "Bill waiting in increments of (minutes)", "Billable waiting is rounded up to this increment."],
    ["driver_update_interval_minutes", "Driver waiting update interval (minutes)", "Drivers are asked for an update this often while waiting."],
    ["invoice_escalation_hours", "Unsent invoice escalation (hours)", "Owner, dispatch and accounting are alerted after this."],
  ];
  return (
    <form action={action} className="space-y-4">
      <fieldset className="card grid gap-3 p-4 sm:grid-cols-2">
        <h2 className="card-t sm:col-span-2">Company</h2>
        {fields.map(([k, l, t]) => <label key={k} className="block"><span className="label">{l}</span><input name={k} type={t ?? "text"} className="input" defaultValue={v(k)} /></label>)}
      </fieldset>
      <fieldset className="card grid gap-3 p-4 sm:grid-cols-2">
        <h2 className="card-t sm:col-span-2">Automation rules</h2>
        {auto.map(([k, l, h]) => <label key={k} className="block"><span className="label">{l}</span><input name={k} type="number" min="0" className="input" defaultValue={v(k)} required /><span className="muted mt-1 block text-xs">{h}</span></label>)}
      </fieldset>
      {state?.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-700" role="status">{state.ok}</p>}
      <button className="btn btn-primary" disabled={pending}>Save settings</button>
    </form>
  );
}
