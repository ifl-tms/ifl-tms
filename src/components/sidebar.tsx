"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./brand";
import * as Icons from "./icons";

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS };

const ICONS = {
  dashboard: Icons.IconDashboard, grid: Icons.IconGrid, building: Icons.IconBuilding, users: Icons.IconUsers,
  truck: Icons.IconTruck, pin: Icons.IconPin, shield: Icons.IconShield, settings: Icons.IconSettings, log: Icons.IconLog,
  inbox: Icons.IconInbox, train: Icons.IconTrain, dollar: Icons.IconDollar,
};

export function Sidebar({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved preference once after mount
    setCollapsed(localStorage.getItem("ifl-sidebar") === "1");
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- close the mobile menu on navigation
    setMobileOpen(false);
  }, [path]);
  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem("ifl-sidebar", c ? "0" : "1");
      return !c;
    });
  };
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
      <button className="btn btn-primary fixed bottom-4 left-4 z-50 md:hidden" onClick={() => setMobileOpen((o) => !o)} aria-label="Menu">
        <Icons.IconMenu />
      </button>
      <aside data-noprint
        className={`${mobileOpen ? "translate-x-0" : "-translate-x-full"} fixed inset-y-0 left-0 z-40 flex flex-col bg-navy-900 text-navy-100 transition-all md:sticky md:top-0 md:h-screen md:translate-x-0 ${collapsed ? "w-16" : "w-60"}`}
      >
        <div className="flex h-14 items-center justify-between px-3">
          <Link href="/"><Logo compact={collapsed} /></Link>
          {!collapsed && (
            <button onClick={toggle} className="hidden rounded p-1 text-navy-200 hover:bg-navy-800 md:block" aria-label="Collapse sidebar" title="Collapse">
              «
            </button>
          )}
        </div>
        {collapsed && (
          <button onClick={toggle} className="mx-auto mb-2 hidden rounded p-1 text-navy-200 hover:bg-navy-800 md:block" aria-label="Expand sidebar" title="Expand">»</button>
        )}
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
          {items.map((n) => {
            const Icon = ICONS[n.icon];
            return (
              <Link
                key={n.href}
                href={n.href}
                title={collapsed ? n.label : undefined}
                className={`flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium ${active(n.href) ? "bg-navy-700 text-white" : "text-navy-100 hover:bg-navy-800 hover:text-white"}`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {!collapsed && <span className="truncate">{n.label}</span>}
              </Link>
            );
          })}
        </nav>
      </aside>
      {mobileOpen && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMobileOpen(false)} />}
    </>
  );
}
