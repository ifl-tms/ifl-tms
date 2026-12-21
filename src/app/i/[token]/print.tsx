"use client";
export function PrintLink() {
  return <button type="button" onClick={() => window.print()} className="rounded bg-navy-800 px-3 py-1.5 text-sm text-white">Print / save as PDF</button>;
}
