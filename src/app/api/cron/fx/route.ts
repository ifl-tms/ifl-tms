import { NextResponse, type NextRequest } from "next/server";
import { bearerMatches } from "@/lib/bearer";
import { serviceClient } from "@/lib/supabase/server";

/** Saves the Bank of Canada daily USD/CAD rate (public Valet API). Runs hourly; does nothing once the latest rate is stored. */
export async function POST(req: NextRequest) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.CRON_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const res = await fetch("https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=5", { cache: "no-store" });
  if (!res.ok) return NextResponse.json({ error: `Bank of Canada returned ${res.status}` }, { status: 502 });
  const body = (await res.json()) as { observations?: { d: string; FXUSDCAD?: { v: string } }[] };
  const rows = (body.observations ?? []).filter((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.d) && Number(o.FXUSDCAD?.v) > 0)
    .map((o) => ({ rate_date: o.d, currency: "USD", cad_per_unit: Number(o.FXUSDCAD!.v), source: "bank_of_canada" }));
  if (!rows.length) return NextResponse.json({ saved: 0 });
  const { error, count } = await serviceClient().from("exchange_rates").upsert(rows, { onConflict: "currency,rate_date", ignoreDuplicates: true, count: "exact" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ saved: count ?? 0 });
}
