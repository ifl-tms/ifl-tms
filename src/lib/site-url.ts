import "server-only";
import { headers } from "next/headers";

/** Public address of the app for links in emails: NEXT_PUBLIC_SITE_URL, else Vercel's production domain, else the request's own host. */
export async function siteUrl(): Promise<string> {
  const set = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (set) return set;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : "";
}
