import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Empty } from "@/components/ui";
import { money, titleCase } from "@/lib/format";

export const metadata = { title: "Customers" };

const CREDIT_TONE: Record<string, string> = {
  approved: "bg-green-100 text-green-800", rejected: "bg-red-100 text-red-800", on_hold: "bg-yellow-100 text-yellow-900",
  pending_review: "bg-amber-100 text-amber-800", sent: "bg-sky-100 text-sky-800", not_requested: "bg-slate-100 text-slate-700",
};

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const s = await requirePerm("customers.view");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().replace(/[%,()*]/g, "") : "";
  const showInactive = sp.inactive === "1";
  let query = s.sb.from("customers").select("id,code,legal_name,billing_city,dispatch_email,phone,payment_terms_days,credit_limit,credit_status,currency,active").order("legal_name").limit(500);
  if (!showInactive) query = query.eq("active", true);
  if (q) query = query.or(`legal_name.ilike.%${q}%,dba_name.ilike.%${q}%,code.ilike.%${q}%,dispatch_email.ilike.%${q}%,accounting_email.ilike.%${q}%`);
  const { data: customers } = await query;
  const ids = (customers ?? []).map((c) => c.id);
  const { data: open } = ids.length ? await s.sb.from("orders").select("customer_id").in("customer_id", ids).not("status", "in", "(completed,cancelled)") : { data: [] };
  const openCount = new Map<string, number>();
  for (const o of open ?? []) openCount.set(o.customer_id, (openCount.get(o.customer_id) ?? 0) + 1);

  return (
    <>
      <PageHeader title="Customers" subtitle={`${customers?.length ?? 0} ${showInactive ? "" : "active "}customers`} actions={s.can("customers.edit") && <Link href="/customers/new" className="btn btn-primary">New customer</Link>} />
      <form className="mb-3 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} className="input max-w-xs" placeholder="Search name, code or email" />
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="inactive" value="1" defaultChecked={showInactive} />Include inactive</label>
        <button className="btn btn-secondary">Search</button>
      </form>
      <div className="card overflow-x-auto">
        {customers?.length ? (
          <table className="tbl">
            <thead><tr><th>Customer</th><th>City</th><th>Dispatch email</th><th>Phone</th><th>Terms</th><th className="text-right">Credit limit</th><th>Credit</th><th className="text-right">Open loads</th></tr></thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className={c.active ? "" : "opacity-60"}>
                  <td><Link className="link" href={`/customers/${c.id}`}>{c.legal_name}</Link>{c.code && <span className="muted ml-1 text-xs">{c.code}</span>}</td>
                  <td>{c.billing_city}</td>
                  <td>{c.dispatch_email}</td>
                  <td>{c.phone}</td>
                  <td>Net {c.payment_terms_days}</td>
                  <td className="text-right tabular-nums">{c.credit_limit === null ? "—" : money(c.credit_limit, c.currency)}</td>
                  <td><span className={`pill ${CREDIT_TONE[c.credit_status]}`}>{titleCase(c.credit_status)}</span></td>
                  <td className="text-right tabular-nums">{openCount.get(c.id) ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No customers found.{s.can("customers.edit") && <> <Link className="link" href="/customers/new">Add the first one</Link>.</>}</Empty>}
      </div>
    </>
  );
}
