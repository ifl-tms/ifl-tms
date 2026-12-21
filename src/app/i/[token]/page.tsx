import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/supabase/server";
import { invoiceIdFromToken } from "@/lib/invoice-link";
import { loadInvoice } from "@/lib/invoice-data";
import { PrintLink } from "./print";

export const metadata = { title: "Invoice", robots: { index: false, follow: false } };
const money = (v: number, c: string) => `${v.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`;

/** Read-only invoice for the customer, opened from the secure link in the invoice or reminder email. */
export default async function PublicInvoice({ params }: PageProps<"/i/[token]">) {
  const { token } = await params;
  const id = invoiceIdFromToken(token);
  if (!id) notFound();
  const inv = await loadInvoice(serviceClient(), id);
  if (!inv || inv.status === "draft" || inv.status === "void") notFound();
  const co = inv.company, c = inv.customer;
  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-slate-900 sm:p-10">
      <div className="mb-4 flex justify-end print:hidden"><PrintLink /></div>
      <header className="flex flex-wrap justify-between gap-6">
        <div>
          <div className="text-xl font-bold text-navy-800">{co.legal_name}</div>
          <div className="text-sm">{co.address_line1}<br />{[co.city, co.province, co.postal_code].filter(Boolean).join(", ")}<br />{[co.phone, co.email].filter(Boolean).join(" · ")}</div>
          {co.gst_hst_number && <div className="text-sm">GST/HST # {co.gst_hst_number}</div>}
        </div>
        <div className="text-right">
          <div className="text-2xl font-semibold">INVOICE</div>
          <div className="text-lg">{inv.invoice_number}</div>
          <div className="text-sm">Date: {inv.issue_date}<br />Terms: Net {inv.terms_days}<br /><b>Due: {inv.due_date}</b></div>
        </div>
      </header>
      <section className="mt-6 text-sm">
        <div className="text-xs font-semibold uppercase text-slate-500">Bill to</div>
        <div className="font-medium">{c.legal_name}</div>
        <div>{[c.billing_address_line1, c.billing_address_line2].filter(Boolean).join(", ")}</div>
        <div>{[c.billing_city, c.billing_province, c.billing_postal_code].filter(Boolean).join(", ")}</div>
      </section>
      <table className="mt-6 w-full text-sm">
        <thead><tr className="border-b-2 border-navy-800 text-left"><th className="py-1">Description</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr></thead>
        <tbody>{inv.lines.map((l, i) => (
          <tr key={i} className="border-b border-slate-200"><td className="py-1 pr-2">{l.description}</td><td className="text-right">{l.quantity}</td><td className="text-right">{l.unit_price.toFixed(2)}</td><td className="text-right">{l.amount.toFixed(2)}</td></tr>
        ))}</tbody>
      </table>
      <dl className="ml-auto mt-4 w-64 text-sm">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(inv.subtotal, inv.currency)}</dd></div>
        {!!inv.tax_amount && <div className="flex justify-between"><dt>{inv.tax_label}</dt><dd>{money(inv.tax_amount, inv.currency)}</dd></div>}
        <div className="flex justify-between font-semibold"><dt>Total</dt><dd>{money(inv.total, inv.currency)}</dd></div>
        {!!inv.amount_paid && <div className="flex justify-between"><dt>Paid</dt><dd>{money(inv.amount_paid, inv.currency)}</dd></div>}
        <div className="flex justify-between border-t border-slate-300 font-bold"><dt>Balance due</dt><dd>{money(inv.balance, inv.currency)}</dd></div>
      </dl>
      {co.payment_instructions && <section className="mt-6 whitespace-pre-wrap text-sm"><b>How to pay</b><br />{co.payment_instructions}</section>}
    </main>
  );
}
