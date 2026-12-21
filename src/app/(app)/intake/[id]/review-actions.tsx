"use client";

import Link from "next/link";
import { useActionState } from "react";
import { rejectIntake, rerunExtraction, type IntakeState } from "@/app/actions/intake";

export function ReviewActions({ id, aiOn }: { id: string; aiOn: boolean }) {
  const [rerun, rerunAction, rerunPending] = useActionState<IntakeState, FormData>(rerunExtraction, null);
  const [rej, rejAction, rejPending] = useActionState<IntakeState, FormData>(rejectIntake, null);
  return (
    <div className="card mt-4 flex flex-wrap items-end gap-3 p-4">
      <Link href={`/orders/new?intake=${id}`} className="btn btn-primary">Create order from this</Link>
      {aiOn && (
        <form action={rerunAction}>
          <input type="hidden" name="id" value={id} />
          <button className="btn btn-secondary" disabled={rerunPending}>{rerunPending ? "Reading…" : "Read again"}</button>
        </form>
      )}
      <form action={rejAction} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="id" value={id} />
        <label className="block"><span className="label">Reason</span><input name="reject_reason" className="input py-1" placeholder="Not a load request, spam…" /></label>
        <button className="btn btn-secondary" disabled={rejPending}>Reject</button>
        <button className="btn btn-secondary" name="duplicate" value="1" disabled={rejPending}>Mark duplicate</button>
      </form>
      {(rerun?.error || rej?.error) && <p className="w-full text-sm text-red-700" role="alert">{rerun?.error ?? rej?.error}</p>}
      {rerun?.ok && <p className="w-full text-sm text-emerald-700" role="status">{rerun.ok}</p>}
    </div>
  );
}
