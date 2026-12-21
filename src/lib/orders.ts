// Order model shared by the dispatch board, order pages and exports.
import { fmtDate, fmtDateTime, minutesToHM, titleCase } from "@/lib/format";
import { RAIL_EVENT_LABEL, type RailEvent } from "@/lib/rail";

export const ORDER_STATUSES = [
  "upcoming", "available", "to_dispatch", "assigned", "in_transit", "at_terminal", "at_customer",
  "delivered", "empty_return_pending", "completed", "on_hold", "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  upcoming: "Upcoming (rail)",
  available: "Available",
  to_dispatch: "To dispatch",
  assigned: "Assigned",
  in_transit: "In transit",
  at_terminal: "Waiting at terminal",
  at_customer: "Waiting at customer",
  delivered: "Delivered",
  empty_return_pending: "Empty return pending",
  completed: "Completed",
  on_hold: "On hold",
  cancelled: "Cancelled",
};

export const STATUS_TONE: Record<OrderStatus, string> = {
  upcoming: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  available: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  to_dispatch: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  assigned: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200",
  in_transit: "bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200",
  at_terminal: "bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200",
  at_customer: "bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200",
  delivered: "bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200",
  empty_return_pending: "bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200",
  completed: "bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200",
  on_hold: "bg-yellow-100 text-yellow-900 dark:bg-yellow-900/50 dark:text-yellow-100",
  cancelled: "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200",
};

export const LOAD_TYPES = ["import", "export", "domestic", "trailer"] as const;
export const RAIL_COMPANIES = ["CN", "CPKC"] as const;
export const CONTAINER_SIZES = ["20", "40", "45", "53"] as const;
export const CONTAINER_TYPES = ["dry", "high_cube", "reefer", "flat_rack", "open_top", "tank", "other"] as const;
export const INVOICE_STATUSES = ["not_ready", "ready", "draft", "sent", "partially_paid", "paid", "disputed", "exception"] as const;
export const DOCUMENT_STATUSES = ["missing", "partial", "complete"] as const;

const OPEN: OrderStatus[] = ["upcoming", "available", "to_dispatch", "assigned", "in_transit", "at_terminal", "at_customer", "delivered", "empty_return_pending"];

// ---------------------------------------------------------------------------
// Dispatch board tabs
// ---------------------------------------------------------------------------
export type TabFilter = {
  status?: OrderStatus[];
  load_type?: string[];
  rail_company?: string;
  invoice_status?: string[];
};

export const TABS: { id: string; label: string; filter: TabFilter }[] = [
  { id: "all-open", label: "All open", filter: { status: OPEN } },
  { id: "upcoming-cn", label: "Upcoming imports – CN", filter: { status: ["upcoming"], rail_company: "CN" } },
  { id: "upcoming-cpkc", label: "Upcoming imports – CPKC", filter: { status: ["upcoming"], rail_company: "CPKC" } },
  { id: "available", label: "Available containers", filter: { status: ["available"] } },
  { id: "export", label: "Export containers", filter: { load_type: ["export"], status: OPEN } },
  { id: "to-dispatch", label: "Orders to dispatch", filter: { status: ["to_dispatch"] } },
  { id: "assigned", label: "Assigned", filter: { status: ["assigned"] } },
  { id: "in-transit", label: "In transit", filter: { status: ["in_transit"] } },
  { id: "at-terminal", label: "Waiting at terminal", filter: { status: ["at_terminal"] } },
  { id: "at-customer", label: "Waiting at customer", filter: { status: ["at_customer"] } },
  { id: "delivered", label: "Delivered", filter: { status: ["delivered"] } },
  { id: "empty-return", label: "Empty return pending", filter: { status: ["empty_return_pending"] } },
  { id: "completed", label: "Completed", filter: { status: ["completed"] } },
  { id: "accounting", label: "Ready for accounting", filter: { status: ["completed"], invoice_status: ["ready", "draft", "exception"] } },
  { id: "cancelled-hold", label: "Cancelled & on hold", filter: { status: ["cancelled", "on_hold"] } },
];

export function tabById(id: string | undefined) {
  return TABS.find((t) => t.id === id) ?? TABS[0];
}

// ---------------------------------------------------------------------------
// Rows as returned by ORDER_SELECT
// ---------------------------------------------------------------------------
export type TruckFix = { location_text: string | null; latitude: number; longitude: number; speed_kmh: number | null; located_at: string } | null;
type Ref = { id: string; name?: string; unit_number?: string; first_name?: string; last_name?: string; legal_name?: string; full_name?: string; fix?: TruckFix } | null;

