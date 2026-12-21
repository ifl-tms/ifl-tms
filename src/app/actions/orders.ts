"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSession } from "@/lib/supabase/server";
import { COLUMN_BY_KEY, ORDER_SELECT, ORDER_STATUSES, coerceField, friendlyDbError, isCustomKey, type BoardLayout, type OrderRow } from "@/lib/orders";
import { fromLocalInput } from "@/lib/format";

export type CellResult = { ok: true; row: OrderRow } | { ok: false; error: string; row?: OrderRow };

const REF_KINDS = new Set(["ref"]);

/** Edit one cell of the dispatch board. Uses the row version to stop two dispatchers overwriting each other. */
export async function updateOrderCell(id: string, version: number, key: string, raw: string, extra?: { reason?: string }): Promise<CellResult> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { ok: false, error: "You don't have permission to edit orders." };

  const patch: Record<string, unknown> = {};
  if (isCustomKey(key)) {
    const slug = key.slice(7);
    if (!/^[a-z0-9_]{1,40}$/.test(slug)) return { ok: false, error: "Invalid column" };
    const { data: cur } = await s.sb.from("orders").select("custom_fields").eq("id", id).single();
    patch.custom_fields = { ...(cur?.custom_fields ?? {}), [slug]: raw.trim().slice(0, 500) };
  } else {
    const col = COLUMN_BY_KEY.get(key);
    if (!col?.field) return { ok: false, error: "This column can't be edited." };
    if (col.rates && !s.can("dispatch.rates")) return { ok: false, error: "You don't have permission to edit rates." };
    if (col.type === "datetime") {
      const v = raw.trim() ? fromLocalInput(raw) : null;
      if (raw.trim() && !v) return { ok: false, error: "Use YYYY-MM-DD HH:MM (24-hour)" };
      patch[col.field] = v;
    } else if (REF_KINDS.has(col.type)) {
      patch[col.field] = raw.trim() || null;
      if (col.field === "customer_id" && !raw.trim()) return { ok: false, error: "An order needs a customer." };
    } else {
      const c = coerceField(col, raw);
      if (!c.ok) return { ok: false, error: c.error };
      patch[col.field] = c.value;
      if (col.field === "load_type" && !c.value) return { ok: false, error: "Load type is required." };
      if (col.field === "status") {
        if (!c.value) return { ok: false, error: "Status is required." };
        if (c.value === "cancelled") {
          if (!extra?.reason?.trim()) return { ok: false, error: "Enter a reason to cancel." };
          patch.cancel_reason = extra.reason.trim();
        }
        if (c.value === "on_hold") {
          if (!extra?.reason?.trim()) return { ok: false, error: "Enter a reason for the hold." };
          patch.hold_reason = extra.reason.trim();
        }
      }
      if (col.field === "currency" && !c.value) return { ok: false, error: "Currency is required." };
    }
  }

  const { data, error } = await s.sb.from("orders").update(patch).eq("id", id).eq("version", version).select(ORDER_SELECT).maybeSingle();
  if (error) {
    const { data: fresh } = await s.sb.from("orders").select(ORDER_SELECT).eq("id", id).maybeSingle();
    return { ok: false, error: friendlyDbError(error.message), row: (fresh as OrderRow) ?? undefined };
  }
  if (!data) {
    const { data: fresh } = await s.sb.from("orders").select(ORDER_SELECT).eq("id", id).maybeSingle();
    return { ok: false, error: fresh ? "Someone else just changed this order. The latest values are shown; try again." : "Order not found.", row: (fresh as OrderRow) ?? undefined };
  }
  return { ok: true, row: data as OrderRow };
}

/** Apply one value to many orders. Each order is updated on its own so one failure doesn't block the rest. */
export async function bulkUpdateOrders(ids: string[], key: string, raw: string, reason?: string): Promise<{ updated: number; errors: string[] }> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { updated: 0, errors: ["You don't have permission to edit orders."] };
  if (!ids.length || ids.length > 500) return { updated: 0, errors: ["Select between 1 and 500 orders."] };
  const { data: rows } = await s.sb.from("orders").select("id,version,order_number").in("id", ids);
  let updated = 0;
  const errors: string[] = [];
  for (const r of rows ?? []) {
    const res = await updateOrderCell(r.id, r.version, key, raw, { reason });
    if (res.ok) updated++;
    else errors.push(`${r.order_number}: ${res.error}`);
  }
  revalidatePath("/dispatch");
  return { updated, errors };
}

