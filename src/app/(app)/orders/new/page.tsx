import { requirePerm } from "@/lib/supabase/server";
import { loadRefOptions } from "@/lib/options";
import { createOrder } from "@/app/actions/orders";
import { PageHeader } from "@/components/ui";
import { OrderForm } from "../order-form";

export const metadata = { title: "New order" };

export default async function NewOrderPage({ searchParams }: PageProps<"/orders/new">) {
  const s = await requirePerm("dispatch.edit");
  const sp = await searchParams;
  const options = await loadRefOptions(s.sb);
  const customerId = typeof sp.customer === "string" ? sp.customer : undefined;
  let fsc: number | null = null;
  if (customerId) {
    const { data } = await s.sb.from("customers").select("fuel_surcharge_pct").eq("id", customerId).single();
    fsc = data?.fuel_surcharge_pct ?? null;
  }
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="New order" subtitle="Book a container or trailer load. Duplicate containers, references and equipment conflicts are blocked automatically." />
      <OrderForm action={createOrder} options={options} canRates={s.can("dispatch.rates")} defaults={{ customer_id: customerId, fuel_surcharge_pct: fsc, status: "to_dispatch", dispatcher_id: s.userId }} />
    </div>
  );
}
