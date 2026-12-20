import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SimpleForm } from "@/components/simple-form";
import { saveLocation } from "@/app/actions/resources";
import { locationFields } from "@/lib/field-specs";

export const metadata = { title: "New location" };

export default async function NewLocation() {
  const s = await requirePerm("locations.edit");
  const { data: customers } = await s.sb.from("customers").select("id,legal_name").eq("active", true).order("legal_name");
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New location" />
      <SimpleForm action={saveLocation} fields={locationFields(customers ?? [])} values={{ kind: "customer", country: "CA", province: "ON" }} submitLabel="Create location" cancelHref="/locations" />
    </div>
  );
}
