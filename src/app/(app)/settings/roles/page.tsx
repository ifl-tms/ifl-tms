import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { PermToggle } from "./client";

export const metadata = { title: "Roles & permissions" };

export default async function RolesPage() {
  const s = await requirePerm("roles.manage");
  const [{ data: roles }, { data: perms }, { data: rp }] = await Promise.all([
    s.sb.from("roles").select("id,name,is_staff").neq("id", "owner").neq("id", "pending").order("sort_order"),
    s.sb.from("permissions").select("code,module,description").order("module").order("code"),
    s.sb.from("role_permissions").select("role_id,permission_code"),
  ]);
  const has = new Set((rp ?? []).map((r) => `${r.role_id}|${r.permission_code}`));
  const staff = (roles ?? []).filter((r) => r.is_staff);
  return (
    <>
      <PageHeader title="Roles & permissions" subtitle="The owner always has every permission. Drivers, customers and carriers only ever see their own records, whatever is ticked here." />
      <div className="card overflow-x-auto">
        <table className="tbl text-xs">
          <thead><tr><th className="sticky left-0 bg-slate-50 dark:bg-navy-950">Permission</th>{staff.map((r) => <th key={r.id} className="text-center whitespace-nowrap">{r.name}</th>)}</tr></thead>
          <tbody>{(perms ?? []).map((p) => (
            <tr key={p.code}>
              <td className="sticky left-0 bg-white dark:bg-navy-900"><div className="font-medium">{p.description}</div><div className="muted">{p.module} · {p.code}</div></td>
              {staff.map((r) => <td key={r.id} className="text-center"><PermToggle role={r.id} perm={p.code} on={has.has(`${r.id}|${p.code}`)} /></td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
