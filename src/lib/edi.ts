import type { ParsedRailRow, RailEvent } from "./rail";

/**
 * Reader for ANSI X12 rail status messages: 322 (terminal operations / intermodal ramp activity) and
 * 315 (status details). These are the files CN and CPKC send to customers set up for EDI.
 * Status codes follow CN's 322 implementation guide (4010); the code set can differ per customer profile,
 * so unknown codes are reported, never guessed.
 */

export const EDI_STATUS: Record<string, { type: RailEvent; label: string }> = {
  RL: { type: "in_transit", label: "Rail departure from origin ramp" },
  AL: { type: "in_transit", label: "Loaded on rail" },
  P: { type: "in_transit", label: "Departed intermediate rail location" },
  A: { type: "in_transit", label: "Arrived intermediate rail location" },
  J: { type: "in_transit", label: "Interchange delivered" },
  R: { type: "in_transit", label: "Interchange received" },
  VD: { type: "in_transit", label: "Vessel departure" },
  AR: { type: "arrived", label: "Rail arrival at destination ramp" },
  UR: { type: "arrived", label: "Unloaded from rail (grounded)" },
  NT: { type: "available", label: "Notified (available)" },
  AV: { type: "available", label: "Available for delivery" },
  OA: { type: "outgated", label: "Out-gate" },
  AF: { type: "outgated", label: "Picked up" },
  I: { type: "ingated", label: "In-gate" },
  B: { type: "on_hold", label: "Bad order" },
  CH: { type: "on_hold", label: "Customs hold" },
  G: { type: "hold_released", label: "Repaired / released from bad order" },
  CT: { type: "hold_released", label: "Customs released" },
};

const TZ_BY_CODE: Record<string, string> = {
  ET: "America/Toronto", ES: "America/Toronto", ED: "America/Toronto",
  CT: "America/Chicago", CS: "America/Chicago", CD: "America/Chicago",
  MT: "America/Denver", MS: "America/Denver", MD: "America/Denver",
  PT: "America/Los_Angeles", PS: "America/Los_Angeles", PD: "America/Los_Angeles",
  AT: "America/Halifax", AS: "America/Halifax", AD: "America/Halifax",
  NT: "America/St_Johns", UT: "UTC", GM: "UTC", Z: "UTC",
};
const TZ_BY_PROVINCE: Record<string, string> = {
  ON: "America/Toronto", QC: "America/Toronto", MB: "America/Winnipeg", SK: "America/Regina", AB: "America/Edmonton",
  BC: "America/Vancouver", NS: "America/Halifax", NB: "America/Halifax", PE: "America/Halifax", NL: "America/St_Johns",
  IL: "America/Chicago", MI: "America/Detroit", WA: "America/Los_Angeles", MN: "America/Chicago", TX: "America/Chicago",
};

function tzOffsetMs(utcMs: number, tz: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}

/** Converts a wall-clock time in a time zone to a UTC ISO string (DST-aware). */
export function zonedToUtc(date: string, time: string, tz: string): string | null {
  if (!/^\d{8}$/.test(date)) return null;
  const t = (time || "0000").padEnd(4, "0");
  const [y, mo, d, h, mi] = [date.slice(0, 4), date.slice(4, 6), date.slice(6, 8), t.slice(0, 2), t.slice(2, 4)].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let utc = guess - tzOffsetMs(guess, tz);
  utc = guess - tzOffsetMs(utc, tz);
  return new Date(utc).toISOString();
}

type Seg = string[];

/** Splits an interchange into transactions using the delimiters declared in its ISA header. */
export function splitX12(raw: string): { sets: { type: string; segs: Seg[] }[]; error?: string } {
  const text = raw.replace(/^\uFEFF/, "").trimStart();
  if (!text.startsWith("ISA")) return { sets: [], error: "Not an X12 EDI file (it should start with ISA)." };
  const el = text[3];
  let segTerm = text.length > 105 ? text[105] : "~";
  if (/[A-Za-z0-9 ]/.test(segTerm)) segTerm = "~";
  const parts = text.split(segTerm).map((s) => s.replace(/^[\r\n]+|[\r\n]+$/g, "")).filter(Boolean);
  const segs = (parts.length > 1 ? parts : text.split(/\r?\n/)).map((s) => s.trim().split(el));
  const sets: { type: string; segs: Seg[] }[] = [];
  let cur: { type: string; segs: Seg[] } | null = null;
  for (const s of segs) {
    if (s[0] === "ST") { cur = { type: s[1], segs: [] }; sets.push(cur); }
    else if (s[0] === "SE") cur = null;
    else if (cur) cur.segs.push(s);
  }
  if (!sets.length) return { sets, error: "No transactions (ST segments) found in the file." };
  return { sets };
}

