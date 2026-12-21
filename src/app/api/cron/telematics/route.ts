import { NextResponse, type NextRequest } from "next/server";
import { bearerMatches } from "@/lib/bearer";
import { syncSamsara } from "@/lib/samsara";

/** Called by the Cloudflare cron trigger (see worker.ts) to refresh truck positions from Samsara. */
export async function POST(req: NextRequest) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.CRON_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const res = await syncSamsara("schedule");
  return NextResponse.json(res);
}
