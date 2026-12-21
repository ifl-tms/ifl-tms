"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/orders";
import { fromLocalInput } from "@/lib/format";
import { parseRailCsv, RAIL_EVENTS, type RailEvent } from "@/lib/rail";

export type RailState = { error?: string; ok?: string; details?: string[] } | null;
const MAX_ROWS = 5000;

export async function addRailEvent(_: RailState, fd: FormData): Promise<RailState> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { error: "You don't have permission to add rail events." };
  const container = String(fd.get("container_number") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const type = String(fd.get("event_type") ?? "") as RailEvent;
  const at = fromLocalInput(String(fd.get("event_at") ?? ""));
  if (!/^[A-Z]{4}[0-9]{6,7}$/.test(container)) return { error: "Enter a valid container number." };
  if (!RAIL_EVENTS.includes(type)) return { error: "Choose what happened." };
  if (!at) return { error: "Enter the date and time." };
  if (new Date(at).getTime() > Date.now() + 10 * 60_000) return { error: "The event time can't be in the future." };
  const v = (k: string) => String(fd.get(k) ?? "").trim() || null;
  if (type === "on_hold" && !v("hold_reason")) return { error: "Give the hold reason." };
  const { data, error } = await s.sb.from("rail_events").insert({
    container_number: container, event_type: type, event_at: at, location: v("location"),
    rail_company: v("rail_company"), last_free_day: v("last_free_day"), eta: fromLocalInput(v("eta")),
    hold_reason: v("hold_reason"), notes: v("notes"), source: "manual",
  }).select("order_id").single();
  if (error) return { error: error.message.includes("rail_events_dedupe") ? "That event is already recorded." : friendlyDbError(error.message) };
  revalidatePath("/rail");
  revalidatePath("/dispatch");
  return { ok: data.order_id ? `Saved and added to the load for ${container}.` : `Saved. No open load has ${container} yet; it will attach when one is booked.` };
}

export async function importRailCsv(_: RailState, fd: FormData): Promise<RailState> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { error: "You don't have permission to import rail events." };
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > 5 * 1024 * 1024) return { error: "The file is larger than 5 MB." };
  const company = (String(fd.get("rail_company") ?? "") || null) as "CN" | "CPKC" | null;
  const { rows, errors, columns } = parseRailCsv(await file.text(), company);
  if (!rows.length) return { error: errors[0]?.message ?? "No usable rows found.", details: errors.slice(1, 20).map((e) => `Row ${e.line}: ${e.message}`) };
  if (rows.length > MAX_ROWS) return { error: `The file has ${rows.length} rows; import at most ${MAX_ROWS} at a time.` };

  const { data: batch, error: be } = await s.sb.from("rail_import_batches")
    .insert({ file_name: file.name.slice(0, 200), rail_company: company, rows_total: rows.length + errors.length, rows_error: errors.length, errors: errors.slice(0, 200) })
    .select("id").single();
  if (be) return { error: friendlyDbError(be.message) };

  // Same container + event + time is one event: drop repeats inside the file, and let the database skip ones already stored.
  const seen = new Set<string>();
  const unique = rows.filter((r) => { const k = `${r.container_number}|${r.event_type}|${r.event_at}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const { data: inserted, error } = await s.sb.from("rail_events").upsert(
    unique.map((r) => ({ container_number: r.container_number, event_type: r.event_type, event_at: r.event_at, location: r.location, eta: r.eta,
      last_free_day: r.last_free_day, hold_reason: r.hold_reason, rail_company: r.rail_company, source: "csv", batch_id: batch.id, raw: r.raw })),
    { onConflict: "container_number,event_type,event_at", ignoreDuplicates: true },
  ).select("order_id");
  if (error) return { error: friendlyDbError(error.message) };
  const matched = (inserted ?? []).filter((r) => r.order_id).length;
  const added = inserted?.length ?? 0;
  const duplicates = rows.length - added;
  await s.sb.from("rail_import_batches").update({ rows_matched: matched, rows_unmatched: added - matched, rows_duplicate: duplicates }).eq("id", batch.id);
  revalidatePath("/rail");
  revalidatePath("/dispatch");
  const used = Object.entries(columns).filter(([, v]) => v).map(([k, v]) => `${k} ← "${v}"`).join(", ");
  return {
    ok: `${added} new event${added === 1 ? "" : "s"} (${matched} matched to loads, ${added - matched} waiting for a load), ${duplicates} already recorded, ${errors.length} skipped.`,
    details: [`Columns used: ${used}`, ...errors.slice(0, 20).map((e) => `Row ${e.line}: ${e.message}`)],
  };
}

export async function linkRailEvent(_: RailState, fd: FormData): Promise<RailState> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { error: "You don't have permission." };
  const id = String(fd.get("id"));
  const orderNumber = String(fd.get("order_number") ?? "").trim().toUpperCase();
  const { data: o } = await s.sb.from("orders").select("id").eq("order_number", orderNumber).maybeSingle();
  if (!o) return { error: `No order ${orderNumber}.` };
  const { error } = await s.sb.from("rail_events").update({ order_id: o.id }).eq("id", id).is("order_id", null);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/rail");
  return { ok: `Linked to ${orderNumber}.` };
}
