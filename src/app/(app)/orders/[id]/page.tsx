import Link from "next/link";
import { LiveDriverUpdates } from "./driver-updates";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { DRIVER_STEP_LABEL, ORDER_SELECT, STATUS_LABEL, STATUS_TONE, type OrderRow, type OrderStatus } from "@/lib/orders";
import { fmtDate, fmtDateTime, minutesToHM, money, titleCase, daysUntil } from "@/lib/format";
import { KV, Notice, PageHeader, Empty } from "@/components/ui";
import { UploadForm } from "@/components/upload-form";
import { duplicateOrder } from "@/app/actions/orders";
import { StatusControl, AddChargeForm, ChargeActions } from "./order-client";

export async function generateMetadata({ params }: PageProps<"/orders/[id]">) {
  await params;
  return { title: "Order" };
}

export default async function OrderPage({ params, searchParams }: PageProps<"/orders/[id]">) {
  const s = await requirePerm("dispatch.view");
  const { id } = await params;
  const sp = await searchParams;
  const canRates = s.can("dispatch.rates") || s.can("accounting.view");
  const [{ data }, { data: charges }, { data: history }, { data: docs }, { data: chargeTypes }] = await Promise.all([
    s.sb.from("orders").select(ORDER_SELECT).eq("id", id).maybeSingle(),
    canRates ? s.sb.from("load_charges").select("*, requester:profiles!load_charges_requested_by_fkey(full_name), decider:profiles!load_charges_decided_by_fkey(full_name), type:charge_types(name)").eq("order_id", id).order("created_at") : Promise.resolve({ data: [] }),
    s.sb.from("order_status_history").select("*").eq("order_id", id).order("changed_at", { ascending: false }),
    s.sb.from("documents").select("id,doc_type,file_name,created_at,size_bytes").eq("order_id", id).order("created_at", { ascending: false }),
    s.sb.from("charge_types").select("code,name,unit,default_rate").eq("active", true).order("sort_order"),
  ]);
  const { data: driverUpdates } = await s.sb.from("driver_status_updates").select("id,step,detail,note,eta,latitude,longitude,recorded_at").eq("order_id", id).order("recorded_at", { ascending: false }).limit(50);
  if (!data) notFound();
  const o = data as OrderRow;
  const lfd = daysUntil(o.last_free_day);
  const profileIds = [...new Set((history ?? []).map((h) => h.changed_by).filter(Boolean))];
  const { data: people } = profileIds.length ? await s.sb.from("profiles").select("id,full_name,email").in("id", profileIds) : { data: [] };
  const who = (pid: string | null) => (pid ? people?.find((p) => p.id === pid)?.full_name || people?.find((p) => p.id === pid)?.email || "User" : "System");
  const dupe = duplicateOrder.bind(null, o.id);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={o.order_number}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Link className="link" href={`/customers/${o.customer_id}`}>{o.customer?.legal_name}</Link>{o.container_number && <span className="font-mono">{o.container_number}</span>}<span className={`pill ${STATUS_TONE[o.status]}`}>{STATUS_LABEL[o.status]}</span></span>}
        actions={s.can("dispatch.edit") && (
          <>
            <Link href={`/orders/${o.id}/edit`} className="btn btn-primary">Edit</Link>
            <form action={dupe}><button className="btn btn-secondary">Duplicate</button></form>
            <Link href="/dispatch" className="btn btn-ghost">Back to board</Link>
          </>
        )}
      />
      {sp.created && <Notice tone="ok">Order created.</Notice>}
      {sp.saved && <Notice tone="ok">Changes saved.</Notice>}
      {typeof sp.e === "string" && <Notice tone="error">{sp.e}</Notice>}
      {o.status === "cancelled" && <Notice tone="error">Cancelled: {o.cancel_reason}</Notice>}
      {o.status === "on_hold" && <Notice tone="warn">On hold: {o.hold_reason}</Notice>}
      {lfd !== null && lfd <= 2 && !["completed", "cancelled", "delivered", "empty_return_pending"].includes(o.status) && (
        <Notice tone={lfd < 0 ? "error" : "warn"}>{lfd < 0 ? `Last free day passed ${-lfd} day(s) ago — storage/demurrage may be accruing.` : `Last free day is ${lfd === 0 ? "today" : lfd === 1 ? "tomorrow" : `in ${lfd} days`} (${o.last_free_day}).`}</Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <section className="card p-4">
            <h2 className="card-t mb-3">Load</h2>
            <KV items={[
              ["Load type", titleCase(o.load_type)], ["Rail company", o.rail_company], ["Container", o.container_number && `${o.container_number}${o.container_size ? ` · ${o.container_size}'` : ""} ${titleCase(o.container_type)}`],
              ["Customer ref #", o.customer_reference], ["Carrier conf #", o.carrier_confirmation_number], ["Pickup #", o.pickup_number],
              ["Booking #", o.booking_number], ["Seal #", o.seal_number], ["Vessel", o.vessel],
              ["Weight", o.weight_kg ? `${o.weight_kg} kg` : null], ["Last free day", fmtDate(o.last_free_day)], ["Dispatcher", o.dispatcher?.full_name],
            ]} />
          </section>
          <section className="card p-4">
            <h2 className="card-t mb-3">Route & times</h2>
            <KV items={[
              ["Pickup", o.pickup?.name], ["Pickup appt", fmtDateTime(o.pickup_appointment)], ["Arrived / departed pickup", [fmtDateTime(o.arrived_pickup_at), fmtDateTime(o.departed_pickup_at)].filter(Boolean).join(" → ")],
              ["Delivery", o.delivery?.name], ["Delivery appt", fmtDateTime(o.delivery_appointment)], ["Arrived / departed delivery", [fmtDateTime(o.arrived_delivery_at), fmtDateTime(o.departed_delivery_at)].filter(Boolean).join(" → ")],
              ["Empty return", o.empty_return?.name], ["Empty return appt", fmtDateTime(o.empty_return_appointment)], ["Empty returned", fmtDateTime(o.empty_returned_at)],
              ["ETA", fmtDateTime(o.estimated_arrival)], ["Terminal wait", minutesToHM(o.terminal_wait_minutes)], ["Customer wait", minutesToHM(o.customer_wait_minutes)],
            ]} />
          </section>
          <section className="card p-4">
            <h2 className="card-t mb-3">Assignment</h2>
            <KV items={[
              ["Driver", o.driver && <Link className="link" href={`/drivers/${o.driver.id}`}>{o.driver.first_name} {o.driver.last_name}</Link>],
              ["Truck", o.truck && <Link className="link" href={`/fleet/${o.truck.id}`}>{o.truck.unit_number}</Link>],
              ["Chassis", o.chassis && <Link className="link" href={`/fleet/${o.chassis.id}`}>{o.chassis.unit_number}</Link>],
              ["Trailer", o.trailer && <Link className="link" href={`/fleet/${o.trailer.id}`}>{o.trailer.unit_number}</Link>],
            ]} />
            {o.special_instructions && <p className="mt-3 rounded bg-slate-50 p-2 text-sm whitespace-pre-wrap dark:bg-navy-950"><strong>Instructions:</strong> {o.special_instructions}</p>}
            {o.notes && <p className="mt-2 text-sm whitespace-pre-wrap"><strong>Notes:</strong> {o.notes}</p>}
          </section>

          {canRates && (
            <section className="card">
              <div className="card-h"><h2 className="card-t">Charges</h2><span className="muted text-xs">Additional charges need approval before billing</span></div>
              <table className="tbl">
                <thead><tr><th>Charge</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Amount</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  <tr><td>Base freight</td><td className="text-right">1</td><td className="text-right">{money(o.base_rate)}</td><td className="text-right">{money(o.base_rate)}</td><td></td><td></td></tr>
                  <tr><td>Fuel surcharge ({o.fuel_surcharge_pct ?? 0}%)</td><td></td><td></td><td className="text-right">{money(o.fuel_surcharge_amount)}</td><td></td><td></td></tr>
                  {(charges ?? []).map((c) => (
                    <tr key={c.id}>
                      <td>
                        {c.type?.name ?? c.charge_type}{c.auto_calculated && <span className="pill ml-1 bg-sky-100 text-sky-800">auto</span>}
                        {c.description && <div className="muted text-xs">{c.description}</div>}
                        {c.evidence_note && <div className="muted text-xs">Evidence: {c.evidence_note}</div>}
                        {c.decision_note && <div className="muted text-xs">Note: {c.decision_note}</div>}
                      </td>
                      <td className="text-right tabular-nums">{c.quantity}</td>
                      <td className="text-right tabular-nums">{money(c.rate)}</td>
                      <td className="text-right tabular-nums">{money(c.amount)}</td>
                      <td>
                        <span className={`pill ${c.status === "approved" ? "bg-green-100 text-green-800" : c.status === "rejected" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{c.status}</span>
                        {c.decider?.full_name && <div className="muted text-xs">{c.decider.full_name} · {fmtDateTime(c.decided_at)}</div>}
                      </td>
                      <td><ChargeActions id={c.id} status={c.status} canApprove={s.can("charges.approve")} canDelete={s.can("dispatch.edit")} /></td>
                    </tr>
                  ))}
                  <tr className="font-semibold"><td colSpan={3}>Total revenue (approved)</td><td className="text-right tabular-nums">{money(o.total_revenue, o.currency)}</td><td colSpan={2} className="muted text-xs font-normal">{o.pending_charges > 0 ? `+${money(o.pending_charges)} pending approval` : ""}</td></tr>
                </tbody>
              </table>
              {(s.can("dispatch.edit") || s.can("accounting.edit")) && !["sent", "partially_paid", "paid"].includes(o.invoice_status) && (
                <div className="border-t border-slate-200 p-4 dark:border-navy-800"><AddChargeForm orderId={o.id} types={chargeTypes ?? []} docs={(docs ?? []).map((d) => ({ id: d.id, label: `${titleCase(d.doc_type)} · ${d.file_name}` }))} /></div>
              )}
            </section>
          )}

          <section className="card">
            <div className="card-h"><h2 className="card-t">Documents</h2><span className="muted text-xs">Status: {titleCase(o.documents_status)}</span></div>
            {docs?.length ? (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-navy-800">
                {docs.map((d) => (
                  <li key={d.id} className="flex items-center justify-between px-4 py-2">
                    <a className="link" href={`/documents/${d.id}`} target="_blank" rel="noreferrer">{titleCase(d.doc_type)} · {d.file_name}</a>
                    <span className="muted text-xs">{fmtDateTime(d.created_at)}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>No documents yet.</Empty>}
            {s.can("documents.upload") && <div className="border-t border-slate-200 p-4 dark:border-navy-800"><UploadForm link={{ order_id: o.id }} defaultType="bol" /></div>}
          </section>
        </div>

        <div className="space-y-4">
          {s.can("dispatch.edit") && (
            <section className="card p-4">
              <h2 className="card-t mb-3">Update status</h2>
              <StatusControl id={o.id} version={o.version} status={o.status as OrderStatus} />
            </section>
          )}
          <section className="card">
            <LiveDriverUpdates orderId={o.id} />
            <div className="card-h flex items-center justify-between">
              <h2 className="card-t">Driver app</h2>
              {o.driver_id && <Link className="btn btn-sm btn-secondary" href={`/messages?driver=${o.driver_id}`}>Message driver</Link>}
            </div>
            <div className="p-4 text-sm">
              {o.driver_step ? (
                <p className="mb-2"><b>{DRIVER_STEP_LABEL[o.driver_step] ?? o.driver_step}</b>{o.waiting_reason ? ` · ${o.waiting_reason.replace(/_/g, " ")}` : ""}
                  {o.driver_eta ? ` · ETA ${fmtDateTime(o.driver_eta)}` : ""}<br /><span className="muted text-xs">Last update {fmtDateTime(o.last_driver_update_at)}</span></p>
              ) : <p className="muted mb-2">{o.driver_id ? "Driver hasn't accepted the load in the app yet." : "No driver assigned."}</p>}
              {!!driverUpdates?.length && (
                <ol className="space-y-1 text-xs">
                  {driverUpdates.map((u) => (
                    <li key={u.id}>
                      <span className="muted">{fmtDateTime(u.recorded_at).slice(5)}</span> {DRIVER_STEP_LABEL[u.step] ?? u.step}
                      {u.detail ? ` · ${u.detail.replace(/_/g, " ")}` : ""}{u.eta ? ` · ETA ${fmtDateTime(u.eta).slice(11)}` : ""}{u.note ? ` · “${u.note}”` : ""}
                      {u.latitude !== null && u.longitude !== null && <> · <a className="link" href={`https://www.openstreetmap.org/?mlat=${u.latitude}&mlon=${u.longitude}#map=16/${u.latitude}/${u.longitude}`} target="_blank" rel="noreferrer">map</a></>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
          <section className="card p-4">
            <h2 className="card-t mb-3">Billing</h2>
            <KV items={[["Invoice status", titleCase(o.invoice_status)], ["Completed", fmtDateTime(o.completed_at)], ...(canRates ? [["Total", money(o.total_revenue, o.currency)] as [string, string]] : [])]} />
          </section>
          <section className="card">
            <div className="card-h"><h2 className="card-t">Load history</h2></div>
            <ol className="space-y-3 p-4 text-sm">
              {(history ?? []).map((h) => (
                <li key={h.id} className="border-l-2 border-navy-200 pl-3 dark:border-navy-700">
                  <div className="font-medium">{h.from_status ? `${STATUS_LABEL[h.from_status as OrderStatus]} → ` : ""}{STATUS_LABEL[h.to_status as OrderStatus]}</div>
                  <div className="muted text-xs">{fmtDateTime(h.changed_at)} · {who(h.changed_by)}{h.source !== "web" ? ` · ${h.source}` : ""}</div>
                  {h.note && <div className="text-xs">{h.note}</div>}
                </li>
              ))}
            </ol>
            {s.can("audit.view") && <div className="border-t border-slate-200 px-4 py-2 text-xs dark:border-navy-800"><Link className="link" href={`/audit?table=orders&record=${o.id}`}>Full change log for this order</Link></div>}
          </section>
        </div>
      </div>
    </div>
  );
}
