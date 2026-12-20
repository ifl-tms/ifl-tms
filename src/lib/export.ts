import ExcelJS from "exceljs";

/** RFC 4180 CSV. Cells that start with = + - @ are prefixed so spreadsheets don't run them as formulas. */
export function toCsv(headers: string[], rows: string[][]): string {
  const esc = (v: string) => {
    let s = v ?? "";
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
}

export async function toXlsx(sheetName: string, headers: string[], rows: string[][], widths?: number[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "IFL-TMS";
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  ws.columns = headers.map((h, i) => ({ header: h, key: String(i), width: Math.max(8, Math.round((widths?.[i] ?? 100) / 7)) }));
  for (const r of rows) ws.addRow(r.map((v) => (/^[=+\-@]/.test(v ?? "") ? `'${v}` : v)));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B2545" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
