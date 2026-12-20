"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/orders";

export type FormState = { error?: string; ok?: string } | null;

const s_ = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? "").trim();
  return v === "" ? null : v;
};
const n_ = (fd: FormData, k: string, def: number | null = null) => {
  const v = s_(fd, k);
  if (v === null) return def;
  const n = Number(v.replace(/[$,\s%]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};
const email = (v: string | null) => !!v && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);

export async function saveCustomer(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("customers.edit")) return { error: "You don't have permission to edit customers." };
  const id = s_(fd, "id");
  const terms = s_(fd, "payment_terms_days") === "custom" ? n_(fd, "payment_terms_custom") : n_(fd, "payment_terms_days", 30);
  const p: Record<string, unknown> = {
    legal_name: s_(fd, "legal_name"),
    dba_name: s_(fd, "dba_name"),
    code: s_(fd, "code")?.toUpperCase() ?? null,
    billing_address_line1: s_(fd, "billing_address_line1"),
    billing_address_line2: s_(fd, "billing_address_line2"),
    billing_city: s_(fd, "billing_city"),
    billing_province: s_(fd, "billing_province"),
    billing_postal_code: s_(fd, "billing_postal_code")?.toUpperCase() ?? null,
    billing_country: s_(fd, "billing_country") ?? "CA",
    phone: s_(fd, "phone"),
    dispatch_email: s_(fd, "dispatch_email")?.toLowerCase() ?? null,
    accounting_email: s_(fd, "accounting_email")?.toLowerCase() ?? null,
    website: s_(fd, "website"),
    currency: s_(fd, "currency") ?? "CAD",
    payment_terms_days: terms,
    fuel_surcharge_pct: n_(fd, "fuel_surcharge_pct", 0),
    waiting_free_minutes: n_(fd, "waiting_free_minutes", 120),
    waiting_rate_hourly: n_(fd, "waiting_rate_hourly", 0),
    terminal_waiting_rate_hourly: n_(fd, "terminal_waiting_rate_hourly", 0),
    invoice_attachments: fd.getAll("invoice_attachments").map(String),
    gst_hst_number: s_(fd, "gst_hst_number"),
    tax_exempt: fd.get("tax_exempt") === "on",
    notes: s_(fd, "notes"),
    active: id ? fd.get("active") === "on" : true,
  };
  if (!p.legal_name) return { error: "Legal company name is required." };
  if (!email(p.dispatch_email as string)) return { error: "A valid dispatch email is required." };
  if (!email(p.accounting_email as string)) return { error: "A valid accounting email is required." };
  if (p.code && !/^[A-Z0-9-]{2,20}$/.test(p.code as string)) return { error: "Customer code: 2–20 letters, numbers or dashes." };
  for (const k of ["payment_terms_days", "fuel_surcharge_pct", "waiting_free_minutes", "waiting_rate_hourly", "terminal_waiting_rate_hourly"]) {
    if (Number.isNaN(p[k]) || p[k] === null || (p[k] as number) < 0) return { error: `${k.replace(/_/g, " ")} must be a positive number.` };
  }
  if (s.can("customers.credit")) {
    const lim = n_(fd, "credit_limit");
    if (Number.isNaN(lim)) return { error: "Credit limit must be a number." };
    p.credit_limit = lim;
  }
  const res = id
    ? await s.sb.from("customers").update(p).eq("id", id).select("id").single()
    : await s.sb.from("customers").insert(p).select("id").single();
  if (res.error) return { error: friendlyDbError(res.error.message) };
  revalidatePath("/customers");
  redirect(`/customers/${res.data.id}?saved=1`);
}

export async function setCredit(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("customers.credit")) return { error: "Only management can decide credit." };
  const id = String(fd.get("id"));
  const status = String(fd.get("credit_status"));
  if (!["not_requested", "sent", "pending_review", "approved", "rejected", "on_hold"].includes(status)) return { error: "Invalid status" };
  const patch: Record<string, unknown> = { credit_status: status, credit_notes: s_(fd, "credit_notes") };
  const lim = n_(fd, "credit_limit");
  if (Number.isNaN(lim)) return { error: "Credit limit must be a number." };
  if (fd.has("credit_limit")) patch.credit_limit = lim;
  const { error } = await s.sb.from("customers").update(patch).eq("id", id);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/customers/${id}`);
  return { ok: "Credit updated." };
}

export async function saveContact(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("customers.edit")) return { error: "You don't have permission." };
  const customer_id = String(fd.get("customer_id"));
  const p = {
    customer_id, name: s_(fd, "name"), title: s_(fd, "title"), email: s_(fd, "email")?.toLowerCase() ?? null, phone: s_(fd, "phone"),
    is_dispatch: fd.get("is_dispatch") === "on", is_accounting: fd.get("is_accounting") === "on", receives_status_updates: fd.get("receives_status_updates") === "on",
  };
  if (!p.name) return { error: "Contact name is required." };
  if (p.email && !email(p.email)) return { error: "Enter a valid email." };
  const { error } = await s.sb.from("customer_contacts").insert(p);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/customers/${customer_id}`);
  return { ok: "Contact added." };
}

export async function deleteContact(id: string, customerId: string) {
  const s = await getSession();
  await s.sb.from("customer_contacts").delete().eq("id", id);
  revalidatePath(`/customers/${customerId}`);
}

export async function saveRate(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("customers.edit")) return { error: "You don't have permission." };
  const customer_id = String(fd.get("customer_id"));
  const base = n_(fd, "base_rate");
  if (base === null || Number.isNaN(base) || base < 0) return { error: "Enter a valid base rate." };
  const p = {
    customer_id, description: s_(fd, "description"), load_type: s_(fd, "load_type"), container_size: s_(fd, "container_size"),
    origin_location_id: s_(fd, "origin_location_id"), destination_location_id: s_(fd, "destination_location_id"),
    base_rate: base, currency: s_(fd, "currency") ?? "CAD", effective_from: s_(fd, "effective_from") ?? undefined, effective_to: s_(fd, "effective_to"),
  };
  const { error } = await s.sb.from("customer_rates").insert(p);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/customers/${customer_id}`);
  return { ok: "Rate added." };
}

export async function endRate(id: string, customerId: string) {
  const s = await getSession();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
  await s.sb.from("customer_rates").update({ effective_to: today }).eq("id", id);
  revalidatePath(`/customers/${customerId}`);
}
