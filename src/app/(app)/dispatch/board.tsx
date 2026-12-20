"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  STATUS_LABEL, STATUS_TONE, resolveLayout, defaultLayout, slugify, isCustomKey,
  type BoardLayout, type LayoutColumn, type OrderRow, type OrderStatus, type ColumnDef,
} from "@/lib/orders";
import { toLocalInput, daysUntil, titleCase } from "@/lib/format";
import type { RefOptions } from "@/lib/options-types";
import { bulkUpdateOrders, deleteView, saveView, updateOrderCell } from "@/app/actions/orders";
import { browserClient } from "@/lib/supabase/browser";
import { IconDownload, IconPlus, IconSearch } from "@/components/icons";

export type ViewInfo = { id: string; name: string; mine: boolean; shared: boolean; isDefault: boolean; config: BoardLayout };
type Perms = { edit: boolean; rates: boolean; columns: boolean };
type Col = LayoutColumn & { def: ColumnDef };
type SortState = { key: string; dir: "asc" | "desc" } | null;

const LS_LAST_VIEW = "ifl-dispatch-view";

export function DispatchBoard(props: {
  rows: OrderRow[];
  truncated: boolean;
  tabs: { id: string; label: string; count: number }[];
  tabId: string;
  q: string;
  customerFilter: string;
  initialViewId?: string;
  initialSort?: string;
  views: ViewInfo[];
  options: RefOptions;
  perms: Perms;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  // ----- rows (server rows + local edits) -----
  const [rows, setRows] = useState<OrderRow[]>(props.rows);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- replace local rows when the server sends fresh data
    setRows(props.rows);
  }, [props.rows]);

  // ----- layout / views -----
  const defaultView = props.views.find((v) => v.isDefault);
  const [viewId, setViewId] = useState<string | null>(props.initialViewId ?? null);
  useEffect(() => {
    if (!props.initialViewId) {
      const saved = localStorage.getItem(LS_LAST_VIEW);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the last view the user picked
      if (saved && props.views.some((v) => v.id === saved)) setViewId(saved);
    }
  }, [props.initialViewId, props.views]);
  const activeView = props.views.find((v) => v.id === viewId) ?? defaultView ?? null;
  const [layout, setLayout] = useState<BoardLayout>(activeView?.config ?? defaultLayout());
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- switch layout when the chosen view changes
    setLayout(activeView?.config ?? defaultLayout());
    setDirty(false);
  }, [activeView?.id, activeView?.config]);

  const cols: Col[] = useMemo(() => resolveLayout(layout, props.perms.rates), [layout, props.perms.rates]);
  const visible = cols.filter((c) => !c.hidden);

  const changeLayout = (next: LayoutColumn[]) => {
    setLayout({ ...layout, columns: next.map(({ key, label, width, hidden }) => ({ key, label, width, hidden })) });
    setDirty(true);
  };

  // ----- sorting & column filters (client side, on the loaded rows) -----
  const [sort, setSort] = useState<SortState>(props.initialSort ? { key: props.initialSort, dir: "asc" } : null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [showFilters, setShowFilters] = useState(false);

  const shown = useMemo(() => {
    let out = rows;
    const active = Object.entries(filters).filter(([, v]) => v.trim());
    if (active.length) {
      out = out.filter((r) => active.every(([k, v]) => {
        const c = cols.find((x) => x.key === k);
        return c ? c.def.get(r).toLowerCase().includes(v.toLowerCase()) : true;
      }));
    }
    if (sort) {
      const c = cols.find((x) => x.key === sort.key);
      if (c) {
        const raw = (r: OrderRow) => {
          const f = c.def.field as keyof OrderRow | undefined;
          const v = f && c.def.type !== "ref" && c.def.type !== "enum" ? r[f] : c.def.get(r);
          return v === null || v === undefined || v === "" ? null : v;
        };
        out = [...out].sort((a, b) => {
          const x = raw(a), y = raw(b);
          if (x === null && y === null) return 0;
          if (x === null) return 1;
          if (y === null) return -1;
          const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true });
          return sort.dir === "asc" ? cmp : -cmp;
        });
      }
    }
    return out;
  }, [rows, filters, sort, cols]);

  // ----- selection -----
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const allSelected = shown.length > 0 && shown.every((r) => selected.has(r.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(shown.map((r) => r.id)));
  const toggleOne = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // ----- messages -----
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.tone === "error" ? 9000 : 3500);
    return () => clearTimeout(t);
  }, [msg]);

  // ----- realtime: refresh when anyone changes an order -----
  const editingRef = useRef(false);
  const [live, setLive] = useState<"connecting" | "live" | "off">("connecting");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const sb = browserClient();
    const ch = sb.channel("dispatch-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { if (!editingRef.current) router.refresh(); }, 600);
      })
      .subscribe((status: string) => setLive(status === "SUBSCRIBED" ? "live" : status === "CLOSED" || status === "CHANNEL_ERROR" ? "off" : "connecting"));
    return () => { if (timer) clearTimeout(timer); sb.removeChannel(ch); };
  }, [router]);

  // ----- cell editing -----
  const [editing, setEditing] = useState<{ row: string; key: string } | null>(null);
  const [active, setActive] = useState<{ row: number; col: number } | null>(null);
  const [reasonAsk, setReasonAsk] = useState<null | { status: OrderStatus; apply: (reason: string) => void }>(null);
  useEffect(() => { editingRef.current = !!editing || !!reasonAsk; }, [editing, reasonAsk]);

  async function commit(row: OrderRow, col: Col, raw: string, reason?: string) {
    setEditing(null);
    if (col.def.type === "enum" && col.key === "status" && (raw === "cancelled" || raw === "on_hold") && !reason) {
      setReasonAsk({ status: raw as OrderStatus, apply: (r) => commit(row, col, raw, r) });
      return;
    }
    const res = await updateOrderCell(row.id, row.version, col.key, raw, { reason });
    if (res.row) setRows((rs) => rs.map((r) => (r.id === row.id ? res.row! : r)));
    if (!res.ok) setMsg({ tone: "error", text: `${row.order_number}: ${res.error}` });
  }

  const canEditCol = (c: Col) => props.perms.edit && (isCustomKey(c.key) || (!!c.def.field && c.def.type !== "readonly" && c.def.type !== "minutes"));

  // Keyboard navigation like a spreadsheet.
  const onGridKey = (e: React.KeyboardEvent) => {
    if (editing || !active) return;
    const { row, col } = active;
    const move = (r: number, c: number) => {
      e.preventDefault();
      setActive({ row: Math.max(0, Math.min(shown.length - 1, r)), col: Math.max(0, Math.min(visible.length - 1, c)) });
    };
    if (e.key === "ArrowDown") move(row + 1, col);
    else if (e.key === "ArrowUp") move(row - 1, col);
    else if (e.key === "ArrowRight" || (e.key === "Tab" && !e.shiftKey)) move(row, col + 1);
    else if (e.key === "ArrowLeft" || (e.key === "Tab" && e.shiftKey)) move(row, col - 1);
    else if (e.key === "Enter" || e.key === "F2") {
      const r = shown[row], c = visible[col];
      if (r && c && canEditCol(c)) { e.preventDefault(); setEditing({ row: r.id, key: c.key }); }
    }
  };

  // ----- column resize & reorder -----
  const resizeRef = useRef<{ key: string; startX: number; startW: number } | null>(null);
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      const w = Math.max(48, Math.min(800, r.startW + e.clientX - r.startX));
      setLayout((l) => ({ ...l, columns: resolveLayout(l, props.perms.rates).map(({ key, label, width, hidden }) => ({ key, label, hidden, width: key === r.key ? w : width })) }));
    };
    const onUp = () => { if (resizeRef.current) { resizeRef.current = null; setDirty(true); document.body.style.cursor = ""; } };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
  }, [props.perms.rates]);

  const dragKey = useRef<string | null>(null);
  const onDrop = (target: string) => {
    const from = dragKey.current;
    dragKey.current = null;
    if (!from || from === target) return;
    const list = [...cols];
    const i = list.findIndex((c) => c.key === from);
    const [m] = list.splice(i, 1);
    list.splice(list.findIndex((c) => c.key === target), 0, m);
    changeLayout(list);
  };

  // ----- navigation helpers -----
  const go = (patch: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) sp.set(k, v); else sp.delete(k); }
    startTransition(() => router.push(`/dispatch?${sp.toString()}`));
  };

  // ----- views -----
  const [panel, setPanel] = useState<null | "columns" | "views" | "bulk">(null);
  const pickView = (id: string) => {
    setViewId(id || null);
    if (id) localStorage.setItem(LS_LAST_VIEW, id); else localStorage.removeItem(LS_LAST_VIEW);
  };
  const doSaveView = async (mode: "update" | "new" | "default", name?: string, shared?: boolean) => {
    const res = await saveView({
      id: mode === "update" ? activeView?.id : undefined,
      name: name ?? activeView?.name ?? "My view",
      layout: { columns: layout.columns },
      shared,
      asDefault: mode === "default",
    });
    if (!res.ok) return setMsg({ tone: "error", text: res.error ?? "Could not save view" });
    setDirty(false);
    if (res.id && mode === "new") pickView(res.id);
    setMsg({ tone: "ok", text: mode === "default" ? "Shared board layout saved for everyone." : "View saved." });
    router.refresh();
  };

  // ----- export -----
  const exportUrl = (format: "csv" | "xlsx", onlySelected: boolean) => {
    const sp = new URLSearchParams();
    sp.set("format", format);
    sp.set("tab", props.tabId);
    if (props.q) sp.set("q", props.q);
    if (props.customerFilter) sp.set("customer", props.customerFilter);
    sp.set("cols", JSON.stringify(visible.map((c) => ({ key: c.key, label: c.label ?? c.def.label, width: c.width ?? c.def.width }))));
    const ids = onlySelected ? [...selected] : Object.values(filters).some((v) => v.trim()) ? shown.map((r) => r.id) : [];
    if (ids.length) sp.set("ids", ids.join(","));
    if (sort) sp.set("sort", `${sort.key}:${sort.dir}`);
    return `/dispatch/export?${sp.toString()}`;
  };

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col">
      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 pt-2 dark:border-navy-800 dark:bg-navy-900" role="tablist">
        {props.tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === props.tabId}
            onClick={() => go({ tab: t.id })}
            className={`-mb-px flex items-center gap-1.5 rounded-t-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${t.id === props.tabId ? "border-slate-200 border-b-white bg-white text-navy-800 dark:border-navy-700 dark:border-b-navy-900 dark:bg-navy-900 dark:text-white" : "border-transparent text-slate-600 hover:text-navy-700 dark:text-slate-300"}`}
          >
            {t.label}
            <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${t.id === props.tabId ? "bg-navy-800 text-white dark:bg-navy-500" : "bg-slate-200 text-slate-700 dark:bg-navy-800 dark:text-slate-200"}`}>{t.count}</span>
          </button>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-navy-800 dark:bg-navy-900">
        <form
          className="relative"
          onSubmit={(e) => { e.preventDefault(); go({ q: String(new FormData(e.currentTarget).get("q") ?? "") || null }); }}
        >
          <IconSearch className="pointer-events-none absolute top-2 left-2 h-4 w-4 text-slate-400" />
          <input name="q" defaultValue={props.q} className="input w-64 py-1 pl-7" placeholder="Order, container, ref, pickup #, booking…" aria-label="Search this tab" />
        </form>
        <select className="input w-52 py-1" value={props.customerFilter} onChange={(e) => go({ customer: e.target.value || null })} aria-label="Filter by customer">
          <option value="">All customers</option>
          {props.options.customer.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <button className={`btn btn-sm ${showFilters ? "btn-primary" : "btn-secondary"}`} onClick={() => { setShowFilters((v) => !v); if (showFilters) setFilters({}); }}>
          Column filters
        </button>
        {(props.q || props.customerFilter || Object.values(filters).some(Boolean) || sort) && (
          <button className="btn btn-sm btn-ghost" onClick={() => { setFilters({}); setSort(null); go({ q: null, customer: null }); }}>Clear</button>
        )}

        <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-navy-700" />

        <select className="input w-44 py-1" value={activeView?.id ?? ""} onChange={(e) => pickView(e.target.value)} aria-label="Saved view">
          {!defaultView && <option value="">Standard layout</option>}
          {props.views.map((v) => <option key={v.id} value={v.id}>{v.isDefault ? `★ ${v.name} (shared default)` : v.shared && !v.mine ? `${v.name} (shared)` : v.name}</option>)}
        </select>
        <button className="btn btn-sm btn-secondary" onClick={() => setPanel(panel === "views" ? null : "views")}>Save view{dirty ? " •" : ""}</button>
        <button className="btn btn-sm btn-secondary" onClick={() => setPanel(panel === "columns" ? null : "columns")}>Columns</button>

        <div className="ml-auto flex items-center gap-2">
          <span className={`flex items-center gap-1 text-xs ${live === "live" ? "text-emerald-600" : "muted"}`} title="Board updates automatically when anyone changes an order">
            <span className={`h-2 w-2 rounded-full ${live === "live" ? "bg-emerald-500" : live === "connecting" ? "bg-amber-400" : "bg-slate-400"}`} />
            {live === "live" ? "Live" : live === "connecting" ? "Connecting" : "Offline"}
          </span>
          {pending && <span className="muted text-xs">Loading…</span>}
          <a className="btn btn-sm btn-secondary" href={exportUrl("csv", false)}><IconDownload className="h-4 w-4" />CSV</a>
          <a className="btn btn-sm btn-secondary" href={exportUrl("xlsx", false)}><IconDownload className="h-4 w-4" />Excel</a>
          {props.perms.edit && <Link className="btn btn-sm btn-primary" href="/orders/new"><IconPlus className="h-4 w-4" />New order</Link>}
        </div>
      </div>

      {/* Selection bar */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-navy-200 bg-navy-50 px-3 py-1.5 text-sm dark:border-navy-700 dark:bg-navy-800">
          <strong>{selected.size} selected</strong>
          {props.perms.edit && <button className="btn btn-sm btn-primary" onClick={() => setPanel("bulk")}>Bulk update…</button>}
          <a className="btn btn-sm btn-secondary" href={exportUrl("csv", true)}>Export selected (CSV)</a>
          <a className="btn btn-sm btn-secondary" href={exportUrl("xlsx", true)}>Export selected (Excel)</a>
          <button className="btn btn-sm btn-ghost" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>
      )}

      {msg && (
        <div className={`border-b px-3 py-1.5 text-sm ${msg.tone === "error" ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"}`} role={msg.tone === "error" ? "alert" : "status"}>
          {msg.text}
        </div>
      )}
      {props.truncated && <div className="border-b border-amber-200 bg-amber-50 px-3 py-1 text-xs text-amber-900">Showing the newest 1,000 orders in this tab. Use search or the customer filter to narrow it down.</div>}

      <div className="relative flex min-h-0 flex-1">
        {/* Grid */}
        <div className="min-w-0 flex-1 overflow-auto bg-white dark:bg-navy-900" tabIndex={0} onKeyDown={onGridKey} aria-label="Dispatch board" role="grid" aria-rowcount={shown.length}>
          <table className="border-separate border-spacing-0 text-[13px]" style={{ tableLayout: "fixed", width: 36 + 64 + visible.reduce((a, c) => a + (c.width ?? c.def.width), 0) }}>
            <colgroup>
              <col style={{ width: 36 }} />
              {visible.map((c) => <col key={c.key} style={{ width: c.width ?? c.def.width }} />)}
              <col style={{ width: 64 }} />
            </colgroup>
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="sticky left-0 z-20 border-r border-b border-slate-200 bg-slate-50 px-2 dark:border-navy-700 dark:bg-navy-950">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" />
                </th>
                {visible.map((c) => (
                  <th
                    key={c.key}
                    draggable
                    onDragStart={() => { dragKey.current = c.key; }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => onDrop(c.key)}
                    className="group relative cursor-pointer border-r border-b border-slate-200 bg-slate-50 px-2 py-1.5 text-left text-[11px] font-semibold tracking-wide text-slate-600 uppercase select-none dark:border-navy-700 dark:bg-navy-950 dark:text-slate-300"
                    onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === "asc" ? { key: c.key, dir: "desc" } : null) : { key: c.key, dir: "asc" }))}
                    title="Click to sort · drag to reorder · drag the edge to resize"
                    aria-sort={sort?.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  >
                    <span className="block truncate">{c.label ?? c.def.label}{sort?.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
                    <span
                      className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize group-hover:bg-navy-300"
                      onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); resizeRef.current = { key: c.key, startX: e.clientX, startW: c.width ?? c.def.width }; document.body.style.cursor = "col-resize"; }}
                      onClick={(e) => e.stopPropagation()}
                      aria-hidden="true"
                    />
                  </th>
                ))}
                <th className="border-b border-slate-200 bg-slate-50 dark:border-navy-700 dark:bg-navy-950" />
              </tr>
              {showFilters && (
                <tr>
                  <th className="sticky left-0 z-20 border-r border-b border-slate-200 bg-slate-50 dark:border-navy-700 dark:bg-navy-950" />
                  {visible.map((c) => (
                    <th key={c.key} className="border-r border-b border-slate-200 bg-slate-50 p-1 dark:border-navy-700 dark:bg-navy-950">
                      <input className="input px-1.5 py-0.5 text-xs font-normal normal-case" placeholder="Filter" value={filters[c.key] ?? ""} onChange={(e) => setFilters((f) => ({ ...f, [c.key]: e.target.value }))} aria-label={`Filter ${c.label ?? c.def.label}`} />
                    </th>
                  ))}
                  <th className="border-b border-slate-200 bg-slate-50 dark:border-navy-700 dark:bg-navy-950" />
                </tr>
              )}
            </thead>
            <tbody>
              {shown.map((r, ri) => (
                <tr key={r.id} className={selected.has(r.id) ? "bg-navy-50 dark:bg-navy-800/60" : "hover:bg-slate-50 dark:hover:bg-navy-800/40"}>
                  <td className="sticky left-0 z-[1] border-r border-b border-slate-100 bg-inherit px-2 dark:border-navy-800">
                    <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleOne(r.id)} aria-label={`Select ${r.order_number}`} />
                  </td>
                  {visible.map((c, ci) => {
                    const isEditing = editing?.row === r.id && editing.key === c.key;
                    const isActive = active?.row === ri && active.col === ci;
                    const editable = canEditCol(c);
                    return (
                      <td
                        key={c.key}
                        className={`relative border-r border-b border-slate-100 px-2 py-1 dark:border-navy-800 ${isActive ? "outline-2 -outline-offset-2 outline-navy-500" : ""} ${editable ? "cursor-cell" : ""} ${cellTone(c, r)}`}
                        onClick={() => setActive({ row: ri, col: ci })}
                        onDoubleClick={() => editable && setEditing({ row: r.id, key: c.key })}
                        role="gridcell"
                      >
                        {isEditing ? (
                          <CellEditor col={c} row={r} options={props.options} onCancel={() => setEditing(null)} onCommit={(v) => commit(r, c, v)} />
                        ) : (
                          <CellView col={c} row={r} />
                        )}
                      </td>
                    );
                  })}
                  <td className="border-b border-slate-100 px-2 dark:border-navy-800">
                    <Link href={`/orders/${r.id}`} className="link text-xs">Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && (
            <div className="muted p-10 text-center text-sm">
              No orders here.{" "}
              {props.perms.edit && <Link className="link" href="/orders/new">Create an order</Link>}
            </div>
          )}
        </div>

        {/* Side panels */}
        {panel === "columns" && (
          <ColumnsPanel cols={cols} canShared={props.perms.columns} onChange={changeLayout} onClose={() => setPanel(null)}
            onReset={() => { setLayout(defaultView?.config ?? defaultLayout()); setDirty(true); }} />
        )}
        {panel === "views" && (
          <ViewsPanel active={activeView} dirty={dirty} canShared={props.perms.columns} onClose={() => setPanel(null)}
            onSave={doSaveView}
            onDelete={async (id) => { const r = await deleteView(id); if (!r.ok) setMsg({ tone: "error", text: r.error ?? "Could not delete" }); else { pickView(""); router.refresh(); } }} />
        )}
        {panel === "bulk" && (
          <BulkPanel count={selected.size} cols={cols.filter((c) => canEditCol(c) && c.key !== "customer")} options={props.options} onClose={() => setPanel(null)}
            onApply={async (key, value, reason) => {
              const res = await bulkUpdateOrders([...selected], key, value, reason);
              setMsg(res.errors.length ? { tone: "error", text: `Updated ${res.updated}. ${res.errors.slice(0, 3).join(" · ")}${res.errors.length > 3 ? ` (+${res.errors.length - 3} more)` : ""}` } : { tone: "ok", text: `Updated ${res.updated} orders.` });
              setPanel(null);
              setSelected(new Set());
              router.refresh();
            }} />
        )}
      </div>

      {reasonAsk && (
        <ReasonDialog status={reasonAsk.status} onCancel={() => setReasonAsk(null)} onConfirm={(r) => { const f = reasonAsk.apply; setReasonAsk(null); f(r); }} />
      )}

      <div className="border-t border-slate-200 bg-white px-3 py-1 text-xs text-slate-500 dark:border-navy-800 dark:bg-navy-900">
        {shown.length} of {rows.length} orders · Double-click or press Enter to edit a cell · Arrow keys move · Esc cancels
      </div>
    </div>
  );
}

