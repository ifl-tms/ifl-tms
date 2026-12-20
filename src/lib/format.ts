// Display helpers. The business runs on America/Toronto time, 24-hour clock.
export const TZ = "America/Toronto";

const dtFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const dFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** "2026-12-20 18:05" in Toronto time, or "" */
export function fmtDateTime(v: string | Date | null | undefined): string {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(dtFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** "2026-12-20" in Toronto time. Plain date strings (YYYY-MM-DD) are returned as is. */
export function fmtDate(v: string | Date | null | undefined): string {
  if (!v) return "";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = typeof v === "string" ? new Date(v) : v;
  return Number.isNaN(d.getTime()) ? "" : dFmt.format(d);
}

/** Value for <input type="datetime-local"> in Toronto time. */
export function toLocalInput(v: string | null | undefined): string {
  return v ? fmtDateTime(v).replace(" ", "T") : "";
}

/** Offset of Toronto from UTC at a given instant, e.g. "-05:00". */
function torontoOffset(at: Date): string {
  const s = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" })
    .formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT-05:00";
  const m = s.match(/GMT([+-]\d{2}):?(\d{2})?/);
  return m ? `${m[1]}:${m[2] ?? "00"}` : "-05:00";
}

/** Parse "YYYY-MM-DDTHH:mm" (or with a space) typed in Toronto time into an ISO UTC string. */
export function fromLocalInput(v: string | null | undefined): string | null {
  if (!v) return null;
  const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})$/);
  if (!m) return null;
  const guess = new Date(`${m[1]}T${m[2]}:00Z`);
  let d = new Date(`${m[1]}T${m[2]}:00${torontoOffset(guess)}`);
  // Re-check the offset at the real instant (handles the DST changeover).
  d = new Date(`${m[1]}T${m[2]}:00${torontoOffset(d)}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function todayToronto(): string {
  return dFmt.format(new Date());
}

export function money(v: number | string | null | undefined, currency = "CAD"): string {
  if (v === null || v === undefined || v === "") return "";
  const n = typeof v === "string" ? Number(v) : v;
  if (Number.isNaN(n)) return "";
  return `${n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency === "USD" ? " USD" : ""}`;
}

export function minutesToHM(m: number | null | undefined): string {
  if (m === null || m === undefined) return "";
  const h = Math.floor(m / 60);
  return `${h}:${String(m % 60).padStart(2, "0")}`;
}

export function titleCase(s: string | null | undefined): string {
  return (s ?? "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Days from today (Toronto) until a YYYY-MM-DD date. Negative when past. */
export function daysUntil(date: string | null | undefined): number | null {
  if (!date) return null;
  const a = Date.parse(`${todayToronto()}T00:00:00Z`);
  const b = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}
