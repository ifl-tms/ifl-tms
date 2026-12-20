"use client";

import { useActionState, useRef, useEffect } from "react";
import { uploadDocuments, type UploadState } from "@/app/actions/documents";

const TYPES: [string, string][] = [
  ["bol", "BOL"], ["signed_bol", "Signed BOL"], ["pod", "POD"], ["eir", "EIR"], ["carrier_confirmation", "Carrier confirmation"],
  ["rate_confirmation", "Rate confirmation"], ["scale_ticket", "Scale ticket"], ["credit_application", "Credit application"],
  ["insurance", "Insurance"], ["licence", "Licence"], ["abstract", "Driver abstract"], ["contract", "Contract / agreement"],
  ["mto_inspection", "MTO inspection"], ["repair_invoice", "Repair invoice"], ["fuel_receipt", "Fuel receipt"],
  ["incident_photo", "Incident photo"], ["equipment_photo", "Equipment photo"], ["other", "Other"],
];

export function UploadForm({ link, defaultType = "other", withExpiry = false }: { link: Record<string, string>; defaultType?: string; withExpiry?: boolean }) {
  const [state, action, pending] = useActionState<UploadState, FormData>(uploadDocuments, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-wrap items-end gap-2">
      {Object.entries(link).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="block"><span className="label">Type</span>
        <select name="doc_type" className="input py-1" defaultValue={defaultType}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
      {withExpiry && <label className="block"><span className="label">Expires</span><input type="date" name="expires_on" className="input py-1" /></label>}
      <label className="block"><span className="label">Files</span>
        <input type="file" name="files" multiple accept=".pdf,image/*,.xlsx,.xls,.csv,.eml" className="block text-sm" required />
      </label>
      <button className="btn btn-sm btn-primary" disabled={pending}>{pending ? "Uploading…" : "Upload"}</button>
      {state?.error && <p className="w-full text-sm text-red-700" role="alert">{state.error}</p>}
      {state?.ok && <p className="w-full text-sm text-emerald-700" role="status">{state.ok}</p>}
    </form>
  );
}
