import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import { DICT, STEP_NUMBER, asLang, type DriverStep } from "@/lib/driver-i18n";
import { TZ, fmtDateTime, todayToronto } from "@/lib/format";
import { zonedToUtc } from "@/lib/edi";

export const metadata = { title: "Loads" };
const ACTIVE = ["assigned", "in_transit", "at_terminal", "at_customer", "delivered", "empty_return_pending", "to_dispatch", "available", "upcoming"];

type Load = {
  id: string; order_number: string; container_number: string | null; container_size: string | null; status: string; driver_step: string | null;
  pickup_appointment: string | null; delivery_appointment: string | null; completed_at: string | null;
  pickup: { name: string } | null; delivery: { name: string } | null;
};

function LoadCard({ o, lang, highlight }: { o: Load; lang: "en" | "pa"; highlight?: boolean }) {
  const t = DICT[lang];
  const step = (o.driver_step ?? null) as DriverStep | null;
  return (
    <Link href={`/driver/loads/${o.id}`} className={`card block p-3 ${highlight ? "border-2 border-navy-600" : ""}`}>
      <div className="flex items-center gap-2">
        <span className="font-semibold">{o.order_number}</span>
        {o.container_number && <span className="font-mono text-sm">{o.container_number}{o.container_size ? ` · ${o.container_size}'` : ""}</span>}
        <span className="muted ml-auto text-xs">{step ? `${t.step} ${STEP_NUMBER[step]}/14` : t.steps.accepted}</span>
      </div>
      <div className="mt-1 text-sm">{t.pickup}: {o.pickup?.name ?? "—"}{o.pickup_appointment ? ` · ${fmtDateTime(o.pickup_appointment)}` : ""}</div>
      <div className="text-sm">{t.delivery}: {o.delivery?.name ?? "—"}{o.delivery_appointment ? ` · ${fmtDateTime(o.delivery_appointment)}` : ""}</div>
      {step && <div className="mt-1 text-xs font-medium text-navy-700 dark:text-navy-300">{t.steps[step]}</div>}
    </Link>
  );
}

export default async function DriverHome() {
  const s = await getSession();
  const lang = asLang(s.profile.preferred_language);
  const t = DICT[lang];
  const sel = "id,order_number,container_number,container_size,status,driver_step,pickup_appointment,delivery_appointment,completed_at,pickup:locations!orders_pickup_location_id_fkey(name),delivery:locations!orders_delivery_location_id_fkey(name)";
  const [{ data: open }, { data: done }, { data: alerts }] = await Promise.all([
    s.sb.from("orders").select(sel).eq("driver_id", s.profile.driver_id!).in("status", ACTIVE).order("pickup_appointment", { ascending: true, nullsFirst: false }).limit(30),
    s.sb.from("orders").select(sel).eq("driver_id", s.profile.driver_id!).eq("status", "completed").gte("completed_at", zonedToUtc(todayToronto().replace(/-/g, ""), "0000", TZ)!).order("completed_at", { ascending: false }),
    s.sb.from("notifications").select("id,title,body,link,severity,created_at").eq("recipient_id", s.userId).is("resolved_at", null).order("created_at", { ascending: false }).limit(5),
  ]);
  const loads = (open ?? []) as unknown as Load[];
  const current = loads.find((o) => o.driver_step && o.driver_step !== "completed") ?? null;
  const upcoming = loads.filter((o) => o !== current);
  return (
    <div className="space-y-4">
      <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t.safety}</p>
      {!!alerts?.length && (
        <section className="space-y-1">
          <h2 className="text-sm font-semibold">{t.notifications}</h2>
          {alerts.map((a) => (
            <Link key={a.id} href={a.link?.startsWith("/driver") ? a.link : "/driver"} className={`block rounded px-3 py-2 text-sm ${a.severity === "warning" ? "bg-amber-100 text-amber-900" : "bg-white dark:bg-navy-900"}`}>
              <div className="font-medium">{a.title}</div>{a.body && <div className="text-xs">{a.body}</div>}
            </Link>
          ))}
        </section>
      )}
      {current && <section className="space-y-1"><h2 className="text-sm font-semibold">{t.currentLoad}</h2><LoadCard o={current} lang={lang} highlight /></section>}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">{t.upcoming}</h2>
        {upcoming.length ? upcoming.map((o) => <LoadCard key={o.id} o={o} lang={lang} />) : !current && <p className="muted text-sm">{t.noLoads}</p>}
      </section>
      {!!done?.length && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">{t.completedToday}</h2>
          {(done as unknown as Load[]).map((o) => <LoadCard key={o.id} o={o} lang={lang} />)}
        </section>
      )}
    </div>
  );
}