// ---------------------------------------------------------------------------
// Saved views / shared column layout
// ---------------------------------------------------------------------------
const layoutSchema = z.object({
  columns: z.array(z.object({
    key: z.string().max(60).regex(/^[a-z0-9_:]+$/),
    label: z.string().max(60).optional(),
    width: z.number().int().min(40).max(800).optional(),
    hidden: z.boolean().optional(),
  })).max(120),
  tab: z.string().max(40).optional(),
  sort: z.object({ key: z.string().max(60), dir: z.enum(["asc", "desc"]) }).optional(),
  filters: z.record(z.string(), z.string().max(100)).optional(),
});

export async function saveView(input: { id?: string; name: string; layout: BoardLayout & Record<string, unknown>; shared?: boolean; asDefault?: boolean }): Promise<{ ok: boolean; id?: string; error?: string }> {
  const s = await getSession();
  const parsed = layoutSchema.safeParse(input.layout);
  if (!parsed.success) return { ok: false, error: "Invalid layout" };
  const name = input.name.trim().slice(0, 60) || "My view";
  if ((input.asDefault || input.shared) && !s.can("dispatch.columns")) return { ok: false, error: "Only the owner or a manager can change the shared layout." };

  if (input.asDefault) {
    const { data: existing } = await s.sb.from("saved_views").select("id").eq("board", "dispatch").eq("is_default", true).maybeSingle();
    const res = existing
      ? await s.sb.from("saved_views").update({ config: parsed.data, name }).eq("id", existing.id).select("id").single()
      : await s.sb.from("saved_views").insert({ board: "dispatch", name, config: parsed.data, is_default: true, is_shared: true, owner_id: null }).select("id").single();
    if (res.error) return { ok: false, error: friendlyDbError(res.error.message) };
    revalidatePath("/dispatch");
    return { ok: true, id: res.data.id };
  }
  const res = input.id
    ? await s.sb.from("saved_views").update({ name, config: parsed.data, is_shared: !!input.shared }).eq("id", input.id).select("id").single()
    : await s.sb.from("saved_views").insert({ board: "dispatch", name, config: parsed.data, is_shared: !!input.shared }).select("id").single();
  if (res.error) return { ok: false, error: friendlyDbError(res.error.message) };
  revalidatePath("/dispatch");
  return { ok: true, id: res.data.id };
}

