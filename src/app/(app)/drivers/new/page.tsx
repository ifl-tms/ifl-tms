import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SimpleForm } from "@/components/simple-form";
import { saveDriver } from "@/app/actions/resources";
import { DRIVER_FIELDS } from "@/lib/field-specs";

export const metadata = { title: "New driver" };

export default async function NewDriver() {
  await requirePerm("drivers.edit");
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New driver" subtitle="Expired licences block dispatch automatically. Employment type is recorded separately from pay method." />
      <SimpleForm action={saveDriver} fields={DRIVER_FIELDS} values={{ status: "active", employment_type: "employee", pay_method: "per_move", licence_class: "AZ", licence_province: "ON" }} submitLabel="Create driver" cancelHref="/drivers" />
    </div>
  );
}