export type EdiResult = { rows: ParsedRailRow[]; errors: { line: number; message: string }[]; ignored: Record<string, number>; types: Record<string, number> };

/** Reads 322 and 315 transactions into rail events. `company` is the railway the file came from, when known. */
export function parseRailEdi(raw: string, company: "CN" | "CPKC" | null): EdiResult {
  const { sets, error } = splitX12(raw);
  const out: EdiResult = { rows: [], errors: [], ignored: {}, types: {} };
  if (error) { out.errors.push({ line: 1, message: error }); return out; }
  const isa = raw.trimStart().split(raw.trimStart()[3]);
  const sender = (isa[6] ?? "").trim().toUpperCase();
  const fileCompany = company ?? (/^CN|CNRR|CNRU/.test(sender) ? "CN" : /^CP|CPRS|KCS/.test(sender) ? "CPKC" : null);

  sets.forEach((set, n) => {
    const line = n + 1;
    out.types[set.type] = (out.types[set.type] ?? 0) + 1;
    const get = (id: string) => set.segs.find((s) => s[0] === id);
    let code = "", date = "", time = "", tcode = "", city = "", prov = "", initial = "", number = "";
    if (set.type === "322") {
      const q5 = get("Q5"), n7 = get("N7");
      if (!q5 || !n7) { out.errors.push({ line, message: "322 without Q5 or N7 segment." }); return; }
      [code, date, time, tcode] = [q5[1], q5[2], q5[3], q5[4]];
      [city, prov] = [q5[6] ?? "", q5[7] ?? ""];
      [initial, number] = [n7[1], n7[2]];
    } else if (set.type === "315") {
      const b4 = get("B4");
      if (!b4) { out.errors.push({ line, message: "315 without B4 segment." }); return; }
      [code, date, time, initial, number] = [b4[3], b4[4], b4[5], b4[7], b4[8]];
      city = b4[6] ?? "";
      const r4 = set.segs.find((s) => s[0] === "R4" && ["5", "D"].includes(s[1])) ?? get("R4");
      if (r4) { city = r4[4] || city; prov = r4[8] ?? ""; }
      if (date?.length === 6) date = `20${date}`;
    } else {
      out.ignored[`Transaction ${set.type}`] = (out.ignored[`Transaction ${set.type}`] ?? 0) + 1;
      return;
    }
    const container = `${initial ?? ""}${number ?? ""}`.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^[A-Z]{4}[0-9]{6,7}$/.test(container)) { out.errors.push({ line, message: `"${initial}${number}" is not a container number.` }); return; }
    const st = EDI_STATUS[(code ?? "").toUpperCase()];
    if (!st) { const k = `Status ${code || "(blank)"}`; out.ignored[k] = (out.ignored[k] ?? 0) + 1; return; }
    const tz = TZ_BY_CODE[(tcode ?? "").toUpperCase()] ?? TZ_BY_PROVINCE[(prov ?? "").toUpperCase()] ?? "America/Toronto";
    const at = zonedToUtc(date ?? "", (time ?? "").slice(0, 4), tz);
    if (!at) { out.errors.push({ line, message: `Can't read the date "${date} ${time}".` }); return; }
    const refs = Object.fromEntries(set.segs.filter((s) => s[0] === "N9").map((s) => [s[1], s[2]]));
    const location = [city, prov].filter(Boolean).join(", ") || null;
    out.rows.push({
      line, container_number: container, event_type: st.type, event_at: at, location, eta: null, last_free_day: null,
      hold_reason: st.type === "on_hold" ? st.label : null, rail_company: fileCompany,
      raw: { transaction: set.type, status_code: code, status: st.label, time_code: tcode ?? "", ...refs },
    });
  });
  return out;
}
