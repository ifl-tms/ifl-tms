"use client";

import { useActionState } from "react";
import { syncSamsaraNow, type SyncState } from "@/app/actions/integrations";

export function SyncSamsaraButton() {
  const [state, action, pending] = useActionState<SyncState, FormData>(() => syncSamsaraNow(), null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <button className="btn btn-secondary btn-sm" disabled={pending}>{pending ? "Syncing…" : "Sync now"}</button>
      {state?.error && <span role="alert" className="text-xs text-red-700">{state.error}</span>}
      {state?.ok && <span role="status" className="text-xs text-emerald-700">{state.ok}</span>}
    </form>
  );
}
