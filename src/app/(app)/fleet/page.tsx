import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Empty, ExpiryCell } from "@/components/ui";
import { fmtDateTime, titleCase } from "@/lib/format";

export const metadata = { title: "Fleet & equipment" };
const TYPES = ["truck", "chassis", "trailer", "container_handler", "forklift", "other"];

export default async function FleetPage({ searchParams }: PageProps<"/fleet">) {
  const s = await requirePerm("fleet.view");
  const sp = await searchParams;
  const type = typeof sp.type === "string" && TYPES.includes(sp.type) ? sp.type : null;
  const status = typeof sp.status === "string" ? sp.status : null;
  let q = s.sb.from("equipment").select("id,type,unit_number,make,model,year,plate,chassis_size,ownership,registration_expiry,annual_inspection_expiry,status,odometer_km,engine_hours,telematics_updated_at").order("type").order("unit_number");
  if (type) q = q.eq("type", type);
  if (status === "in_repair") q = q.in("status", ["in_repair", "out_of_service"]);
  else if (status) q = q.eq("status", status);
  const [{ data: units }, { data: busy }] = await Promise.all([q, s.sb.from("orders").select("order_number,truck_id,chassis_id,trailer_id").in("status", ["in_transit", "at_terminal", "at_customer", "delivered", "empty_return_pending"])]);
  const onLoad = new Map<string, string>();
  for (const b of busy ?? []) for (const k of [b.truck_id, b.chassis_id, b.trailer_id]) if (k) onLoad.set(k, b.order_number);
  const tabs = [["", "All"], ...TYPES.map((t) => [t, titleCase(t)])];
  return (
    <>
      <PageHeader title="Fleet & equipment" subtitle="Units in repair, out of service or with expired registration/inspection can't be dispatched." actions={<div className="flex gap-2"><Link className="btn btn-secondary" href="/fleet/map">Truck map</Link>{s.can("fleet.edit") && <Link className="btn btn-primary" href="/fleet/new">New equipment</Link>}</div>} />
      <div className="mb-3 flex flex-wrap gap-1">
        {tabs.map(([t, l]) => <Link key={t} href={t ? `/fleet?type=${t}` : "/fleet"} className={`btn btn-sm ${type === (t || null) && !status ? "btn-primary" : "btn-secondary"}`}>{l}</Link>)}
        <Link href="/fleet?status=in_repair" className={`btn btn-sm ${status === "in_repair" ? "btn-primary" : "btn-secondary"}`}>In repair / OOS</Link>
      </div>
      <div className="card overflow-x-auto">
        {units?.length ? (
          <table className="tbl">
            <thead><tr><th>Unit</th><th>Type</th><th>Make / model</th><th>Plate</th><th>Size</th><th>Ownership</th><th>Registration</th><th>Annual inspection</th><th>Odometer (km)</th><th>Engine h</th><th>Status</th><th>On load</th></tr></thead>
            <tbody>{units.map((u) => (
              <tr key={u.id}>
                <td><Link className="link" href={`/fleet/${u.id}`}>{u.unit_number}</Link></td>
                <td>{titleCase(u.type)}</td><td>{[u.year, u.make, u.model].filter(Boolean).join(" ")}</td><td>{u.plate}</td>
                <td>{u.chassis_size ? `${u.chassis_size}'` : ""}</td><td>{titleCase(u.ownership)}</td>
                <td><ExpiryCell date={u.registration_expiry} /></td><td><ExpiryCell date={u.annual_inspection_expiry} /></td>
                <td className="text-right tabular-nums" title={u.telematics_updated_at ? `From Samsara ${fmtDateTime(u.telematics_updated_at)}` : undefined}>{u.odometer_km === null ? "" : Number(u.odometer_km).toLocaleString("en-CA")}</td>
                <td className="text-right tabular-nums">{u.engine_hours === null ? "" : Number(u.engine_hours).toLocaleString("en-CA")}</td>
                <td><span className={`pill ${u.status === "active" ? "bg-green-100 text-green-800" : u.status === "in_repair" || u.status === "out_of_service" ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-700"}`}>{titleCase(u.status)}</span></td>
                <td className="text-xs">{onLoad.get(u.id) ?? ""}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty>No equipment found.</Empty>}
      </div>
    </>
  );
}
