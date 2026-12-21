import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { Empty, Notice, PageHeader } from "@/components/ui";
import { daysUntil, fmtDate, fmtDateTime } from "@/lib/format";
import { RAIL_EVENT_LABEL, RAIL_EVENT_TONE, type RailEvent } from "@/lib/rail";
import { STATUS_LABEL, type OrderRow } from "@/lib/orders";
import { ImportForm, LinkForm, ManualEventForm } from "./forms";

export const metadata = { title: "Rail tracking" };
const TABS: [string, string][] = [["loads", "Tracked loads"], ["unmatched", "Waiting for a load"], ["events", "Recent events"], ["imports", "Imports"]];

function Lfd({ d }: { d: string | null }) {
  if (!d) return <span className="muted">—</span>;
  const n = daysUntil(d)!;
  const cls = n < 0 ? "bg-red-600 text-white" : n === 0 ? "bg-red-100 text-red-800" : n === 1 ? "bg-amber-100 text-amber-800" : "";
  return <span className={`pill ${cls}`}>{fmtDate(d)}{n < 0 ? " · past" : n === 0 ? " · today" : n === 1 ? " · tomorrow" : ""}</span>;
}
const Ev = ({ t }: { t: RailEvent | null }) => (t ? <span className={`pill ${RAIL_EVENT_TONE[t]}`}>{RAIL_EVENT_LABEL[t]}</span> : <span className="muted">No events</span>);

