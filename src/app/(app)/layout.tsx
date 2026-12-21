import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { Sidebar, type NavItem } from "@/components/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { QuickCreate } from "@/components/quick-create";
import { IconBell, IconSearch } from "@/components/icons";
import { signOut } from "@/app/actions/auth";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const s = await getSession();
  if (s.profile.role_id === "driver") redirect("/driver");
  const { data: count } = await s.sb.rpc("my_unread_notifications");

  const nav: NavItem[] = [
    { href: "/", label: "Dashboard", icon: "dashboard", show: s.can("dashboard.view") },
    { href: "/dispatch", label: "Dispatch board", icon: "grid", show: s.can("dispatch.view") },
    { href: "/messages", label: "Driver messages", icon: "inbox", show: s.can("dispatch.view") },
    { href: "/intake", label: "Load requests", icon: "inbox", show: s.can("dispatch.view") },
    { href: "/rail", label: "Rail tracking", icon: "train", show: s.can("dispatch.view") },
    { href: "/accounting", label: "Accounting", icon: "dollar", show: s.can("accounting.view") },
    { href: "/customers", label: "Customers", icon: "building", show: s.can("customers.view") },
    { href: "/drivers", label: "Drivers", icon: "users", show: s.can("drivers.view") },
    { href: "/fleet", label: "Fleet & equipment", icon: "truck", show: s.can("fleet.view") },
    { href: "/fleet/map", label: "Truck map", icon: "pin", show: s.can("fleet.view") },
    { href: "/locations", label: "Terminals & locations", icon: "pin", show: s.can("dispatch.view") },
    { href: "/charges", label: "Charge approvals", icon: "shield", show: s.can("charges.approve") },
    { href: "/settings", label: "Settings", icon: "settings", show: s.can("settings.manage") || s.can("users.manage") || s.can("roles.manage") },
    { href: "/audit", label: "Audit log", icon: "log", show: s.can("audit.view") },
  ].filter((n) => n.show) as NavItem[];

  const isPending = s.profile.role_id === "pending";

  return (
    <div className="flex min-h-screen">
      <Sidebar items={nav} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header data-noprint className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur dark:border-navy-800 dark:bg-navy-900/95">
          <form action="/search" className="relative max-w-md flex-1">
            <IconSearch className="pointer-events-none absolute top-2 left-2.5 h-4 w-4 text-slate-400" />
            <input name="q" className="input pl-8" placeholder="Search orders, containers, customers, drivers, units…" aria-label="Global search" />
          </form>
          <div className="ml-auto flex items-center gap-1">
            {s.can("dispatch.edit") || s.can("customers.edit") ? <QuickCreate canOrder={s.can("dispatch.edit")} canCustomer={s.can("customers.edit")} canDriver={s.can("drivers.edit")} canEquipment={s.can("fleet.edit")} /> : null}
            <Link href="/notifications" className="btn btn-ghost relative" aria-label="Notifications">
              <IconBell />
              {!!count && count > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] leading-4 font-bold text-white">{count > 99 ? "99+" : count}</span>}
            </Link>
            <ThemeToggle />
            <Link href="/account" className="btn btn-ghost hidden sm:inline-flex" title={s.profile.email}>
              {s.profile.full_name || s.profile.email}
            </Link>
            <form action={signOut}><button className="btn btn-ghost">Sign out</button></form>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4 md:p-6">
          {isPending ? (
            <div className="card mx-auto max-w-lg p-6 text-center">
              <h1 className="text-lg font-semibold">Waiting for access</h1>
              <p className="muted mt-2 text-sm">Your account was created. The owner needs to assign your role before you can use IFL-TMS.</p>
            </div>
          ) : children}
        </main>
      </div>
    </div>
  );
}
