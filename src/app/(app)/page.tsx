import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import { PageHeader, Stat, Empty, Notice } from "@/components/ui";
import { fmtDateTime, money, todayToronto } from "@/lib/format";

export const metadata = { title: "Dashboard" };

type Stats = Record<string, number>;

export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const s = await getSession();
  const sp = await searchParams;
  const fin = s.can("dashboard.financials");
  const [{ data: stats }, { data: byCustomer }, { data: byDay }, { data: alerts }] = await Promise.all([
    s.sb.rpc("dashboard_stats"),
    fin ? s.sb.rpc("revenue_by_customer", { p_days: 30 }) : Promise.resolve({ data: [] }),
    fin ? s.sb.rpc("revenue_by_day", { p_days: 14 }) : Promise.resolve({ data: [] }),
    s.sb.from("notifications").select("id,severity,title,body,link,created_at").is("resolved_at", null).in("severity", ["warning", "critical"]).order("created_at", { ascending: false }).limit(8),
  ]);
  const st = (stats ?? {}) as Stats;
  const days = (byDay ?? []) as { day: string; loads: number; revenue: number }[];
  const maxRev = Math.max(1, ...days.map((d) => Number(d.revenue)));

  return (
    <>
      <PageHeader title={`Good ${greeting()}, ${s.profile.full_name.split(" ")[0] || "there"}`} subtitle={`Operations for ${todayToronto()} (Toronto time)`} />
      {typeof sp.denied === "string" && <Notice tone="warn">You don&apos;t have access to that page ({sp.denied}). Ask the owner if you need it.</Notice>}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Booked today" value={st.booked_today ?? 0} href="/dispatch?tab=all-open" />
        <Stat label="Dispatched today" value={st.dispatched_today ?? 0} href="/dispatch?tab=assigned" />
        <Stat label="Completed today" value={st.completed_today ?? 0} href="/dispatch?tab=completed" tone="good" />
        <Stat label="Orders to dispatch" value={st.to_dispatch ?? 0} href="/dispatch?tab=to-dispatch" tone={(st.to_dispatch ?? 0) > 0 ? "warn" : "default"} />
        <Stat label="Loads in progress" value={st.in_progress ?? 0} href="/dispatch?tab=in-transit" />
        <Stat label="Waiting (terminal/customer)" value={st.waiting ?? 0} href="/dispatch?tab=at-customer" tone={(st.waiting ?? 0) > 0 ? "warn" : "default"} />
        <Stat label="Upcoming imports – CN" value={st.upcoming_cn ?? 0} href="/dispatch?tab=upcoming-cn" />
        <Stat label="Upcoming imports – CPKC" value={st.upcoming_cpkc ?? 0} href="/dispatch?tab=upcoming-cpkc" />
        <Stat label="Available containers" value={st.available ?? 0} href="/dispatch?tab=available" tone={(st.available ?? 0) > 0 ? "good" : "default"} />
        <Stat label="Last free day ≤ 2 days" value={st.lfd_within_2_days ?? 0} href="/dispatch?tab=all-open&sort=last_free_day" tone={(st.lfd_within_2_days ?? 0) > 0 ? "bad" : "default"} />
        <Stat label="Empty returns pending" value={st.empty_return_pending ?? 0} href="/dispatch?tab=empty-return" />
        <Stat label="Ready to invoice" value={st.ready_to_invoice ?? 0} href="/dispatch?tab=accounting" tone={(st.ready_to_invoice ?? 0) > 0 ? "warn" : "default"} />
        <Stat label="Trucks active / total" value={`${st.trucks_active ?? 0} / ${st.trucks_total ?? 0}`} href="/fleet?type=truck" />
        <Stat label="Trucks in repair / OOS" value={st.trucks_in_repair ?? 0} href="/fleet?status=in_repair" tone={(st.trucks_in_repair ?? 0) > 0 ? "warn" : "default"} />
        <Stat label="Drivers on a load / active" value={`${st.drivers_on_load ?? 0} / ${st.drivers_active ?? 0}`} href="/drivers" />
        {s.can("charges.approve") && <Stat label="Charges awaiting approval" value={st.pending_charges ?? 0} href="/charges" tone={(st.pending_charges ?? 0) > 0 ? "warn" : "default"} />}
      </section>

      {fin && (
        <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Revenue today" value={money(st.revenue_today)} hint="Completed loads" />
          <Stat label="Revenue this week" value={money(st.revenue_week)} />
          <Stat label="Revenue this month" value={money(st.revenue_month)} />
          <Stat label="Completed, not yet invoiced" value={money(st.unbilled_revenue)} tone={(st.unbilled_revenue ?? 0) > 0 ? "warn" : "default"} href="/dispatch?tab=accounting" />
        </section>
      )}

      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="card lg:col-span-2">
          <div className="card-h"><h2 className="card-t">Management alerts</h2><Link href="/notifications" className="link text-sm">All notifications</Link></div>
          {alerts?.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-navy-800">
              {alerts.map((a) => (
                <li key={a.id} className="flex items-start gap-3 px-4 py-3 text-sm">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.severity === "critical" ? "bg-red-500" : "bg-amber-500"}`} />
                  <div className="min-w-0 flex-1">
                    {a.link ? <Link className="link" href={a.link}>{a.title}</Link> : <span className="font-medium">{a.title}</span>}
                    {a.body && <p className="muted">{a.body}</p>}
                  </div>
                  <span className="muted text-xs whitespace-nowrap">{fmtDateTime(a.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>No open alerts.</Empty>}
        </div>

        {fin && (
          <div className="card">
            <div className="card-h"><h2 className="card-t">Top customers · 30 days</h2></div>
            {byCustomer?.length ? (
              <table className="tbl">
                <thead><tr><th>Customer</th><th className="text-right">Loads</th><th className="text-right">Revenue</th></tr></thead>
                <tbody>
                  {(byCustomer as { customer_id: string; legal_name: string; loads: number; revenue: number }[]).map((r) => (
                    <tr key={r.customer_id}>
                      <td><Link className="link" href={`/customers/${r.customer_id}`}>{r.legal_name}</Link></td>
                      <td className="text-right tabular-nums">{r.loads}</td>
                      <td className="text-right tabular-nums">{money(r.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty>No completed loads in the last 30 days.</Empty>}
          </div>
        )}
      </section>

      {fin && days.length > 0 && (
        <section className="card mt-4">
          <div className="card-h"><h2 className="card-t">Completed revenue · last 14 days</h2></div>
          <div className="flex h-48 items-end gap-1.5 px-4 pt-4 pb-2" role="img" aria-label="Completed revenue per day for the last 14 days">
            {days.map((d) => (
              <div key={d.day} className="group flex h-full flex-1 flex-col items-center justify-end" title={`${d.day}: ${money(d.revenue)} · ${d.loads} loads`}>
                <div className="w-full rounded-t bg-navy-600 group-hover:bg-navy-400 dark:bg-navy-400" style={{ height: `${(Number(d.revenue) / maxRev) * 100}%`, minHeight: Number(d.revenue) > 0 ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="flex gap-1.5 px-4 pb-3">
            {days.map((d) => <div key={d.day} className="muted flex-1 text-center text-[10px] tabular-nums">{d.day.slice(5)}</div>)}
          </div>
        </section>
      )}
    </>
  );
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}
