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
const n_ = (fd: FormData, k: string) => {
  const v = s_(fd, k);
  if (v === null) return null;
  const n = Number(v.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

export async function saveDriver(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("drivers.edit")) return { error: "You don't have permission to edit drivers." };
  const id = s_(fd, "id");
  const p = {
    code: s_(fd, "code"), first_name: s_(fd, "first_name"), last_name: s_(fd, "last_name"), phone: s_(fd, "phone"),
    email: s_(fd, "email")?.toLowerCase() ?? null, employment_type: s_(fd, "employment_type") ?? "employee", pay_method: s_(fd, "pay_method") ?? "per_move",
    licence_number: s_(fd, "licence_number"), licence_province: s_(fd, "licence_province"), licence_class: s_(fd, "licence_class"),
    licence_expiry: s_(fd, "licence_expiry"), medical_expiry: s_(fd, "medical_expiry"), hire_date: s_(fd, "hire_date"),
    status: s_(fd, "status") ?? "active", samsara_driver_id: s_(fd, "samsara_driver_id"), notes: s_(fd, "notes"),
  };
  if (!p.first_name || !p.last_name) return { error: "First and last name are required." };
  const res = id ? await s.sb.from("drivers").update(p).eq("id", id).select("id").single() : await s.sb.from("drivers").insert(p).select("id").single();
  if (res.error) return { error: friendlyDbError(res.error.message) };
  revalidatePath("/drivers");
  redirect(`/drivers/${res.data.id}?saved=1`);
}

export async function saveEquipment(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("fleet.edit")) return { error: "You don't have permission to edit equipment." };
  const id = s_(fd, "id");
  const p = {
    type: s_(fd, "type"), unit_number: s_(fd, "unit_number")?.toUpperCase() ?? null, vin: s_(fd, "vin")?.toUpperCase() ?? null,
    make: s_(fd, "make"), model: s_(fd, "model"), year: n_(fd, "year"), plate: s_(fd, "plate")?.toUpperCase() ?? null, plate_province: s_(fd, "plate_province"),
    ownership: s_(fd, "ownership") ?? "owned", owner_name: s_(fd, "owner_name"), chassis_size: s_(fd, "chassis_size"),
    purchase_date: s_(fd, "purchase_date"), purchase_cost: n_(fd, "purchase_cost"), registration_expiry: s_(fd, "registration_expiry"),
    annual_inspection_expiry: s_(fd, "annual_inspection_expiry"), insurance_expiry: s_(fd, "insurance_expiry"),
    odometer_km: n_(fd, "odometer_km"), engine_hours: n_(fd, "engine_hours"), status: s_(fd, "status") ?? "active",
    samsara_vehicle_id: s_(fd, "samsara_vehicle_id"), notes: s_(fd, "notes"),
  };
  if (!p.type || !p.unit_number) return { error: "Type and unit number are required." };
  for (const k of ["year", "purchase_cost", "odometer_km", "engine_hours"] as const) if (Number.isNaN(p[k])) return { error: `${k.replace(/_/g, " ")} must be a number.` };
  if (p.vin && !/^[A-HJ-NPR-Z0-9]{11,17}$/.test(p.vin)) return { error: "VIN should be 11–17 letters/numbers (no I, O or Q)." };
  const res = id ? await s.sb.from("equipment").update(p).eq("id", id).select("id").single() : await s.sb.from("equipment").insert(p).select("id").single();
  if (res.error) return { error: friendlyDbError(res.error.message) };
  revalidatePath("/fleet");
  redirect(`/fleet/${res.data.id}?saved=1`);
}

export async function saveLocation(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("locations.edit")) return { error: "You don't have permission to edit locations." };
  const id = s_(fd, "id");
  const p = {
    name: s_(fd, "name"), kind: s_(fd, "kind") ?? "customer", rail_company: s_(fd, "rail_company"), customer_id: s_(fd, "customer_id"),
    address_line1: s_(fd, "address_line1"), city: s_(fd, "city"), province: s_(fd, "province"), postal_code: s_(fd, "postal_code")?.toUpperCase() ?? null,
    country: s_(fd, "country") ?? "CA", latitude: n_(fd, "latitude"), longitude: n_(fd, "longitude"), contact_phone: s_(fd, "contact_phone"),
    hours: s_(fd, "hours"), notes: s_(fd, "notes"), active: id ? fd.get("active") === "on" : true,
  };
  if (!p.name) return { error: "Name is required." };
  if (Number.isNaN(p.latitude) || Number.isNaN(p.longitude)) return { error: "Latitude/longitude must be numbers." };
  const res = id ? await s.sb.from("locations").update(p).eq("id", id).select("id").single() : await s.sb.from("locations").insert(p).select("id").single();
  if (res.error) return { error: friendlyDbError(res.error.message.replace("locations_name_unique", "A location with this name and city already exists")) };
  revalidatePath("/locations");
  redirect(`/locations?saved=1`);
}
