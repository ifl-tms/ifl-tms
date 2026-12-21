import { fromLocalInput } from "./format";

export const RAIL_EVENTS = ["in_transit", "arrived", "available", "on_hold", "hold_released", "lfd_set", "outgated", "ingated", "other"] as const;
export type RailEvent = (typeof RAIL_EVENTS)[number];

export const RAIL_EVENT_LABEL: Record<RailEvent, string> = {
  in_transit: "In transit", arrived: "Arrived at terminal", available: "Available for pickup", on_hold: "On hold",
  hold_released: "Hold released", lfd_set: "Last free day set", outgated: "Outgated (picked up)", ingated: "Ingated", other: "Other",
};
export const RAIL_EVENT_TONE: Record<RailEvent, string> = {
  in_transit: "bg-sky-100 text-sky-800", arrived: "bg-indigo-100 text-indigo-800", available: "bg-green-100 text-green-800",
  on_hold: "bg-red-100 text-red-800", hold_released: "bg-emerald-100 text-emerald-800", lfd_set: "bg-amber-100 text-amber-800",
  outgated: "bg-slate-200 text-slate-700", ingated: "bg-slate-200 text-slate-700", other: "bg-slate-100 text-slate-700",
};

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", q = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

const HEADERS: Record<string, RegExp> = {
  container: /^(container|container ?(no|number|#|id)|equipment( ?(id|no|number|initial.*))?|unit( ?(no|number))?|cntr)$/i,
  event: /^(event|event ?(type|code|description|name)|status|last ?event|activity|description)$/i,
  date: /^(event ?(date|time|date ?time|timestamp)|date ?time|date|timestamp|time ?stamp|reported)$/i,
  time: /^(time|event ?time)$/i,
  location: /^(location|event ?location|terminal|ramp|city|current ?location|station)$/i,
  eta: /^(eta|estimated ?(arrival|time of arrival)|eta ?date)$/i,
  lfd: /^(lfd|last ?free ?(day|date)|free ?time ?expir(y|es)|storage ?start)$/i,
  hold: /^(hold|hold ?(reason|type|status)|customs ?hold)$/i,
  company: /^(rail(road|way)?|carrier|rail ?company|scac)$/i,
};

/** Maps a railway status description to one of our event types; null when it can't tell. */
export function classifyRailStatus(text: string): RailEvent | null {
  const t = text.toLowerCase();
  if (/release.*hold|hold.*(release|clear|lift)|cleared/.test(t)) return "hold_released";
  if (/hold|customs|cbsa|inspection|stop/.test(t)) return "on_hold";
  if (/out ?gate|outgate|depart.*terminal|picked up|delivered to (customer|trucker)|gate out/.test(t)) return "outgated";
  if (/in ?gate|ingate|gate in|received/.test(t)) return "ingated";
  if (/available|grounded|ready for pick|notif(y|ied)|deramp|unloaded/.test(t)) return "available";
  if (/arriv|at terminal|placed|yard/.test(t)) return "arrived";
  if (/transit|depart|en route|enroute|loaded on|on train|moving/.test(t)) return "in_transit";
  if (/last free|lfd|storage/.test(t)) return "lfd_set";
  return null;
}

/** Parses a date or date-time written in Toronto local time (ISO, YYYY/MM/DD, MM/DD/YYYY, with optional HH:MM). */
export function parseLocalDateTime(v: string, time?: string): string | null {
  const s = `${v.trim()}${time ? " " + time.trim() : ""}`.replace(/\s+/g, " ");
  if (!s) return null;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))) return new Date(s).toISOString();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  let y: string, mo: string, d: string, hh = "00", mm = "00";
  if (m) { [, y, mo, d] = m; if (m[4]) { hh = m[4]; mm = m[5]; } }
  else {
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: (\d{1,2}):(\d{2})(?::\d{2})?(?: ?([AaPp][Mm]))?)?$/);
    if (!m) return null;
    [, mo, d, y] = m;
    if (m[4]) {
      let h = Number(m[4]);
      if (m[6]) { const pm = /p/i.test(m[6]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
      hh = String(h); mm = m[5];
    }
  }
  const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}T${hh.padStart(2, "0")}:${mm}`;
  if (Number(mo) > 12 || Number(d) > 31 || Number(hh) > 23) return null;
  return fromLocalInput(iso);
}

export type ParsedRailRow = {
  line: number; container_number: string; event_type: RailEvent; event_at: string; location: string | null;
  eta: string | null; last_free_day: string | null; hold_reason: string | null; rail_company: "CN" | "CPKC" | null; raw: Record<string, string>;
};

/** Reads a CSV exported from the CN or CPKC customer portal (or any similar file) into rail events. */
export function parseRailCsv(text: string, defaultCompany: "CN" | "CPKC" | null): { rows: ParsedRailRow[]; errors: { line: number; message: string }[]; columns: Record<string, string | null> } {
  const table = parseCsv(text);
  const errors: { line: number; message: string }[] = [];
  if (table.length < 2) return { rows: [], errors: [{ line: 1, message: "The file has no data rows." }], columns: {} };
  const header = table[0].map((h) => h.trim());
  const idx: Record<string, number> = {};
  for (const [key, re] of Object.entries(HEADERS)) {
    const i = header.findIndex((h) => re.test(h.replace(/[_.]/g, " ").trim()));
    if (i >= 0) idx[key] = i;
  }
  const columns = Object.fromEntries(Object.keys(HEADERS).map((k) => [k, idx[k] !== undefined ? header[idx[k]] : null]));
  if (idx.container === undefined) return { rows: [], errors: [{ line: 1, message: `No container column found. Columns in the file: ${header.join(", ")}` }], columns };
  if (idx.date === undefined) return { rows: [], errors: [{ line: 1, message: "No event date column found." }], columns };

  const rows: ParsedRailRow[] = [];
  table.slice(1).forEach((r, n) => {
    const line = n + 2;
    const get = (k: string) => (idx[k] !== undefined ? (r[idx[k]] ?? "").trim() : "");
    const raw = Object.fromEntries(header.map((h, i) => [h || `col${i + 1}`, (r[i] ?? "").trim()]));
    const container = get("container").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^[A-Z]{4}[0-9]{6,7}$/.test(container)) { errors.push({ line, message: `"${get("container")}" is not a container number.` }); return; }
    const eventAt = parseLocalDateTime(get("date"), idx.time !== undefined && idx.time !== idx.date ? get("time") : undefined);
    if (!eventAt) { errors.push({ line, message: `Can't read the date "${get("date")}".` }); return; }
    const hold = get("hold");
    const holdActive = hold && !/^(no|none|n|false|0|-|released|clear(ed)?)$/i.test(hold);
    let type = classifyRailStatus(get("event"));
    if (!type && holdActive) type = "on_hold";
    if (!type) { errors.push({ line, message: `Can't tell what "${get("event") || "(blank)"}" means. Rows like this are skipped.` }); return; }
    const lfdIso = get("lfd") ? parseLocalDateTime(get("lfd")) : null;
    const comp = get("company").toUpperCase();
    rows.push({
      line, container_number: container, event_type: type, event_at: eventAt, location: get("location") || null,
      eta: get("eta") ? parseLocalDateTime(get("eta")) : null,
      last_free_day: lfdIso ? new Date(lfdIso).toLocaleDateString("en-CA", { timeZone: "America/Toronto" }) : null,
      hold_reason: holdActive ? hold : type === "on_hold" ? get("event") : null,
      rail_company: comp.startsWith("CN") ? "CN" : /^(CP|CPKC|CPRS|KCS)/.test(comp) ? "CPKC" : defaultCompany,
      raw,
    });
  });
  return { rows, errors, columns };
}