function cellTone(c: Col, r: OrderRow) {
  if (c.key === "last_free_day" && r.last_free_day && !["completed", "cancelled", "delivered", "empty_return_pending"].includes(r.status)) {
    const d = daysUntil(r.last_free_day);
    if (d !== null && d < 0) return "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200 font-semibold";
    if (d !== null && d <= 2) return "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 font-semibold";
  }
  if (c.key === "documents_status" && r.status === "completed" && r.documents_status !== "complete") return "text-amber-700 dark:text-amber-300";
  return "";
}

function CellView({ col, row }: { col: Col; row: OrderRow }) {
  if (col.key === "status") return <span className={`pill ${STATUS_TONE[row.status]}`}>{STATUS_LABEL[row.status]}</span>;
  if (col.key === "order_number") return <Link href={`/orders/${row.id}`} className="link">{row.order_number}</Link>;
  const v = col.def.get(row);
  const right = ["money", "number", "percent"].includes(col.def.type) || ["total_revenue", "fuel_surcharge_amount", "additional_charges"].includes(col.key);
  return <span className={`block truncate ${right ? "text-right tabular-nums" : ""}`} title={v}>{v}</span>;
}

function CellEditor({ col, row, options, onCommit, onCancel }: { col: Col; row: OrderRow; options: RefOptions; onCommit: (v: string) => void; onCancel: () => void }) {
  const d = col.def;
  const initial = (() => {
    if (isCustomKey(col.key)) return row.custom_fields?.[col.key.slice(7)] ?? "";
    const raw = d.field ? row[d.field] : null;
    if (d.type === "datetime") return toLocalInput(raw as string | null);
    return raw === null || raw === undefined ? "" : String(raw);
  })();
  const [v, setV] = useState(initial);
  const done = useRef(false);
  const finish = (val: string) => {
    if (done.current) return;
    done.current = true;
    if (val === initial) onCancel(); else onCommit(val);
  };
  const keys = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") { done.current = true; onCancel(); }
    if (e.key === "Enter") finish(v);
  };
  const cls = "absolute inset-0 z-[5] w-full min-w-full border-2 border-navy-500 bg-white px-1.5 text-[13px] outline-none dark:bg-navy-950";

  if (d.type === "enum" || d.type === "ref") {
    const opts = d.type === "ref" ? options[d.ref!] : (d.options ?? []).map((o) => ({ id: o, label: d.key === "status" ? STATUS_LABEL[o as OrderStatus] : d.key === "container_size" ? `${o}'` : titleCase(o) }));
    const current = d.type === "ref" && initial && !opts.some((o) => o.id === initial) ? [{ id: initial, label: d.get(row) || "(current)" }] : [];
    return (
      <select autoFocus className={cls} value={v} onChange={(e) => { setV(e.target.value); finish(e.target.value); }} onBlur={() => finish(v)} onKeyDown={keys}>
        {(d.type === "ref" || !["status", "load_type", "currency"].includes(d.key)) && <option value="">—</option>}
        {[...current, ...opts].map((o) => <option key={o.id} value={o.id}>{o.label}{"hint" in o && o.hint ? ` · ${o.hint}` : ""}</option>)}
      </select>
    );
  }
  const type = d.type === "datetime" ? "datetime-local" : d.type === "date" ? "date" : ["number", "money", "percent"].includes(d.type) ? "number" : "text";
  return (
    <input
      autoFocus
      type={type}
      step={d.type === "money" ? "0.01" : d.type === "percent" ? "0.001" : undefined}
      className={cls}
      value={v}
      onChange={(e) => setV(d.type === "upper" ? e.target.value.toUpperCase() : e.target.value)}
      onBlur={() => finish(v)}
      onKeyDown={keys}
    />
  );
}

