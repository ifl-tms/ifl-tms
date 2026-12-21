import { NextResponse, type NextRequest } from "next/server";
import { bearerMatches } from "@/lib/bearer";
import { parseRailEdi } from "@/lib/edi";
import { storeRailRows } from "@/lib/rail-store";
import { serviceClient } from "@/lib/supabase/server";

/**
 * Inbound address for rail EDI (X12 322 / 315). A railway, VAN or EDI provider POSTs the raw file here with
 * `Authorization: Bearer <RAIL_EDI_TOKEN>`. Optional `?rail=CN` or `?rail=CPKC` names the sender when the ISA header doesn't.
 */
export async function POST(req: NextRequest) {
  if (!process.env.RAIL_EDI_TOKEN) return NextResponse.json({ error: "Inbound EDI is not turned on (RAIL_EDI_TOKEN is not set)." }, { status: 503 });
  if (!bearerMatches(req.headers.get("authorization"), process.env.RAIL_EDI_TOKEN)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 5 * 1024 * 1024) return NextResponse.json({ error: "Payload larger than 5 MB." }, { status: 413 });
  const text = await req.text();
  if (text.length > 5 * 1024 * 1024) return NextResponse.json({ error: "Payload larger than 5 MB." }, { status: 413 });
  if (!text.trimStart().startsWith("ISA")) return NextResponse.json({ error: "Body must be an X12 interchange starting with ISA." }, { status: 400 });
  const railParam = req.nextUrl.searchParams.get("rail")?.toUpperCase();
  const company = railParam === "CN" || railParam === "CPKC" ? railParam : null;

  const db = serviceClient();
  const { data: run } = await db.from("integration_runs").insert({ integration: "rail_edi", trigger: "inbound" }).select("id").single();
  const finish = (ok: boolean, summary: Record<string, unknown> | null, error: string | null) =>
    run ? db.from("integration_runs").update({ finished_at: new Date().toISOString(), ok, summary, error }).eq("id", run.id) : null;

  const parsed = parseRailEdi(text, company);
  if (!parsed.rows.length) {
    await finish(false, { types: parsed.types, ignored: parsed.ignored }, parsed.errors[0]?.message ?? "No usable status messages.");
    // 200 so the sender doesn't retry a file that will never contain events; the details are logged.
    return NextResponse.json({ received: true, added: 0, errors: parsed.errors.slice(0, 20), ignored: parsed.ignored });
  }
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const res = await storeRailRows(db, parsed.rows, { fileName: `Inbound EDI ${stamp} UTC`, company: company ?? parsed.rows[0].rail_company, channel: "edi_inbound", errors: parsed.errors, source: "edi" });
  if ("error" in res) {
    await finish(false, null, res.error);
    return NextResponse.json({ error: "Couldn't store the events; send again later." }, { status: 500 });
  }
  const summary = { added: res.added, matched: res.matched, duplicates: res.duplicates, errors: parsed.errors.length, types: parsed.types, ignored: parsed.ignored };
  await finish(true, summary, null);
  return NextResponse.json({ received: true, ...summary });
}
