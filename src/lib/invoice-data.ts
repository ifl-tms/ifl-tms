import type { SupabaseClient } from "@supabase/supabase-js";

export type InvoiceDoc = {
  id: string; invoice_number: string; status: string; currency: string; issue_date: string; due_date: string; terms_days: number;
  subtotal: number; tax_label: string | null; tax_rate: number; tax_amount: number; total: number; amount_paid: number; balance: number; notes: string | null;
  customer: { id: string; legal_name: string; billing_address_line1: string | null; billing_address_line2: string | null; billing_city: string | null;
    billing_province: string | null; billing_postal_code: string | null; dispatch_email: string; accounting_email: string; gst_hst_number: string | null; invoice_attachments: string[] };
  lines: { description: string; quantity: number; unit_price: number; amount: number; order_id: string | null }[];
  company: { legal_name: string; address_line1: string | null; city: string | null; province: string | null; postal_code: string | null; phone: string | null; email: string | null; gst_hst_number: string | null; payment_instructions: string | null };
};

/** Everything needed to show, print or email an invoice. Uses whatever client it is given, so access follows that client. */
export async function loadInvoice(db: SupabaseClient, id: string): Promise<InvoiceDoc | null> {
  const [{ data: inv }, { data: lines }, { data: co }] = await Promise.all([
    db.from("invoices").select("id,invoice_number,status,currency,issue_date,due_date,terms_days,subtotal,tax_label,tax_rate,tax_amount,total,amount_paid,balance,notes,customer:customers!invoices_customer_id_fkey(id,legal_name,billing_address_line1,billing_address_line2,billing_city,billing_province,billing_postal_code,dispatch_email,accounting_email,gst_hst_number,invoice_attachments)").eq("id", id).maybeSingle(),
    db.from("invoice_lines").select("description,quantity,unit_price,amount,order_id").eq("invoice_id", id).order("sort").order("created_at"),
    db.from("companies").select("legal_name,address_line1,city,province,postal_code,phone,email,gst_hst_number,payment_instructions").eq("id", 1).single(),
  ]);
  if (!inv || !co) return null;
  const n = (v: unknown) => Number(v ?? 0);
  return {
    ...(inv as unknown as InvoiceDoc), subtotal: n(inv.subtotal), tax_rate: n(inv.tax_rate), tax_amount: n(inv.tax_amount), total: n(inv.total),
    amount_paid: n(inv.amount_paid), balance: n(inv.balance),
    customer: inv.customer as unknown as InvoiceDoc["customer"],
    lines: (lines ?? []).map((l) => ({ ...l, quantity: n(l.quantity), unit_price: n(l.unit_price), amount: n(l.amount) })),
    company: co as InvoiceDoc["company"],
  };
}
