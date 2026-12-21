import { validContainerCheckDigit } from "./orders";

export type ExtractedField = { value: string | null; evidence: string | null; confidence: number };
type Kind = "text" | "date" | "datetime" | "number" | "container" | "bool" | { enum: string[] };

export const INTAKE_FIELDS: { key: string; label: string; hint: string; kind: Kind }[] = [
  { key: "customer_name", label: "Customer", hint: "The company asking IFL to move the load (the shipper, broker or forwarder sending the request).", kind: "text" },
  { key: "customer_reference", label: "Customer reference #", hint: "The customer's PO, load or reference number.", kind: "text" },
  { key: "carrier_confirmation_number", label: "Carrier confirmation #", hint: "The confirmation or load tender number given to the carrier.", kind: "text" },
  { key: "load_type", label: "Load type", hint: "import, export, domestic or trailer.", kind: { enum: ["import", "export", "domestic", "trailer"] } },
  { key: "rail_company", label: "Rail company", hint: "CN or CPKC (Canadian Pacific Kansas City / CP) if the container moves through a rail ramp.", kind: { enum: ["CN", "CPKC"] } },
  { key: "container_number", label: "Container #", hint: "Container number, 4 letters and 7 digits.", kind: "container" },
  { key: "container_size", label: "Container size", hint: "20, 40, 45 or 53.", kind: { enum: ["20", "40", "45", "53"] } },
  { key: "pickup_number", label: "Pickup #", hint: "Pickup or release number at the terminal.", kind: "text" },
  { key: "booking_number", label: "Booking #", hint: "Steamship line booking number (usually exports).", kind: "text" },
  { key: "seal_number", label: "Seal #", hint: "Seal number.", kind: "text" },
  { key: "vessel", label: "Vessel", hint: "Vessel name and voyage.", kind: "text" },
  { key: "weight_kg", label: "Weight (kg)", hint: "Cargo weight in kilograms.", kind: "number" },
  { key: "is_hazmat", label: "Hazmat", hint: "true only if the document says the load is dangerous goods / hazmat; false only if it says it is not.", kind: "bool" },
  { key: "commodity", label: "Commodity", hint: "What is being shipped.", kind: "text" },
  { key: "pickup_location", label: "Pickup location", hint: "Where the container or trailer is picked up (terminal, ramp or address).", kind: "text" },
  { key: "delivery_location", label: "Delivery location", hint: "Where it is delivered (consignee name and address).", kind: "text" },
  { key: "empty_return_location", label: "Empty return", hint: "Where the empty container goes back.", kind: "text" },
  { key: "pickup_appointment", label: "Pickup appointment", hint: "Pickup date and time.", kind: "datetime" },
  { key: "delivery_appointment", label: "Delivery appointment", hint: "Delivery date and time.", kind: "datetime" },
  { key: "last_free_day", label: "Last free day", hint: "Last free day / LFD at the terminal.", kind: "date" },
  { key: "base_rate", label: "Rate", hint: "The agreed line-haul / base rate for the move, before fuel and extras.", kind: "number" },
  { key: "currency", label: "Currency", hint: "CAD or USD, only if stated.", kind: { enum: ["CAD", "USD"] } },
  { key: "special_instructions", label: "Special instructions", hint: "Delivery notes, requirements or instructions for the driver.", kind: "text" },
];

const norm = (s: string) => s.toLowerCase().replace(/[\s,]+/g, " ").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim();
const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Normalises proposed values and checks them against the source text.
 * source = null means the source could not be read as text (a PDF with no email body), so quotes can't be verified.
 */
export function checkExtraction(raw: Record<string, ExtractedField>, source: string | null) {
  const extracted: Record<string, string | null> = {};
  const fieldConfidence: Record<string, number> = {};
  const warnings: string[] = [];
  const src = source ? norm(source) : null;
  const srcCompact = source ? compact(source) : null;

  for (const f of INTAKE_FIELDS) {
    const r = raw[f.key];
    let value = r?.value?.trim() || null;
    let conf = Math.max(0, Math.min(1, Number(r?.confidence ?? 0)));
    if (!value) { extracted[f.key] = null; continue; }

    // Normalise and validate by kind.
    const k = f.kind;
    if (k === "container") {
      value = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!/^[A-Z]{4}[0-9]{7}$/.test(value)) { warnings.push(`${f.label} "${value}" is not a valid container number.`); conf = Math.min(conf, 0.2); }
      else if (!validContainerCheckDigit(value)) { warnings.push(`${f.label} ${value} fails the check digit. Check for a typo.`); conf = Math.min(conf, 0.4); }
    } else if (k === "number") {
      const n = Number(value.replace(/[^0-9.\-]/g, ""));
      if (!Number.isFinite(n) || n < 0) { warnings.push(`${f.label} "${value}" is not a number.`); value = null; }
      else value = String(n);
    } else if (k === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) { warnings.push(`${f.label} "${value}" is not a date.`); value = null; }
    } else if (k === "datetime") {
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) { warnings.push(`${f.label} has a date but no time; 00:00 was not assumed.`); conf = Math.min(conf, 0.5); }
      else if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) { warnings.push(`${f.label} "${value}" is not a date and time.`); value = null; }
    } else if (k === "bool") {
      value = /^(true|yes|y)$/i.test(value) ? "true" : /^(false|no|n)$/i.test(value) ? "false" : null;
    } else if (typeof k === "object") {
      const hit = k.enum.find((e) => e.toLowerCase() === value!.toLowerCase() || (e === "CPKC" && /^(cp|cpr|cpkc|canadian pacific)/i.test(value!)));
      if (!hit) { warnings.push(`${f.label} "${value}" isn't one of ${k.enum.join(", ")}.`); value = null; }
      else value = hit;
    }
    if (!value) { extracted[f.key] = null; continue; }

    // Verify against the source: the quote must be in the document, and literal values must be in the quote or the document.
    if (src && srcCompact) {
      const ev = r?.evidence ? norm(r.evidence) : "";
      const quoteFound = ev.length > 0 && src.includes(ev);
      const literal = k === "container" || f.key.endsWith("_number") || f.key.endsWith("_reference") || f.key === "customer_reference";
      const valueFound = srcCompact.includes(compact(value));
      if (!quoteFound) { conf = Math.min(conf, literal && valueFound ? 0.6 : 0.3); }
      if (literal && !valueFound) {
        warnings.push(`${f.label} "${value}" does not appear in the message. Treat it as a guess.`);
        conf = Math.min(conf, 0.1);
      }
    } else {
      conf = Math.min(conf, 0.7); // could not verify against text (PDF only)
    }
    extracted[f.key] = value;
    fieldConfidence[f.key] = Math.round(conf * 100) / 100;
  }

  if (!source) warnings.push("Read from a PDF only, so values could not be checked against the text. Compare with the document before booking.");
  if (!extracted.customer_name) warnings.push("No customer found. Choose the customer when you create the order.");
  if (!extracted.container_number && extracted.load_type !== "trailer" && extracted.load_type !== "domestic") warnings.push("No container number found.");

  const vals = Object.values(fieldConfidence);
  const coverage = Math.min(1, vals.length / 6);
  const overall = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * coverage * 1000) / 1000 : 0;
  return { extracted, fieldConfidence, overall, warnings };
}
