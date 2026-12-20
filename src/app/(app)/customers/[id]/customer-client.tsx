"use client";

import { useActionState, useEffect, useRef, useTransition } from "react";
import { deleteContact, endRate, saveContact, saveRate, setCredit, type FormState } from "@/app/actions/customers";
import { CONTAINER_SIZES, LOAD_TYPES } from "@/lib/orders";
import { titleCase } from "@/lib/format";

const Msg = ({ s }: { s: FormState }) => s?.error ? <p className="text-sm text-red-700" role="alert">{s.error}</p> : s?.ok ? <p className="text-sm text-emerald-700" role="status">{s.ok}</p> : null;

export function CreditForm({ id, status, limit, notes }: { id: string; status: string; limit: number | null; notes: string | null }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setCredit, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <label className="block"><span className="label">Status</span>
        <select name="credit_status" className="input" defaultValue={status}>
          {["not_requested", "sent", "pending_review", "approved", "rejected", "on_hold"].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
        </select>
      </label>
      <label className="block"><span className="label">Credit limit</span><input name="credit_limit" type="number" step="0.01" min="0" className="input" defaultValue={limit ?? ""} placeholder="No limit" /></label>
      <label className="block"><span className="label">Notes</span><textarea name="credit_notes" rows={2} className="input" defaultValue={notes ?? ""} /></label>
      <button className="btn btn-sm btn-primary w-full" disabled={pending}>Save credit decision</button>
      <Msg s={state} />
    </form>
  );
}

export function ContactForm({ customerId }: { customerId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveContact, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="space-y-2">
      <input type="hidden" name="customer_id" value={customerId} />
      <input name="name" className="input py-1" placeholder="Name *" required />
      <input name="title" className="input py-1" placeholder="Title" />
      <input name="email" type="email" className="input py-1" placeholder="Email" />
      <input name="phone" type="tel" className="input py-1" placeholder="Phone" />
      <div className="flex flex-wrap gap-3 text-xs">
        <label className="flex items-center gap-1"><input type="checkbox" name="is_dispatch" />Dispatch</label>
        <label className="flex items-center gap-1"><input type="checkbox" name="is_accounting" />Accounting</label>
        <label className="flex items-center gap-1"><input type="checkbox" name="receives_status_updates" />Status updates</label>
      </div>
      <button className="btn btn-sm btn-secondary w-full" disabled={pending}>Add contact</button>
      <Msg s={state} />
    </form>
  );
}

export function RateForm({ customerId, locations }: { customerId: string; locations: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveRate, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <input type="hidden" name="customer_id" value={customerId} />
      <input name="description" className="input col-span-2 py-1" placeholder="Description (e.g. CN Brampton → Mississauga)" />
      <select name="origin_location_id" className="input py-1"><option value="">From: any</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      <select name="destination_location_id" className="input py-1"><option value="">To: any</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      <select name="load_type" className="input py-1"><option value="">Any load type</option>{LOAD_TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</select>
      <select name="container_size" className="input py-1"><option value="">Any size</option>{CONTAINER_SIZES.map((t) => <option key={t} value={t}>{t} ft</option>)}</select>
      <input name="base_rate" type="number" step="0.01" min="0" className="input py-1" placeholder="Rate *" required />
      <select name="currency" className="input py-1"><option>CAD</option><option>USD</option></select>
      <label className="block"><span className="label">From</span><input name="effective_from" type="date" className="input py-1" /></label>
      <label className="block"><span className="label">Until</span><input name="effective_to" type="date" className="input py-1" /></label>
      <div className="col-span-2 flex items-end"><button className="btn btn-sm btn-secondary" disabled={pending}>Add rate</button></div>
      <div className="col-span-full"><Msg s={state} /></div>
    </form>
  );
}

export function DeleteContactButton({ id, customerId }: { id: string; customerId: string }) {
  const [pending, start] = useTransition();
  return <button className="btn btn-sm btn-ghost text-red-700" disabled={pending} onClick={() => start(() => deleteContact(id, customerId))}>Remove</button>;
}

export function EndRateButton({ id, customerId }: { id: string; customerId: string }) {
  const [pending, start] = useTransition();
  return <button className="btn btn-sm btn-ghost" disabled={pending} onClick={() => start(() => endRate(id, customerId))}>End today</button>;
}
