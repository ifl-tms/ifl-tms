"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { addRailEvent, importRailCsv, linkRailEvent, type RailState } from "@/app/actions/rail";
import { RAIL_EVENTS, RAIL_EVENT_LABEL } from "@/lib/rail";

function Result({ state }: { state: RailState }) {
  if (!state) return null;
  return (
    <div className="text-sm" role={state.error ? "alert" : "status"}>
      {state.error && <p className="text-red-700">{state.error}</p>}
      {state.ok && <p className="text-emerald-700">{state.ok}</p>}
      {state.details?.length ? <ul className="muted mt-1 list-disc pl-5 text-xs">{state.details.map((d, i) => <li key={i}>{d}</li>)}</ul> : null}
    </div>
  );
}

export function ManualEventForm() {
  const [state, action, pending] = useActionState<RailState, FormData>(addRailEvent, null);
  const [type, setType] = useState("available");
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="card space-y-3 p-4">
      <h2 className="font-semibold">Record an event</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="label">Container # *</span><input name="container_number" className="input font-mono uppercase" required maxLength={11} placeholder="TCLU1234567" /></label>
        <label className="block"><span className="label">Rail</span><select name="rail_company" className="input"><option value="">From the load</option><option>CN</option><option>CPKC</option></select></label>
        <label className="block"><span className="label">What happened *</span>
          <select name="event_type" className="input" value={type} onChange={(e) => setType(e.target.value)}>{RAIL_EVENTS.map((e) => <option key={e} value={e}>{RAIL_EVENT_LABEL[e]}</option>)}</select>
        </label>
        <label className="block"><span className="label">When (24h, Toronto) *</span><input type="datetime-local" name="event_at" className="input" required /></label>
        <label className="block"><span className="label">Where</span><input name="location" className="input" placeholder="CN Brampton" /></label>
        <label className="block"><span className="label">Last free day</span><input type="date" name="last_free_day" className="input" /></label>
        {type === "in_transit" && <label className="block"><span className="label">ETA</span><input type="datetime-local" name="eta" className="input" /></label>}
        {type === "on_hold" && <label className="block"><span className="label">Hold reason *</span><input name="hold_reason" className="input" required placeholder="Customs, railway, freight…" /></label>}
      </div>
      <div className="flex items-center gap-3"><button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save event"}</button></div>
      <Result state={state} />
    </form>
  );
}

export function ImportForm() {
  const [state, action, pending] = useActionState<RailState, FormData>(importRailCsv, null);
  return (
    <form action={action} className="card space-y-3 p-4">
      <h2 className="font-semibold">Import a CSV or EDI file from CN or CPKC</h2>
      <p className="muted text-sm">
        Export the shipment or equipment tracing report as CSV from the railway&apos;s customer portal. The file needs a container column and an event date column;
        status, location, ETA, last free day and hold columns are used when present. EDI 322 and 315 files (starting with ISA) are read too. Repeated events are skipped.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="label">Railway</span><select name="rail_company" className="input"><option value="">Read from file</option><option>CN</option><option>CPKC</option></select></label>
        <label className="block"><span className="label">CSV or EDI file *</span><input type="file" name="file" accept=".csv,text/csv,.edi,.x12,.txt,.dat" required className="block text-sm" /></label>
        <button className="btn btn-primary" disabled={pending}>{pending ? "Importing…" : "Import"}</button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function LinkForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<RailState, FormData>(linkRailEvent, null);
  return (
    <form action={action} className="flex items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <input name="order_number" className="input w-28 py-1 text-xs" placeholder="IFL-1001" required />
      <button className="btn btn-sm btn-secondary" disabled={pending}>Link</button>
      {state?.error && <span className="text-xs text-red-700">{state.error}</span>}
    </form>
  );
}
