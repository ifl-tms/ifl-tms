"use client";

import { useState, useTransition } from "react";
import { toggleRolePermission } from "@/app/actions/misc";

export function PermToggle({ role, perm, on }: { role: string; perm: string; on: boolean }) {
  const [checked, setChecked] = useState(on);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <label title={err ?? undefined}>
      <input type="checkbox" checked={checked} disabled={pending} aria-label={`${role} ${perm}`}
        onChange={(e) => { const v = e.target.checked; setChecked(v); start(async () => { const r = await toggleRolePermission(role, perm, v); if (!r.ok) { setChecked(!v); setErr(r.error ?? "Failed"); } }); }} />
      {err && <span className="block text-red-700">!</span>}
    </label>
  );
}
