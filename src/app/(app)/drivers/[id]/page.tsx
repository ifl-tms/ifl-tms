import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Notice, Empty } from "@/components/ui";
import { SimpleForm } from "@/components/simple-form";
import { UploadForm } from "@/components/upload-form";
import { saveDriver } from "@/app/actions/resources";
import { DRIVER_FIELDS } from "@/lib/field-specs";
import { fmtDate, fmtDateTime, titleCase } from "@/lib/format";
import { STATUS_LABEL, STATUS_TONE, type OrderStatus } from "@/lib/orders";

export const metadata = { title: "Driver" };

export default async function DriverPage({ params, searchParams }: PageProps<"/drivers/[id]">) {
  const s = await requirePerm("drivers.view");
  const { id } = await params;
  const sp = await searchParams;
  const [{ data: d }, { data: orders }, { data: docs }] = await Promise.all([
    s.sb.from("drivers").select("*").eq("id", id).maybeSingle(),
    s.sb.from("orders").select("id,order_number,container_number,status,pickup_appointment,customer:customers!orders_customer_id_fkey(legal_name)").eq("driver_id", id).order("created_at", { ascending: false }).limit(20),
    s.can("documents.view") ? s.sb.from("documents").select("id,doc_type,file_name,expires_on,created_at").eq("driver_id", id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  if (!d) notFound();
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={`${d.first_name} ${d.last_name}`} subtitle={`${titleCase(d.employment_type)} · ${titleCase(d.pay_method)} · ${titleCase(d.status)}`} />
      {sp.saved && <Notice tone="ok">Driver saved.</Notice>}
      {s.can("drivers.edit") ? <SimpleForm action={saveDriver} fields={DRIVER_FIELDS} values={d} submitLabel="Save driver" cancelHref="/drivers" /> : null}
      <section className="card">
        <div className="card-h"><h2 className="card-t">Recent loads</h2></div>
        {orders?.length ? (
          <table className="tbl"><thead><tr><th>Order</th><th>Customer</th><th>Container</th><th>Pickup appt</th><th>Status</th></tr></thead>
            <tbody>{orders.map((o) => (
              <tr key={o.id}><td><Link className="link" href={`/orders/${o.id}`}>{o.order_number}</Link></td><td>{(o.customer as unknown as { legal_name: string } | null)?.legal_name}</td><td className="font-mono text-xs">{o.container_number}</td><td>{fmtDateTime(o.pickup_appointment)}</td><td><span className={`pill ${STATUS_TONE[o.status as OrderStatus]}`}>{STATUS_LABEL[o.status as OrderStatus]}</span></td></tr>
            ))}</tbody></table>
        ) : <Empty>No loads yet.</Empty>}
      </section>
      {s.can("documents.view") && (
        <section className="card">
          <div className="card-h"><h2 className="card-t">Driver file</h2></div>
          {docs?.length ? (
            <ul className="divide-y divide-slate-100 text-sm dark:divide-navy-800">{docs.map((x) => <li key={x.id} className="flex justify-between px-4 py-2"><a className="link" href={`/documents/${x.id}`} target="_blank" rel="noreferrer">{titleCase(x.doc_type)} · {x.file_name}</a><span className="muted text-xs">{x.expires_on ? `Expires ${fmtDate(x.expires_on)}` : fmtDateTime(x.created_at)}</span></li>)}</ul>
          ) : <Empty>No documents. Upload the licence, abstract and agreements.</Empty>}
          {s.can("documents.upload") && <div className="border-t border-slate-200 p-4 dark:border-navy-800"><UploadForm link={{ driver_id: d.id }} defaultType="licence" withExpiry /></div>}
        </section>
      )}
    </div>
  );
}
