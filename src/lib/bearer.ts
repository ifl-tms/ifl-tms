import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/** Constant-time check of an `Authorization: Bearer …` header against a secret. False when the secret is unset or short. */
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 24 || !header?.startsWith("Bearer ")) return false;
  const a = createHash("sha256").update(header.slice(7).trim()).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}
