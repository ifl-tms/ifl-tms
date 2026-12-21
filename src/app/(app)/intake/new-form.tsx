"use client";

import { useActionState, useState } from "react";
import { createIntake, type IntakeState } from "@/app/actions/intake";

export function NewIntakeForm({ aiOn }: { aiOn: boolean }) {
  const [state, action, pending] = useActionState<IntakeState, FormData>(createIntake, null);
  const [open, setOpen] = useState(false);
  if (!open) return <button className="btn btn-primary mb-4" onClick={() => setOpen(true)}>Add a load request</button>;
  return (
    <form action={action} className="card mb-4 space-y-3 p-4">
      <h2 className="font-semibold">Add a load request</h2>
      <p className="muted text-sm">Paste the email or carrier confirmation, or upload its PDF. {aiOn ? "AI will read it and propose the order fields for you to check." : "It will wait in the queue for manual entry."}</p>
      {state?.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="label">From (email address)</span><input name="from_address" className="input" placeholder="dispatch@customer.com" /></label>
        <label className="block"><span className="label">Subject</span><input name="subject" className="input" /></label>
      </div>
      <label className="block"><span className="label">Email or confirmation text</span><textarea name="body_text" rows={8} className="input font-mono text-xs" /></label>
      <label className="block"><span className="label">Or a PDF (carrier / rate confirmation)</span><input type="file" name="file" accept="application/pdf" className="block text-sm" /></label>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={pending}>{pending ? (aiOn ? "Reading…" : "Saving…") : aiOn ? "Read and queue" : "Queue for review"}</button>
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
