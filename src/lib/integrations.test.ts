import { describe, expect, it } from "vitest";
import { parseRailEdi, splitX12, zonedToUtc } from "./edi";
import { matchVehicles } from "./samsara-match";

const pad = (s: string, n: number) => s.padEnd(n, " ");
const isa = (sender: string) =>
  ["ISA", "00", pad("", 10), "00", pad("", 10), "ZZ", pad(sender, 15), "ZZ", pad("IFREIGHT", 15), "261221", "1405", "U", "00401", "000000001", "0", "P", ">"].join("*") + "~";

describe("rail EDI", () => {
  it("converts local railway times to UTC across daylight saving", () => {
    expect(zonedToUtc("20261221", "1405", "America/Toronto")).toBe("2026-12-21T19:05:00.000Z");
    expect(zonedToUtc("20260715", "0800", "America/Toronto")).toBe("2026-07-15T12:00:00.000Z");
    expect(zonedToUtc("20261340", "0800", "America/Toronto")).toBeNull();
  });

  it("reads a CN 322 file into rail events and reports unknown codes instead of guessing", () => {
    const raw = isa("CNRR") + [
      "GS*SO*CNRR*IFREIGHT*20261221*1405*1*X*004010",
      "ST*322*0001", "ZC1*X", "N7*TCLU*1234567", "Q5*AV*20261221*1405*ET**BRAMPTON*ON", "N9*BM*MBL123", "SE*5*0001",
      "ST*322*0002", "N7*MSKU*7654321", "Q5*ZZ*20261221*1500*ET**BRAMPTON*ON", "SE*4*0002",
      "ST*322*0003", "N7*BAD*1", "Q5*OA*20261221*1600*ET", "SE*4*0003",
      "ST*214*0004", "SE*2*0004",
      "GE*4*1", "IEA*1*000000001",
    ].join("~") + "~";
    const r = parseRailEdi(raw, null);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ container_number: "TCLU1234567", event_type: "available", event_at: "2026-12-21T19:05:00.000Z", location: "BRAMPTON, ON", rail_company: "CN" });
    expect(r.rows[0].raw).toMatchObject({ status_code: "AV", BM: "MBL123" });
    expect(r.ignored).toMatchObject({ "Status ZZ": 1, "Transaction 214": 1 });
    expect(r.errors[0].message).toMatch(/not a container number/);
    expect(r.types).toMatchObject({ "322": 3, "214": 1 });
  });

  it("reads a 315 with a two-digit year, a hold, and a railway given by the user", () => {
    const raw = isa("SOMEVAN") + ["ST*315*0001", "B4***CH*261221*0930**TGHU*9876543", "R4*D*D*CAMTR*MONTREAL*CA***QC", "SE*4*0001"].join("~") + "~";
    const r = parseRailEdi(raw, "CPKC");
    expect(r.rows[0]).toMatchObject({ container_number: "TGHU9876543", event_type: "on_hold", hold_reason: "Customs hold", location: "MONTREAL, QC", rail_company: "CPKC", event_at: "2026-12-21T14:30:00.000Z" });
  });

  it("rejects files that aren't X12", () => {
    expect(splitX12("container,status\nTCLU1234567,available").error).toMatch(/start with ISA/);
    expect(parseRailEdi("hello", null).errors[0].message).toMatch(/ISA/);
  });
});

describe("Samsara vehicle matching", () => {
  const trucks = [
    { id: "t1", unit_number: "101", vin: "1XKYD49X0LJ123456", samsara_vehicle_id: null },
    { id: "t2", unit_number: "Truck 102", vin: null, samsara_vehicle_id: null },
    { id: "t3", unit_number: "103", vin: null, samsara_vehicle_id: "sv-3" },
    { id: "t4", unit_number: "104", vin: null, samsara_vehicle_id: null },
    { id: "t5", unit_number: "104", vin: null, samsara_vehicle_id: null },
  ];
  it("uses the saved link, then VIN, then unit number, and never guesses between two trucks", () => {
    const m = matchVehicles([
      { id: "sv-1", name: "Freightliner A", vin: "1xkyd49x0lj123456" },
      { id: "sv-2", name: "TRUCK-102" },
      { id: "sv-3", name: "renamed" },
      { id: "sv-4", name: "104" },
      { id: "sv-5", name: "999" },
    ], trucks);
    expect(Object.fromEntries(m)).toEqual({ "sv-1": "t1", "sv-2": "t2", "sv-3": "t3" });
  });
});
