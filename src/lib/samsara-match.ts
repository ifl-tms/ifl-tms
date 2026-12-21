const norm = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Pure: matches Samsara vehicles to IFL trucks by saved link, then VIN, then unit number = vehicle name. */
export function matchVehicles(
  vehicles: { id: string; name: string; vin?: string | null }[],
  trucks: { id: string; unit_number: string; vin: string | null; samsara_vehicle_id: string | null }[],
): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();
  for (const v of vehicles) {
    const t = trucks.find((x) => x.samsara_vehicle_id === v.id);
    if (t) { result.set(v.id, t.id); used.add(t.id); }
  }
  for (const v of vehicles) {
    if (result.has(v.id)) continue;
    const byVin = v.vin ? trucks.filter((x) => !used.has(x.id) && !x.samsara_vehicle_id && x.vin && norm(x.vin) === norm(v.vin)) : [];
    const byName = trucks.filter((x) => !used.has(x.id) && !x.samsara_vehicle_id && norm(x.unit_number) === norm(v.name));
    const pick = byVin.length === 1 ? byVin[0] : byName.length === 1 ? byName[0] : null;
    if (pick) { result.set(v.id, pick.id); used.add(pick.id); }
  }
  return result;
}
