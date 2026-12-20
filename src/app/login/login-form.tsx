"use client";

import { useActionState } from "react";
import { createOwner, sendReset, signIn } from "@/app/actions/auth";

export function LoginForm({ next }: { next: string }) {
  const [error, login, pending] = useActionState(signIn, null);
  const [resetMsg, reset, resetting] = useActionState(sendReset, null);
  return (
    <form action={login} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" autoComplete="username" required />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input className="input" id="password" name="password" type="password" autoComplete="current-password" />
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {resetMsg && <p className="text-sm text-emerald-700" role="status">{resetMsg}</p>}
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
      <button className="btn btn-ghost w-full" formAction={reset} formNoValidate disabled={resetting}>
        {resetting ? "Sending…" : "Forgot password? Email me a reset link"}
      </button>
    </form>
  );
}

export function OwnerSetupForm() {
  const [msg, action, pending] = useActionState(createOwner, null);
  return (
    <form action={action} className="space-y-4">
      <div><label className="label" htmlFor="full_name">Your name</label><input className="input" id="full_name" name="full_name" required /></div>
      <div><label className="label" htmlFor="oemail">Email</label><input className="input" id="oemail" name="email" type="email" autoComplete="username" required /></div>
      <div><label className="label" htmlFor="opw">Password (10+ characters)</label><input className="input" id="opw" name="password" type="password" autoComplete="new-password" minLength={10} required /></div>
      {msg && <p className="text-sm text-amber-700" role="status">{msg}</p>}
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? "Creating…" : "Create owner account"}</button>
    </form>
  );
}
