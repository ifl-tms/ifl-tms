"use client";

import { useTransition } from "react";
import { markNotificationsRead, resolveNotification } from "@/app/actions/misc";

export function MarkRead({ ids }: { ids: string[] }) {
  const [p, start] = useTransition();
  return <button className="btn btn-secondary" disabled={p} onClick={() => start(() => markNotificationsRead(ids))}>Mark all read</button>;
}
export function ResolveButton({ id }: { id: string }) {
  const [p, start] = useTransition();
  return <button className="btn btn-sm btn-ghost" disabled={p} onClick={() => start(() => resolveNotification(id))}>Resolve</button>;
}
