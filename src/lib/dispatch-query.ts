import "server-only";
import type { Db } from "@/lib/supabase/server";
import { ORDER_SELECT, tabById, type OrderRow } from "@/lib/orders";

export const BOARD_LIMIT = 1000;

/** Orders for a board tab, optionally narrowed by a free-text search and customer. */
export async function loadBoardOrders(sb: Db, opts: { tab?: string; q?: string; customer?: string; ids?: string[] }) {
  const tab = tabById(opts.tab);
  let query = sb.from("orders").select(ORDER_SELECT);
  if (opts.ids?.length) {
    query = query.in("id", opts.ids);
  } else {
    if (tab.filter.status) query = query.in("status", tab.filter.status);
    if (tab.filter.load_type) query = query.in("load_type", tab.filter.load_type);
    if (tab.filter.rail_company) query = query.eq("rail_company", tab.filter.rail_company);
    if (tab.filter.invoice_status) query = query.in("invoice_status", tab.filter.invoice_status);
  }
  if (opts.customer) query = query.eq("customer_id", opts.customer);
  const q = (opts.q ?? "").trim().replace(/[%,()*]/g, "");
  if (q) {
    const cn = q.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const ors = [
      `order_number.ilike.%${q}%`, `customer_reference.ilike.%${q}%`, `carrier_confirmation_number.ilike.%${q}%`,
      `pickup_number.ilike.%${q}%`, `booking_number.ilike.%${q}%`, `seal_number.ilike.%${q}%`, `notes.ilike.%${q}%`,
    ];
    if (cn) ors.push(`container_number.ilike.%${cn}%`);
    query = query.or(ors.join(","));
  }
  const { data, error } = await query.order("created_at", { ascending: false }).limit(BOARD_LIMIT);
  return { rows: (data ?? []) as OrderRow[], error: error?.message ?? null, tab };
}

/** Number of orders in each tab, for the tab badges. */
export async function loadTabCounts(sb: Db) {
  const { data } = await sb.from("orders").select("status,load_type,rail_company,invoice_status").not("status", "in", "(completed,cancelled)").limit(20000);
  const { count: completed } = await sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "completed");
  const { count: accounting } = await sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "completed").in("invoice_status", ["ready", "draft", "exception"]);
  const { count: cancelled } = await sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "cancelled");
  const rows = data ?? [];
  const by = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  const open = ["upcoming", "available", "to_dispatch", "assigned", "in_transit", "at_terminal", "at_customer", "delivered", "empty_return_pending"];
  return {
    "all-open": by((r) => open.includes(r.status)),
    "upcoming-cn": by((r) => r.status === "upcoming" && r.rail_company === "CN"),
    "upcoming-cpkc": by((r) => r.status === "upcoming" && r.rail_company === "CPKC"),
    available: by((r) => r.status === "available"),
    export: by((r) => r.load_type === "export" && open.includes(r.status)),
    "to-dispatch": by((r) => r.status === "to_dispatch"),
    assigned: by((r) => r.status === "assigned"),
    "in-transit": by((r) => r.status === "in_transit"),
    "at-terminal": by((r) => r.status === "at_terminal"),
    "at-customer": by((r) => r.status === "at_customer"),
    delivered: by((r) => r.status === "delivered"),
    "empty-return": by((r) => r.status === "empty_return_pending"),
    completed: completed ?? 0,
    accounting: accounting ?? 0,
    "cancelled-hold": by((r) => r.status === "on_hold") + (cancelled ?? 0),
  } as Record<string, number>;
}