function ColumnsPanel({ cols, canShared, onChange, onClose, onReset }: { cols: Col[]; canShared: boolean; onChange: (c: Col[]) => void; onClose: () => void; onReset: () => void }) {
  const [newLabel, setNewLabel] = useState("");
  const move = (i: number, d: number) => {
    const list = [...cols];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    onChange(list);
  };
  const update = (i: number, patch: Partial<Col>) => onChange(cols.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  return (
    <aside className="w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-3 dark:border-navy-800 dark:bg-navy-900" aria-label="Columns">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Columns</h3>
        <button className="btn btn-sm btn-ghost" onClick={onClose}>Close</button>
      </div>
      <p className="muted mb-3 text-xs">Tick to show, rename in place, use the arrows to reorder. You can also drag headers and their edges on the board. Save as a view to keep it{canShared ? ", or save as the shared default for everyone" : ""}.</p>
      <ul className="space-y-1">
        {cols.map((c, i) => (
          <li key={c.key} className="flex items-center gap-1.5">
            <input type="checkbox" checked={!c.hidden} onChange={(e) => update(i, { hidden: !e.target.checked })} aria-label={`Show ${c.def.label}`} />
            <input className="input px-1.5 py-0.5 text-xs" value={c.label ?? c.def.label} onChange={(e) => update(i, { label: e.target.value === c.def.label ? undefined : e.target.value })} aria-label={`Rename ${c.def.label}`} />
            <button className="btn btn-sm btn-ghost px-1" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
            <button className="btn btn-sm btn-ghost px-1" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
            {isCustomKey(c.key) && <button className="btn btn-sm btn-ghost px-1 text-red-600" onClick={() => onChange(cols.filter((_, k) => k !== i))} aria-label="Remove column">✕</button>}
          </li>
        ))}
      </ul>
      {canShared && (
        <form
          className="mt-4 border-t border-slate-200 pt-3 dark:border-navy-800"
          onSubmit={(e) => {
            e.preventDefault();
            const slug = slugify(newLabel);
            if (!slug || cols.some((c) => c.key === `custom:${slug}`)) return;
            onChange([...cols, { key: `custom:${slug}`, label: newLabel.trim(), def: { key: `custom:${slug}`, label: newLabel.trim(), width: 120, type: "text", get: () => "" } }]);
            setNewLabel("");
          }}
        >
          <label className="label" htmlFor="newcol">Add a custom column</label>
          <div className="flex gap-1.5">
            <input id="newcol" className="input py-1 text-xs" placeholder="e.g. Reefer temp" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} maxLength={40} />
            <button className="btn btn-sm btn-primary" disabled={!slugify(newLabel)}>Add</button>
          </div>
        </form>
      )}
      <button className="btn btn-sm btn-secondary mt-4 w-full" onClick={onReset}>Reset to shared default</button>
    </aside>
  );
}

