import Link from "next/link";
import type { ReactNode } from "react";
import { daysUntil } from "@/lib/format";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <div className="muted mt-0.5 text-sm">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, href, tone = "default", hint }: { label: string; value: ReactNode; href?: string; tone?: "default" | "warn" | "bad" | "good"; hint?: string }) {
  const toneCls = { default: "", warn: "text-amber-600 dark:text-amber-400", bad: "text-red-600 dark:text-red-400", good: "text-emerald-600 dark:text-emerald-400" }[tone];
  const body = (
    <div className="card h-full p-4 transition-shadow hover:shadow-md">
      <div className="muted text-xs font-semibold tracking-wide uppercase">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${toneCls}`}>{value}</div>
      {hint && <div className="muted mt-0.5 text-xs">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="muted px-4 py-8 text-center text-sm">{children}</div>;
}

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const cls = {
    info: "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-100",
    warn: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100",
    error: "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100",
    ok: "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  }[tone];
  return <div className={`mb-4 rounded-md border px-3 py-2 text-sm ${cls}`} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}

export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="muted text-xs font-semibold tracking-wide uppercase">{k}</dt>
          <dd className="mt-0.5 break-words">{v === null || v === undefined || v === "" ? <span className="muted">—</span> : v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ExpiryCell({ date }: { date: string | null }) {
  const d = daysUntil(date);
  if (!date) return <span className="muted">—</span>;
  const cls = d! < 0 ? "bg-red-100 text-red-800" : d! <= 30 ? "bg-amber-100 text-amber-800" : "";
  return <span className={`pill ${cls}`}>{date}{d! < 0 ? " · expired" : d! <= 30 ? ` · ${d}d` : ""}</span>;
}

