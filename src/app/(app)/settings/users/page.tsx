import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { InviteForm, UserRow } from "./client";

export const metadata = { title: "Users" };

export default async function UsersPage() {
  const s = await requirePerm("users.manage");
  const [{ data: users }, { data: roles }, { data: drivers }, { data: customers }] = await Promise.all([
    s.sb.from("profiles").select("id,email,full_name,role_id,active,driver_id,customer_id,created_at").order("created_at"),
    s.sb.from("roles").select("id,name").order("sort_order"),
    s.sb.from("drivers").select("id,first_name,last_name").order("first_name"),
    s.sb.from("customers").select("id,legal_name").eq("active", true).order("legal_name"),
  ]);
  const canInvite = !!process.env.SUPABASE_SERVICE_ROLE_KEY;
  const roleOpts = (roles ?? []).filter((r) => r.id !== "owner" || s.profile.role_id === "owner");
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title="Users" subtitle="New sign-ups wait as “Pending” until you assign a role. Deactivate instead of deleting so history stays intact." />
      <section className="card p-4">
        <h2 className="card-t mb-3">Invite a user</h2>
        {canInvite ? <InviteForm roles={roleOpts} /> : <p className="muted text-sm">Inviting by email needs SUPABASE_SERVICE_ROLE_KEY on the server.</p>}
      </section>
      <section className="card overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>User</th><th>Role</th><th>Linked driver / customer</th><th>Active</th><th>Joined</th><th></th></tr></thead>
          <tbody>
            {(users ?? []).map((u) => (
              <UserRow key={u.id} user={u} joined={fmtDateTime(u.created_at)} roles={roleOpts.length ? roleOpts : roles ?? []} isSelf={u.id === s.userId}
                drivers={(drivers ?? []).map((d) => ({ id: d.id, label: `${d.first_name} ${d.last_name}` }))}
                customers={(customers ?? []).map((c) => ({ id: c.id, label: c.legal_name }))} lockOwner={u.role_id === "owner" && s.profile.role_id !== "owner"} />
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
