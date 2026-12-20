import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Empty, ExpiryCell } from "@/components/ui";
import { titleCase } from "@/lib/format";

export const metadata = { title: "Drivers" };

export default async function DriversPage({ searchParams }: PageProps<"/drivers">) {
  const s = await requirePerm("drivers.view");
  const sp = await searchParams;
  const all = sp.all === "1";
  let q = s.sb.from("drivers").select("id,code,first_name,last_name,phone,employment_type,pay_method,licence_expiry,medical_expiry,status").order("first_name");
  if (!all) q = q.eq("status", "active");
  const [{ data: drivers }, { data: busy }] = await Promise.all([q, s.sb.from("orders").select("driver_id,order_number,status").in("status", ["assigned", "in_transit", "at_terminal", "at_customer", "delivered", "empty_return_pending"]).not("driver_id", "is", null)]);
  const loads = new Map<string, string[]>();
  for (const b of busy ?? []) loads.set(b.driver_id!, [...(loads.get(b.driver_id!) ?? []), b.order_number]);
  return (
    <>
      <PageHeader title="Drivers" subtitle={all ? "All drivers" : "Active drivers"} actions={<>
        <Link className="btn btn-ghost" href={all ? "/drivers" : "/drivers?all=1"}>{all ? "Active only" : "Show all"}</Link>
        {s.can("drivers.edit") && <Link className="btn btn-primary" href="/drivers/new">New driver</Link>}
      </>} />
      <div className="card overflow-x-auto">
        {drivers?.length ? (
          <table className="tbl">
            <thead><tr><th>Driver</th><th>Phone</th><th>Type</th><th>Pay</th><th>Licence expiry</th><th>Medical expiry</th><th>Status</th><th>Current loads</th></tr></thead>
            <tbody>{drivers.map((d) => (
              <tr key={d.id}>
                <td><Link className="link" href={`/drivers/${d.id}`}>{d.first_name} {d.last_name}</Link>{d.code && <span className="muted ml-1 text-xs">{d.code}</span>}</td>
                <td>{d.phone}</td><td>{titleCase(d.employment_type)}</td><td>{titleCase(d.pay_method)}</td>
                <td><ExpiryCell date={d.licence_expiry} /></td><td><ExpiryCell date={d.medical_expiry} /></td>
                <td>{titleCase(d.status)}</td>
                <td className="text-xs">{loads.get(d.id)?.join(", ") ?? <span className="muted">Available</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty>No drivers yet.</Empty>}
      </div>
    </>
  );
}