export type OrderRow = {
  id: string;
  order_number: string;
  version: number;
  customer_id: string;
  customer_reference: string | null;
  carrier_confirmation_number: string | null;
  load_type: string;
  rail_company: string | null;
  rail_status: string | null;
  rail_location: string | null;
  rail_updated_at: string | null;
  rail_hold_reason: string | null;
  driver_step: string | null;
  driver_step_at: string | null;
  driver_eta: string | null;
  waiting_reason: string | null;
  last_driver_update_at: string | null;
  container_number: string | null;
  container_size: string | null;
  container_type: string | null;
  pickup_number: string | null;
  booking_number: string | null;
  seal_number: string | null;
  vessel: string | null;
  weight_kg: number | null;
  pickup_location_id: string | null;
  delivery_location_id: string | null;
  empty_return_location_id: string | null;
  pickup_appointment: string | null;
  delivery_appointment: string | null;
  empty_return_appointment: string | null;
  estimated_arrival: string | null;
  last_free_day: string | null;
  arrived_pickup_at: string | null;
  departed_pickup_at: string | null;
  arrived_delivery_at: string | null;
  departed_delivery_at: string | null;
  empty_returned_at: string | null;
  completed_at: string | null;
  terminal_wait_minutes: number | null;
  customer_wait_minutes: number | null;
  driver_id: string | null;
  truck_id: string | null;
  chassis_id: string | null;
  trailer_id: string | null;
  dispatcher_id: string | null;
  currency: string;
  base_rate: number | null;
  fuel_surcharge_pct: number | null;
  fuel_surcharge_amount: number;
  additional_charges: number;
  pending_charges: number;
  total_revenue: number;
  status: OrderStatus;
  documents_status: string;
  invoice_status: string;
  hold_reason: string | null;
  cancel_reason: string | null;
  notes: string | null;
  special_instructions: string | null;
  custom_fields: Record<string, string>;
  created_at: string;
  updated_at: string;
  customer: Ref;
  driver: Ref;
  truck: Ref;
  chassis: Ref;
  trailer: Ref;
  pickup: Ref;
  delivery: Ref;
  empty_return: Ref;
  dispatcher: Ref;
};

export const ORDER_SELECT = `*,
  customer:customers!orders_customer_id_fkey(id,legal_name),
  driver:drivers!orders_driver_id_fkey(id,first_name,last_name),
  truck:equipment!orders_truck_id_fkey(id,unit_number,fix:vehicle_locations(location_text,latitude,longitude,speed_kmh,located_at)),
  chassis:equipment!orders_chassis_id_fkey(id,unit_number),
  trailer:equipment!orders_trailer_id_fkey(id,unit_number),
  pickup:locations!orders_pickup_location_id_fkey(id,name),
  delivery:locations!orders_delivery_location_id_fkey(id,name),
  empty_return:locations!orders_empty_return_location_id_fkey(id,name),
  dispatcher:profiles!orders_dispatcher_id_fkey(id,full_name)`;

// ---------------------------------------------------------------------------
// Board columns
// ---------------------------------------------------------------------------
export type RefKind = "customer" | "driver" | "truck" | "chassis" | "trailer" | "location" | "dispatcher";
export type ColumnType = "text" | "upper" | "number" | "money" | "percent" | "datetime" | "date" | "enum" | "ref" | "minutes" | "readonly";

export type ColumnDef = {
  key: string;
  label: string;
  width: number;
  type: ColumnType;
  field?: keyof OrderRow; // the database column edited by this cell
  ref?: RefKind;
  options?: readonly string[];
  rates?: boolean; // needs dispatch.rates
  get: (o: OrderRow) => string;
};

/** "Brampton, ON · 2026-12-21 14:05" style text for a truck's last Samsara position. */
export function truckFixText(f: TruckFix | undefined): string {
  if (!f) return "";
  const where = f.location_text || `${Number(f.latitude).toFixed(4)}, ${Number(f.longitude).toFixed(4)}`;
  return `${where} · ${fmtDateTime(f.located_at)}${f.speed_kmh && f.speed_kmh > 3 ? ` · ${Math.round(f.speed_kmh)} km/h` : ""}`;
}

/** English labels for the driver app steps, for dispatch screens. */
export const DRIVER_STEP_LABEL: Record<string, string> = {
  accepted: "1 Accepted", leaving_for_pickup: "2 Leaving for pickup", arrived_pickup: "3 Arrived pickup", checked_in_pickup: "4 Checked in",
  waiting_pickup: "5 Waiting at pickup", loaded: "7 Loaded", leaving_for_delivery: "8 Leaving for delivery", arrived_delivery: "9 Arrived delivery",
  unloading: "10 Unloading", delivered: "11 Delivered", leaving_for_empty_return: "12 Leaving for empty return", empty_returned: "13 Empty returned", completed: "14 Completed",
};

