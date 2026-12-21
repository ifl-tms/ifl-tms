import "server-only";
import { serviceClient } from "@/lib/supabase/server";
import { matchVehicles } from "@/lib/samsara-match";

/**
 * Samsara live truck tracking through the official REST API (https://developers.samsara.com).
 * The read-only API token lives only on the server as SAMSARA_API_TOKEN. Nothing here runs until it is set.
 */
const BASE = "https://api.samsara.com";

export function samsaraConfigured() {
  return Boolean(process.env.SAMSARA_API_TOKEN);
}

type Stat<T> = { time: string; value: T };
type VehicleStats = {
  id: string; name: string; externalIds?: Record<string, string>;
  gps?: { time: string; latitude: number; longitude: number; headingDegrees?: number; speedMilesPerHour?: number; reverseGeo?: { formattedLocation?: string } };
  obdOdometerMeters?: Stat<number>; gpsOdometerMeters?: Stat<number>; obdEngineSeconds?: Stat<number>; engineStates?: Stat<string>;
};
type Page<T> = { data: T[]; pagination?: { endCursor?: string; hasNextPage?: boolean } };

async function get<T>(path: string, params: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let after = "";
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ ...params, ...(after ? { after } : {}) });
    const res = await fetch(`${BASE}${path}?${qs}`, { headers: { Authorization: `Bearer ${process.env.SAMSARA_API_TOKEN}`, Accept: "application/json" }, cache: "no-store" });
    if (res.status === 401) throw new Error("Samsara refused the API token (401). Check SAMSARA_API_TOKEN.");
    if (res.status === 429) throw new Error("Samsara rate limit reached (429). The next sync will try again.");
    if (!res.ok) throw new Error(`Samsara ${path} returned ${res.status}.`);
    const body = (await res.json()) as Page<T>;
    out.push(...(body.data ?? []));
    if (!body.pagination?.hasNextPage || !body.pagination.endCursor) break;
    after = body.pagination.endCursor;
  }
  return out;
}

/** Pulls the latest GPS, odometer and engine hours for every vehicle and stores them. */
export async function syncSamsara(trigger: "schedule" | "manual") {
  const db = serviceClient();
  const { data: run } = await db.from("integration_runs").insert({ integration: "samsara", trigger }).select("id").single();
  const finish = async (ok: boolean, summary: Record<string, unknown> | null, error: string | null) => {
    if (run) await db.from("integration_runs").update({ finished_at: new Date().toISOString(), ok, summary, error }).eq("id", run.id);
  };
  if (!samsaraConfigured()) {
    await finish(false, null, "SAMSARA_API_TOKEN is not set.");
    return { ok: false as const, error: "Samsara isn't connected. Add SAMSARA_API_TOKEN in the hosting settings." };
  }
  try {
    const [loc, meters] = await Promise.all([
      get<VehicleStats>("/fleet/vehicles/stats", { types: "gps,engineStates" }),
      get<VehicleStats>("/fleet/vehicles/stats", { types: "obdOdometerMeters,gpsOdometerMeters,obdEngineSeconds" }),
    ]);
    const byId = new Map<string, VehicleStats>();
    for (const v of [...loc, ...meters]) byId.set(v.id, { ...byId.get(v.id), ...v });
    const vehicles = [...byId.values()];

    const { data: trucks } = await db.from("equipment").select("id,unit_number,vin,samsara_vehicle_id").eq("type", "truck");
    const links = matchVehicles(vehicles.map((v) => ({ id: v.id, name: v.name, vin: v.externalIds?.["samsara.vin"] ?? null })), trucks ?? []);

    // Save new links and telematics on the trucks.
    let linked = 0;
    for (const v of vehicles) {
      const eqId = links.get(v.id);
      if (!eqId) continue;
      const odoM = v.obdOdometerMeters?.value ?? v.gpsOdometerMeters?.value;
      const engS = v.obdEngineSeconds?.value;
      const patch: Record<string, unknown> = { samsara_vehicle_id: v.id, telematics_updated_at: new Date().toISOString() };
      if (typeof odoM === "number") patch.odometer_km = Math.round(odoM / 100) / 10;
      if (typeof engS === "number") patch.engine_hours = Math.round(engS / 360) / 10;
      const t = trucks?.find((x) => x.id === eqId);
      if (!t?.samsara_vehicle_id) linked++;
      await db.from("equipment").update(patch).eq("id", eqId);
    }

    const rows = vehicles.filter((v) => v.gps && Number.isFinite(v.gps.latitude) && Number.isFinite(v.gps.longitude)).map((v) => ({
      samsara_vehicle_id: v.id, equipment_id: links.get(v.id) ?? null, vehicle_name: v.name,
      latitude: v.gps!.latitude, longitude: v.gps!.longitude, heading_degrees: v.gps!.headingDegrees ?? null,
      speed_kmh: typeof v.gps!.speedMilesPerHour === "number" ? Math.round(v.gps!.speedMilesPerHour * 16.09344) / 10 : null,
      location_text: v.gps!.reverseGeo?.formattedLocation ?? null, engine_state: v.engineStates?.value ?? null,
      located_at: v.gps!.time, updated_at: new Date().toISOString(),
    }));
    if (rows.length) {
      const { error } = await db.from("vehicle_locations").upsert(rows, { onConflict: "samsara_vehicle_id" });
      if (error) throw new Error(error.message);
    }
    const summary = { vehicles: vehicles.length, located: rows.length, matched: links.size, newly_linked: linked, unmatched: vehicles.filter((v) => !links.has(v.id)).map((v) => v.name).slice(0, 50) };
    await finish(true, summary, null);
    return { ok: true as const, summary };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Samsara sync failed.";
    await finish(false, null, msg);
    return { ok: false as const, error: msg };
  }
}
