import "server-only";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Permission } from "@/lib/permissions";

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = () => process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

/** Supabase client acting as the signed-in user. Row-level security always applies. */
export async function userClient() {
  const store = await cookies();
  return createServerClient(url(), anon(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a Server Component; the proxy refreshes the session instead.
        }
      },
    },
  });
}

export type Db = Awaited<ReturnType<typeof userClient>>;

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role_id: string;
  active: boolean;
  driver_id: string | null;
  customer_id: string | null;
  preferred_language: string;
};

export type Session = {
  sb: Db;
  userId: string;
  profile: Profile;
  perms: Set<Permission>;
  can: (p: Permission) => boolean;
};

/** Current user, profile and permissions (cached for the request). Redirects to /login when signed out. */
export const getSession = cache(async (): Promise<Session> => {
  const sb = await userClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect("/login");
  const [{ data: profile }, { data: perms }] = await Promise.all([
    sb.from("profiles").select("id,email,full_name,role_id,active,driver_id,customer_id,preferred_language").eq("id", data.user.id).single(),
    sb.rpc("my_permissions"),
  ]);
  if (!profile) redirect("/login?e=profile");
  const set = new Set<Permission>(((perms as string[] | null) ?? []) as Permission[]);
  return { sb, userId: data.user.id, profile: profile as Profile, perms: set, can: (p) => set.has(p) };
});

/** Same as getSession, but sends the user to the dashboard with a message if they lack a permission. */
export async function requirePerm(p: Permission): Promise<Session> {
  const s = await getSession();
  if (!s.can(p)) redirect(`/?denied=${encodeURIComponent(p)}`);
  return s;
}

/**
 * Service-role client: bypasses row-level security. Server-only, used for
 * inviting users and background jobs. Never import this into client code.
 */
export function serviceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return createClient(url(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const DOCUMENTS_BUCKET = "documents";
