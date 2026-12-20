import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { CustomerForm } from "../../customer-form";

export const metadata = { title: "Edit customer" };

export default async function EditCustomer({ params }: PageProps<"/customers/[id]/edit">) {
  const s = await requirePerm("customers.edit");
  const { id } = await params;
  const { data } = await s.sb.from("customers").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={`Edit ${data.legal_name}`} />
      <CustomerForm customer={data} canCredit={s.can("customers.credit")} />
    </div>
  );
}
