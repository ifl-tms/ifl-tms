"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { createInvoice, type AcctState } from "@/app/actions/accounting";
import { money } from "@/lib/format";
import { TaxSelect } from "./tax-select";

type Load = { id: string; order_number: string; customer_id: string; customer: string; terms: number; tax_exempt: boolean; container: string | null; ref: string | null;
  completed_at: string; hours: number; currency: string; total: number; pending: number; noRate: boolean; docs: string };

export function ReadyToInvoice({ loads, canEdit }: { loads: Load[]; canEdit: boolean }) {
  const [state, action, pending] = useActionState<AcctState, FormData>(createInvoice, null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const chosen = loads.filter((l) => picked.has(l.id));
  const cust = chosen[0]?.customer_id;
  const cur = chosen[0]?.currency;
  const total = chosen.reduce((a, l) => a + l.total, 0);
  const blocked = (l: Load) => l.pending > 0 ? "Charges waiting for approval" : l.noRate ? "No base rate" : null;
  const toggle = (l: Load) => setPicked((p) => { const n = new Set(p); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; });
  const selectable = (l: Load) => canEdit && !blocked(l) && (!cust || (l.customer_id === cust && l.currency === cur));

  return (
    <form action={action}>
      {[...picked].map((id) => <input key={id} type="hidden" name="order_id" value={id} />)}
      <div className="card overflow-x-auto">
        <table className="tbl">
          <thead><tr>{canEdit && <th className="w-8"></th>}<th>Order</th><th>Customer</th><th>Container</th><th>Customer ref</th><th>Completed</th><th>Waiting</th><th>Docs</th><th className="text-right">Amount</th><th></th></tr></thead>
          <tbody>
            {loads.map((l) => {
              const b = blocked(l);
              return (
                <tr key={l.id} className={cust && !selectable(l) && !picked.has(l.id) ? "opacity-50" : ""}>
                  {canEdit && <td><input type="checkbox" checked={picked.has(l.id)} disabled={!picked.has(l.id) && !selectable(l)} onChange={() => toggle(l)} aria-label={`Select ${l.order_number}`} /></td>}
                  <td><Link className="link" href={`/orders/${l.id}`}>{l.order_number}</Link></td>
                  <td>{l.customer}</td><td className="font-mono">{l.container ?? "—"}</td><td>{l.ref ?? "—"}</td><td className="whitespace-nowrap">{l.completed_at}</td>
                  <td className={l.hours >= 24 ? "font-semibold text-red-700" : ""}>{l.hours} h{l.hours >= 24 ? " · overdue" : ""}</td>
                  <td>{l.docs === "complete" ? "Complete" : <span className="text-amber-700">{l.docs === "partial" ? "Partial" : "Missing"}</span>}</td>
                  <td className="text-right tabular-nums">{money(l.total, l.currency)}</td>
                  <td className="text-xs text-red-700">{b}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="card mt-3 space-y-3 p-4">
          {chosen.length ? (
            <p className="text-sm"><strong>{chosen.length}</strong> load{chosen.length === 1 ? "" : "s"} for <strong>{chosen[0].customer}</strong> · {money(total, cur)} before tax · Net {chosen[0].terms}
              {chosen[0].tax_exempt && <span className="ml-2 pill bg-amber-100 text-amber-800">Customer is marked tax exempt</span>}</p>
          ) : <p className="muted text-sm">Tick loads for one customer to put them on one invoice. Loads with charges waiting for approval or no rate can&apos;t be invoiced yet.</p>}
          <TaxSelect />
          <label className="block"><span className="label">Note on the invoice</span><input name="notes" className="input" maxLength={500} /></label>
          {state?.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
          <button className="btn btn-primary" disabled={pending || !chosen.length}>{pending ? "Creating…" : "Create draft invoice"}</button>
        </div>
      )}
    </form>
  );
}
