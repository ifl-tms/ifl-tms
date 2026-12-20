import { getSession } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { AccountForm } from "./form";

export const metadata = { title: "My account" };

export default async function AccountPage() {
  const s = await getSession();
  const { data: role } = await s.sb.from("roles").select("name").eq("id", s.profile.role_id).single();
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="My account" subtitle={`${s.profile.email} · ${role?.name ?? s.profile.role_id}`} />
      <AccountForm name={s.profile.full_name} lang={s.profile.preferred_language} />
    </div>
  );
}
