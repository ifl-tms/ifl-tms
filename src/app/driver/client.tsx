"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setDriverLanguage, driverStep, sendMessage, type StepInput } from "@/app/actions/driver";
import { uploadDocuments } from "@/app/actions/documents";
import { flushQueue, listQueue, type QueueItem } from "@/lib/offline-queue";
import { DICT, type Lang } from "@/lib/driver-i18n";

export function LanguageToggle({ lang, label }: { lang: Lang; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(() => setDriverLanguage(lang === "en" ? "pa" : "en"))}
      className="rounded border border-navy-700 px-2 py-1 text-xs hover:bg-navy-800">{label}</button>
  );
}

/** Sends anything saved while offline as soon as the phone is back online, and shows how much is waiting. */
export function Outbox({ lang }: { lang: Lang }) {
  const t = DICT[lang];
  const router = useRouter();
  const [waiting, setWaiting] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);

  const send = useCallback(async (item: QueueItem): Promise<"done" | { drop: string }> => {
    if (item.kind === "step") {
      const r = await driverStep(item.input as unknown as StepInput);
      return r.ok ? "done" : { drop: r.error };
    }
    if (item.kind === "message") {
      const r = await sendMessage(item.input);
      return r.ok ? "done" : { drop: r.error };
    }
    const fd = new FormData();
    fd.append("files", new File([item.file], item.fileName, { type: item.file.type }));
    fd.append("doc_type", item.docType);
    if (item.orderId) fd.append("order_id", item.orderId); else if (item.driverId) fd.append("driver_id", item.driverId);
    const r = await uploadDocuments(null, fd);
    return r?.error ? { drop: r.error } : "done";
  }, []);

  useEffect(() => {
    let alive = true;
    const count = () => listQueue().then((q) => alive && setWaiting(q.length)).catch(() => {});
    const flush = async () => {
      if (!navigator.onLine) return count();
      const r = await flushQueue(send).catch(() => ({ sent: 0, dropped: [] as string[] }));
      if (!alive) return;
      if (r.dropped.length) setProblems((p) => [...p, ...r.dropped]);
      if (r.sent || r.dropped.length) router.refresh();
      count();
    };
    flush();
    window.addEventListener("online", flush);
    window.addEventListener("ifl-queue", count);
    const timer = setInterval(flush, 60_000);
    return () => { alive = false; window.removeEventListener("online", flush); window.removeEventListener("ifl-queue", count); clearInterval(timer); };
  }, [send, router]);

  if (!waiting && !problems.length) return null;
  return (
    <div className="space-y-1 px-3 pt-2 text-sm">
      {waiting > 0 && <div role="status" className="rounded bg-amber-100 px-3 py-2 text-amber-900">{waiting} {t.queuedCount}</div>}
      {problems.map((p, i) => <div key={i} role="alert" className="rounded bg-red-100 px-3 py-2 text-red-800">{p}</div>)}
    </div>
  );
}