export default async function RailPage({ searchParams }: PageProps<"/rail">) {
  const s = await requirePerm("dispatch.view");
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" && TABS.some(([k]) => k === sp.tab) ? sp.tab : "loads";
  const canEdit = s.can("dispatch.edit");

  return (
    <>
      <PageHeader title="Rail tracking" subtitle="CN and CPKC container status, last free days and holds on open loads." />
      <Notice tone="info">
        There is no live connection to CN or CPKC. Record events by hand, or download the CSV from the CN or CPKC customer portal and import it below.
        IFL-TMS never logs in to railway websites for you.
      </Notice>
      {canEdit && (
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <ManualEventForm />
          <ImportForm />
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-1">
        {TABS.map(([k, l]) => <Link key={k} href={`/rail?tab=${k}`} className={`btn btn-sm ${tab === k ? "btn-primary" : "btn-secondary"}`}>{l}</Link>)}
      </div>
      {tab === "loads" && <TrackedLoads s={s} />}
      {tab === "unmatched" && <Unmatched s={s} canEdit={canEdit} />}
      {tab === "events" && <RecentEvents s={s} />}
      {tab === "imports" && <Imports s={s} />}
    </>
  );
}

type S = Awaited<ReturnType<typeof requirePerm>>;

async function TrackedLoads({ s }: { s: S }) {
  const { data } = await s.sb.from("orders")
    .select("id,order_number,container_number,container_size,rail_company,rail_status,rail_location,rail_updated_at,rail_hold_reason,last_free_day,estimated_arrival,status,customers:customer_id(legal_name)")
    .not("container_number", "is", null).not("status", "in", "(completed,cancelled)").eq("load_type", "import")
    .order("last_free_day", { ascending: true, nullsFirst: false }).limit(500);
  if (!data?.length) return <div className="card"><Empty>No open import loads with a container number.</Empty></div>;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>Order</th><th>Container</th><th>Customer</th><th>Rail</th><th>Rail status</th><th>Where</th><th>Updated</th><th>ETA</th><th>Last free day</th><th>Load status</th></tr></thead>
        <tbody>
          {data.map((o) => (
            <tr key={o.id}>
              <td><Link className="link" href={`/orders/${o.id}`}>{o.order_number}</Link></td>
              <td className="font-mono">{o.container_number}{o.container_size && <span className="muted"> · {o.container_size}&apos;</span>}</td>
              <td>{(o.customers as unknown as { legal_name: string } | null)?.legal_name}</td>
              <td>{o.rail_company ?? "—"}</td>
              <td><Ev t={o.rail_status as RailEvent | null} />{o.rail_hold_reason && <div className="text-xs text-red-700">{o.rail_hold_reason}</div>}</td>
              <td>{o.rail_location ?? "—"}</td>
              <td className="whitespace-nowrap">{fmtDateTime(o.rail_updated_at)}</td>
              <td className="whitespace-nowrap">{fmtDateTime(o.estimated_arrival)}</td>
              <td><Lfd d={o.last_free_day} /></td>
              <td>{STATUS_LABEL[o.status as OrderRow["status"]]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Unmatched({ s, canEdit }: { s: S; canEdit: boolean }) {
  const { data } = await s.sb.from("rail_events").select("id,container_number,rail_company,event_type,event_at,location,source,last_free_day")
    .is("order_id", null).order("event_at", { ascending: false }).limit(300);
  if (!data?.length) return <div className="card"><Empty>Every event is attached to a load.</Empty></div>;
  return (
    <div className="card overflow-x-auto">
      <p className="muted px-3 pt-3 text-sm">These containers have rail events but no open load yet. They attach by themselves when a load with the same container is booked, or link one now.</p>
      <table className="tbl">
        <thead><tr><th>Container</th><th>Rail</th><th>Event</th><th>When</th><th>Where</th><th>LFD</th><th>Source</th>{canEdit && <th>Link to order</th>}</tr></thead>
        <tbody>
          {data.map((e) => (
            <tr key={e.id}>
              <td className="font-mono">{e.container_number}</td><td>{e.rail_company ?? "—"}</td><td><Ev t={e.event_type as RailEvent} /></td>
              <td className="whitespace-nowrap">{fmtDateTime(e.event_at)}</td><td>{e.location ?? "—"}</td><td>{e.last_free_day ?? "—"}</td><td>{e.source.toUpperCase()}</td>
              {canEdit && <td><LinkForm id={e.id} /></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function RecentEvents({ s }: { s: S }) {
  const { data } = await s.sb.from("rail_events").select("id,container_number,rail_company,event_type,event_at,location,hold_reason,source,created_at,orders:order_id(id,order_number)")
    .order("event_at", { ascending: false }).limit(300);
  if (!data?.length) return <div className="card"><Empty>No rail events recorded yet.</Empty></div>;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>When</th><th>Container</th><th>Order</th><th>Rail</th><th>Event</th><th>Where</th><th>Source</th><th>Recorded</th></tr></thead>
        <tbody>
          {data.map((e) => {
            const o = e.orders as unknown as { id: string; order_number: string } | null;
            return (
              <tr key={e.id}>
                <td className="whitespace-nowrap">{fmtDateTime(e.event_at)}</td><td className="font-mono">{e.container_number}</td>
                <td>{o ? <Link className="link" href={`/orders/${o.id}`}>{o.order_number}</Link> : <span className="muted">—</span>}</td>
                <td>{e.rail_company ?? "—"}</td><td><Ev t={e.event_type as RailEvent} />{e.hold_reason && <div className="text-xs text-red-700">{e.hold_reason}</div>}</td>
                <td>{e.location ?? "—"}</td><td>{e.source.toUpperCase()}</td><td className="whitespace-nowrap">{fmtDateTime(e.created_at)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

async function Imports({ s }: { s: S }) {
  const { data } = await s.sb.from("rail_import_batches").select("id,file_name,rail_company,rows_total,rows_matched,rows_unmatched,rows_duplicate,rows_error,created_at,profiles:created_by(full_name,email)")
    .order("created_at", { ascending: false }).limit(100);
  if (!data?.length) return <div className="card"><Empty>No files imported yet.</Empty></div>;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>When</th><th>File</th><th>Rail</th><th className="text-right">Rows</th><th className="text-right">Matched</th><th className="text-right">Waiting</th><th className="text-right">Already had</th><th className="text-right">Skipped</th><th>By</th></tr></thead>
        <tbody>
          {data.map((b) => {
            const p = b.profiles as unknown as { full_name: string | null; email: string } | null;
            return (
              <tr key={b.id}>
                <td className="whitespace-nowrap">{fmtDateTime(b.created_at)}</td><td>{b.file_name}</td><td>{b.rail_company ?? "—"}</td>
                <td className="text-right tabular-nums">{b.rows_total}</td><td className="text-right tabular-nums">{b.rows_matched}</td>
                <td className="text-right tabular-nums">{b.rows_unmatched}</td><td className="text-right tabular-nums">{b.rows_duplicate}</td>
                <td className="text-right tabular-nums">{b.rows_error}</td><td>{p?.full_name || p?.email}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