export async function deleteView(id: string): Promise<{ ok: boolean; error?: string }> {
  const s = await getSession();
  const { error, count } = await s.sb.from("saved_views").delete({ count: "exact" }).eq("id", id).eq("is_default", false);
  if (error || !count) return { ok: false, error: error ? friendlyDbError(error.message) : "You can only delete your own views." };
  revalidatePath("/dispatch");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Order form (create / edit)
// ---------------------------------------------------------------------------
const str = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? "").trim();
  return v === "" ? null : v;
};
const numOrNull = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (v === null) return null;
  const n = Number(v.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

function orderPayload(fd: FormData, canRates: boolean) {
  const p: Record<string, unknown> = {
    customer_id: str(fd, "customer_id"),
    customer_reference: str(fd, "customer_reference"),
    carrier_confirmation_number: str(fd, "carrier_confirmation_number"),
    load_type: str(fd, "load_type") ?? "import",
    rail_company: str(fd, "rail_company"),
    container_number: str(fd, "container_number")?.toUpperCase().replace(/[^A-Z0-9]/g, "") || null,
    container_size: str(fd, "container_size"),
    container_type: str(fd, "container_type") ?? "dry",
    pickup_number: str(fd, "pickup_number"),
    booking_number: str(fd, "booking_number"),
    seal_number: str(fd, "seal_number"),
    vessel: str(fd, "vessel"),
    weight_kg: numOrNull(fd, "weight_kg"),
    is_overweight: fd.get("is_overweight") === "on",
    is_hazmat: fd.get("is_hazmat") === "on",
    commodity: str(fd, "commodity"),
    pickup_location_id: str(fd, "pickup_location_id"),
    delivery_location_id: str(fd, "delivery_location_id"),
    empty_return_location_id: str(fd, "empty_return_location_id"),
    pickup_appointment: fromLocalInput(str(fd, "pickup_appointment")),
    delivery_appointment: fromLocalInput(str(fd, "delivery_appointment")),
    empty_return_appointment: fromLocalInput(str(fd, "empty_return_appointment")),
    estimated_arrival: fromLocalInput(str(fd, "estimated_arrival")),
    last_free_day: str(fd, "last_free_day"),
    driver_id: str(fd, "driver_id"),
    truck_id: str(fd, "truck_id"),
    chassis_id: str(fd, "chassis_id"),
    trailer_id: str(fd, "trailer_id"),
    dispatcher_id: str(fd, "dispatcher_id"),
    status: str(fd, "status") ?? "to_dispatch",
    notes: str(fd, "notes"),
    special_instructions: str(fd, "special_instructions"),
  };
  if (canRates) {
    p.currency = str(fd, "currency") ?? "CAD";
    p.base_rate = numOrNull(fd, "base_rate");
    p.fuel_surcharge_pct = numOrNull(fd, "fuel_surcharge_pct");
  }
  return p;
}

function validateOrder(p: Record<string, unknown>): string | null {
  if (!p.customer_id) return "Choose a customer.";
  if (!ORDER_STATUSES.includes(p.status as never)) return "Choose a valid status.";
  for (const k of ["weight_kg", "base_rate", "fuel_surcharge_pct"]) {
    if (Number.isNaN(p[k])) return `${k.replace(/_/g, " ")} must be a number.`;
    if (typeof p[k] === "number" && (p[k] as number) < 0) return `${k.replace(/_/g, " ")} can't be negative.`;
  }
  if (p.container_number && !/^[A-Z]{4}\d{6,7}$/.test(p.container_number as string)) return "Container numbers are 4 letters followed by 6 or 7 digits.";
  if ((p.status === "upcoming") && !p.rail_company) return "Upcoming rail containers need a rail company (CN or CPKC).";
  return null;
}

export type FormState = { error?: string; warning?: string } | null;

export async function createOrder(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { error: "You don't have permission to create orders." };
  const p = orderPayload(fd, s.can("dispatch.rates"));
  const err = validateOrder(p);
  if (err) return { error: err };
  if (p.status === "cancelled") return { error: "New orders can't start cancelled." };
  if (p.status === "on_hold") p.hold_reason = str(fd, "hold_reason") ?? "Created on hold";

  // Credit warning before accepting the load (the owner can still choose to book it).
  if (fd.get("confirm_credit") !== "yes") {
    const { data: c } = await s.sb.from("customers").select("legal_name,credit_limit,credit_status,currency").eq("id", p.customer_id as string).single();
    if (c) {
      const { data: exposure } = await s.sb.rpc("customer_exposure", { p_customer: p.customer_id });
      const newAmount = typeof p.base_rate === "number" ? (p.base_rate as number) * (1 + ((p.fuel_surcharge_pct as number) ?? 0) / 100) : 0;
      if (c.credit_status === "rejected" || c.credit_status === "on_hold") {
        return { warning: `${c.legal_name}'s credit is ${c.credit_status.replace("_", " ")}. Book anyway?` };
      }
      if (c.credit_limit !== null && Number(exposure ?? 0) + newAmount > Number(c.credit_limit)) {
        return { warning: `This load puts ${c.legal_name} over their credit limit (${Number(c.credit_limit).toLocaleString("en-CA")} ${c.currency}; open ${Number(exposure ?? 0).toLocaleString("en-CA")}). Book anyway?` };
      }
    }
  }

  // Use the customer's agreed fuel surcharge when none was entered.
  if (s.can("dispatch.rates") && (p.fuel_surcharge_pct === null || p.fuel_surcharge_pct === undefined)) {
    const { data: c } = await s.sb.from("customers").select("fuel_surcharge_pct,currency").eq("id", p.customer_id as string).single();
    if (c && Number(c.fuel_surcharge_pct) > 0) p.fuel_surcharge_pct = c.fuel_surcharge_pct;
    if (c && !str(fd, "currency")) p.currency = c.currency;
  }

  const intakeId = str(fd, "intake_id");
  const { data, error } = await s.sb.from("orders").insert({ ...p, source: intakeId ? "email_ai" : "manual" }).select("id").single();
  if (error) return { error: friendlyDbError(error.message) };
  if (intakeId) {
    await s.sb.from("intake_items").update({ status: "approved", created_order_id: data.id }).eq("id", intakeId).in("status", ["new", "needs_review", "failed"]);
    revalidatePath("/intake");
  }
  revalidatePath("/dispatch");
  redirect(`/orders/${data.id}?created=1`);
}

export async function updateOrder(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { error: "You don't have permission to edit orders." };
  const id = String(fd.get("id") ?? "");
  const version = Number(fd.get("version"));
  const p = orderPayload(fd, s.can("dispatch.rates"));
  const err = validateOrder(p);
  if (err) return { error: err };
  if (p.status === "cancelled") {
    p.cancel_reason = str(fd, "cancel_reason");
    if (!p.cancel_reason) return { error: "Enter a reason to cancel." };
  }
  if (p.status === "on_hold") {
    p.hold_reason = str(fd, "hold_reason");
    if (!p.hold_reason) return { error: "Enter a reason for the hold." };
  }
  for (const k of ["arrived_pickup_at", "departed_pickup_at", "arrived_delivery_at", "departed_delivery_at", "empty_returned_at"]) {
    if (fd.has(k)) p[k] = fromLocalInput(str(fd, k));
  }
  const { data, error } = await s.sb.from("orders").update(p).eq("id", id).eq("version", version).select("id").maybeSingle();
  if (error) return { error: friendlyDbError(error.message) };
  if (!data) return { error: "Someone else changed this order while you were editing. Reload the page to see their changes." };
  revalidatePath("/dispatch");
  revalidatePath(`/orders/${id}`);
  redirect(`/orders/${id}?saved=1`);
}

/** Copy an order (same customer, lanes, rates) without container, times, driver or documents. */
export async function duplicateOrder(id: string) {
  const s = await getSession();
  if (!s.can("dispatch.edit")) redirect(`/orders/${id}?e=perm`);
  const { data: o } = await s.sb.from("orders").select("*").eq("id", id).single();
  if (!o) redirect("/dispatch");
  const copy: Record<string, unknown> = {
    customer_id: o.customer_id, load_type: o.load_type, rail_company: o.rail_company, container_size: o.container_size,
    container_type: o.container_type, pickup_location_id: o.pickup_location_id, delivery_location_id: o.delivery_location_id,
    empty_return_location_id: o.empty_return_location_id, commodity: o.commodity, special_instructions: o.special_instructions,
    is_hazmat: o.is_hazmat, is_overweight: o.is_overweight, status: "to_dispatch", source: "duplicate", duplicated_from: o.id,
    dispatcher_id: o.dispatcher_id,
  };
  if (s.can("dispatch.rates")) Object.assign(copy, { currency: o.currency, base_rate: o.base_rate, fuel_surcharge_pct: o.fuel_surcharge_pct });
  const { data, error } = await s.sb.from("orders").insert(copy).select("id").single();
  if (error) redirect(`/orders/${id}?e=${encodeURIComponent(friendlyDbError(error.message))}`);
  revalidatePath("/dispatch");
  redirect(`/orders/${data.id}/edit?duplicated=1`);
}

export async function setOrderStatus(_: FormState, fd: FormData): Promise<FormState> {
  const id = String(fd.get("id") ?? "");
  const version = Number(fd.get("version"));
  const status = String(fd.get("status") ?? "");
  const reason = String(fd.get("reason") ?? "");
  const res = await updateOrderCell(id, version, "status", status, { reason });
  if (!res.ok) return { error: res.error };
  revalidatePath(`/orders/${id}`);
  revalidatePath("/dispatch");
  return null;
}

// ---------------------------------------------------------------------------
// Additional charges
// ---------------------------------------------------------------------------
export async function addCharge(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("dispatch.edit") && !s.can("accounting.edit")) return { error: "You don't have permission to add charges." };
  const order_id = String(fd.get("order_id") ?? "");
  const charge_type = String(fd.get("charge_type") ?? "");
  const quantity = Number(fd.get("quantity") ?? 1);
  const rate = Number(String(fd.get("rate") ?? "").replace(/[$,\s]/g, ""));
  if (!charge_type) return { error: "Choose a charge type." };
  if (!Number.isFinite(quantity) || quantity <= 0) return { error: "Quantity must be more than 0." };
  if (!Number.isFinite(rate) || rate < 0) return { error: "Enter the rate." };
  const { error } = await s.sb.from("load_charges").insert({
    order_id, charge_type, quantity, rate,
    description: str(fd, "description"), evidence_note: str(fd, "evidence_note"),
    evidence_document_id: str(fd, "evidence_document_id"),
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/orders/${order_id}`);
  return null;
}

export async function decideCharge(id: string, decision: "approved" | "rejected" | "pending", note?: string): Promise<{ ok: boolean; error?: string }> {
  const s = await getSession();
  if (!s.can("charges.approve")) return { ok: false, error: "You don't have permission to approve charges." };
  const { data, error } = await s.sb.from("load_charges").update({ status: decision, decision_note: note?.trim() || null }).eq("id", id).select("order_id").single();
  if (error) return { ok: false, error: friendlyDbError(error.message) };
  revalidatePath(`/orders/${data.order_id}`);
  revalidatePath("/charges");
  return { ok: true };
}

export async function deleteCharge(id: string): Promise<{ ok: boolean; error?: string }> {
  const s = await getSession();
  const { data, error } = await s.sb.from("load_charges").delete().eq("id", id).select("order_id").maybeSingle();
  if (error) return { ok: false, error: friendlyDbError(error.message) };
  if (data) revalidatePath(`/orders/${data.order_id}`);
  return { ok: !!data, error: data ? undefined : "Charge not found or you can't remove it." };
}
