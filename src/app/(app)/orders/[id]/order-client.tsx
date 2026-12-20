"use client";

import { useActionState, useState, useTransition } from "react";
import { addCharge, decideCharge, deleteCharge, setOrderStatus, type FormState } from "@/app/actions/orders";
import { ORDER_STATUSES, STATUS_LABEL, type OrderStatus } from "@/lib/orders";

const NEXT: Partial<Record<OrderStatus, OrderStatus[]>> = {
  upcoming: ["available"],
  available: ["to_dispatch", "assigned"],
  to_dispatch: ["assigned"],
  assigned: ["in_transit"],
  in_transit: ["at_terminal", "at_customer", "delivered"],
  at_terminal: ["in_transit"],
  at_customer: ["delivered", "in_transit"],
  delivered: ["empty_return_pending", "completed"],
  empty_return_pending: ["completed"],
  on_hold: ["to_dispatch"],
};

export function StatusControl({ id, version, status }: { id: string; version: number; status: OrderStatus }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setOrderStatus, null);
  const [choice, setChoice] = useState<string>("");
  const quick = NEXT[status] ?? [];
  const needsReason = choice === "cancelled" || choice === "on_hold";
  return (
    <div className="space-y-3">
      {quick.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {quick.map((q) => (
            <form key={q} action={action}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={version} /><input type="hidden" name="status" value={q} />
              <button className="btn btn-sm btn-primary" disabled={pending}>{STATUS_LABEL[q]}</button>
            </form>
          ))}
        </div>
      )}
      <form action={action} className="space-y-2">
        <input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={version} />
        <select name="status" className="input" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Set status">
          <option value="">Set any status…</option>
          {ORDER_STATUSES.filter((s) => s !== status).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        {needsReason && <input name="reason" className="input" placeholder="Reason (required)" required />}
        <button className={`btn btn-sm w-full ${choice === "cancelled" ? "btn-danger" : "btn-secondary"}`} disabled={!choice || pending}>{pending ? "Saving…" : "Apply"}</button>
      </form>
      {state?.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
    </div>
  );
}

export function AddChargeForm({ orderId, types, docs }: { orderId: string; types: { code: string; name: string; unit: string; default_rate: number }[]; docs: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addCharge, null);
  const [type, setType] = useState("");
  const t = types.find((x) => x.code === type);
  return (
    <form action={action} className="grid grid-cols-2 gap-2 sm:grid-cols-6" key={state === null ? "fresh" : JSON.stringify(state)}>
      <input type="hidden" name="order_id" value={orderId} />
      <label className="col-span-2 block"><span className="label">Add charge</span>
        <select name="charge_type" className="input py-1" value={type} onChange={(e) => setType(e.target.value)} required>
          <option value="">Choose…</option>{types.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </label>
      <label className="block"><span className="label">Qty{t ? ` (${t.unit})` : ""}</span><input name="quantity" type="number" step="0.01" min="0.01" defaultValue="1" className="input py-1" /></label>
      <label className="block"><span className="label">Rate</span><input name="rate" type="number" step="0.01" min="0" defaultValue={t?.default_rate || ""} key={type} className="input py-1" required /></label>
      <label className="col-span-2 block"><span className="label">Description</span><input name="description" className="input py-1" /></label>
      <label className="col-span-2 block"><span className="label">Evidence note</span><input name="evidence_note" className="input py-1" placeholder="e.g. Gate ticket times 10:02–13:40" /></label>
      <label className="col-span-2 block"><span className="label">Evidence document</span>
        <select name="evidence_document_id" className="input py-1"><option value="">—</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>
      </label>
      <div className="col-span-2 flex items-end"><button className="btn btn-sm btn-primary" disabled={pending}>{pending ? "Adding…" : "Add charge (pending approval)"}</button></div>
      {state?.error && <p className="col-span-full text-sm text-red-700" role="alert">{state.error}</p>}
    </form>
  );
}

export function ChargeActions({ id, status, canApprove, canDelete }: { id: string; status: string; canApprove: boolean; canDelete: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await fn(); setErr(r.ok ? null : r.error ?? "Failed"); });
  return (
    <div className="flex flex-wrap gap-1">
      {canApprove && status !== "approved" && <button className="btn btn-sm btn-success" disabled={pending} onClick={() => run(() => decideCharge(id, "approved"))}>Approve</button>}
      {canApprove && status !== "rejected" && <button className="btn btn-sm btn-secondary" disabled={pending} onClick={() => run(() => decideCharge(id, "rejected"))}>Reject</button>}
      {canDelete && status !== "approved" && <button className="btn btn-sm btn-ghost text-red-700" disabled={pending} onClick={() => run(() => deleteCharge(id))}>Remove</button>}
      {err && <span className="text-xs text-red-700">{err}</span>}
    </div>
  );
}
