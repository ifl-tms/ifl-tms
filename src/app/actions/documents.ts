"use server";

import { revalidatePath } from "next/cache";
import { DOCUMENTS_BUCKET, getSession } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/orders";

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "text/csv", "message/rfc822"]);

export type UploadState = { error?: string; ok?: string; ids?: string[] } | null;

/** Upload one or more files to the private documents bucket and link them to an order, customer, driver or unit. */
export async function uploadDocuments(_: UploadState, fd: FormData): Promise<UploadState> {
  const s = await getSession();
  const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: "Choose at least one file." };
  const doc_type = String(fd.get("doc_type") ?? "other");
  const link = {
    order_id: (fd.get("order_id") as string) || null,
    customer_id: (fd.get("customer_id") as string) || null,
    driver_id: (fd.get("driver_id") as string) || null,
    equipment_id: (fd.get("equipment_id") as string) || null,
  };
  const folder = link.order_id ? `orders/${link.order_id}` : link.customer_id ? `customers/${link.customer_id}` : link.driver_id ? `drivers/${link.driver_id}` : link.equipment_id ? `equipment/${link.equipment_id}` : "misc";
  let n = 0;
  const ids: string[] = [];
  for (const f of files) {
    if (f.size > MAX_BYTES) return { error: `${f.name} is larger than 25 MB.` };
    if (f.type && !ALLOWED.has(f.type)) return { error: `${f.name}: this file type isn't allowed.` };
    const ext = (f.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
    const path = `${folder}/${crypto.randomUUID()}.${ext}`;
    const up = await s.sb.storage.from(DOCUMENTS_BUCKET).upload(path, f, { contentType: f.type || "application/octet-stream" });
    if (up.error) return { error: `Upload failed for ${f.name}: ${up.error.message}` };
    const { data: row, error } = await s.sb.from("documents").insert({
      ...link, doc_type, storage_path: path, file_name: f.name.slice(0, 200), mime_type: f.type, size_bytes: f.size,
      title: (fd.get("title") as string) || null, expires_on: (fd.get("expires_on") as string) || null,
    }).select("id").single();
    if (error) {
      await s.sb.storage.from(DOCUMENTS_BUCKET).remove([path]);
      return { error: friendlyDbError(error.message) };
    }
    ids.push(row.id);
    n++;
  }
  if (s.profile.driver_id) revalidatePath("/driver", "layout");
  if (link.order_id) revalidatePath(`/orders/${link.order_id}`);
  if (link.customer_id) revalidatePath(`/customers/${link.customer_id}`);
  if (link.driver_id) revalidatePath(`/drivers/${link.driver_id}`);
  if (link.equipment_id) revalidatePath(`/fleet/${link.equipment_id}`);
  return { ok: `${n} file${n === 1 ? "" : "s"} uploaded.`, ids };
}
