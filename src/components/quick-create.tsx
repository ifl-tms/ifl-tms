"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { IconPlus } from "./icons";

export function QuickCreate(p: { canOrder: boolean; canCustomer: boolean; canDriver: boolean; canEquipment: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const items = [
    p.canOrder && { href: "/orders/new", label: "New order" },
    p.canCustomer && { href: "/customers/new", label: "New customer" },
    p.canDriver && { href: "/drivers/new", label: "New driver" },
    p.canEquipment && { href: "/fleet/new", label: "New equipment" },
  ].filter(Boolean) as { href: string; label: string }[];
  return (
    <div className="relative" ref={ref}>
      <button className="btn btn-primary" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        <IconPlus className="h-4 w-4" /> <span className="hidden sm:inline">Create</span>
      </button>
      {open && (
        <div role="menu" className="card absolute right-0 z-50 mt-1 w-44 py-1">
          {items.map((i) => (
            <Link key={i.href} href={i.href} role="menuitem" onClick={() => setOpen(false)} className="block px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-navy-800">
              {i.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
