import { requirePerm } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { CustomerForm } from "../customer-form";

export const metadata = { title: "New customer" };

export default async function NewCustomer() {
  const s = await requirePerm("customers.edit");
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New customer" subtitle="Dispatch and accounting emails are required so status updates and invoices always reach the right people." />
      <CustomerForm canCredit={s.can("customers.credit")} />
    </div>
  );
}
