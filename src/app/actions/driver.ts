"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { STEP_ORDER, type DriverStep } from "@/lib/driver-i18n";

export type StepInput = {
  orderId: string; step: DriverStep; detail?: string | null; note?: string | null; eta?: string | null;
  lat?: number | null; lng?: number | null; accuracy?: number | null; recordedAt?: string | null;
  container?: string | null; chassis?: string | null; seal?: string | null;
};
export type ActionResult = { ok: true; status?: string; issues?: string[] } | { ok: false; error: string };

const clean = (m: string) => m.replace(/^.*?ERROR:\s*/, "").replace(/\s*\(SQLSTATE.*$/, "");

/** One step of the driver workflow. All rules live in public.driver_step(). */
export async function driverStep(input: StepInput): Promise<ActionResult> {
  const s = await getSession();
  if (!s.profile.driver_id) return { ok: false, error: "Not a driver account." };
  if (!STEP_ORDER.includes(input.step) || !/^[0-9a-f-]{36}$/i.test(input.orderId)) return { ok: false, error: "Bad request." };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const { data, error } = await s.sb.rpc("driver_step", {
    p_order: input.orderId, p_step: input.step, p_detail: input.detail || null, p_note: input.note?.slice(0, 1000) || null,
    p_eta: input.eta || null, p_lat: num(input.lat), p_lng: num(input.lng), p_accuracy: num(input.accuracy),
    p_recorded_at: input.recordedAt || null, p_container: input.container || null, p_chassis: input.chassis || null, p_seal: input.seal || null,
  });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/driver", "layout");
  const r = data as { status: string; issues: string[] };
  return { ok: true, status: r.status, issues: r.issues };
}

/** Driver changes the app language (saved on their profile). */
export async function setDriverLanguage(lang: "en" | "pa"): Promise<void> {
  const s = await getSession();
  if (lang !== "en" && lang !== "pa") return;
  await s.sb.from("profiles").update({ preferred_language: lang }).eq("id", s.userId);
  revalidatePath("/driver", "layout");
}

/** Message between a driver and dispatch. Drivers write to their own conversation; dispatch picks the driver. */
export async function sendMessage(input: { driverId?: string; orderId?: string | null; body?: string; documentId?: string | null; sentAt?: string | null }): Promise<ActionResult> {
  const s = await getSession();
  const fromDriver = Boolean(s.profile.driver_id);
  const driverId = fromDriver ? s.profile.driver_id! : input.driverId;
  if (!driverId) return { ok: false, error: "Choose a driver." };
  const body = (input.body ?? "").trim().slice(0, 4000) || null;
  if (!body && !input.documentId) return { ok: false, error: "Type a message." };
  const { error } = await s.sb.from("messages").insert({ driver_id: driverId, order_id: input.orderId || null, from_driver: fromDriver, body, document_id: input.documentId || null });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath(fromDriver ? "/driver/messages" : "/messages");
  return { ok: true };
}

/** Marks the other side's messages in a conversation as read (read receipts). */
export async function markConversationRead(driverId?: string): Promise<void> {
  const s = await getSession();
  const fromDriver = Boolean(s.profile.driver_id);
  const id = fromDriver ? s.profile.driver_id! : driverId;
  if (!id) return;
  await s.sb.from("messages").update({ read_at: new Date().toISOString() }).eq("driver_id", id).eq("from_driver", !fromDriver).is("read_at", null);
  await s.sb.from("notifications").update({ resolved_at: new Date().toISOString() })
    .eq("dedupe_key", fromDriver ? `msg-driver-${id}` : `msg-dispatch-${id}`).is("resolved_at", null);
}
