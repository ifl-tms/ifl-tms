import "server-only";
import type { InvoiceDoc } from "./invoice-data";
import { escapeHtml } from "./email";

const money = (v: number, c: string) => `${v.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`;

/** Text and HTML for the invoice email and for payment reminders. */
export function invoiceEmail(inv: InvoiceDoc, kind: "invoice" | "reminder", link: string | null, today: string) {
  const co = inv.company;
  const overdue = inv.due_date < today;
  const subject = kind === "invoice"
    ? `Invoice ${inv.invoice_number} from ${co.legal_name}`
    : overdue ? `Overdue: invoice ${inv.invoice_number} (${money(inv.balance, inv.currency)})` : `Reminder: invoice ${inv.invoice_number} is due ${inv.due_date}`;
  const intro = kind === "invoice"
    ? `Please find attached invoice ${inv.invoice_number} for ${money(inv.total, inv.currency)}, due ${inv.due_date}.`
    : overdue
      ? `Our records show invoice ${inv.invoice_number} was due on ${inv.due_date} and ${money(inv.balance, inv.currency)} is still outstanding.`
      : `This is a friendly reminder that invoice ${inv.invoice_number} for ${money(inv.balance, inv.currency)} is due on ${inv.due_date}.`;
  const lines = [
    `Hello ${inv.customer.legal_name},`, "", intro, "",
    `Invoice: ${inv.invoice_number}`, `Due date: ${inv.due_date}`, `Balance: ${money(kind === "invoice" ? inv.total : inv.balance, inv.currency)}`,
    ...(link ? ["", `View the invoice: ${link}`] : []),
    ...(co.payment_instructions ? ["", "How to pay:", co.payment_instructions] : []),
    ...(kind === "reminder" ? ["", "If you have already paid, please disregard this message, or reply with the payment details."] : []),
    "", "Thank you,", co.legal_name, [co.phone, co.email].filter(Boolean).join(" · "),
  ];
  const text = lines.join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a;line-height:1.5">${lines.map((l) =>
    l.startsWith("View the invoice: ") && link ? `<p><a href="${escapeHtml(link)}" style="background:#0b2545;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">View invoice ${escapeHtml(inv.invoice_number)}</a></p>`
      : l === "" ? "<br>" : `<div>${escapeHtml(l)}</div>`).join("")}</div>`;
  return { subject, text, html };
}
