import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { Empty, Notice, PageHeader } from "@/components/ui";
import { fmtDateTime, titleCase } from "@/lib/format";
import { aiConfigured } from "@/lib/intake-extract";
import { NewIntakeForm } from "./new-form";

export const metadata = { title: "Load requests" };

const TONE: Record<string, string> = {
  new: "bg-slate-100 text-slate-700", needs_review: "bg-amber-100 text-amber-800", approved: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800", failed: "bg-red-100 text-red-800", duplicate: "bg-slate-200 text-slate-700",
};
const FILTERS: [string, string][] = [["open", "To review"], ["approved", "Booked"], ["closed", "Rejected / duplicate"], ["all", "All"]];

export default async function IntakePage({ searchParams }: PageProps<"/intake">) {
  const s = await requirePerm("dispatch.view");
  const sp = await searchParams;
  const f = typeof sp.f === "string" && FILTERS.some(([k]) => k === sp.f) ? sp.f : "open";
  let q = s.sb.from("intake_items").select("id,source,subject,from_address,status,overall_confidence,warnings,created_at,extracted,created_order_id,orders:created_order_id(order_number)")
    .order("created_at", { ascending: false }).limit(200);
  if (f === "open") q = q.in("status", ["new", "needs_review", "failed"]);
  if (f === "approved") q = q.eq("status", "approved");
  if (f === "closed") q = q.in("status", ["rejected", "duplicate"]);
  const { data: items } = await q;
  const ai = aiConfigured();

  return (
    <>
      <PageHeader title="Load requests" subtitle="Carrier confirmations and load emails waiting to become orders. Nothing is booked until someone reviews it." />
      {!ai && (
        <Notice tone="warn">
          AI reading is not connected yet, so requests are queued for manual entry. To turn it on, add an <code>ANTHROPIC_API_KEY</code> secret in the hosting settings.
        </Notice>
      )}
      {s.can("dispatch.edit") && <NewIntakeForm aiOn={ai} />}
      <div className="mb-3 flex flex-wrap gap-1">
        {FILTERS.map(([k, l]) => <Link key={k} href={`/intake?f=${k}`} className={`btn btn-sm ${f === k ? "btn-primary" : "btn-secondary"}`}>{l}</Link>)}
      </div>
      <div className="card overflow-x-auto">
        {items?.length ? (
          <table className="tbl">
            <thead><tr><th>Received</th><th>Subject / from</th><th>Container</th><th>Customer (read)</th><th>Status</th><th className="text-right">Confidence</th><th>Warnings</th></tr></thead>
            <tbody>
              {items.map((i) => {
                const ex = (i.extracted ?? {}) as Record<string, string | null>;
                const order = i.orders as unknown as { order_number: string } | null;
                return (
                  <tr key={i.id}>
                    <td className="whitespace-nowrap">{fmtDateTime(i.created_at)}</td>
                    <td><Link className="link" href={`/intake/${i.id}`}>{i.subject || (i.source === "upload" ? "Uploaded PDF" : "Pasted message")}</Link>{i.from_address && <div className="muted text-xs">{i.from_address}</div>}</td>
                    <td className="font-mono">{ex.container_number ?? "—"}</td>
                    <td>{ex.customer_name ?? "—"}</td>
                    <td><span className={`pill ${TONE[i.status]}`}>{i.status === "approved" && order ? `Booked ${order.order_number}` : titleCase(i.status)}</span></td>
                    <td className="text-right tabular-nums">{i.overall_confidence === null ? "—" : `${Math.round(Number(i.overall_confidence) * 100)}%`}</td>
                    <td className="text-xs">{i.warnings?.length ? `${i.warnings.length} to check` : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty>Nothing here.</Empty>}
      </div>
    </>
  );
}