function ViewsPanel({ active, dirty, canShared, onSave, onDelete, onClose }: {
  active: ViewInfo | null; dirty: boolean; canShared: boolean;
  onSave: (mode: "update" | "new" | "default", name?: string, shared?: boolean) => void;
  onDelete: (id: string) => void; onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  return (
    <aside className="w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-3 dark:border-navy-800 dark:bg-navy-900" aria-label="Saved views">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Saved views</h3>
        <button className="btn btn-sm btn-ghost" onClick={onClose}>Close</button>
      </div>
      {dirty ? <p className="mb-3 text-xs text-amber-700">You have unsaved column changes.</p> : <p className="muted mb-3 text-xs">Column layout is saved with the view.</p>}
      {active && !active.isDefault && active.mine && (
        <div className="mb-4 space-y-2">
          <button className="btn btn-sm btn-primary w-full" onClick={() => onSave("update", active.name, active.shared)}>Update “{active.name}”</button>
          <button className="btn btn-sm btn-secondary w-full text-red-700" onClick={() => onDelete(active.id)}>Delete “{active.name}”</button>
        </div>
      )}
      <form className="space-y-2 border-t border-slate-200 pt-3 dark:border-navy-800" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave("new", name, shared); }}>
        <label className="label" htmlFor="vname">Save as a new view</label>
        <input id="vname" className="input py-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My CN imports" maxLength={60} />
        {canShared && (
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />Share with all dispatchers</label>
        )}
        <button className="btn btn-sm btn-primary w-full" disabled={!name.trim()}>Save new view</button>
      </form>
      {canShared && (
        <div className="mt-4 border-t border-slate-200 pt-3 dark:border-navy-800">
          <p className="muted mb-2 text-xs">Make the current columns the standard layout everyone starts with.</p>
          <button className="btn btn-sm btn-secondary w-full" onClick={() => onSave("default", "Standard layout")}>Save as shared default</button>
        </div>
      )}
    </aside>
  );
}

