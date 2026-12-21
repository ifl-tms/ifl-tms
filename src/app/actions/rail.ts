"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/orders";
import { fromLocalInput } from "@/lib/format";
import { parseRailCsv, RAIL_EVENTS, type RailEvent } from "@/lib/rail";
import { parseRailEdi } from "@/lib/edi";
import { storeRailRows } from "@/lib/rail-store";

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
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV or EDI file." };
  if (file.size > 5 * 1024 * 1024) return { error: "The file is larger than 5 MB." };
  const company = (String(fd.get("rail_company") ?? "") || null) as "CN" | "CPKC" | null;
  const text = await file.text();
  const isEdi = text.trimStart().startsWith("ISA");
  let rows, errors, details: string[];
  if (isEdi) {
    const r = parseRailEdi(text, company);
    rows = r.rows; errors = r.errors;
    details = [
      `EDI transactions: ${Object.entries(r.types).map(([k, v]) => `${k} × ${v}`).join(", ") || "none"}`,
      ...Object.entries(r.ignored).map(([k, v]) => `${k} not used: ${v}`),
    ];
  } else {
    const r = parseRailCsv(text, company);
    rows = r.rows; errors = r.errors;
    details = [`Columns used: ${Object.entries(r.columns).filter(([, v]) => v).map(([k, v]) => `${k} ← "${v}"`).join(", ")}`];
  }
  if (!rows.length) return { error: errors[0]?.message ?? "No usable rows found.", details: [...details, ...errors.slice(1, 20).map((e) => `Row ${e.line}: ${e.message}`)] };
  if (rows.length > MAX_ROWS) return { error: `The file has ${rows.length} rows; import at most ${MAX_ROWS} at a time.` };

  const res = await storeRailRows(s.sb, rows, { fileName: file.name, company, channel: isEdi ? "edi_upload" : "csv_upload", errors, source: isEdi ? "edi" : "csv" });
  if ("error" in res) return { error: friendlyDbError(res.error) };
  revalidatePath("/rail");
  revalidatePath("/dispatch");
  const { added, matched, duplicates } = res;
  return {
    ok: `${added} new event${added === 1 ? "" : "s"} (${matched} matched to loads, ${added - matched} waiting for a load), ${duplicates} already recorded, ${errors.length} skipped.`,
    details: [...details, ...errors.slice(0, 20).map((e) => `${isEdi ? "Transaction" : "Row"} ${e.line}: ${e.message}`)],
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
