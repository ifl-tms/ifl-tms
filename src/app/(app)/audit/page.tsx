import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Empty } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";

export const metadata = { title: "Audit log" };
const TABLES = ["orders", "load_charges", "customers", "customer_rates", "drivers", "equipment", "profiles", "role_permissions", "charge_types", "companies", "documents"];

export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  const s = await requirePerm("audit.view");
  const sp = await searchParams;
  const table = typeof sp.table === "string" && TABLES.includes(sp.table) ? sp.table : null;
  const record = typeof sp.record === "string" ? sp.record.slice(0, 64) : null;
  const actor = typeof sp.actor === "string" ? sp.actor : null;
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  let q = s.sb.from("audit_logs").select("id,table_name,record_id,action,changed_fields,old_data,new_data,actor_email,at").order("at", { ascending: false }).range(page * 100, page * 100 + 99);
  if (table) q = q.eq("table_name", table);
  if (record) q = q.eq("record_id", record);
  if (actor) q = q.eq("actor_email", actor);
  const { data } = await q;
  const short = (v: unknown) => { const t = v === null || v === undefined ? "∅" : typeof v === "object" ? JSON.stringify(v) : String(v); return t.length > 60 ? t.slice(0, 57) + "…" : t; };
  const qs = (patch: Record<string, string | number | null>) => { const p = new URLSearchParams(); const all = { table, record, actor, page, ...patch }; for (const [k, v] of Object.entries(all)) if (v !== null && v !== "" && v !== 0) p.set(k, String(v)); return `/audit?${p}`; };
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every change to orders, charges, customers, equipment, users and settings. Records cannot be edited or deleted." />
      <div className="mb-3 flex flex-wrap gap-1">
        <Link className={`btn btn-sm ${!table ? "btn-primary" : "btn-secondary"}`} href={qs({ table: null, page: 0 })}>All</Link>
        {TABLES.map((t) => <Link key={t} className={`btn btn-sm ${table === t ? "btn-primary" : "btn-secondary"}`} href={qs({ table: t, page: 0 })}>{t}</Link>)}
        {(record || actor) && <Link className="btn btn-sm btn-ghost" href={qs({ record: null, actor: null, page: 0 })}>Clear record/user filter</Link>}
      </div>
      <div className="card overflow-x-auto">
        {data?.length ? (
          <table className="tbl text-xs">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Changes</th></tr></thead>
            <tbody>{data.map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap">{fmtDateTime(a.at)}</td>
                <td>{a.actor_email ? <Link className="link" href={qs({ actor: a.actor_email, page: 0 })}>{a.actor_email}</Link> : <span className="muted">System</span>}</td>
                <td>{a.action}</td>
                <td><Link className="link" href={qs({ table: a.table_name, record: a.record_id, page: 0 })}>{a.table_name}</Link><div className="muted">{(a.new_data as Record<string, unknown> | null)?.order_number as string ?? (a.new_data as Record<string, unknown> | null)?.legal_name as string ?? a.record_id?.slice(0, 8)}</div></td>
                <td>
                  {a.action === "UPDATE" ? (a.changed_fields ?? []).map((f: string) => (
                    <div key={f}><span className="font-semibold">{f}</span>: <span className="text-red-700 line-through dark:text-red-400">{short((a.old_data as Record<string, unknown>)?.[f])}</span> → <span className="text-emerald-700 dark:text-emerald-400">{short((a.new_data as Record<string, unknown>)?.[f])}</span></div>
                  )) : <span className="muted">{a.action === "INSERT" ? "Created" : "Deleted"}</span>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty>No audit entries.</Empty>}
      </div>
      <div className="mt-3 flex gap-2">
        {page > 0 && <Link className="btn btn-secondary" href={qs({ page: page - 1 })}>Newer</Link>}
        {data?.length === 100 && <Link className="btn btn-secondary" href={qs({ page: page + 1 })}>Older</Link>}
      </div>
    </>
  );
}
