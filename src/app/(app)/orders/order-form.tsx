"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import type { FormState } from "@/app/actions/orders";
import type { RefOptions, Option } from "@/lib/options-types";
import { CONTAINER_SIZES, CONTAINER_TYPES, LOAD_TYPES, ORDER_STATUSES, STATUS_LABEL, validContainerCheckDigit, type OrderRow } from "@/lib/orders";
import { titleCase, toLocalInput } from "@/lib/format";

type Action = (s: FormState, fd: FormData) => Promise<FormState>;

export function OrderForm({ action, order, options, canRates, defaults, intakeId }: { action: Action; order?: OrderRow; options: RefOptions; canRates: boolean; defaults?: Partial<OrderRow>; intakeId?: string }) {
  const [state, formAction, pending] = useActionState(action, null);
  const o = { ...defaults, ...order } as Partial<OrderRow>;
  const [status, setStatus] = useState<string>(o.status ?? "to_dispatch");
  const [container, setContainer] = useState(o.container_number ?? "");
  const [loadType, setLoadType] = useState(o.load_type ?? "import");
  const cdOk = !container || container.length < 11 || validContainerCheckDigit(container);

  return (
    <form action={formAction} className="space-y-4">
      {order && <><input type="hidden" name="id" value={order.id} /><input type="hidden" name="version" value={order.version} /></>}
      {intakeId && <input type="hidden" name="intake_id" value={intakeId} />}
      {state?.error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</div>}
      {state?.warning && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
          <p className="font-medium">{state.warning}</p>
          <button className="btn btn-sm btn-primary mt-2" name="confirm_credit" value="yes">Yes, book this load</button>
        </div>
      )}

      <Section title="Customer & references">
        <Sel name="customer_id" label="Customer *" options={options.customer} value={o.customer_id} required />
        <In name="customer_reference" label="Customer reference #" value={o.customer_reference} />
        <In name="carrier_confirmation_number" label="Carrier confirmation #" value={o.carrier_confirmation_number} />
        <Sel name="dispatcher_id" label="Dispatcher" options={options.dispatcher} value={o.dispatcher_id} />
      </Section>

      <Section title="Load">
        <label className="block"><span className="label">Load type *</span>
          <select name="load_type" className="input" value={loadType} onChange={(e) => setLoadType(e.target.value)}>
            {LOAD_TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Rail company</span>
          <select name="rail_company" className="input" defaultValue={o.rail_company ?? ""}>
            <option value="">— None —</option><option value="CN">CN</option><option value="CPKC">CPKC</option>
          </select>
        </label>
        <label className="block"><span className="label">Status *</span>
          <select name="status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            {ORDER_STATUSES.filter((s) => order || s !== "cancelled").map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        {status === "on_hold" && <In name="hold_reason" label="Hold reason *" value={o.hold_reason} required />}
        {status === "cancelled" && <In name="cancel_reason" label="Cancel reason *" value={o.cancel_reason} required />}
        <label className="block"><span className="label">Container #</span>
          <input name="container_number" className={`input font-mono uppercase ${cdOk ? "" : "border-amber-500"}`} value={container} onChange={(e) => setContainer(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="MSKU1234567" maxLength={11} />
          {!cdOk && <span className="mt-1 block text-xs text-amber-700">Check digit doesn&apos;t match. Double-check the number.</span>}
        </label>
        <label className="block"><span className="label">Size</span>
          <select name="container_size" className="input" defaultValue={o.container_size ?? (loadType === "trailer" ? "53" : "")}>
            <option value="">—</option>{CONTAINER_SIZES.map((s) => <option key={s} value={s}>{s} ft</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Container type</span>
          <select name="container_type" className="input" defaultValue={o.container_type ?? "dry"}>
            {CONTAINER_TYPES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
          </select>
        </label>
        <In name="pickup_number" label="Pickup #" value={o.pickup_number} />
        <In name="booking_number" label="Booking #" value={o.booking_number} />
        <In name="seal_number" label="Seal #" value={o.seal_number} />
        <In name="vessel" label="Vessel" value={o.vessel} />
        <In name="weight_kg" label="Weight (kg)" value={o.weight_kg} type="number" />
        <div className="flex items-end gap-4 pb-2 text-sm">
          <label className="flex items-center gap-1.5"><input type="checkbox" name="is_overweight" defaultChecked={!!(o as Record<string, unknown>).is_overweight} />Overweight</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="is_hazmat" defaultChecked={!!(o as Record<string, unknown>).is_hazmat} />Hazmat</label>
        </div>
      </Section>

      <Section title="Locations & appointments">
        <Sel name="pickup_location_id" label="Pickup location" options={options.location} value={o.pickup_location_id} />
        <In name="pickup_appointment" label="Pickup appointment" value={toLocalInput(o.pickup_appointment)} type="datetime-local" />
        <In name="last_free_day" label="Last free day" value={o.last_free_day} type="date" />
        <Sel name="delivery_location_id" label="Delivery location" options={options.location} value={o.delivery_location_id} />
        <In name="delivery_appointment" label="Delivery appointment" value={toLocalInput(o.delivery_appointment)} type="datetime-local" />
        <In name="estimated_arrival" label="ETA" value={toLocalInput(o.estimated_arrival)} type="datetime-local" />
        <Sel name="empty_return_location_id" label="Empty return location" options={options.location} value={o.empty_return_location_id} />
        <In name="empty_return_appointment" label="Empty return appointment" value={toLocalInput(o.empty_return_appointment)} type="datetime-local" />
        <div className="muted self-end pb-2 text-xs"><Link className="link" href="/locations/new" target="_blank">+ Add a location</Link> (then reload)</div>
      </Section>

      <Section title="Assignment">
        <Sel name="driver_id" label="Driver" options={options.driver} value={o.driver_id} current={order?.driver ? `${order.driver.first_name} ${order.driver.last_name}` : undefined} />
        <Sel name="truck_id" label="Truck" options={options.truck} value={o.truck_id} current={order?.truck?.unit_number} />
        <Sel name="chassis_id" label="Chassis" options={options.chassis} value={o.chassis_id} current={order?.chassis?.unit_number} />
        <Sel name="trailer_id" label="Trailer" options={options.trailer} value={o.trailer_id} current={order?.trailer?.unit_number} />
      </Section>

      {order && (
        <Section title="Actual times (Toronto, 24h)">
          <In name="arrived_pickup_at" label="Arrived pickup" value={toLocalInput(order.arrived_pickup_at)} type="datetime-local" />
          <In name="departed_pickup_at" label="Departed pickup" value={toLocalInput(order.departed_pickup_at)} type="datetime-local" />
          <In name="arrived_delivery_at" label="Arrived delivery" value={toLocalInput(order.arrived_delivery_at)} type="datetime-local" />
          <In name="departed_delivery_at" label="Departed delivery" value={toLocalInput(order.departed_delivery_at)} type="datetime-local" />
          <In name="empty_returned_at" label="Empty returned" value={toLocalInput(order.empty_returned_at)} type="datetime-local" />
          <p className="muted self-end pb-2 text-xs">Waiting time and waiting charges are calculated from these times.</p>
        </Section>
      )}

      {canRates && (
        <Section title="Rate">
          <label className="block"><span className="label">Currency</span>
            <select name="currency" className="input" defaultValue={o.currency ?? "CAD"}><option>CAD</option><option>USD</option></select>
          </label>
          <In name="base_rate" label="Base freight rate" value={o.base_rate} type="number" step="0.01" />
          <In name="fuel_surcharge_pct" label="Fuel surcharge %" value={o.fuel_surcharge_pct} type="number" step="0.001" hint="Leave blank to use none. The customer's agreed % is filled in for new orders." />
        </Section>
      )}

      <Section title="Notes">
        <label className="block sm:col-span-2"><span className="label">Special instructions (shown to the driver)</span>
          <textarea name="special_instructions" className="input" rows={3} defaultValue={o.special_instructions ?? ""} />
        </label>
        <label className="block sm:col-span-2"><span className="label">Internal notes</span>
          <textarea name="notes" className="input" rows={3} defaultValue={o.notes ?? ""} />
        </label>
      </Section>

      <div className="sticky bottom-0 flex gap-2 border-t border-slate-200 bg-slate-100/95 py-3 dark:border-navy-800 dark:bg-navy-950/95">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : order ? "Save changes" : "Create order"}</button>
        <Link href={order ? `/orders/${order.id}` : "/dispatch"} className="btn btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="card p-4">
      <legend className="sr-only">{title}</legend>
      <h2 className="card-t mb-3">{title}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </fieldset>
  );
}

function In({ name, label, value, type = "text", required, step, hint }: { name: string; label: string; value?: string | number | null; type?: string; required?: boolean; step?: string; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input name={name} type={type} step={step} className="input" defaultValue={value ?? ""} required={required} />
      {hint && <span className="muted mt-1 block text-xs">{hint}</span>}
    </label>
  );
}

function Sel({ name, label, options, value, required, current }: { name: string; label: string; options: Option[]; value?: string | null; required?: boolean; current?: string }) {
  const missing = value && !options.some((o) => o.id === value);
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select name={name} className="input" defaultValue={value ?? ""} required={required}>
        <option value="">—</option>
        {missing && <option value={value!}>{current ?? "(current, inactive)"}</option>}
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}{o.hint ? ` · ${o.hint}` : ""}</option>)}
      </select>
    </label>
  );
}
