import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { Empty, PageHeader, Stat } from "@/components/ui";
import { fmtDate, fmtDateTime, money, titleCase } from "@/lib/format";
import { ReadyToInvoice } from "./ready-form";
import { INVOICE_TONE } from "@/lib/invoices";

export const metadata = { title: "Accounting" };
const TABS: [string, string][] = [["ready", "Ready to invoice"], ["invoices", "Invoices"], ["aging", "Receivables aging"], ["payments", "Payments"]];

export default async function AccountingPage({ searchParams }: PageProps<"/accounting">) {
  const s = await requirePerm("accounting.view");
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" && TABS.some(([k]) => k === sp.tab) ? sp.tab : "ready";
  const [{ count: readyCount }, { count: draftCount }, { data: aging }] = await Promise.all([
    s.sb.from("orders").select("id", { count: "exact", head: true }).eq("invoice_status", "ready"),
    s.sb.from("invoices").select("id", { count: "exact", head: true }).eq("status", "draft"),
    s.sb.rpc("ar_aging"),
  ]);
  type Age = { currency: string; total: number; d1_30: number | null; d31_60: number | null; d61_90: number | null; d90_plus: number | null };
  const rows = (aging ?? []) as Age[];
  const sum = (cur: string, f: (r: Age) => number | null) => rows.filter((r) => r.currency === cur).reduce((a, r) => a + Number(f(r) ?? 0), 0);
  const owing = sum("CAD", (r) => r.total), past = sum("CAD", (r) => Number(r.d1_30 ?? 0) + Number(r.d31_60 ?? 0) + Number(r.d61_90 ?? 0) + Number(r.d90_plus ?? 0));
  const owingUsd = sum("USD", (r) => r.total);

  return (
    <>
      <PageHeader title="Accounting" subtitle="Invoices, payments and receivables. GST/HST is only added when you choose it on an invoice." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ready to invoice" value={readyCount ?? 0} href="/accounting?tab=ready" tone={(readyCount ?? 0) > 0 ? "warn" : "default"} />
        <Stat label="Draft invoices" value={draftCount ?? 0} href="/accounting?tab=invoices" />
        <Stat label="Owing (CAD)" value={money(owing)} hint={owingUsd ? `+ ${money(owingUsd, "USD")}` : undefined} href="/accounting?tab=aging" />
        <Stat label="Past due (CAD)" value={money(past)} tone={past > 0 ? "bad" : "good"} href="/accounting?tab=aging" />
      </div>
      <div className="mb-3 flex flex-wrap gap-1">
        {TABS.map(([k, l]) => <Link key={k} href={`/accounting?tab=${k}`} className={`btn btn-sm ${tab === k ? "btn-primary" : "btn-secondary"}`}>{l}</Link>)}
      </div>
      {tab === "ready" && <Ready s={s} />}
      {tab === "invoices" && <Invoices s={s} status={typeof sp.status === "string" ? sp.status : ""} />}
      {tab === "aging" && <Aging rows={aging ?? []} />}
      {tab === "payments" && <Payments s={s} />}
    </>
  );
}

type S = Awaited<ReturnType<typeof requirePerm>>;

function hoursSince(iso: string | null): number {
  return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000) : 0;
}

async function Ready({ s }: { s: S }) {
  const { data } = await s.sb.from("orders")
    .select("id,order_number,customer_id,container_number,customer_reference,completed_at,currency,total_revenue,pending_charges,base_rate,documents_status,customers:customer_id(legal_name,payment_terms_days,tax_exempt)")
    .eq("invoice_status", "ready").order("completed_at", { ascending: true }).limit(500);
  const loads = (data ?? []).map((o) => {
    const c = o.customers as unknown as { legal_name: string; payment_terms_days: number; tax_exempt: boolean } | null;
    return { id: o.id, order_number: o.order_number, customer_id: o.customer_id, customer: c?.legal_name ?? "", terms: c?.payment_terms_days ?? 30,
      tax_exempt: !!c?.tax_exempt, container: o.container_number, ref: o.customer_reference, completed_at: o.completed_at ? fmtDateTime(o.completed_at) : "",
      hours: hoursSince(o.completed_at),
      currency: o.currency, total: Number(o.total_revenue), pending: Number(o.pending_charges), noRate: o.base_rate === null, docs: o.documents_status };
  });
  if (!loads.length) return <div className="card"><Empty>Nothing waiting. Completed loads appear here automatically.</Empty></div>;
  return <ReadyToInvoice loads={loads} canEdit={s.can("accounting.edit")} />;
}

