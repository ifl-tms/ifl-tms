"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/orders";

export type AcctState = { error?: string; ok?: string } | null;

const TAX: Record<string, { rate: number; label: string | null }> = {
  none: { rate: 0, label: null },
  gst5: { rate: 5, label: "GST 5%" },
  hst13: { rate: 13, label: "HST 13%" },
  hst15: { rate: 15, label: "HST 15%" },
};

function taxFrom(fd: FormData): { rate: number; label: string | null } | string {
  const choice = String(fd.get("tax") ?? "");
  if (choice === "custom") {
    const rate = Number(fd.get("tax_rate"));
    const label = String(fd.get("tax_label") ?? "").trim();
    if (!Number.isFinite(rate) || rate <= 0 || rate > 30) return "Enter a tax rate between 0 and 30%.";
    if (!label) return "Name the tax (for example HST 13%).";
    return { rate, label };
  }
  if (!(choice in TAX)) return "Choose the tax for this invoice. Tax is never added automatically.";
  return TAX[choice];
}

async function need(perm: "accounting.edit") {
  const s = await getSession();
  return s.can(perm) ? s : null;
}

export async function createInvoice(_: AcctState, fd: FormData): Promise<AcctState> {
  const s = await need("accounting.edit");
  if (!s) return { error: "You don't have permission to create invoices." };
  const ids = fd.getAll("order_id").map(String).filter(Boolean);
  if (!ids.length) return { error: "Tick at least one load." };
  const tax = taxFrom(fd);
  if (typeof tax === "string") return { error: tax };
  const { data, error } = await s.sb.rpc("create_invoice", { p_order_ids: ids, p_tax_rate: tax.rate, p_tax_label: tax.label, p_notes: String(fd.get("notes") ?? "") || null });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/accounting");
  revalidatePath("/dispatch");
  redirect(`/accounting/invoices/${data}`);
}

export async function updateDraft(_: AcctState, fd: FormData): Promise<AcctState> {
  const s = await need("accounting.edit");
  if (!s) return { error: "You don't have permission." };
  const id = String(fd.get("id"));
  const tax = taxFrom(fd);
  if (typeof tax === "string") return { error: tax };
  const issue = String(fd.get("issue_date") ?? "");
  const terms = Number(fd.get("terms_days"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issue)) return { error: "Enter the invoice date." };
  if (!Number.isInteger(terms) || terms < 0 || terms > 180) return { error: "Terms must be 0 to 180 days." };
  const { error } = await s.sb.from("invoices").update({ tax_rate: tax.rate, tax_label: tax.label, issue_date: issue, terms_days: terms, notes: String(fd.get("notes") ?? "") || null })
    .eq("id", id).eq("status", "draft");
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/accounting/invoices/${id}`);
  return { ok: "Saved." };
}

export async function addInvoiceLine(_: AcctState, fd: FormData): Promise<AcctState> {
  const s = await need("accounting.edit");
  if (!s) return { error: "You don't have permission." };
  const id = String(fd.get("id"));
  const description = String(fd.get("description") ?? "").trim();
  const quantity = Number(fd.get("quantity") || 1);
  const unit_price = Number(String(fd.get("unit_price") ?? "").replace(/[$,\s]/g, ""));
  if (!description) return { error: "Describe the line." };
  if (!Number.isFinite(quantity) || quantity <= 0) return { error: "Quantity must be above zero." };
  if (!Number.isFinite(unit_price)) return { error: "Enter the price." };
  const { error } = await s.sb.from("invoice_lines").insert({ invoice_id: id, description, quantity, unit_price, line_type: "other", sort: 100000 });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/accounting/invoices/${id}`);
  return { ok: "Line added." };
}

export async function removeInvoiceLine(fd: FormData) {
  const s = await need("accounting.edit");
  if (!s) return;
  const id = String(fd.get("invoice_id"));
  await s.sb.from("invoice_lines").delete().eq("id", String(fd.get("line_id"))).eq("line_type", "other");
  revalidatePath(`/accounting/invoices/${id}`);
}

/** Records that the invoice went to the customer. Email delivery from IFL-TMS is not connected yet; send the PDF from your mailbox. */
export async function markSent(_: AcctState, fd: FormData): Promise<AcctState> {
  const s = await need("accounting.edit");
  if (!s) return { error: "You don't have permission." };
  const id = String(fd.get("id"));
  const to = String(fd.get("sent_to") ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+(\s*[,;]\s*[^@\s]+@[^@\s]+\.[^@\s]+)*$/.test(to)) return { error: "Enter the email address(es) it was sent to." };
  const { error } = await s.sb.from("invoices").update({ status: "sent", sent_to: to }).eq("id", id).eq("status", "draft");
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/accounting/invoices/${id}`);
  revalidatePath("/accounting");
  return { ok: "Marked as sent." };
}

export async function voidInvoice(_: AcctState, fd: FormData): Promise<AcctState> {
  const s = await need("accounting.edit");
  if (!s) return { error: "You don't have permission." };
  const id = String(fd.get("id"));
  const reason = String(fd.get("void_reason") ?? "").trim();
  if (!reason) return { error: "Give the reason for voiding." };
  const { error } = await s.sb.from("invoices").update({ status: "void", void_reason: reason }).eq("id", id).in("status", ["sent", "partially_paid"]);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/accounting/invoices/${id}`);
  revalidatePath("/accounting");
  return { ok: "Invoice voided. Its loads are back in Ready to invoice." };
}

export async function deleteDraft(_: AcctState, fd: FormData): Promise<AcctState> {
  const s = await need("accounting.edit");
  if (!s) return { error: "You don't have permission." };
  const { error } = await s.sb.from("invoices").delete().eq("id", String(fd.get("id"))).eq("status", "draft");
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/accounting");
  redirect("/accounting?tab=ready");
}

export async function recordPayment(_: AcctState, fd: FormData): Promise<AcctState> {
  const s = await need("accounting.edit");
  if (!s) return { error: "You don't have permission to record payments." };
  const invoice_id = String(fd.get("invoice_id"));
  const amount = Number(String(fd.get("amount") ?? "").replace(/[$,\s]/g, ""));
  const reversal = fd.get("reversal") === "on";
  const notes = String(fd.get("notes") ?? "").trim() || null;
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter an amount above zero." };
  if (reversal && !notes) return { error: "A reversal needs a note saying why." };
  const { data: inv } = await s.sb.from("invoices").select("customer_id").eq("id", invoice_id).single();
  if (!inv) return { error: "Invoice not found." };
  const { error } = await s.sb.from("payments").insert({
    invoice_id, customer_id: inv.customer_id, amount: reversal ? -amount : amount,
    received_on: String(fd.get("received_on") ?? "") || undefined, method: String(fd.get("method") ?? "eft"),
    reference: String(fd.get("reference") ?? "").trim() || null, notes,
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/accounting/invoices/${invoice_id}`);
  revalidatePath("/accounting");
  return { ok: reversal ? "Reversal recorded." : "Payment recorded." };
}