const driverName = (r: Ref) => (r ? `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() : "");
const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const m2 = (v: number | null | undefined) => (v === null || v === undefined ? "" : Number(v).toFixed(2));

export const COLUMNS: ColumnDef[] = [
  { key: "order_number", label: "Order #", width: 96, type: "readonly", get: (o) => o.order_number },
  { key: "customer", label: "Customer", width: 170, type: "ref", ref: "customer", field: "customer_id", get: (o) => o.customer?.legal_name ?? "" },
  { key: "customer_reference", label: "Customer ref #", width: 120, type: "text", field: "customer_reference", get: (o) => o.customer_reference ?? "" },
  { key: "carrier_confirmation_number", label: "Carrier conf #", width: 120, type: "text", field: "carrier_confirmation_number", get: (o) => o.carrier_confirmation_number ?? "" },
  { key: "load_type", label: "Load type", width: 92, type: "enum", options: LOAD_TYPES, field: "load_type", get: (o) => titleCase(o.load_type) },
  { key: "rail_company", label: "Rail", width: 70, type: "enum", options: RAIL_COMPANIES, field: "rail_company", get: (o) => o.rail_company ?? "" },
  { key: "container_number", label: "Container #", width: 120, type: "upper", field: "container_number", get: (o) => o.container_number ?? "" },
  { key: "rail_status", label: "Rail status", width: 160, type: "readonly",
    get: (o) => (o.rail_status ? [RAIL_EVENT_LABEL[o.rail_status as RailEvent] ?? titleCase(o.rail_status), o.rail_hold_reason, o.rail_location].filter(Boolean).join(" · ") : "") },
  { key: "container_size", label: "Size", width: 56, type: "enum", options: CONTAINER_SIZES, field: "container_size", get: (o) => (o.container_size ? `${o.container_size}'` : "") },
  { key: "pickup_number", label: "Pickup #", width: 110, type: "text", field: "pickup_number", get: (o) => o.pickup_number ?? "" },
  { key: "booking_number", label: "Booking #", width: 110, type: "text", field: "booking_number", get: (o) => o.booking_number ?? "" },
  { key: "seal_number", label: "Seal #", width: 100, type: "text", field: "seal_number", get: (o) => o.seal_number ?? "" },
  { key: "chassis", label: "Chassis #", width: 96, type: "ref", ref: "chassis", field: "chassis_id", get: (o) => o.chassis?.unit_number ?? "" },
  { key: "truck", label: "Truck #", width: 84, type: "ref", ref: "truck", field: "truck_id", get: (o) => o.truck?.unit_number ?? "" },
  { key: "truck_location", label: "Truck location", width: 200, type: "readonly", get: (o) => truckFixText(o.truck?.fix) },
  { key: "trailer", label: "Trailer #", width: 90, type: "ref", ref: "trailer", field: "trailer_id", get: (o) => o.trailer?.unit_number ?? "" },
  { key: "driver", label: "Driver", width: 140, type: "ref", ref: "driver", field: "driver_id", get: (o) => driverName(o.driver) },
  { key: "pickup", label: "Pickup location", width: 170, type: "ref", ref: "location", field: "pickup_location_id", get: (o) => o.pickup?.name ?? "" },
  { key: "delivery", label: "Delivery location", width: 170, type: "ref", ref: "location", field: "delivery_location_id", get: (o) => o.delivery?.name ?? "" },
  { key: "empty_return", label: "Empty return", width: 160, type: "ref", ref: "location", field: "empty_return_location_id", get: (o) => o.empty_return?.name ?? "" },
  { key: "pickup_appointment", label: "Pickup appt", width: 132, type: "datetime", field: "pickup_appointment", get: (o) => fmtDateTime(o.pickup_appointment) },
  { key: "delivery_appointment", label: "Delivery appt", width: 132, type: "datetime", field: "delivery_appointment", get: (o) => fmtDateTime(o.delivery_appointment) },
  { key: "empty_return_appointment", label: "Empty return appt", width: 132, type: "datetime", field: "empty_return_appointment", get: (o) => fmtDateTime(o.empty_return_appointment) },
  { key: "last_free_day", label: "Last free day", width: 104, type: "date", field: "last_free_day", get: (o) => fmtDate(o.last_free_day) },
  { key: "estimated_arrival", label: "ETA", width: 132, type: "datetime", field: "estimated_arrival", get: (o) => fmtDateTime(o.estimated_arrival) },
  { key: "arrived_delivery_at", label: "Actual arrival", width: 132, type: "datetime", field: "arrived_delivery_at", get: (o) => fmtDateTime(o.arrived_delivery_at) },
  { key: "departed_delivery_at", label: "Actual departure", width: 132, type: "datetime", field: "departed_delivery_at", get: (o) => fmtDateTime(o.departed_delivery_at) },
  { key: "arrived_pickup_at", label: "Arrived pickup", width: 132, type: "datetime", field: "arrived_pickup_at", get: (o) => fmtDateTime(o.arrived_pickup_at) },
  { key: "departed_pickup_at", label: "Departed pickup", width: 132, type: "datetime", field: "departed_pickup_at", get: (o) => fmtDateTime(o.departed_pickup_at) },
  { key: "empty_returned_at", label: "Empty returned", width: 132, type: "datetime", field: "empty_returned_at", get: (o) => fmtDateTime(o.empty_returned_at) },
  { key: "terminal_wait_minutes", label: "Terminal wait", width: 92, type: "minutes", get: (o) => minutesToHM(o.terminal_wait_minutes) },
  { key: "customer_wait_minutes", label: "Customer wait", width: 96, type: "minutes", get: (o) => minutesToHM(o.customer_wait_minutes) },
  { key: "base_rate", label: "Base rate", width: 92, type: "money", field: "base_rate", rates: true, get: (o) => m2(o.base_rate) },
  { key: "fuel_surcharge_pct", label: "FSC %", width: 64, type: "percent", field: "fuel_surcharge_pct", rates: true, get: (o) => num(o.fuel_surcharge_pct) },
  { key: "fuel_surcharge_amount", label: "Fuel surcharge", width: 100, type: "readonly", rates: true, get: (o) => m2(o.fuel_surcharge_amount) },
  { key: "additional_charges", label: "Add'l charges", width: 100, type: "readonly", rates: true, get: (o) => m2(o.additional_charges) + (o.pending_charges > 0 ? ` (+${m2(o.pending_charges)} pending)` : "") },
  { key: "total_revenue", label: "Total revenue", width: 104, type: "readonly", rates: true, get: (o) => m2(o.total_revenue) },
  { key: "currency", label: "Cur.", width: 56, type: "enum", options: ["CAD", "USD"], field: "currency", rates: true, get: (o) => o.currency },
  { key: "driver_update", label: "Driver update", width: 190, type: "readonly",
    get: (o) => (o.driver_step ? `${DRIVER_STEP_LABEL[o.driver_step] ?? o.driver_step}${o.waiting_reason ? ` (${o.waiting_reason.replace(/_/g, " ")})` : ""} · ${fmtDateTime(o.driver_step_at).slice(11)}${o.driver_eta ? ` · ETA ${fmtDateTime(o.driver_eta).slice(11)}` : ""}` : "") },
  { key: "status", label: "Load status", width: 150, type: "enum", options: ORDER_STATUSES, field: "status", get: (o) => STATUS_LABEL[o.status] },
  { key: "documents_status", label: "Documents", width: 90, type: "readonly", get: (o) => titleCase(o.documents_status) },
  { key: "invoice_status", label: "Invoice", width: 100, type: "readonly", get: (o) => titleCase(o.invoice_status) },
  { key: "dispatcher", label: "Dispatcher", width: 120, type: "ref", ref: "dispatcher", field: "dispatcher_id", get: (o) => o.dispatcher?.full_name ?? "" },
  { key: "vessel", label: "Vessel", width: 120, type: "text", field: "vessel", get: (o) => o.vessel ?? "" },
  { key: "weight_kg", label: "Weight (kg)", width: 92, type: "number", field: "weight_kg", get: (o) => num(o.weight_kg) },
  { key: "notes", label: "Notes", width: 220, type: "text", field: "notes", get: (o) => o.notes ?? "" },
];

