import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const s = await getSession();
  const items = [
    s.can("users.manage") && { href: "/settings/users", t: "Users", d: "Invite employees, drivers and customers; assign roles; deactivate access." },
    s.can("roles.manage") && { href: "/settings/roles", t: "Roles & permissions", d: "Choose exactly what each role can see and do." },
    s.can("settings.manage") && { href: "/settings/charges", t: "Charge types", d: "Accessorial charges, default rates, taxability and approval rules." },
    s.can("settings.manage") && { href: "/settings/company", t: "Company & automation", d: "Company details, terminal free time, waiting increments, driver update interval, invoice escalation." },
    s.can("settings.manage") && { href: "/settings/connections", t: "Connections", d: "Samsara truck tracking, CN / CPKC rail EDI and APIs, AI email reading: what is connected and what is still needed." },
  ].filter(Boolean) as { href: string; t: string; d: string }[];
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Settings" />
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((i) => <Link key={i.href} href={i.href} className="card block p-4 hover:shadow-md"><div className="font-semibold">{i.t}</div><p className="muted mt-1 text-sm">{i.d}</p></Link>)}
      </div>
    </div>
  );
}
