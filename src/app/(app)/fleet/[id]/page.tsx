import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Notice, Empty, KV, ExpiryCell } from "@/components/ui";
import { SimpleForm } from "@/components/simple-form";
import { UploadForm } from "@/components/upload-form";
import { saveEquipment } from "@/app/actions/resources";
import { EQUIPMENT_FIELDS } from "@/lib/field-specs";
import { fmtDateTime, titleCase } from "@/lib/format";
import { STATUS_LABEL, STATUS_TONE, type OrderStatus } from "@/lib/orders";

export const metadata = { title: "Equipment" };

export default async function EquipmentPage({ params, searchParams }: PageProps<"/fleet/[id]">) {
  const s = await requirePerm("fleet.view");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [{ data: u }, { data: orders }, { data: docs }] = await Promise.all([
    s.sb.from("equipment").select("*").eq("id", id).maybeSingle(),
    s.sb.from("orders").select("id,order_number,container_number,status,created_at").or(`truck_id.eq.${id},chassis_id.eq.${id},trailer_id.eq.${id}`).order("created_at", { ascending: false }).limit(20),
    s.can("documents.view") ? s.sb.from("documents").select("id,doc_type,file_name,created_at").eq("equipment_id", id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  if (!u) notFound();
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={`${titleCase(u.type)} ${u.unit_number}`} subtitle={[u.year, u.make, u.model].filter(Boolean).join(" ")} />
      {sp.saved && <Notice tone="ok">Saved.</Notice>}
      {s.can("fleet.edit") ? <SimpleForm action={saveEquipment} fields={EQUIPMENT_FIELDS} values={u} submitLabel="Save unit" cancelHref="/fleet" /> : (
        <section className="card p-4"><KV items={[["Status", titleCase(u.status)], ["VIN", u.vin], ["Plate", u.plate], ["Registration", <ExpiryCell key="r" date={u.registration_expiry} />], ["Annual inspection", <ExpiryCell key="a" date={u.annual_inspection_expiry} />], ["Odometer", u.odometer_km]]} /></section>
      )}
      <section className="card">
        <div className="card-h"><h2 className="card-t">Load history</h2></div>
        {orders?.length ? (
          <table className="tbl"><thead><tr><th>Order</th><th>Container</th><th>Status</th><th>Created</th></tr></thead>
            <tbody>{orders.map((o) => <tr key={o.id}><td><Link className="link" href={`/orders/${o.id}`}>{o.order_number}</Link></td><td className="font-mono text-xs">{o.container_number}</td><td><span className={`pill ${STATUS_TONE[o.status as OrderStatus]}`}>{STATUS_LABEL[o.status as OrderStatus]}</span></td><td>{fmtDateTime(o.created_at)}</td></tr>)}</tbody></table>
        ) : <Empty>Not used on any load yet.</Empty>}
      </section>
      {s.can("documents.view") && (
        <section className="card">
          <div className="card-h"><h2 className="card-t">Documents & photos</h2></div>
          {docs?.length ? <ul className="divide-y divide-slate-100 text-sm dark:divide-navy-800">{docs.map((x) => <li key={x.id} className="flex justify-between px-4 py-2"><a className="link" href={`/documents/${x.id}`} target="_blank" rel="noreferrer">{titleCase(x.doc_type)} · {x.file_name}</a><span className="muted text-xs">{fmtDateTime(x.created_at)}</span></li>)}</ul> : <Empty>No documents.</Empty>}
          {s.can("documents.upload") && <div className="border-t border-slate-200 p-4 dark:border-navy-800"><UploadForm link={{ equipment_id: u.id }} defaultType="equipment_photo" withExpiry /></div>}
        </section>
      )}
    </div>
  );
}
