import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SimpleForm } from "@/components/simple-form";
import { saveLocation } from "@/app/actions/resources";
import { locationFields } from "@/lib/field-specs";

export const metadata = { title: "Edit location" };

export default async function EditLocation({ params }: PageProps<"/locations/[id]">) {
  const s = await requirePerm("locations.edit");
  const { id } = await params;
  const [{ data: l }, { data: customers }] = await Promise.all([
    s.sb.from("locations").select("*").eq("id", id).maybeSingle(),
    s.sb.from("customers").select("id,legal_name").eq("active", true).order("legal_name"),
  ]);
  if (!l) notFound();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={`Edit ${l.name}`} />
      <SimpleForm action={saveLocation} fields={[...locationFields(customers ?? []), { name: "active", label: "Active", type: "checkbox" }]} values={l} submitLabel="Save location" cancelHref="/locations" />
    </div>
  );
}
