import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SimpleForm } from "@/components/simple-form";
import { saveEquipment } from "@/app/actions/resources";
import { EQUIPMENT_FIELDS } from "@/lib/field-specs";

export const metadata = { title: "New equipment" };

export default async function NewEquipment({ searchParams }: PageProps<"/fleet/new">) {
  await requirePerm("fleet.edit");
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New equipment" />
      <SimpleForm action={saveEquipment} fields={EQUIPMENT_FIELDS} values={{ type: typeof sp.type === "string" ? sp.type : "truck", status: "active", ownership: "owned", plate_province: "ON" }} submitLabel="Create unit" cancelHref="/fleet" />
    </div>
  );
}
