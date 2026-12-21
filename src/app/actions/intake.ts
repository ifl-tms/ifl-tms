"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DOCUMENTS_BUCKET, getSession } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/orders";
import { aiConfigured, extractLoad, INTAKE_MODEL } from "@/lib/intake-extract";

export type IntakeState = { error?: string; ok?: string } | null;
const MAX_PDF = 20 * 1024 * 1024;

/** Queue a pasted email or an uploaded PDF for review, and read it with AI when that is set up. */
export async function createIntake(_: IntakeState, fd: FormData): Promise<IntakeState> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { error: "You don't have permission to add load requests." };
  const body = String(fd.get("body_text") ?? "").trim().slice(0, 100_000) || null;
  const subject = String(fd.get("subject") ?? "").trim().slice(0, 300) || null;
  const from = String(fd.get("from_address") ?? "").trim().slice(0, 300) || null;
  const file = fd.get("file");
  const pdf = file instanceof File && file.size > 0 ? file : null;
  if (!body && !pdf) return { error: "Paste the email text or choose a PDF." };
  if (pdf && pdf.type !== "application/pdf") return { error: "Only PDF files can be read. For other files, paste the text." };
  if (pdf && pdf.size > MAX_PDF) return { error: "The PDF is larger than 20 MB." };

  let documentId: string | null = null;
  if (pdf) {
    const path = `intake/${crypto.randomUUID()}.pdf`;
    const up = await s.sb.storage.from(DOCUMENTS_BUCKET).upload(path, pdf, { contentType: "application/pdf" });
    if (up.error) return { error: `Upload failed: ${up.error.message}` };
    const { data, error } = await s.sb.from("documents")
      .insert({ doc_type: "intake", storage_path: path, file_name: pdf.name.slice(0, 200), mime_type: pdf.type, size_bytes: pdf.size, title: subject })
      .select("id").single();
    if (error) { await s.sb.storage.from(DOCUMENTS_BUCKET).remove([path]); return { error: friendlyDbError(error.message) }; }
    documentId = data.id;
  }

  const { data: item, error } = await s.sb.from("intake_items")
    .insert({ source: pdf ? "upload" : "paste", subject, from_address: from, body_text: body, document_id: documentId })
    .select("id").single();
  if (error) return { error: friendlyDbError(error.message) };

  if (aiConfigured()) await runExtraction(item.id);
  revalidatePath("/intake");
  redirect(`/intake/${item.id}`);
}

/** Read (or re-read) an item with AI. Never creates an order; the result waits for review. */
async function runExtraction(id: string): Promise<string | null> {
  const s = await getSession();
  const { data: it } = await s.sb.from("intake_items").select("id,subject,from_address,body_text,document_id,status").eq("id", id).single();
  if (!it) return "Item not found.";
  if (["approved", "rejected", "duplicate"].includes(it.status)) return "This item has already been reviewed.";
  let pdfBase64: string | null = null;
  if (it.document_id) {
    const { data: doc } = await s.sb.from("documents").select("storage_path").eq("id", it.document_id).single();
    if (doc) {
      const dl = await s.sb.storage.from(DOCUMENTS_BUCKET).download(doc.storage_path);
      if (dl.data) pdfBase64 = Buffer.from(await dl.data.arrayBuffer()).toString("base64");
    }
  }
  try {
    const r = await extractLoad({ text: it.body_text, subject: it.subject, from: it.from_address, pdfBase64 });
    // Suggest a customer by name or by the sender's email domain; a person confirms it.
    let customerId: string | null = null;
    const name = r.extracted.customer_name?.replace(/[%,()*]/g, "").trim();
    if (name && name.length >= 3) {
      const { data: c } = await s.sb.from("customers").select("id").eq("active", true).or(`legal_name.ilike.%${name}%,dba_name.ilike.%${name}%`).limit(2);
      if (c?.length === 1) customerId = c[0].id;
    }
    const domain = it.from_address?.match(/@([a-z0-9.-]+\.[a-z]{2,})/i)?.[1]?.toLowerCase();
    if (!customerId && domain && !/(gmail|outlook|hotmail|yahoo|icloud|live)\./.test(domain)) {
      const { data: c } = await s.sb.from("customers").select("id").eq("active", true).or(`dispatch_email.ilike.%@${domain},accounting_email.ilike.%@${domain}`).limit(2);
      if (c?.length === 1) customerId = c[0].id;
    }
    const { data: dups } = await s.sb.rpc("intake_duplicates", {
      p_container: r.extracted.container_number, p_customer_ref: r.extracted.customer_reference, p_conf: r.extracted.carrier_confirmation_number,
    });
    const warnings = [...r.warnings];
    for (const d of (dups ?? []) as { order_number: string; reason: string }[]) warnings.unshift(`Possible duplicate of ${d.order_number}: ${d.reason.toLowerCase()}.`);
    await s.sb.from("intake_items").update({
      status: "needs_review", extracted: r.extracted, field_confidence: r.fieldConfidence, overall_confidence: r.overall,
      warnings, model: r.model, error: null, matched_customer_id: customerId,
      duplicate_of_order_id: (dups as { id: string }[] | null)?.[0]?.id ?? null,
    }).eq("id", id);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The AI could not read this item.";
    await s.sb.from("intake_items").update({ status: "failed", error: msg.slice(0, 500), model: INTAKE_MODEL }).eq("id", id);
    return msg;
  }
}

export async function rerunExtraction(_: IntakeState, fd: FormData): Promise<IntakeState> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { error: "You don't have permission." };
  if (!aiConfigured()) return { error: "AI reading isn't set up. Add ANTHROPIC_API_KEY in the hosting settings, or create the order by hand." };
  const id = String(fd.get("id"));
  const err = await runExtraction(id);
  revalidatePath(`/intake/${id}`);
  return err ? { error: err } : { ok: "Read again. Check the fields below." };
}

export async function rejectIntake(_: IntakeState, fd: FormData): Promise<IntakeState> {
  const s = await getSession();
  if (!s.can("dispatch.edit")) return { error: "You don't have permission." };
  const id = String(fd.get("id"));
  const reason = String(fd.get("reject_reason") ?? "").trim();
  const asDuplicate = fd.get("duplicate") === "1";
  if (!reason && !asDuplicate) return { error: "Give a reason." };
  const { error } = await s.sb.from("intake_items")
    .update(asDuplicate ? { status: "duplicate", reject_reason: reason || "Duplicate" } : { status: "rejected", reject_reason: reason })
    .eq("id", id).in("status", ["new", "needs_review", "failed"]);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/intake");
  redirect("/intake");
}
