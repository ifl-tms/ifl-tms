import Link from "next/link";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { DICT, STEP_NUMBER, asLang, nextSteps, type DriverStep } from "@/lib/driver-i18n";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { StepPanel } from "./step-panel";
import { Scanner } from "../../scanner";
import { QuickMessage } from "../../messages/chat";

export const metadata = { title: "Load" };

type Loc = { name: string; address_line1: string | null; city: string | null; province: string | null; latitude: number | null; longitude: number | null; contact_phone: string | null; hours: string | null; notes: string | null } | null;

function Place({ label, loc, appt, lang }: { label: string; loc: Loc; appt: string | null; lang: "en" | "pa" }) {
  const t = DICT[lang];
  if (!loc) return null;
  const addr = [loc.address_line1, loc.city, loc.province].filter(Boolean).join(", ");
  const q = loc.latitude && loc.longitude ? `${loc.latitude},${loc.longitude}` : `${loc.name} ${addr}`;
  return (
    <div className="border-t border-slate-100 py-2 first:border-0 dark:border-navy-800">
      <div className="text-xs font-semibold uppercase text-slate-500">{label}</div>
      <div className="font-medium">{loc.name}</div>
      {addr && <div className="text-sm">{addr}</div>}
      {appt && <div className="text-sm">{t.appointment}: <b>{fmtDateTime(appt)}</b></div>}
      {loc.hours && <div className="muted text-xs">{loc.hours}</div>}
      {loc.notes && <div className="muted text-xs">{loc.notes}</div>}
      <div className="mt-1 flex gap-2">
        <a className="btn btn-secondary btn-sm" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer">{t.directions}</a>
        {loc.contact_phone && <a className="btn btn-secondary btn-sm" href={`tel:${loc.contact_phone.replace(/[^0-9+]/g, "")}`}>☎ {loc.contact_phone}</a>}
      </div>
    </div>
  );
}

