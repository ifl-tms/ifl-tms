import type { SupabaseClient } from "@supabase/supabase-js";
import type { ParsedRailRow } from "./rail";

export type StoreResult = { batchId: string; added: number; matched: number; duplicates: number };

/**
 * Saves parsed rail rows as one import batch. Repeats inside the file are dropped, and rows already stored
 * (same container, event and time) are skipped by the database. Used by the upload screen and the inbound EDI address.
 */
export async function storeRailRows(
  db: SupabaseClient,
  rows: ParsedRailRow[],
  meta: { fileName: string; company: "CN" | "CPKC" | null; channel: "csv_upload" | "edi_upload" | "edi_inbound"; errors: { line: number; message: string }[]; source: "csv" | "edi" },
): Promise<StoreResult | { error: string }> {
  const { data: batch, error: be } = await db.from("rail_import_batches")
    .insert({ file_name: meta.fileName.slice(0, 200), rail_company: meta.company, channel: meta.channel, rows_total: rows.length + meta.errors.length, rows_error: meta.errors.length, errors: meta.errors.slice(0, 200) })
    .select("id").single();
  if (be || !batch) return { error: be?.message ?? "Couldn't start the import." };

  const seen = new Set<string>();
  const unique = rows.filter((r) => { const k = `${r.container_number}|${r.event_type}|${r.event_at}`; if (seen.has(k)) return false; seen.add(k); return true; });
  let added = 0, matched = 0;
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500);
    const { data, error } = await db.from("rail_events").upsert(
      chunk.map((r) => ({ container_number: r.container_number, event_type: r.event_type, event_at: r.event_at, location: r.location, eta: r.eta,
        last_free_day: r.last_free_day, hold_reason: r.hold_reason, rail_company: r.rail_company, source: meta.source, batch_id: batch.id, raw: r.raw })),
      { onConflict: "container_number,event_type,event_at", ignoreDuplicates: true },
    ).select("order_id");
    if (error) return { error: error.message };
    added += data?.length ?? 0;
    matched += (data ?? []).filter((r) => r.order_id).length;
  }
  const duplicates = rows.length - added;
  await db.from("rail_import_batches").update({ rows_matched: matched, rows_unmatched: added - matched, rows_duplicate: duplicates }).eq("id", batch.id);
  return { batchId: batch.id, added, matched, duplicates };
}
