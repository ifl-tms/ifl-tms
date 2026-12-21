import Link from "next/link";
import { redirect } from "next/navigation";
import { Noto_Sans_Gurmukhi } from "next/font/google";
import { getSession } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { DICT, asLang } from "@/lib/driver-i18n";
import { LanguageToggle, Outbox } from "./client";

const gurmukhi = Noto_Sans_Gurmukhi({ subsets: ["gurmukhi"], variable: "--font-gurmukhi", weight: ["400", "600", "700"] });

export const metadata = { title: { default: "IFL Driver", template: "%s · IFL Driver" } };

export default async function DriverLayout({ children }: LayoutProps<"/driver">) {
  const s = await getSession();
  if (s.profile.role_id !== "driver") redirect("/");
  const lang = asLang(s.profile.preferred_language);
  const t = DICT[lang];
  const [{ count: unread }, { count: alerts }] = s.profile.driver_id
    ? await Promise.all([
        s.sb.from("messages").select("id", { count: "exact", head: true }).eq("driver_id", s.profile.driver_id).eq("from_driver", false).is("read_at", null),
        s.sb.from("notifications").select("id", { count: "exact", head: true }).eq("recipient_id", s.userId).is("resolved_at", null),
      ])
    : [{ count: 0 }, { count: 0 }];
  const tab = "flex flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium";
  return (
    <div lang={lang === "pa" ? "pa" : "en"} className={`${gurmukhi.variable} mx-auto flex min-h-screen max-w-xl flex-col bg-slate-50 dark:bg-navy-950`} style={lang === "pa" ? { fontFamily: "var(--font-gurmukhi), var(--font-inter), sans-serif" } : undefined}>
      <header className="sticky top-0 z-20 flex items-center gap-2 bg-navy-900 px-4 py-3 text-white">
        <Link href="/driver" className="font-bold">{t.appName}</Link>
        <span className="truncate text-xs text-slate-300">{s.profile.full_name}</span>
        <div className="ml-auto flex items-center gap-1">
          <LanguageToggle lang={lang} label={t.language} />
          <form action={signOut}><button className="rounded px-2 py-1 text-xs text-slate-200 hover:bg-navy-800">{t.signOut}</button></form>
        </div>
      </header>
      <Outbox lang={lang} />
      <main className="flex-1 p-3 pb-24">{s.profile.driver_id ? children : <div className="card p-4 text-sm">{t.noAccount}</div>}</main>
      <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-xl border-t border-slate-200 bg-white dark:border-navy-800 dark:bg-navy-900" aria-label="Driver">
        <Link href="/driver" className={tab}><span aria-hidden>🚚</span>{t.loads}{!!alerts && <span className="sr-only"> ({alerts})</span>}</Link>
        <Link href="/driver/messages" className={tab}><span aria-hidden>💬</span>{t.messages}{!!unread && <span className="rounded-full bg-red-600 px-1.5 text-[10px] text-white">{unread}</span>}</Link>
        <Link href="/driver/documents" className={tab}><span aria-hidden>📄</span>{t.documents}</Link>
      </nav>
    </div>
  );
}
