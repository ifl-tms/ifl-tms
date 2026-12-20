import { requirePerm } from "@/lib/supabase/server";
import { loadRefOptions } from "@/lib/options";
import { loadBoardOrders, loadTabCounts, BOARD_LIMIT } from "@/lib/dispatch-query";
import { TABS, type BoardLayout } from "@/lib/orders";
import { DispatchBoard, type ViewInfo } from "./board";
import { Notice } from "@/components/ui";

export const metadata = { title: "Dispatch board" };

export default async function DispatchPage({ searchParams }: PageProps<"/dispatch">) {
  const s = await requirePerm("dispatch.view");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const [{ rows, error, tab }, counts, options, { data: views }] = await Promise.all([
    loadBoardOrders(s.sb, { tab: one("tab"), q: one("q"), customer: one("customer") }),
    loadTabCounts(s.sb),
    loadRefOptions(s.sb),
    s.sb.from("saved_views").select("id,name,owner_id,is_shared,is_default,config").eq("board", "dispatch").order("name"),
  ]);
  const viewList: ViewInfo[] = (views ?? []).map((v) => ({
    id: v.id, name: v.name, mine: v.owner_id === s.userId, shared: v.is_shared, isDefault: v.is_default, config: v.config as BoardLayout,
  }));
  return (
    <div className="-m-4 md:-m-6">
      {error && <div className="p-4"><Notice tone="error">Could not load orders: {error}</Notice></div>}
      <DispatchBoard
        key={tab.id + (one("q") ?? "") + (one("customer") ?? "")}
        rows={rows}
        truncated={rows.length >= BOARD_LIMIT}
        tabs={TABS.map((t) => ({ id: t.id, label: t.label, count: counts[t.id] ?? 0 }))}
        tabId={tab.id}
        q={one("q") ?? ""}
        customerFilter={one("customer") ?? ""}
        initialViewId={one("view")}
        initialSort={one("sort")}
        views={viewList}
        options={options}
        perms={{
          edit: s.can("dispatch.edit"), rates: s.can("dispatch.rates"), columns: s.can("dispatch.columns"),
        }}
      />
    </div>
  );
}
