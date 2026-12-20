import { describe, expect, it } from "vitest";
import { fmtDateTime, fromLocalInput, toLocalInput, money, minutesToHM } from "./format";
import { coerceField, COLUMN_BY_KEY, defaultLayout, resolveLayout, validContainerCheckDigit, friendlyDbError, tabById } from "./orders";
import { toCsv } from "./export";

describe("Toronto time formatting", () => {
  it("shows 24-hour Toronto time in winter and summer", () => {
    expect(fmtDateTime("2026-12-20T23:05:00Z")).toBe("2026-12-20 18:05");
    expect(fmtDateTime("2026-07-01T12:00:00Z")).toBe("2026-07-01 08:00");
  });
  it("round-trips datetime-local inputs across DST", () => {
    expect(fromLocalInput("2026-12-20T18:05")).toBe("2026-12-20T23:05:00.000Z");
    expect(fromLocalInput("2026-07-01 08:00")).toBe("2026-07-01T12:00:00.000Z");
    expect(toLocalInput("2026-07-01T12:00:00Z")).toBe("2026-07-01T08:00");
    expect(fromLocalInput("garbage")).toBeNull();
  });
  it("formats money and minutes", () => {
    expect(money(1234.5)).toBe("1,234.50");
    expect(money(10, "USD")).toBe("10.00 USD");
    expect(minutesToHM(185)).toBe("3:05");
  });
});

describe("dispatch board model", () => {
  it("hides money columns from users without rate access", () => {
    const withRates = resolveLayout(defaultLayout(), true).map((c) => c.key);
    const noRates = resolveLayout(defaultLayout(), false).map((c) => c.key);
    expect(withRates).toContain("total_revenue");
    expect(noRates).not.toContain("total_revenue");
    expect(noRates).not.toContain("base_rate");
  });
  it("keeps saved order, renames and custom columns, and appends new catalogue columns", () => {
    const cols = resolveLayout({ columns: [{ key: "notes", label: "Remarks", width: 300 }, { key: "custom:temp", label: "Reefer temp" }, { key: "gone" }] }, true);
    expect(cols[0]).toMatchObject({ key: "notes", label: "Remarks", width: 300 });
    expect(cols[1].def.label).toBe("Reefer temp");
    expect(cols.find((c) => c.key === "gone")).toBeUndefined();
    expect(cols.find((c) => c.key === "order_number")?.hidden).toBe(true);
  });
  it("coerces edited cell values", () => {
    expect(coerceField(COLUMN_BY_KEY.get("base_rate")!, "$1,250.50")).toEqual({ ok: true, value: 1250.5 });
    expect(coerceField(COLUMN_BY_KEY.get("base_rate")!, "-5").ok).toBe(false);
    expect(coerceField(COLUMN_BY_KEY.get("container_number")!, "msku 123456-7")).toEqual({ ok: true, value: "MSKU1234567" });
    expect(coerceField(COLUMN_BY_KEY.get("status")!, "flying").ok).toBe(false);
    expect(coerceField(COLUMN_BY_KEY.get("notes")!, "  ")).toEqual({ ok: true, value: null });
  });
  it("validates ISO 6346 check digits", () => {
    expect(validContainerCheckDigit("CSQU3054383")).toBe(true);
    expect(validContainerCheckDigit("CSQU3054384")).toBe(false);
  });
  it("explains database errors in plain words", () => {
    expect(friendlyDbError('duplicate key value violates unique constraint "orders_open_container_unique"')).toMatch(/already on another open order/);
  });
  it("falls back to the first tab", () => {
    expect(tabById("nope").id).toBe("all-open");
    expect(tabById("upcoming-cn").filter.rail_company).toBe("CN");
  });
});

describe("CSV export", () => {
  it("quotes and defuses formulas", () => {
    expect(toCsv(["a", "b"], [["=SUM(1)", 'x,"y"']])).toBe("a,b\r\n'=SUM(1),\"x,\"\"y\"\"\"\r\n");
  });
});
