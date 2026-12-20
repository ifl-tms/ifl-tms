import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { loadRefOptions } from "@/lib/options";
import { updateOrder } from "@/app/actions/orders";
import { ORDER_SELECT, type OrderRow } from "@/lib/orders";
import { PageHeader, Notice } from "@/components/ui";
import { OrderForm } from "../../order-form";

export const metadata = { title: "Edit order" };

export default async function EditOrderPage({ params, searchParams }: PageProps<"/orders/[id]/edit">) {
  const s = await requirePerm("dispatch.edit");
  const { id } = await params;
  const sp = await searchParams;
  const [{ data }, options] = await Promise.all([s.sb.from("orders").select(ORDER_SELECT).eq("id", id).maybeSingle(), loadRefOptions(s.sb)]);
  if (!data) notFound();
  const order = data as OrderRow;
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={`Edit ${order.order_number}`} subtitle={order.customer?.legal_name} />
      {sp.duplicated && <Notice tone="ok">Order duplicated. Add the container, references and appointments, then save.</Notice>}
      {["sent", "partially_paid", "paid"].includes(order.invoice_status) && <Notice tone="warn">This load is invoiced. Rates and charges are locked; use a credit note for billing changes.</Notice>}
      <OrderForm action={updateOrder} order={order} options={options} canRates={s.can("dispatch.rates")} />
    </div>
  );
}
