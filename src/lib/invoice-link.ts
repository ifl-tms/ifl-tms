import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// Secure, unguessable links to view one invoice without signing in (used in emails and reminders).
const secret = () => process.env.INVOICE_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const sign = (id: string) => createHmac("sha256", secret()).update(`invoice:${id}`).digest("base64url").slice(0, 32);

export function invoiceToken(id: string): string | null {
  return secret() ? `${id}.${sign(id)}` : null;
}

export function invoiceIdFromToken(token: string): string | null {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/i.exec(token);
  if (!m || !secret()) return null;
  const a = Buffer.from(sign(m[1])), b = Buffer.from(m[2]);
  return a.length === b.length && timingSafeEqual(a, b) ? m[1] : null;
}
