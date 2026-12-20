import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Empty } from "@/components/ui";
import { fmtDateTime, money } from "@/lib/format";
import { ChargeActions } from "../orders/[id]/order-client";

export const metadata = { title: "Charge approvals" };

export default async function ChargesPage() {
  const s = await requirePerm("charges.approve");
  const { data } = await s.sb.from("load_charges")
    .select("id,quantity,rate,amount,status,description,evidence_note,auto_calculated,created_at,type:charge_types(name),order:orders(id,order_number,container_number,currency,customer:customers!orders_customer_id_fkey(legal_name)),requester:profiles!load_charges_requested_by_fkey(full_name),evidence:documents(id,file_name)")
    .eq("status", "pending").order("created_at");
  type Row = { id: string; quantity: number; rate: number; amount: number; status: string; description: string | null; evidence_note: string | null; auto_calculated: boolean; created_at: string; type: { name: string } | null; order: { id: string; order_number: string; container_number: string | null; currency: string; customer: { legal_name: string } | null } | null; requester: { full_name: string } | null; evidence: { id: string; file_name: string } | null };
  const rows = (data ?? []) as unknown as Row[];
  const total = rows.reduce((a, r) => a + Number(r.amount), 0);
  return (
    <>
      <PageHeader title="Charge approvals" subtitle={`${rows.length} pending · ${money(total)}. Approved charges are added to the load revenue and invoice.`} />
      <div className="card overflow-x-auto">
        {rows.length ? (
          <table className="tbl">
            <thead><tr><th>Order</th><th>Customer</th><th>Charge</th><th>Evidence</th><th className="text-right">Qty × rate</th><th className="text-right">Amount</th><th>Requested</th><th></th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><Link className="link" href={`/orders/${r.order?.id}`}>{r.order?.order_number}</Link><div className="muted font-mono text-xs">{r.order?.container_number}</div></td>
                <td>{r.order?.customer?.legal_name}</td>
                <td>{r.type?.name}{r.auto_calculated && <span className="pill ml-1 bg-sky-100 text-sky-800">auto</span>}{r.description && <div className="muted text-xs">{r.description}</div>}</td>
                <td className="text-xs">{r.evidence_note}{r.evidence && <div><a className="link" href={`/documents/${r.evidence.id}`} target="_blank" rel="noreferrer">{r.evidence.file_name}</a></div>}</td>
                <td className="text-right tabular-nums">{r.quantity} × {money(r.rate)}</td>
                <td className="text-right font-medium tabular-nums">{money(r.amount, r.order?.currency)}</td>
                <td className="text-xs">{r.requester?.full_name ?? "System"}<div className="muted">{fmtDateTime(r.created_at)}</div></td>
                <td><ChargeActions id={r.id} status={r.status} canApprove canDelete={false} /></td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty>No charges waiting for approval.</Empty>}
      </div>
    </>
  );
}