async function Invoices({ s, status }: { s: S; status: string }) {
  let q = s.sb.from("invoices").select("id,invoice_number,status,issue_date,due_date,total,balance,currency,sent_at,customers:customer_id(legal_name)").order("created_at", { ascending: false }).limit(500);
  if (["draft", "sent", "partially_paid", "paid", "void"].includes(status)) q = q.eq("status", status);
  const { data } = await q;
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-1 text-sm">
        {["", "draft", "sent", "partially_paid", "paid", "void"].map((st) => <Link key={st} href={`/accounting?tab=invoices${st ? `&status=${st}` : ""}`} className={`pill ${status === st ? "bg-navy-700 text-white" : "bg-slate-100 text-slate-700"}`}>{st ? titleCase(st) : "All"}</Link>)}
      </div>
      <div className="card overflow-x-auto">
        {data?.length ? (
          <table className="tbl">
            <thead><tr><th>Invoice</th><th>Customer</th><th>Status</th><th>Date</th><th>Due</th><th className="text-right">Total</th><th className="text-right">Balance</th><th>Sent</th></tr></thead>
            <tbody>
              {data.map((i) => {
                const overdue = ["sent", "partially_paid"].includes(i.status) && i.due_date < new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
                return (
                  <tr key={i.id}>
                    <td><Link className="link font-medium" href={`/accounting/invoices/${i.id}`}>{i.invoice_number}</Link></td>
                    <td>{(i.customers as unknown as { legal_name: string } | null)?.legal_name}</td>
                    <td><span className={`pill ${INVOICE_TONE[i.status]}`}>{titleCase(i.status)}</span></td>
                    <td>{fmtDate(i.issue_date)}</td>
                    <td className={overdue ? "font-semibold text-red-700" : ""}>{fmtDate(i.due_date)}{overdue ? " · past due" : ""}</td>
                    <td className="text-right tabular-nums">{money(i.total, i.currency)}</td>
                    <td className="text-right tabular-nums">{money(i.balance, i.currency)}</td>
                    <td className="whitespace-nowrap">{i.sent_at ? fmtDateTime(i.sent_at) : <span className="muted">Not sent</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty>No invoices.</Empty>}
      </div>
    </>
  );
}

function Aging({ rows }: { rows: { customer_id: string; legal_name: string; currency: string; current_amt: number | null; d1_30: number | null; d31_60: number | null; d61_90: number | null; d90_plus: number | null; total: number; oldest_due: string }[] }) {
  if (!rows.length) return <div className="card"><Empty>No money owing.</Empty></div>;
  const cell = (v: number | null, cur: string, bad = false) => <td className={`text-right tabular-nums ${bad && Number(v) > 0 ? "font-semibold text-red-700" : ""}`}>{v ? money(v, cur) : "—"}</td>;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>Customer</th><th className="text-right">Current</th><th className="text-right">1–30 days</th><th className="text-right">31–60</th><th className="text-right">61–90</th><th className="text-right">Over 90</th><th className="text-right">Total</th><th>Oldest due</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.customer_id + r.currency}>
              <td><Link className="link" href={`/customers/${r.customer_id}`}>{r.legal_name}</Link></td>
              {cell(r.current_amt, r.currency)}{cell(r.d1_30, r.currency, true)}{cell(r.d31_60, r.currency, true)}{cell(r.d61_90, r.currency, true)}{cell(r.d90_plus, r.currency, true)}
              <td className="text-right font-semibold tabular-nums">{money(r.total, r.currency)}</td><td>{fmtDate(r.oldest_due)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted px-3 py-2 text-xs">Days past the due date, as of today in Toronto. Sent and partly paid invoices only.</p>
    </div>
  );
}

async function Payments({ s }: { s: S }) {
  const { data } = await s.sb.from("payments").select("id,amount,received_on,method,reference,notes,created_at,invoices:invoice_id(id,invoice_number,currency),customers:customer_id(legal_name)")
    .order("created_at", { ascending: false }).limit(300);
  if (!data?.length) return <div className="card"><Empty>No payments recorded yet. Record them from an invoice.</Empty></div>;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>Received</th><th>Customer</th><th>Invoice</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th><th>Notes</th></tr></thead>
        <tbody>
          {data.map((p) => {
            const inv = p.invoices as unknown as { id: string; invoice_number: string; currency: string } | null;
            return (
              <tr key={p.id}>
                <td>{fmtDate(p.received_on)}</td><td>{(p.customers as unknown as { legal_name: string } | null)?.legal_name}</td>
                <td>{inv && <Link className="link" href={`/accounting/invoices/${inv.id}`}>{inv.invoice_number}</Link>}</td>
                <td>{titleCase(p.method)}</td><td>{p.reference}</td>
                <td className={`text-right tabular-nums ${Number(p.amount) < 0 ? "text-red-700" : ""}`}>{money(p.amount, inv?.currency)}</td><td className="text-xs">{p.notes}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