export const COLUMN_BY_KEY = new Map(COLUMNS.map((c) => [c.key, c]));

export const DEFAULT_VISIBLE = [
  "order_number", "customer", "customer_reference", "load_type", "rail_company", "container_number", "container_size",
  "pickup_number", "booking_number", "driver", "truck", "chassis", "pickup", "delivery", "pickup_appointment",
  "delivery_appointment", "last_free_day", "status", "base_rate", "total_revenue", "documents_status", "invoice_status", "notes",
];

/** One column in a saved layout. Custom columns use keys like "custom:reefer_temp". */
export type LayoutColumn = { key: string; label?: string; width?: number; hidden?: boolean };
export type BoardLayout = { columns: LayoutColumn[] };

export function defaultLayout(): BoardLayout {
  const visible = new Set(DEFAULT_VISIBLE);
  return {
    columns: [
      ...DEFAULT_VISIBLE.map((key) => ({ key })),
      ...COLUMNS.filter((c) => !visible.has(c.key)).map((c) => ({ key: c.key, hidden: true })),
    ],
  };
}

export function isCustomKey(key: string) {
  return key.startsWith("custom:");
}

/**
 * Merge a saved layout with the current column catalogue: unknown keys are
 * dropped (unless custom), new catalogue columns are appended hidden, and
 * money columns are removed for users without rate access.
 */
