import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Notice, Empty } from "@/components/ui";
import { SyncSamsaraButton } from "@/components/sync-button";
import { samsaraConfigured } from "@/lib/samsara";
import { fmtDateTime } from "@/lib/format";
import { TruckMap, type MapTruck } from "./truck-map";

export const metadata = { title: "Truck map" };
const ACTIVE = ["dispatched", "in_transit", "at_terminal", "at_customer", "delivered", "empty_return_pending"];

export default async function TruckMapPage() {
  const s = await requirePerm("fleet.view");
  const [{ data: fixes }, { data: loads }, { data: lastRun }] = await Promise.all([
    s.sb.from("vehicle_locations").select("samsara_vehicle_id,equipment_id,vehicle_name,latitude,longitude,heading_degrees,speed_kmh,location_text,engine_state,located_at,truck:equipment(unit_number)").order("vehicle_name"),
    s.sb.from("orders").select("id,order_number,truck_id,status,driver:drivers!orders_driver_id_fkey(first_name,last_name)").in("status", ACTIVE).not("truck_id", "is", null),
    s.sb.from("integration_runs").select("started_at,ok,error,trigger").eq("integration", "samsara").order("started_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const byTruck = new Map((loads ?? []).map((l) => [l.truck_id as string, l]));
  const trucks: MapTruck[] = (fixes ?? []).map((f) => {
    const unit = (f.truck as unknown as { unit_number: string } | null)?.unit_number ?? null;
    const load = f.equipment_id ? byTruck.get(f.equipment_id) : undefined;
    const d = load?.driver as unknown as { first_name: string; last_name: string } | null;
    return {
      id: f.samsara_vehicle_id, name: unit ?? f.vehicle_name ?? f.samsara_vehicle_id, linked: Boolean(unit), lat: Number(f.latitude), lng: Number(f.longitude),
      heading: f.heading_degrees === null ? null : Number(f.heading_degrees), speed: f.speed_kmh === null ? null : Number(f.speed_kmh),
      where: f.location_text, engine: f.engine_state, at: f.located_at, equipmentId: f.equipment_id,
      load: load ? { id: load.id, number: load.order_number, status: load.status, driver: d ? `${d.first_name} ${d.last_name}` : null } : null,
    };
  });
  const connected = samsaraConfigured();
  return (
    <>
      <PageHeader
        title="Truck map"
        subtitle={lastRun ? `Last Samsara sync ${fmtDateTime(lastRun.started_at)}${lastRun.ok ? "" : ` (failed: ${lastRun.error})`}. Positions refresh every 5 minutes.` : "Live truck positions from Samsara."}
        actions={<div className="flex items-center gap-2">{connected && (s.can("fleet.edit") || s.can("settings.manage")) && <SyncSamsaraButton />}<Link className="btn btn-secondary btn-sm" href="/fleet">Fleet list</Link></div>}
      />
      {!connected && (
        <Notice tone="warn">
          Samsara is not connected yet, so no live positions are shown. Create a read-only API token in Samsara (Settings → API Tokens) and add it as the secret
          SAMSARA_API_TOKEN in Cloudflare. See <Link className="link" href="/settings/connections">Connections</Link>.
        </Notice>
      )}
      {trucks.length ? <TruckMap trucks={trucks} /> : connected ? <Empty>No positions yet. Press Sync now or wait for the next 5-minute sync.</Empty> : null}
    </>
  );
}
