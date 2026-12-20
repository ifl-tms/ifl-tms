"use client";

import { useActionState } from "react";
import { updateMyProfile, type FormState } from "@/app/actions/misc";

export function AccountForm({ name, lang }: { name: string; lang: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateMyProfile, null);
  return (
    <form action={action} className="card space-y-3 p-4">
      <label className="block"><span className="label">Full name</span><input name="full_name" className="input" defaultValue={name} required /></label>
      <label className="block"><span className="label">Phone</span><input name="phone" type="tel" className="input" /></label>
      <label className="block"><span className="label">Language</span><select name="preferred_language" className="input" defaultValue={lang}><option value="en">English</option><option value="pa">ਪੰਜਾਬੀ (Punjabi)</option></select></label>
      <hr className="border-slate-200 dark:border-navy-800" />
      <p className="muted text-sm">Set a new password (leave blank to keep the current one).</p>
      <input name="password" type="password" className="input" placeholder="New password (10+ characters)" autoComplete="new-password" />
      <input name="password2" type="password" className="input" placeholder="Repeat new password" autoComplete="new-password" />
      {state?.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-700" role="status">{state.ok}</p>}
      <button className="btn btn-primary" disabled={pending}>Save</button>
    </form>
  );
}
