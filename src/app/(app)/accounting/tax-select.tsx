"use client";

import { useState } from "react";

/** Tax is a deliberate choice on every invoice; nothing is pre-selected. */
export function TaxSelect({ initial }: { initial?: { rate: number; label: string | null } }) {
  const preset = !initial ? "" : initial.rate === 0 ? "none" : initial.label === "GST 5%" ? "gst5" : initial.label === "HST 13%" ? "hst13" : initial.label === "HST 15%" ? "hst15" : "custom";
  const [v, setV] = useState(preset);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block"><span className="label">Tax *</span>
        <select name="tax" className="input" value={v} onChange={(e) => setV(e.target.value)} required>
          <option value="" disabled>Choose…</option>
          <option value="none">No tax (exempt / zero-rated / outside Canada)</option>
          <option value="hst13">HST 13% (Ontario)</option>
          <option value="gst5">GST 5%</option>
          <option value="hst15">HST 15%</option>
          <option value="custom">Other rate…</option>
        </select>
      </label>
      {v === "custom" && (
        <>
          <label className="block"><span className="label">Rate %</span><input name="tax_rate" type="number" step="0.001" min="0" max="30" className="input w-24" defaultValue={initial?.rate || ""} required /></label>
          <label className="block"><span className="label">Tax name</span><input name="tax_label" className="input w-36" defaultValue={initial?.label ?? ""} required /></label>
        </>
      )}
    </div>
  );
}
