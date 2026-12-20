import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import { PageHeader, Empty } from "@/components/ui";

export const metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const s = await getSession();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const { data } = q.length >= 2 ? await s.sb.rpc("global_search", { q }) : { data: [] };
  const rows = (data ?? []) as { kind: string; id: string; title: string; subtitle: string; link: string }[];
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Search" subtitle={q ? `${rows.length} results for “${q}”` : "Type at least 2 characters in the search bar."} />
      <form className="mb-4"><input name="q" defaultValue={q} className="input" placeholder="Order, container, reference, customer, driver, unit…" autoFocus /></form>
      <div className="card">
        {rows.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-navy-800">
            {rows.map((r) => (
              <li key={r.kind + r.id}><Link href={r.link} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-navy-800">
                <span className="pill w-20 justify-center bg-slate-100 text-slate-700 dark:bg-navy-800 dark:text-slate-200">{r.kind}</span>
                <span className="min-w-0"><span className="block font-medium">{r.title}</span><span className="muted block truncate text-xs">{r.subtitle}</span></span>
              </Link></li>
            ))}
          </ul>
        ) : <Empty>{q ? "No matches." : "Results appear here."}</Empty>}
      </div>
    </div>
  );
}
