"use client";

import { useActionState } from "react";
import { saveChargeType, type FormState } from "@/app/actions/misc";

type C = { code: string; name: string; unit: string; default_rate: number; taxable: boolean; requires_approval: boolean; active: boolean; sort_order: number };

export function ChargeTypeRow({ c }: { c: C | null }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveChargeType, null);
  const id = `ct-${c?.code ?? "new"}`;
  return (
    <tr>
      <td><form id={id} action={action} />{c ? <><span className="font-mono text-xs">{c.code}</span><input form={id} type="hidden" name="code" value={c.code} /></> : <input form={id} name="code" className="input py-1" placeholder="new_code" required />}</td>
      <td><input form={id} name="name" className="input py-1" defaultValue={c?.name} required placeholder={c ? "" : "New charge name"} /></td>
      <td><select form={id} name="unit" className="input py-1" defaultValue={c?.unit ?? "flat"}>{["flat", "hour", "day", "each", "percent"].map((u) => <option key={u}>{u}</option>)}</select></td>
      <td><input form={id} name="default_rate" type="number" step="0.01" min="0" className="input w-24 py-1" defaultValue={c?.default_rate ?? 0} /></td>
      <td className="text-center"><input form={id} type="checkbox" name="taxable" defaultChecked={c?.taxable ?? true} aria-label="Taxable" /></td>
      <td className="text-center"><input form={id} type="checkbox" name="requires_approval" defaultChecked={c?.requires_approval ?? true} aria-label="Needs approval" /></td>
      <td className="text-center"><input form={id} type="checkbox" name="active" defaultChecked={c?.active ?? true} aria-label="Active" /></td>
      <td><input form={id} name="sort_order" type="number" className="input w-16 py-1" defaultValue={c?.sort_order ?? 500} /></td>
      <td><button form={id} className="btn btn-sm btn-secondary" disabled={pending}>{c ? "Save" : "Add"}</button>{state?.error && <div className="text-xs text-red-700">{state.error}</div>}{state?.ok && <div className="text-xs text-emerald-700">Saved</div>}</td>
    </tr>
  );
}
