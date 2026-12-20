"use client";

import Link from "next/link";
import { useActionState } from "react";

export type FieldSpec = {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "number" | "date" | "select" | "textarea" | "checkbox";
  options?: [string, string][];
  required?: boolean;
  step?: string;
  span?: 1 | 2 | 4;
  placeholder?: string;
};
type State = { error?: string; ok?: string } | null;

/** Generic record form used for drivers, equipment and locations. */
export function SimpleForm({ action, fields, values, submitLabel, cancelHref }: {
  action: (s: State, fd: FormData) => Promise<State>; fields: FieldSpec[]; values?: Record<string, unknown>; submitLabel: string; cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const v = (k: string) => (values?.[k] === null || values?.[k] === undefined ? "" : String(values[k]));
  return (
    <form action={formAction} className="card space-y-4 p-4">
      {values?.id ? <input type="hidden" name="id" value={String(values.id)} /> : null}
      {state?.error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map((f) => (
          <label key={f.name} className={`block ${f.span === 2 ? "sm:col-span-2" : f.span === 4 ? "sm:col-span-2 lg:col-span-4" : ""} ${f.type === "checkbox" ? "flex items-center gap-2 self-end pb-2 text-sm" : ""}`}>
            {f.type === "checkbox" ? (
              <><input type="checkbox" name={f.name} defaultChecked={values ? values[f.name] !== false : true} />{f.label}</>
            ) : (
              <>
                <span className="label">{f.label}{f.required ? " *" : ""}</span>
                {f.type === "select" ? (
                  <select name={f.name} className="input" defaultValue={v(f.name) || (f.required ? f.options?.[0]?.[0] : "")} required={f.required}>
                    {!f.required && <option value="">—</option>}
                    {f.options?.map(([val, lab]) => <option key={val} value={val}>{lab}</option>)}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea name={f.name} className="input" rows={3} defaultValue={v(f.name)} />
                ) : (
                  <input name={f.name} type={f.type ?? "text"} step={f.step} className="input" defaultValue={v(f.name)} required={f.required} placeholder={f.placeholder} />
                )}
              </>
            )}
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : submitLabel}</button>
        <Link className="btn btn-secondary" href={cancelHref}>Cancel</Link>
      </div>
    </form>
  );
}
