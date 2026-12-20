import "server-only";
import type { Db } from "@/lib/supabase/server";

import type { RefOptions } from "@/lib/options-types";
export type { Option, RefOptions } from "@/lib/options-types";

/** Drop-down choices for order forms and board cells. Inactive records are excluded. */
export async function loadRefOptions(sb: Db): Promise<RefOptions> {
  const [c, d, e, l, p] = await Promise.all([
    sb.from("customers").select("id,legal_name,credit_status").eq("active", true).order("legal_name"),
    sb.from("drivers").select("id,first_name,last_name,licence_expiry").eq("status", "active").order("first_name"),
    sb.from("equipment").select("id,type,unit_number,chassis_size,status").in("type", ["truck", "chassis", "trailer"]).eq("status", "active").order("unit_number"),
    sb.from("locations").select("id,name,city,kind").eq("active", true).order("name"),
    sb.from("profiles").select("id,full_name,email,role_id").eq("active", true).in("role_id", ["owner", "administrator", "dispatch_manager", "dispatcher", "brokerage_manager"]).order("full_name"),
  ]);
  const eq = (t: string) => (e.data ?? []).filter((x) => x.type === t).map((x) => ({ id: x.id, label: x.unit_number, hint: x.chassis_size ? `${x.chassis_size}'` : undefined }));
  return {
    customer: (c.data ?? []).map((x) => ({ id: x.id, label: x.legal_name, hint: x.credit_status === "rejected" || x.credit_status === "on_hold" ? `credit ${x.credit_status}` : undefined })),
    driver: (d.data ?? []).map((x) => ({ id: x.id, label: `${x.first_name} ${x.last_name}` })),
    truck: eq("truck"),
    chassis: eq("chassis"),
    trailer: eq("trailer"),
    location: (l.data ?? []).map((x) => ({ id: x.id, label: x.name, hint: x.city ?? undefined })),
    dispatcher: (p.data ?? []).map((x) => ({ id: x.id, label: x.full_name || x.email })),
  };
}
