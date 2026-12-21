import { describe, expect, it } from "vitest";
import { checkExtraction } from "./intake-check";
import { classifyRailStatus, parseCsv, parseLocalDateTime, parseRailCsv } from "./rail";

const f = (value: string | null, evidence: string | null = value, confidence = 0.95) => ({ value, evidence, confidence });

describe("intake checks", () => {
  const email = "Please pick up container MSKU 123456-5 at CN Brampton. PO 4471-A. LFD 2026-12-24. Rate $650 CAD.";

  it("keeps values found in the message and normalises the container", () => {
    const r = checkExtraction({ container_number: f("MSKU1234565", "MSKU 123456-5"), customer_reference: f("4471-A", "PO 4471-A"), base_rate: f("$650", "Rate $650 CAD") }, email);
    expect(r.extracted.container_number).toBe("MSKU1234565");
    expect(r.extracted.base_rate).toBe("650");
    expect(r.fieldConfidence.customer_reference).toBe(0.95);
  });

  it("flags a reference number that is not in the message as a guess", () => {
    const r = checkExtraction({ customer_reference: f("PO-9999", "PO-9999") }, email);
    expect(r.fieldConfidence.customer_reference).toBeLessThanOrEqual(0.1);
    expect(r.warnings.join(" ")).toMatch(/does not appear/);
  });

  it("rejects invalid dates and enums and flags a bad check digit", () => {
    const r = checkExtraction({ last_free_day: f("Dec 24"), rail_company: f("BNSF"), container_number: f("MSKU1234567") }, "MSKU1234567 Dec 24 BNSF");
    expect(r.extracted.last_free_day).toBeNull();
    expect(r.extracted.rail_company).toBeNull();
    expect(r.warnings.join(" ")).toMatch(/check digit/);
  });

  it("maps CP to CPKC and caps confidence when only a PDF was read", () => {
    const r = checkExtraction({ rail_company: f("CP Rail") }, null);
    expect(r.extracted.rail_company).toBe("CPKC");
    expect(r.fieldConfidence.rail_company).toBe(0.7);
    expect(r.warnings.join(" ")).toMatch(/PDF/);
  });
});

describe("rail CSV", () => {
  it("parses quoted CSV", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
  });

  it("classifies railway statuses", () => {
    expect(classifyRailStatus("Notified - Available for pickup")).toBe("available");
    expect(classifyRailStatus("Customs Hold")).toBe("on_hold");
    expect(classifyRailStatus("Hold Released")).toBe("hold_released");
    expect(classifyRailStatus("Outgate")).toBe("outgated");
    expect(classifyRailStatus("Departed Vancouver")).toBe("in_transit");
    expect(classifyRailStatus("zzz")).toBeNull();
  });

  it("reads Toronto local times in several formats", () => {
    expect(parseLocalDateTime("2026-07-01 14:30")).toBe("2026-07-01T18:30:00.000Z");
    expect(parseLocalDateTime("12/20/2026 2:05 PM")).toBe("2026-12-20T19:05:00.000Z");
    expect(parseLocalDateTime("2026/12/20", "09:00")).toBe("2026-12-20T14:00:00.000Z");
    expect(parseLocalDateTime("not a date")).toBeNull();
  });

  it("maps columns, skips bad rows and keeps the rest", () => {
    const csv = "Equipment ID,Event Description,Event Date,Location,Last Free Day,Railroad\n" +
      "TCLU 123456-7,Available for pickup,2026-12-20 08:15,Brampton ON,2026-12-23,CN\n" +
      "BAD,Arrived,2026-12-20 08:00,,,\n" +
      "MSCU7654321,Something odd,2026-12-20 09:00,,,CPKC\n";
    const r = parseRailCsv(csv, null);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ container_number: "TCLU1234567", event_type: "available", location: "Brampton ON", last_free_day: "2026-12-23", rail_company: "CN" });
    expect(r.errors.map((e) => e.line)).toEqual([3, 4]);
  });

  it("explains a file with no container column", () => {
    const r = parseRailCsv("Foo,Bar\n1,2\n", "CN");
    expect(r.errors[0].message).toMatch(/No container column/);
  });
});
