"use client";

import { useActionState, useState } from "react";
import { inviteUser, updateUser, type FormState } from "@/app/actions/misc";

type Opt = { id: string; label: string };

export function InviteForm({ roles }: { roles: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(inviteUser, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="block"><span className="label">Email</span><input name="email" type="email" className="input" required /></label>
      <label className="block"><span className="label">Full name</span><input name="full_name" className="input" /></label>
      <label className="block"><span className="label">Role</span><select name="role_id" className="input" defaultValue="dispatcher">{roles.filter((r) => r.id !== "pending").map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <button className="btn btn-primary" disabled={pending}>{pending ? "Sending…" : "Send invitation"}</button>
      {state?.error && <p className="w-full text-sm text-red-700" role="alert">{state.error}</p>}
      {state?.ok && <p className="w-full text-sm text-emerald-700" role="status">{state.ok}</p>}
    </form>
  );
}

export function UserRow({ user, roles, drivers, customers, joined, isSelf, lockOwner }: {
  user: { id: string; email: string; full_name: string; role_id: string; active: boolean; driver_id: string | null; customer_id: string | null };
  roles: { id: string; name: string }[]; drivers: Opt[]; customers: Opt[]; joined: string; isSelf: boolean; lockOwner: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateUser, null);
  const [role, setRole] = useState(user.role_id);
  const disabled = lockOwner || (isSelf && user.role_id === "owner");
  const formId = `u-${user.id}`;
  return (
    <tr className={user.role_id === "pending" ? "bg-amber-50 dark:bg-amber-950/30" : ""}>
      <td><div className="font-medium">{user.full_name || "—"}</div><div className="muted text-xs">{user.email}</div></td>
      <td>
        <form id={formId} action={action}><input type="hidden" name="id" value={user.id} /></form>
        <select form={formId} name="role_id" className="input py-1" value={role} onChange={(e) => setRole(e.target.value)} disabled={disabled}>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          {!roles.some((r) => r.id === role) && <option value={role}>{role}</option>}
        </select>
        {disabled && <input form={formId} type="hidden" name="role_id" value={role} />}
      </td>
      <td>
        {role === "driver" && <select form={formId} name="driver_id" className="input py-1" defaultValue={user.driver_id ?? ""}><option value="">Choose driver…</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>}
        {role === "customer" && <select form={formId} name="customer_id" className="input py-1" defaultValue={user.customer_id ?? ""}><option value="">Choose customer…</option>{customers.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>}
      </td>
      <td><input form={formId} type="checkbox" name="active" defaultChecked={user.active} disabled={disabled} aria-label="Active" />{disabled && user.active && <input form={formId} type="hidden" name="active" value="on" />}</td>
      <td className="text-xs">{joined}</td>
      <td>
        <button form={formId} className="btn btn-sm btn-secondary" disabled={pending || disabled}>Save</button>
        {state?.error && <div className="text-xs text-red-700">{state.error}</div>}
        {state?.ok && <div className="text-xs text-emerald-700">{state.ok}</div>}
      </td>
    </tr>
  );
}
