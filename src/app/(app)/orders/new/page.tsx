import { requirePerm } from "@/lib/supabase/server";
import { loadRefOptions } from "@/lib/options";
import { createOrder } from "@/app/actions/orders";
import Link from "next/link";
import { Notice, PageHeader } from "@/components/ui";
import { fromLocalInput } from "@/lib/format";
import type { OrderRow } from "@/lib/orders";
import type { Option } from "@/lib/options-types";
import { OrderForm } from "../order-form";

export const metadata = { title: "New order" };

export default async function NewOrderPage({ searchParams }: PageProps<"/orders/new">) {
  const s = await requirePerm("dispatch.edit");
  const sp = await searchParams;
  const options = await loadRefOptions(s.sb);
  const customerId = typeof sp.customer === "string" ? sp.customer : undefined;
  let fsc: number | null = null;
  if (customerId) {
    const { data } = await s.sb.from("customers").select("fuel_surcharge_pct").eq("id", customerId).single();
    fsc = data?.fuel_surcharge_pct ?? null;
  }
  const intakeId = typeof sp.intake === "string" ? sp.intake : undefined;
  let fromIntake: Partial<OrderRow> = {};
  let intakeNote: string | null = null;
  if (intakeId) {
    const { data: it } = await s.sb.from("intake_items").select("id,status,extracted,matched_customer_id").eq("id", intakeId).single();
    if (it && ["new", "needs_review", "failed"].includes(it.status)) {
      fromIntake = intakeDefaults((it.extracted ?? {}) as Record<string, string | null>, it.matched_customer_id, options.location);
      if (it.matched_customer_id) {
        const { data } = await s.sb.from("customers").select("fuel_surcharge_pct").eq("id", it.matched_customer_id).single();
        fsc = data?.fuel_surcharge_pct ?? null;
      }
      intakeNote = "Filled in from the load request. Check every field against the original before booking.";
    }
  }
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="New order" subtitle="Book a container or trailer load. Duplicate containers, references and equipment conflicts are blocked automatically." />
      {intakeNote && <Notice tone="warn">{intakeNote} <Link className="link" href={`/intake/${intakeId}`} target="_blank">Open the original</Link></Notice>}
      <OrderForm action={createOrder} options={options} canRates={s.can("dispatch.rates")} intakeId={intakeNote ? intakeId : undefined}
        defaults={{ customer_id: customerId, fuel_surcharge_pct: fsc, status: "to_dispatch", dispatcher_id: s.userId, ...fromIntake }} />
    </div>
  );
}

/** Turns reviewed intake values into order form defaults. Locations are matched by name only when exactly one fits. */
function intakeDefaults(ex: Record<string, string | null>, customerId: string | null, locations: Option[]): Partial<OrderRow> {
  const unmatched: string[] = [];
  const loc = (label: string, v: string | null) => {
    if (!v) return null;
    const words = v.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
    const hits = locations.filter((l) => { const n = l.label.toLowerCase(); return n === v.toLowerCase() || (words.length > 0 && words.every((w) => n.includes(w))); });
    if (hits.length === 1) return hits[0].id;
    unmatched.push(`${label}: ${v}`);
    return null;
  };
  const d: Record<string, unknown> = {
    customer_id: customerId ?? undefined,
    customer_reference: ex.customer_reference, carrier_confirmation_number: ex.carrier_confirmation_number,
    load_type: ex.load_type ?? undefined, rail_company: ex.rail_company, container_number: ex.container_number,
    container_size: ex.container_size, pickup_number: ex.pickup_number, booking_number: ex.booking_number,
    seal_number: ex.seal_number, vessel: ex.vessel, weight_kg: ex.weight_kg ? Number(ex.weight_kg) : null,
    is_hazmat: ex.is_hazmat === "true", commodity: ex.commodity,
    pickup_location_id: loc("Pickup", ex.pickup_location), delivery_location_id: loc("Delivery", ex.delivery_location),
    empty_return_location_id: loc("Empty return", ex.empty_return_location),
    pickup_appointment: ex.pickup_appointment?.includes("T") ? fromLocalInput(ex.pickup_appointment) : null,
    delivery_appointment: ex.delivery_appointment?.includes("T") ? fromLocalInput(ex.delivery_appointment) : null,
    last_free_day: ex.last_free_day, base_rate: ex.base_rate ? Number(ex.base_rate) : null, currency: ex.currency ?? undefined,
    special_instructions: ex.special_instructions,
  };
  if (unmatched.length) d.notes = `From load request (add these locations): ${unmatched.join("; ")}`;
  for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
  return d as Partial<OrderRow>;
}
