import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { InvoiceDoc } from "./invoice-data";

const NAVY = rgb(0.043, 0.145, 0.271);
const GREY = rgb(0.4, 0.45, 0.5);
const fmt = (v: number) => v.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Standard PDF fonts only cover Latin-1; replace anything else so a stray character can't break the PDF. */
const safe = (s: string | null | undefined) => (s ?? "").replace(/[→]/g, "->").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of safe(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

/** Letter-size invoice PDF with the company header, bill-to, lines, totals and payment instructions. */
export async function invoicePdf(inv: InvoiceDoc): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${inv.invoice_number}`);
  pdf.setAuthor(inv.company.legal_name);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 48;
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, yy: number, o: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const size = o.size ?? 10, f = o.f ?? font, t = safe(s);
    page.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y: yy, size, font: f, color: o.color ?? rgb(0, 0, 0) });
  };

  const co = inv.company, c = inv.customer;
  text(co.legal_name, M, y, { size: 16, f: bold, color: NAVY });
  text("INVOICE", W - M, y, { size: 20, f: bold, color: NAVY, right: true });
  y -= 16;
  [co.address_line1, [co.city, co.province, co.postal_code].filter(Boolean).join(", "), [co.phone, co.email].filter(Boolean).join(" · "),
    co.gst_hst_number ? `GST/HST # ${co.gst_hst_number}` : ""].filter(Boolean).forEach((l, i) => text(l!, M, y - i * 13, { color: GREY }));
  text(inv.invoice_number, W - M, y, { size: 12, f: bold, right: true });
  text(`Date: ${inv.issue_date}`, W - M, y - 15, { right: true });
  text(`Terms: Net ${inv.terms_days}`, W - M, y - 28, { right: true });
  text(`Due: ${inv.due_date}`, W - M, y - 41, { f: bold, right: true });
  y -= 72;

  text("BILL TO", M, y, { size: 8, f: bold, color: GREY });
  y -= 14;
  [c.legal_name, c.billing_address_line1, c.billing_address_line2, [c.billing_city, c.billing_province, c.billing_postal_code].filter(Boolean).join(", "),
    c.gst_hst_number ? `GST/HST # ${c.gst_hst_number}` : ""].filter(Boolean).forEach((l, i) => text(l!, M, y - i * 13, { f: i === 0 ? bold : font }));
  y -= 80;

  const cols = { desc: M, qty: 400, rate: 480, amt: W - M };
  const header = () => {
    page.drawRectangle({ x: M - 4, y: y - 5, width: W - 2 * M + 8, height: 18, color: NAVY });
    text("Description", cols.desc, y, { f: bold, color: rgb(1, 1, 1) });
    text("Qty", cols.qty, y, { f: bold, color: rgb(1, 1, 1), right: true });
    text("Rate", cols.rate, y, { f: bold, color: rgb(1, 1, 1), right: true });
    text(`Amount (${inv.currency})`, cols.amt, y, { f: bold, color: rgb(1, 1, 1), right: true });
    y -= 22;
  };
  header();
  for (const l of inv.lines) {
    const desc = wrap(l.description, font, 9.5, cols.qty - cols.desc - 50);
    if (y - desc.length * 12 < M + 120) { page = pdf.addPage([W, H]); y = H - M; header(); }
    desc.forEach((d, i) => text(d, cols.desc, y - i * 12, { size: 9.5 }));
    text(String(l.quantity), cols.qty, y, { size: 9.5, right: true });
    text(fmt(l.unit_price), cols.rate, y, { size: 9.5, right: true });
    text(fmt(l.amount), cols.amt, y, { size: 9.5, right: true });
    y -= desc.length * 12 + 6;
    page.drawLine({ start: { x: M, y: y + 3 }, end: { x: W - M, y: y + 3 }, thickness: 0.3, color: rgb(0.85, 0.87, 0.9) });
  }
  y -= 8;
  const total = (label: string, v: number, strong = false) => {
    text(label, cols.rate, y, { f: strong ? bold : font, right: true });
    text(`${fmt(v)} ${inv.currency}`, cols.amt, y, { f: strong ? bold : font, right: true });
    y -= 15;
  };
  total("Subtotal", inv.subtotal);
  if (inv.tax_amount) total(inv.tax_label ?? "Tax", inv.tax_amount);
  total("Total", inv.total, true);
  if (inv.amount_paid) { total("Paid", inv.amount_paid); total("Balance due", inv.balance, true); }

  y -= 16;
  if (inv.notes) { wrap(inv.notes, font, 9.5, W - 2 * M).forEach((l) => { text(l, M, y, { size: 9.5 }); y -= 12; }); y -= 6; }
  if (co.payment_instructions) {
    text("Payment instructions", M, y, { f: bold, size: 9.5 }); y -= 13;
    wrap(co.payment_instructions, font, 9.5, W - 2 * M).forEach((l) => { text(l, M, y, { size: 9.5 }); y -= 12; });
  }
  pdf.getPages().forEach((p, i, all) => {
    const t = safe(`${inv.invoice_number} · page ${i + 1} of ${all.length}`);
    p.drawText(t, { x: W - M - font.widthOfTextAtSize(t, 8), y: 24, size: 8, font, color: GREY });
  });
  return pdf.save();
}
