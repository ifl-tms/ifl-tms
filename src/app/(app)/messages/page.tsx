import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Empty } from "@/components/ui";
import { Chat, type ChatMessage } from "@/components/chat";
import { fmtDateTime } from "@/lib/format";

export const metadata = { title: "Driver messages" };

export default async function MessagesPage({ searchParams }: PageProps<"/messages">) {
  const s = await requirePerm("dispatch.view");
  const sp = await searchParams;
  const selected = typeof sp.driver === "string" && /^[0-9a-f-]{36}$/i.test(sp.driver) ? sp.driver : null;
  const [{ data: drivers }, { data: recent }, { data: logins }] = await Promise.all([
    s.sb.from("drivers").select("id,first_name,last_name,phone").eq("status", "active").order("first_name"),
    s.sb.from("messages").select("driver_id,from_driver,body,read_at,created_at").order("created_at", { ascending: false }).limit(500),
    s.sb.from("profiles").select("driver_id").eq("role_id", "driver").eq("active", true).not("driver_id", "is", null),
  ]);
  const withApp = new Set((logins ?? []).map((l) => l.driver_id));
  const last = new Map<string, { body: string | null; created_at: string }>();
  const unread = new Map<string, number>();
  for (const m of recent ?? []) {
    if (!last.has(m.driver_id)) last.set(m.driver_id, m);
    if (m.from_driver && !m.read_at) unread.set(m.driver_id, (unread.get(m.driver_id) ?? 0) + 1);
  }
  const list = [...(drivers ?? [])].sort((a, b) => (last.get(b.id)?.created_at ?? "").localeCompare(last.get(a.id)?.created_at ?? ""));
  const current = list.find((d) => d.id === selected) ?? null;
  let messages: ChatMessage[] = [];
  if (current) {
    const { data } = await s.sb.from("messages").select("id,from_driver,body,document_id,read_at,created_at,order:orders(order_number)")
      .eq("driver_id", current.id).order("created_at", { ascending: false }).limit(200);
    messages = (data ?? []).reverse().map((m) => ({ ...m, order_number: (m.order as unknown as { order_number: string } | null)?.order_number ?? null }));
  }
  return (
    <>
      <PageHeader title="Driver messages" subtitle="Messages with drivers in the IFL Driver app. Read receipts show when the driver has opened them." />
      <div className="grid gap-4 md:grid-cols-[280px_1fr]">
        <ul className="card max-h-[70vh] divide-y divide-slate-100 overflow-y-auto text-sm dark:divide-navy-800">
          {list.length ? list.map((d) => (
            <li key={d.id}>
              <Link href={`/messages?driver=${d.id}`} className={`block px-3 py-2 ${d.id === selected ? "bg-slate-100 dark:bg-navy-800" : ""}`}>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{d.first_name} {d.last_name}</span>
                  {!withApp.has(d.id) && <span className="pill bg-slate-100 text-slate-600">no app login</span>}
                  {!!unread.get(d.id) && <span className="ml-auto rounded-full bg-red-600 px-1.5 text-[10px] text-white">{unread.get(d.id)}</span>}
                </div>
                {last.get(d.id) && <div className="muted truncate text-xs">{fmtDateTime(last.get(d.id)!.created_at).slice(5)} · {last.get(d.id)!.body ?? "File"}</div>}
              </Link>
            </li>
          )) : <li><Empty>No active drivers.</Empty></li>}
        </ul>
        <section className="card p-4">
          {current ? (
            <>
              <h2 className="card-t mb-3">{current.first_name} {current.last_name}{current.phone ? <span className="muted ml-2 text-xs font-normal">{current.phone}</span> : null}</h2>
              {!withApp.has(current.id) && <p className="muted mb-2 text-xs">This driver has no app login yet; invite them from Settings → Users with the Driver role so they can read messages.</p>}
              <Chat side="dispatch" driverId={current.id} initial={messages}
                labels={{ typeMessage: "Type a message…", send: "Send", sending: "Sending…", read: "Read", delivered: "Sent", queued: "No connection. Try again.", file: "File" }} />
            </>
          ) : <Empty>Choose a driver.</Empty>}
        </section>
      </div>
    </>
  );
}
