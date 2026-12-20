import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { CompanyForm } from "./client";

export const metadata = { title: "Company & automation" };

export default async function CompanyPage() {
  const s = await requirePerm("settings.manage");
  const { data } = await s.sb.from("companies").select("*").eq("id", 1).single();
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Company & automation" />
      <CompanyForm c={data ?? {}} />
    </div>
  );
}
