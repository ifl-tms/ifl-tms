import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { ChargeTypeRow } from "./client";

export const metadata = { title: "Charge types" };

export default async function ChargeTypesPage() {
  const s = await requirePerm("settings.manage");
  const { data } = await s.sb.from("charge_types").select("*").order("sort_order");
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Charge types" subtitle="Waiting charges are calculated automatically from each customer's free time and hourly rate; the others are added on the order." />
      <div className="card overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>Code</th><th>Name</th><th>Unit</th><th>Default rate</th><th>Taxable</th><th>Needs approval</th><th>Active</th><th>Order</th><th></th></tr></thead>
          <tbody>
            {(data ?? []).map((c) => <ChargeTypeRow key={c.code} c={c} />)}
            <ChargeTypeRow c={null} />
          </tbody>
        </table>
      </div>
    </div>
  );
}
