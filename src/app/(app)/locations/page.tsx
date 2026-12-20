import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Empty, Notice } from "@/components/ui";
import { titleCase } from "@/lib/format";

export const metadata = { title: "Terminals & locations" };

export default async function LocationsPage({ searchParams }: PageProps<"/locations">) {
  const s = await requirePerm("dispatch.view");
  const sp = await searchParams;
  const { data } = await s.sb.from("locations").select("id,name,kind,rail_company,address_line1,city,province,contact_phone,active,customer:customers(legal_name)").order("kind").order("name");
  return (
    <>
      <PageHeader title="Terminals & locations" subtitle="Rail terminals, ports, empty depots and customer sites used on orders." actions={s.can("locations.edit") && <Link className="btn btn-primary" href="/locations/new">New location</Link>} />
      {sp.saved && <Notice tone="ok">Location saved.</Notice>}
      <div className="card overflow-x-auto">
        {data?.length ? (
          <table className="tbl">
            <thead><tr><th>Name</th><th>Kind</th><th>Address</th><th>Customer</th><th>Phone</th><th></th></tr></thead>
            <tbody>{data.map((l) => (
              <tr key={l.id} className={l.active ? "" : "opacity-50"}>
                <td className="font-medium">{l.name}{l.rail_company && <span className="pill ml-1 bg-slate-100 text-slate-700">{l.rail_company}</span>}</td>
                <td>{titleCase(l.kind)}</td><td>{[l.address_line1, l.city, l.province].filter(Boolean).join(", ")}</td>
                <td>{(l.customer as unknown as { legal_name: string } | null)?.legal_name}</td><td>{l.contact_phone}</td>
                <td>{s.can("locations.edit") && <Link className="link text-xs" href={`/locations/${l.id}`}>Edit</Link>}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty>No locations yet.</Empty>}
      </div>
    </>
  );
}