function BulkPanel({ count, cols, options, onApply, onClose }: { count: number; cols: Col[]; options: RefOptions; onApply: (key: string, value: string, reason?: string) => Promise<void>; onClose: () => void }) {
  const [key, setKey] = useState(cols.find((c) => c.key === "status")?.key ?? cols[0]?.key ?? "");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const col = cols.find((c) => c.key === key);
  const needsReason = key === "status" && (value === "cancelled" || value === "on_hold");
  return (
    <aside className="w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-3 dark:border-navy-800 dark:bg-navy-900" aria-label="Bulk update">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Bulk update {count} orders</h3>
        <button className="btn btn-sm btn-ghost" onClick={onClose}>Close</button>
      </div>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onApply(key, value, reason); setBusy(false); }}>
        <div>
          <label className="label" htmlFor="bk">Field</label>
          <select id="bk" className="input" value={key} onChange={(e) => { setKey(e.target.value); setValue(""); }}>
            {cols.map((c) => <option key={c.key} value={c.key}>{c.label ?? c.def.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="bv">New value</label>
          {col && (col.def.type === "enum" || col.def.type === "ref") ? (
            <select id="bv" className="input" value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">— clear —</option>
              {(col.def.type === "ref" ? options[col.def.ref!] : (col.def.options ?? []).map((o) => ({ id: o, label: col.key === "status" ? STATUS_LABEL[o as OrderStatus] : titleCase(o) }))).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          ) : (
            <input id="bv" className="input" type={col?.def.type === "datetime" ? "datetime-local" : col?.def.type === "date" ? "date" : "text"} value={value} onChange={(e) => setValue(e.target.value)} />
          )}
        </div>
        {needsReason && (
          <div>
            <label className="label" htmlFor="br">Reason</label>
            <input id="br" className="input" value={reason} onChange={(e) => setReason(e.target.value)} required />
          </div>
        )}
        <button className="btn btn-primary w-full" disabled={busy || (needsReason && !reason.trim())}>{busy ? "Updating…" : `Apply to ${count} orders`}</button>
        <p className="muted text-xs">Each order is checked on its own (equipment conflicts, expired documents, duplicates). Any that fail are listed afterwards.</p>
      </form>
    </aside>
  );
}

function ReasonDialog({ status, onCancel, onConfirm }: { status: OrderStatus; onCancel: () => void; onConfirm: (r: string) => void }) {
  const [r, setR] = useState("");
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="reason-title">
      <form className="card w-full max-w-sm p-4" onSubmit={(e) => { e.preventDefault(); if (r.trim()) onConfirm(r.trim()); }}>
        <h3 id="reason-title" className="mb-2 font-semibold">{status === "cancelled" ? "Cancel order" : "Put order on hold"}</h3>
        <label className="label" htmlFor="rsn">Reason</label>
        <input id="rsn" autoFocus className="input" value={r} onChange={(e) => setR(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onCancel()} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>Back</button>
          <button className={`btn ${status === "cancelled" ? "btn-danger" : "btn-primary"}`} disabled={!r.trim()}>{status === "cancelled" ? "Cancel order" : "Put on hold"}</button>
        </div>
      </form>
    </div>
  );
}
