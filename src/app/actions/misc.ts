"use server";

import { siteUrl } from "@/lib/site-url";
import { revalidatePath } from "next/cache";
import { getSession, serviceClient } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/orders";

export type FormState = { error?: string; ok?: string } | null;

export async function markNotificationsRead(ids: string[]) {
  const s = await getSession();
  if (!ids.length) return;
  await s.sb.from("notification_reads").upsert(ids.map((id) => ({ notification_id: id, profile_id: s.userId })), { onConflict: "notification_id,profile_id", ignoreDuplicates: true });
  revalidatePath("/notifications");
}

export async function resolveNotification(id: string) {
  const s = await getSession();
  await s.sb.from("notifications").update({ resolved_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/notifications");
  revalidatePath("/");
}

export async function updateMyProfile(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  const full_name = String(fd.get("full_name") ?? "").trim().slice(0, 100);
  const phone = String(fd.get("phone") ?? "").trim().slice(0, 30) || null;
  const preferred_language = fd.get("preferred_language") === "pa" ? "pa" : "en";
  const { error } = await s.sb.from("profiles").update({ full_name, phone, preferred_language }).eq("id", s.userId);
  if (error) return { error: friendlyDbError(error.message) };
  const pw = String(fd.get("password") ?? "");
  if (pw) {
    if (pw.length < 10) return { error: "Passwords must be at least 10 characters." };
    if (pw !== String(fd.get("password2") ?? "")) return { error: "The two passwords don't match." };
    const r = await s.sb.auth.updateUser({ password: pw });
    if (r.error) return { error: r.error.message };
  }
  revalidatePath("/account");
  return { ok: pw ? "Profile and password updated." : "Profile updated." };
}

// ---------- Administration ----------

export async function inviteUser(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("users.manage")) return { error: "You don't have permission to invite users." };
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const full_name = String(fd.get("full_name") ?? "").trim();
  const role_id = String(fd.get("role_id") ?? "dispatcher");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email." };
  if (role_id === "owner" && s.profile.role_id !== "owner") return { error: "Only the owner can create another owner." };
  const admin = serviceClient();
  const origin = await siteUrl();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name }, redirectTo: `${origin}/auth/confirm?next=/account` });
  if (error) return { error: error.message };
  // The new profile is created as "pending" by the database; set the chosen role as the inviting user (RLS + guards apply).
  const { error: e2 } = await s.sb.from("profiles").update({ role_id, full_name }).eq("id", data.user.id);
  if (e2) return { error: `Invite sent, but the role could not be set: ${friendlyDbError(e2.message)}` };
  revalidatePath("/settings/users");
  return { ok: `Invitation sent to ${email}.` };
}

export async function updateUser(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("users.manage")) return { error: "You don't have permission." };
  const id = String(fd.get("id"));
  const patch: Record<string, unknown> = {
    role_id: String(fd.get("role_id")),
    active: fd.get("active") === "on",
    driver_id: (fd.get("driver_id") as string) || null,
    customer_id: (fd.get("customer_id") as string) || null,
  };
  if (patch.role_id === "driver" && !patch.driver_id) return { error: "Link driver logins to a driver record." };
  if (patch.role_id === "customer" && !patch.customer_id) return { error: "Link customer logins to a customer." };
  const { error } = await s.sb.from("profiles").update(patch).eq("id", id);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/settings/users");
  return { ok: "User updated." };
}

export async function toggleRolePermission(role: string, perm: string, on: boolean): Promise<{ ok: boolean; error?: string }> {
  const s = await getSession();
  if (!s.can("roles.manage")) return { ok: false, error: "You don't have permission." };
  if (role === "owner") return { ok: false, error: "The owner always has every permission." };
  const { error } = on
    ? await s.sb.from("role_permissions").insert({ role_id: role, permission_code: perm })
    : await s.sb.from("role_permissions").delete().eq("role_id", role).eq("permission_code", perm);
  if (error && !error.message.includes("duplicate")) return { ok: false, error: friendlyDbError(error.message) };
  revalidatePath("/settings/roles");
  return { ok: true };
}

export async function saveChargeType(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("settings.manage")) return { error: "You don't have permission." };
  const code = String(fd.get("code") ?? "").trim().toLowerCase().replace(/[^a-z_]/g, "_");
  const p = {
    code, name: String(fd.get("name") ?? "").trim(), unit: String(fd.get("unit") ?? "flat"),
    default_rate: Number(fd.get("default_rate") || 0), taxable: fd.get("taxable") === "on",
    requires_approval: fd.get("requires_approval") === "on", active: fd.get("active") === "on", sort_order: Number(fd.get("sort_order") || 100),
  };
  if (!p.code || !p.name) return { error: "Code and name are required." };
  if (!Number.isFinite(p.default_rate) || p.default_rate < 0) return { error: "Default rate must be a positive number." };
  const { error } = await s.sb.from("charge_types").upsert(p, { onConflict: "code" });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/settings/charges");
  return { ok: `Saved ${p.name}.` };
}

export async function saveCompany(_: FormState, fd: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s.can("settings.manage")) return { error: "You don't have permission." };
  const str = (k: string) => String(fd.get(k) ?? "").trim() || null;
  const int = (k: string) => Number(fd.get(k));
  const p = {
    legal_name: str("legal_name") ?? "I FREIGHT LOGISTICS LTD", short_name: str("short_name") ?? "IFL", email: str("email"), phone: str("phone"),
    address_line1: str("address_line1"), city: str("city"), province: str("province"), postal_code: str("postal_code"),
    gst_hst_number: str("gst_hst_number"), cvor_number: str("cvor_number"),
    terminal_free_minutes: int("terminal_free_minutes"), waiting_increment_minutes: int("waiting_increment_minutes"),
    driver_update_interval_minutes: int("driver_update_interval_minutes"), invoice_escalation_hours: int("invoice_escalation_hours"),
  };
  for (const k of ["terminal_free_minutes", "waiting_increment_minutes", "driver_update_interval_minutes", "invoice_escalation_hours"] as const) {
    if (!Number.isInteger(p[k]) || p[k] < 0) return { error: `${k.replace(/_/g, " ")} must be a whole number.` };
  }
  const { error } = await s.sb.from("companies").update(p).eq("id", 1);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/settings/company");
  return { ok: "Company settings saved." };
}
