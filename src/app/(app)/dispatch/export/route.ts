import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/supabase/server";
import { loadBoardOrders } from "@/lib/dispatch-query";
import { resolveLayout, tabById } from "@/lib/orders";
import { toCsv, toXlsx } from "@/lib/export";
import { todayToronto } from "@/lib/format";

// Exports exactly the columns (order, names) the user sees on the board.
export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s.can("dispatch.view")) return new NextResponse("Forbidden", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const format = sp.get("format") === "xlsx" ? "xlsx" : "csv";
  const ids = (sp.get("ids") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  let wanted: { key: string; label?: string; width?: number }[] = [];
  try { wanted = JSON.parse(sp.get("cols") ?? "[]"); } catch { wanted = []; }
  const cols = resolveLayout(wanted.length ? { columns: wanted } : null, s.can("dispatch.rates")).filter((c) => !c.hidden && (wanted.length ? wanted.some((w) => w.key === c.key) : true));

  const { rows, tab } = await loadBoardOrders(s.sb, { tab: sp.get("tab") ?? undefined, q: sp.get("q") ?? undefined, customer: sp.get("customer") ?? undefined, ids: ids.length ? ids : undefined });
  const [sortKey, sortDir] = (sp.get("sort") ?? "").split(":");
  const sortCol = cols.find((c) => c.key === sortKey);
  if (sortCol) rows.sort((a, b) => sortCol.def.get(a).localeCompare(sortCol.def.get(b), "en", { numeric: true }) * (sortDir === "desc" ? -1 : 1));

  const headers = cols.map((c) => c.label ?? c.def.label);
  const data = rows.map((r) => cols.map((c) => c.def.get(r)));
  const name = `IFL-dispatch-${tabById(tab.id).id}-${todayToronto()}`;
  if (format === "xlsx") {
    const buf = await toXlsx(tab.label, headers, data, cols.map((c) => c.width ?? c.def.width));
    return new NextResponse(new Uint8Array(buf), {
      headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${name}.xlsx"` },
    });
  }
  return new NextResponse("\uFEFF" + toCsv(headers, data), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}.csv"` },
  });
}
