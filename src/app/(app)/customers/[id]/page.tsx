import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/supabase/server";
import { KV, Notice, PageHeader, Empty, Stat } from "@/components/ui";
import { UploadForm } from "@/components/upload-form";
import { fmtDate, fmtDateTime, money, titleCase } from "@/lib/format";
import { STATUS_LABEL, STATUS_TONE, type OrderStatus } from "@/lib/orders";
import { CreditForm, ContactForm, RateForm, DeleteContactButton, EndRateButton } from "./customer-client";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params, searchParams }: PageProps<"/customers/[id]">) {
  const s = await requirePerm("customers.view");
  const { id } = await params;
  const sp = await searchParams;
  const canRates = s.can("dispatch.rates") || s.can("customers.edit");
  const [{ data: c }, { data: contacts }, { data: rates }, { data: orders }, { data: docs }, { data: exposure }, { data: locations }] = await Promise.all([
    s.sb.from("customers").select("*").eq("id", id).maybeSingle(),
    s.sb.from("customer_contacts").select("*").eq("customer_id", id).order("name"),
    canRates ? s.sb.from("customer_rates").select("*, origin:locations!customer_rates_origin_location_id_fkey(name), destination:locations!customer_rates_destination_location_id_fkey(name)").eq("customer_id", id).order("effective_from", { ascending: false }) : Promise.resolve({ data: [] }),
    s.sb.from("orders").select("id,order_number,container_number,status,created_at,total_revenue,currency,invoice_status").eq("customer_id", id).order("created_at", { ascending: false }).limit(25),
    s.sb.from("documents").select("id,doc_type,file_name,created_at").eq("customer_id", id).order("created_at", { ascending: false }),
    s.sb.rpc("customer_exposure", { p_customer: id }),
    s.sb.from("locations").select("id,name").eq("active", true).order("name"),
  ]);
  if (!c) notFound();
  const over = c.credit_limit !== null && Number(exposure ?? 0) > Number(c.credit_limit);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={c.legal_name}
        subtitle={[c.dba_name && `o/a ${c.dba_name}`, c.code, !c.active && "Inactive"].filter(Boolean).join(" · ")}
        actions={<>
          {s.can("dispatch.edit") && <Link className="btn btn-primary" href={`/orders/new?customer=${c.id}`}>New order</Link>}
          {s.can("customers.edit") && <Link className="btn btn-secondary" href={`/customers/${c.id}/edit`}>Edit</Link>}
          {s.can("dispatch.view") && <Link className="btn btn-ghost" href={`/dispatch?tab=all-open&customer=${c.id}`}>Open loads on board</Link>}
        </>}
      />
      {sp.saved && <Notice tone="ok">Customer saved.</Notice>}
      {over && <Notice tone="error">Over credit limit: open exposure {money(exposure as number, c.currency)} vs limit {money(c.credit_limit, c.currency)}.</Notice>}
      {(c.credit_status === "rejected" || c.credit_status === "on_hold") && <Notice tone="warn">Credit is {titleCase(c.credit_status)}. Dispatch will be warned before booking new loads.</Notice>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open exposure" value={money(exposure as number, c.currency)} tone={over ? "bad" : "default"} hint="Uninvoiced + unpaid loads" />
        <Stat label="Credit limit" value={c.credit_limit === null ? "None set" : money(c.credit_limit, c.currency)} />
        <Stat label="Payment terms" value={`Net ${c.payment_terms_days}`} />
        <Stat label="Credit status" value={titleCase(c.credit_status)} tone={c.credit_status === "approved" ? "good" : c.credit_status === "rejected" ? "bad" : "default"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <section className="card p-4">
            <h2 className="card-t mb-3">Details</h2>
            <KV items={[
              ["Dispatch email", c.dispatch_email], ["Accounting email", c.accounting_email], ["Phone", c.phone],
              ["Billing address", [c.billing_address_line1, c.billing_address_line2, c.billing_city, c.billing_province, c.billing_postal_code, c.billing_country].filter(Boolean).join(", ")],
              ["Currency", c.currency], ["GST/HST #", c.gst_hst_number],
              ["Fuel surcharge", `${c.fuel_surcharge_pct}%`], ["Waiting", `${c.waiting_free_minutes} min free, then ${money(c.waiting_rate_hourly)}/h`],
              ["Terminal waiting", `${money(c.terminal_waiting_rate_hourly)}/h after company free time`],
              ["Invoice attachments", (c.invoice_attachments as string[]).map(titleCase).join(", ") || "None"], ["Tax exempt", c.tax_exempt ? "Yes" : "No"],
            ]} />
            {c.notes && <p className="mt-3 text-sm whitespace-pre-wrap">{c.notes}</p>}
          </section>

          <section className="card">
            <div className="card-h"><h2 className="card-t">Recent orders</h2></div>
            {orders?.length ? (
              <table className="tbl">
                <thead><tr><th>Order</th><th>Container</th><th>Status</th><th>Invoice</th><th>Created</th>{canRates && <th className="text-right">Revenue</th>}</tr></thead>
                <tbody>{orders.map((o) => (
                  <tr key={o.id}>
                    <td><Link className="link" href={`/orders/${o.id}`}>{o.order_number}</Link></td>
                    <td className="font-mono text-xs">{o.container_number}</td>
                    <td><span className={`pill ${STATUS_TONE[o.status as OrderStatus]}`}>{STATUS_LABEL[o.status as OrderStatus]}</span></td>
                    <td>{titleCase(o.invoice_status)}</td>
                    <td>{fmtDate(o.created_at)}</td>
                    {canRates && <td className="text-right tabular-nums">{money(o.total_revenue, o.currency)}</td>}
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty>No orders yet.</Empty>}
          </section>

          {canRates && (
            <section className="card">
              <div className="card-h"><h2 className="card-t">Customer rates</h2></div>
              {rates?.length ? (
                <table className="tbl">
                  <thead><tr><th>Lane</th><th>Type / size</th><th className="text-right">Rate</th><th>Effective</th><th></th></tr></thead>
                  <tbody>{rates.map((r) => (
                    <tr key={r.id} className={r.effective_to && r.effective_to < new Date().toISOString().slice(0, 10) ? "opacity-50" : ""}>
                      <td>{r.description ?? ""}{r.origin?.name || r.destination?.name ? <div className="muted text-xs">{r.origin?.name ?? "Any"} → {r.destination?.name ?? "Any"}</div> : null}</td>
                      <td>{[r.load_type && titleCase(r.load_type), r.container_size && `${r.container_size}'`].filter(Boolean).join(" · ") || "Any"}</td>
                      <td className="text-right tabular-nums">{money(r.base_rate, r.currency)}</td>
                      <td className="text-xs">{r.effective_from}{r.effective_to ? ` → ${r.effective_to}` : " →"}</td>
                      <td>{s.can("customers.edit") && !r.effective_to && <EndRateButton id={r.id} customerId={c.id} />}</td>
                    </tr>
                  ))}</tbody>
                </table>
              ) : <Empty>No customer-specific rates.</Empty>}
              {s.can("customers.edit") && <div className="border-t border-slate-200 p-4 dark:border-navy-800"><RateForm customerId={c.id} locations={locations ?? []} /></div>}
            </section>
          )}

          <section className="card">
            <div className="card-h"><h2 className="card-t">Documents</h2></div>
            {docs?.length ? (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-navy-800">
                {docs.map((d) => <li key={d.id} className="flex justify-between px-4 py-2"><a className="link" href={`/documents/${d.id}`} target="_blank" rel="noreferrer">{titleCase(d.doc_type)} · {d.file_name}</a><span className="muted text-xs">{fmtDateTime(d.created_at)}</span></li>)}
              </ul>
            ) : <Empty>No documents. Upload the credit application, agreements or rate sheets here.</Empty>}
            {s.can("documents.upload") && <div className="border-t border-slate-200 p-4 dark:border-navy-800"><UploadForm link={{ customer_id: c.id }} defaultType="credit_application" /></div>}
          </section>
        </div>

        <div className="space-y-4">
          {s.can("customers.credit") && (
            <section className="card p-4">
              <h2 className="card-t mb-3">Credit decision</h2>
              <CreditForm id={c.id} status={c.credit_status} limit={c.credit_limit} notes={c.credit_notes} />
              {c.credit_approved_at && <p className="muted mt-2 text-xs">Last decided {fmtDateTime(c.credit_approved_at)}</p>}
            </section>
          )}
          <section className="card">
            <div className="card-h"><h2 className="card-t">Contacts</h2></div>
            {contacts?.length ? (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-navy-800">
                {contacts.map((p) => (
                  <li key={p.id} className="px-4 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium">{p.name}{p.title && <span className="muted font-normal"> · {p.title}</span>}</div>
                        <div className="muted text-xs">{[p.email, p.phone].filter(Boolean).join(" · ")}</div>
                        <div className="mt-0.5 flex gap-1">{p.is_dispatch && <span className="pill bg-sky-100 text-sky-800">Dispatch</span>}{p.is_accounting && <span className="pill bg-violet-100 text-violet-800">Accounting</span>}{p.receives_status_updates && <span className="pill bg-emerald-100 text-emerald-800">Status updates</span>}</div>
                      </div>
                      {s.can("customers.edit") && <DeleteContactButton id={p.id} customerId={c.id} />}
                    </div>
                  </li>
                ))}
              </ul>
            ) : <Empty>No contacts yet.</Empty>}
            {s.can("customers.edit") && <div className="border-t border-slate-200 p-4 dark:border-navy-800"><ContactForm customerId={c.id} /></div>}
          </section>
        </div>
      </div>
    </div>
  );
}
