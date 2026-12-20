"use server";

import { redirect } from "next/navigation";
import { userClient } from "@/lib/supabase/server";

function safeNext(v: FormDataEntryValue | null) {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") ? s : "/";
}

export async function signIn(_: string | null, fd: FormData): Promise<string | null> {
  const sb = await userClient();
  const { error } = await sb.auth.signInWithPassword({
    email: String(fd.get("email") ?? "").trim(),
    password: String(fd.get("password") ?? ""),
  });
  if (error) return "Wrong email or password.";
  redirect(safeNext(fd.get("next")));
}

export async function sendReset(_: string | null, fd: FormData): Promise<string | null> {
  const sb = await userClient();
  const email = String(fd.get("email") ?? "").trim();
  if (!email) return "Enter your email first.";
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  await sb.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/confirm?next=/account` });
  return "If that email has an account, a reset link is on its way.";
}

export async function signOut() {
  const sb = await userClient();
  await sb.auth.signOut();
  redirect("/login");
}

/** Creates the very first account, which the database makes the owner. Refused once anyone has signed up. */
export async function createOwner(_: string | null, fd: FormData): Promise<string | null> {
  const sb = await userClient();
  const { data: needed } = await sb.rpc("setup_needed");
  if (!needed) return "The owner account already exists. Sign in instead.";
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const full_name = String(fd.get("full_name") ?? "").trim();
  if (!full_name) return "Enter your name.";
  if (password.length < 10) return "Use a password of at least 10 characters.";
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name }, emailRedirectTo: `${origin}/auth/confirm?next=/` } });
  if (error) return error.message;
  if (!data.session) return "Check your email and click the confirmation link, then sign in.";
  redirect("/");
}