export default async function DriverLoad({ params }: PageProps<"/driver/loads/[id]">) {
  const s = await getSession();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const lang = asLang(s.profile.preferred_language);
  const t = DICT[lang];
  const loc = "name,address_line1,city,province,latitude,longitude,contact_phone,hours,notes";
  const [{ data: o }, { data: docs }, { data: updates }] = await Promise.all([
    s.sb.from("orders").select(`id,order_number,load_type,status,driver_id,container_number,container_size,seal_number,pickup_number,booking_number,
      pickup_appointment,delivery_appointment,empty_return_appointment,last_free_day,special_instructions,driver_step,driver_eta,last_driver_update_at,waiting_reason,empty_return_location_id,
      truck:equipment!orders_truck_id_fkey(unit_number),chassis:equipment!orders_chassis_id_fkey(unit_number),
      pickup:locations!orders_pickup_location_id_fkey(${loc}),delivery:locations!orders_delivery_location_id_fkey(${loc}),empty_return:locations!orders_empty_return_location_id_fkey(${loc})`).eq("id", id).maybeSingle(),
    s.sb.from("documents").select("id,doc_type,file_name,created_at").eq("order_id", id).order("created_at"),
    s.sb.from("driver_status_updates").select("id,step,detail,note,eta,recorded_at").eq("order_id", id).order("recorded_at", { ascending: false }).limit(40),
  ]);
  if (!o || o.driver_id !== s.profile.driver_id) notFound();
  const needsReturn = Boolean(o.empty_return_location_id) || o.load_type === "import" || o.load_type === "export";
  const step = (o.driver_step ?? null) as DriverStep | null;
  const ref = (v: unknown) => (v as { unit_number: string } | null)?.unit_number ?? null;
  const docTypes = (docs ?? []).map((d) => d.doc_type);
  const closed = ["completed", "cancelled", "on_hold"].includes(o.status);

  return (
    <div className="space-y-3">
      <Link href="/driver" className="text-sm text-navy-700 dark:text-navy-300">← {t.back}</Link>
      <section className="card p-3">
        <div className="flex items-baseline gap-2">
          <h1 className="text-lg font-bold">{o.order_number}</h1>
          <span className="muted ml-auto text-xs">{step ? `${t.step} ${STEP_NUMBER[step]} ${t.of} 14` : ""}</span>
        </div>
        <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          {o.container_number && <><dt className="muted">{t.container}</dt><dd className="font-mono font-semibold">{o.container_number}{o.container_size ? ` (${o.container_size}')` : ""}</dd></>}
          {ref(o.chassis) && <><dt className="muted">{t.chassis}</dt><dd>{ref(o.chassis)}</dd></>}
          {ref(o.truck) && <><dt className="muted">{t.truck}</dt><dd>{ref(o.truck)}</dd></>}
          {o.seal_number && <><dt className="muted">{t.seal}</dt><dd>{o.seal_number}</dd></>}
          {o.pickup_number && <><dt className="muted">{t.pickupNo}</dt><dd className="font-mono">{o.pickup_number}</dd></>}
          {o.booking_number && <><dt className="muted">{t.bookingNo}</dt><dd className="font-mono">{o.booking_number}</dd></>}
          {o.last_free_day && <><dt className="muted">{t.lfd}</dt><dd>{fmtDate(o.last_free_day)}</dd></>}
        </dl>
        {o.special_instructions && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"><b>{t.instructions}:</b> {o.special_instructions}</p>}
      </section>

      {closed && o.status === "completed" ? <div className="card p-3 text-center font-semibold text-emerald-700">{t.loadCompleted}</div> : !closed && (
        <StepPanel lang={lang} orderId={o.id} current={step} next={nextSteps(step, needsReturn)} lastUpdate={o.last_driver_update_at}
          waitingReason={o.waiting_reason} containerNumber={o.container_number} chassis={ref(o.chassis)} seal={o.seal_number} loadType={o.load_type}
          hasPod={docTypes.some((d) => d === "pod" || d === "signed_bol")} hasEir={docTypes.includes("eir")} />
      )}

      <section className="card px-3 py-1">
        <Place label={t.pickup} loc={o.pickup as unknown as Loc} appt={o.pickup_appointment} lang={lang} />
        <Place label={t.delivery} loc={o.delivery as unknown as Loc} appt={o.delivery_appointment} lang={lang} />
        <Place label={t.emptyReturn} loc={o.empty_return as unknown as Loc} appt={o.empty_return_appointment} lang={lang} />
      </section>

      <section className="card space-y-2 p-3">
        <h2 className="font-semibold">{t.uploadedDocs}</h2>
        {docs?.length ? (
          <ul className="text-sm">{docs.map((d) => <li key={d.id}><a className="link" href={`/documents/${d.id}`} target="_blank" rel="noreferrer">{t.docTypes[d.doc_type as keyof typeof t.docTypes] ?? d.doc_type}</a> <span className="muted text-xs">{fmtDateTime(d.created_at)}</span></li>)}</ul>
        ) : <p className="muted text-sm">{t.none}</p>}
        {!closed && <Scanner lang={lang} orderId={o.id} types={["bol", "signed_bol", "pod", "eir", "scale_ticket", "incident_photo", "equipment_photo", "other"]}
          defaultType={step === "arrived_delivery" || step === "unloading" ? "pod" : step === "leaving_for_empty_return" ? "eir" : "bol"} />}
      </section>

      <QuickMessage lang={lang} orderId={o.id} />

      {!!updates?.length && (
        <section className="card p-3">
          <h2 className="font-semibold">{t.timeline}</h2>
          <ol className="mt-1 space-y-1 text-sm">
            {updates.map((u) => (
              <li key={u.id} className="flex gap-2">
                <span className="muted w-24 shrink-0 text-xs">{fmtDateTime(u.recorded_at).slice(5)}</span>
                <span>{t.steps[u.step as DriverStep] ?? u.step}{u.detail ? ` · ${t.details[u.detail as keyof typeof t.details] ?? u.detail}` : ""}{u.eta ? ` · ETA ${fmtDateTime(u.eta).slice(11)}` : ""}{u.note ? ` · ${u.note}` : ""}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
