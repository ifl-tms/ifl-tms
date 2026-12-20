import { NextResponse, type NextRequest } from "next/server";
import { DOCUMENTS_BUCKET, getSession } from "@/lib/supabase/server";

// Opens a document through a short-lived signed link, after row-level security confirms access.
export async function GET(_req: NextRequest, ctx: RouteContext<"/documents/[id]">) {
  const s = await getSession();
  const { id } = await ctx.params;
  const { data: doc } = await s.sb.from("documents").select("storage_path,file_name").eq("id", id).maybeSingle();
  if (!doc) return new NextResponse("Not found", { status: 404 });
  const { data, error } = await s.sb.storage.from(DOCUMENTS_BUCKET).createSignedUrl(doc.storage_path, 300, { download: false });
  if (error || !data) return new NextResponse("File unavailable", { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
