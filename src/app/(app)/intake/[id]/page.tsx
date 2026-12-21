import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { KV, Notice, PageHeader } from "@/components/ui";
import { fmtDateTime, titleCase } from "@/lib/format";
import { INTAKE_FIELDS } from "@/lib/intake-check";
import { aiConfigured } from "@/lib/intake-extract";
import { ReviewActions } from "./review-actions";

export const metadata = { title: "Review load request" };

function ConfPill({ c }: { c: number | undefined }) {
  if (c === undefined) return null;
  const cls = c >= 0.85 ? "bg-green-100 text-green-800" : c >= 0.6 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800";
  return <span className={`pill ml-1 ${cls}`}>{Math.round(c * 100)}%</span>;
}

export default async function IntakeItemPage({ params }: PageProps<"/intake/[id]">) {
  const s = await requirePerm("dispatch.view");
  const { id } = await params;
  const { data: it } = await s.sb.from("intake_items")
    .select("*, customers:matched_customer_id(id,legal_name), dup:duplicate_of_order_id(id,order_number), created:created_order_id(id,order_number), documents:document_id(id,file_name)")
    .eq("id", id).single();
  if (!it) notFound();
  const ex = (it.extracted ?? {}) as Record<string, string | null>;
  const conf = (it.field_confidence ?? {}) as Record<string, number>;
  const cust = it.customers as { id: string; legal_name: string } | null;
  const dup = it.dup as { id: string; order_number: string } | null;
  const created = it.created as { id: string; order_number: string } | null;
  const doc = it.documents as { id: string; file_name: string } | null;
  const open = ["new", "needs_review", "failed"].includes(it.status);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={it.subject || "Load request"} subtitle={<>Received {fmtDateTime(it.created_at)}{it.from_address ? ` from ${it.from_address}` : ""} · {titleCase(it.status)}</>}
        actions={<Link href="/intake" className="btn btn-secondary">Back to queue</Link>} />
      {created && <Notice tone="ok">Booked as <Link className="link" href={`/orders/${created.id}`}>{created.order_number}</Link>.</Notice>}
      {it.status === "rejected" || it.status === "duplicate" ? <Notice tone="info">{titleCase(it.status)}: {it.reject_reason}</Notice> : null}
      {it.error && <Notice tone="error">{it.error}</Notice>}
      {dup && open && <Notice tone="warn">This may already be booked as <Link className="link" href={`/orders/${dup.id}`}>{dup.order_number}</Link>. Check before creating a new order.</Notice>}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-3 font-semibold">What the AI read {it.overall_confidence !== null && <ConfPill c={Number(it.overall_confidence)} />}</h2>
          {it.extracted ? (
            <>
              {it.warnings?.length > 0 && (
                <ul className="mb-3 list-disc space-y-0.5 rounded-md border border-amber-200 bg-amber-50 py-2 pr-2 pl-6 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                  {it.warnings.map((w: string, i: number) => <li key={i}>{w}</li>)}
                </ul>
              )}
              <KV items={[
                ["Matched customer", cust ? <Link className="link" href={`/customers/${cust.id}`}>{cust.legal_name}</Link> : <span className="text-amber-700">No match. Choose one when booking.</span>],
                ...INTAKE_FIELDS.map((f) => [f.label, ex[f.key] ? <>{ex[f.key]}<ConfPill c={conf[f.key]} /></> : null] as [string, React.ReactNode]),
              ]} />
              <p className="muted mt-3 text-xs">Read by {it.model}. Percentages show how sure the AI was, after checking each value against the message. Values it couldn&apos;t find are left blank, never guessed.</p>
            </>
          ) : <p className="muted text-sm">{aiConfigured() ? "Not read yet." : "AI reading is not connected. Create the order by hand from the message."}</p>}
        </section>

        <section className="card p-4">
          <h2 className="mb-3 font-semibold">Original message</h2>
          {doc && <p className="mb-2 text-sm">Attachment: <a className="link" href={`/documents/${doc.id}`} target="_blank" rel="noopener noreferrer">{doc.file_name}</a></p>}
          {it.body_text ? <pre className="max-h-[32rem] overflow-auto rounded-md bg-slate-50 p-3 text-xs whitespace-pre-wrap dark:bg-navy-950">{it.body_text}</pre> : <p className="muted text-sm">No text, PDF only.</p>}
        </section>
      </div>

      {open && s.can("dispatch.edit") && <ReviewActions id={it.id} aiOn={aiConfigured()} />}
    </div>
  );
}
