"use server";

import { revalidatePath } from "next/cache";
import { getSession, serviceClient } from "@/lib/supabase/server";
import { syncSamsara } from "@/lib/samsara";

export type SyncState = { error?: string; ok?: string } | null;

/** "Sync now" on the truck map and connections page. Limited to once a minute so it can't burn the Samsara rate limit. */
export async function syncSamsaraNow(): Promise<SyncState> {
  const s = await getSession();
  if (!s.can("fleet.edit") && !s.can("settings.manage")) return { error: "You don't have permission to sync trucks." };
  const db = serviceClient();
  const { data: last } = await db.from("integration_runs").select("started_at").eq("integration", "samsara").eq("trigger", "manual")
    .order("started_at", { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - new Date(last.started_at).getTime() < 60_000) return { error: "A sync ran less than a minute ago. Try again shortly." };
  const res = await syncSamsara("manual");
  revalidatePath("/fleet/map");
  revalidatePath("/settings/connections");
  revalidatePath("/dispatch");
  if (!res.ok) return { error: res.error };
  const m = res.summary;
  return { ok: `Updated ${m.located} of ${m.vehicles} Samsara vehicles; ${m.matched} matched to trucks${m.unmatched.length ? `, not matched: ${m.unmatched.slice(0, 10).join(", ")}` : ""}.` };
}