export function resolveLayout(saved: BoardLayout | null | undefined, canSeeRates: boolean) {
  const base = saved?.columns?.length ? saved.columns : defaultLayout().columns;
  const seen = new Set<string>();
  const out: (LayoutColumn & { def: ColumnDef })[] = [];
  for (const c of base) {
    if (seen.has(c.key)) continue;
    let def = COLUMN_BY_KEY.get(c.key);
    if (!def && isCustomKey(c.key)) {
      const slug = c.key.slice(7);
      def = { key: c.key, label: c.label ?? slug, width: 120, type: "text", get: (o) => o.custom_fields?.[slug] ?? "" };
    }
    if (!def) continue;
    if (def.rates && !canSeeRates) continue;
    seen.add(c.key);
    out.push({ ...c, def });
  }
  for (const def of COLUMNS) {
    if (seen.has(def.key) || (def.rates && !canSeeRates)) continue;
    out.push({ key: def.key, hidden: true, def });
  }
  return out;
}

export function slugify(label: string) {
  return label.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
}

/** Fields a user may edit from the board, with how to coerce the raw string. */
export function coerceField(col: ColumnDef, raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const v = raw.trim();
  if (v === "") return { ok: true, value: null };
  switch (col.type) {
    case "number": case "money": case "percent": {
      const n = Number(v.replace(/[$,\s]/g, ""));
      if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${col.label} must be a positive number` };
      if (col.type === "percent" && n > 100) return { ok: false, error: "Percent must be 100 or less" };
      return { ok: true, value: n };
    }
    case "upper":
      return { ok: true, value: v.toUpperCase().replace(/[^A-Z0-9]/g, "") };
    case "enum":
      if (col.options && !col.options.includes(v)) return { ok: false, error: `Invalid ${col.label}` };
      return { ok: true, value: v };
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return { ok: false, error: "Use YYYY-MM-DD" };
      return { ok: true, value: v };
    default:
      return { ok: true, value: v };
  }
}

/** Basic ISO 6346 container number check digit validation. */
export function validContainerCheckDigit(cn: string): boolean {
  const s = cn.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]{4}\d{7}$/.test(s)) return false;
  const values: Record<string, number> = {};
  let n = 10;
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    if (n % 11 === 0) n++;
    values[ch] = n++;
  }
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = s[i];
    const val = i < 4 ? values[c] : Number(c);
    sum += val * 2 ** i;
  }
  return (sum % 11) % 10 === Number(s[10]);
}

/** Map a database error to a message a dispatcher can act on. */
export function friendlyDbError(msg: string | undefined | null): string {
  const m = msg ?? "Something went wrong";
  if (m.includes("orders_open_container_unique")) return "That container is already on another open order.";
  if (m.includes("orders_customer_ref_unique")) return "This customer reference number is already booked for this customer.";
  if (m.includes("orders_carrier_conf_unique")) return "This carrier confirmation number is already booked for this customer.";
  if (m.includes("orders_container_number_check")) return "Container numbers are 4 letters followed by 6 or 7 digits (e.g. MSKU1234567).";
  if (m.includes("orders_check")) return "Check the times: departure must be after arrival, and cancelling needs a reason.";
  if (m.includes("customers_legal_name_unique")) return "A customer with this legal name already exists.";
  if (m.includes("equipment_unit_unique")) return "That unit number already exists for this equipment type.";
  if (m.includes("equipment_vin_unique")) return "That VIN already exists.";
  if (m.includes("dispatch_email_check") || m.includes("accounting_email_check")) return "Enter valid dispatch and accounting email addresses.";
  if (m.includes("permission denied") || m.includes("row-level security")) return "You don't have permission to do that.";
  return m;
}
