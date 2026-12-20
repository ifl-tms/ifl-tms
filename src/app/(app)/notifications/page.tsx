import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import { PageHeader, Empty } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { MarkRead, ResolveButton } from "./client";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const s = await getSession();
  const sp = await searchParams;
  const showResolved = sp.resolved === "1";
  let q = s.sb.from("notifications").select("id,severity,category,title,body,link,created_at,resolved_at,persistent").order("created_at", { ascending: false }).limit(200);
  q = showResolved ? q.not("resolved_at", "is", null) : q.is("resolved_at", null);
  const [{ data: items }, { data: reads }] = await Promise.all([q, s.sb.from("notification_reads").select("notification_id").eq("profile_id", s.userId)]);
  const read = new Set((reads ?? []).map((r) => r.notification_id));
  const unread = (items ?? []).filter((i) => !read.has(i.id)).map((i) => i.id);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Notifications" actions={<>
        <Link href={showResolved ? "/notifications" : "/notifications?resolved=1"} className="btn btn-ghost">{showResolved ? "Open" : "Resolved"}</Link>
        {unread.length > 0 && <MarkRead ids={unread} />}
      </>} />
      <div className="card">
        {items?.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-navy-800">
            {items.map((n) => (
              <li key={n.id} className={`flex items-start gap-3 px-4 py-3 text-sm ${read.has(n.id) ? "" : "bg-navy-50/60 dark:bg-navy-800/40"}`}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.severity === "critical" ? "bg-red-500" : n.severity === "warning" ? "bg-amber-500" : "bg-sky-500"}`} />
                <div className="min-w-0 flex-1">
                  {n.link ? <Link className="link" href={n.link}>{n.title}</Link> : <span className="font-medium">{n.title}</span>}
                  {n.body && <p className="muted">{n.body}</p>}
                  <p className="muted text-xs">{n.category} · {fmtDateTime(n.created_at)}{n.resolved_at ? ` · resolved ${fmtDateTime(n.resolved_at)}` : ""}</p>
                </div>
                {!n.resolved_at && <ResolveButton id={n.id} />}
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing here.</Empty>}
      </div>
    </div>
  );
}
