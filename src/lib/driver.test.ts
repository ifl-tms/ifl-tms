import { describe, expect, it } from "vitest";
import { DICT, STEP_ORDER, nextSteps } from "./driver-i18n";
import { findPaperBounds } from "./scan";

describe("driver app", () => {
  it("offers the steps the database accepts, in order", () => {
    expect(nextSteps(null, true)).toEqual(["accepted"]);
    expect(nextSteps("arrived_pickup", true)).toEqual(["checked_in_pickup", "waiting_pickup", "loaded"]);
    expect(nextSteps("waiting_pickup", true)).toContain("waiting_pickup");
    expect(nextSteps("delivered", true)).toEqual(["leaving_for_empty_return"]);
    expect(nextSteps("delivered", false)).toEqual([]);
    expect(nextSteps("empty_returned", true)).toEqual([]);
  });

  it("has every step, delay reason and document type in English and Punjabi", () => {
    for (const s of STEP_ORDER) { expect(DICT.en.steps[s]).toBeTruthy(); expect(DICT.pa.steps[s]).toMatch(/[\u0A00-\u0A7F]/); }
    expect(Object.keys(DICT.pa.details)).toEqual(Object.keys(DICT.en.details));
    expect(Object.keys(DICT.pa.docTypes)).toEqual(Object.keys(DICT.en.docTypes));
  });

  it("finds a white page on a dark table for auto-crop, and leaves full-page photos alone", () => {
    const w = 100, h = 100, g = new Uint8ClampedArray(w * h).fill(40);
    for (let y = 20; y < 85; y++) for (let x = 25; x < 75; x++) g[y * w + x] = 230;
    const b = findPaperBounds(g, w, h)!;
    expect(b.x).toBeLessThanOrEqual(25); expect(b.x).toBeGreaterThanOrEqual(23);
    expect(b.y).toBeLessThanOrEqual(20); expect(b.w).toBeGreaterThanOrEqual(50); expect(b.h).toBeGreaterThanOrEqual(65);
    expect(findPaperBounds(new Uint8ClampedArray(w * h).fill(230), w, h)).toBeNull();
  });
});
