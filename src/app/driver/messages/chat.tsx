"use client";

import { useState, useTransition } from "react";
import { sendMessage } from "@/app/actions/driver";
import { enqueue, isOffline } from "@/lib/offline-queue";
import { DICT, type Lang } from "@/lib/driver-i18n";

/** Short message to dispatch about this load, from the load screen. The full conversation is on the Messages tab. */
export function QuickMessage({ lang, orderId }: { lang: Lang; orderId: string }) {
  const t = DICT[lang];
  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    const body = text.trim();
    if (!body) return;
    try {
      if (!navigator.onLine) throw new Error("offline");
      const r = await sendMessage({ orderId, body });
      setStatus(r.ok ? t.saved : r.error);
      if (r.ok) setText("");
    } catch (e) {
      if (isOffline(e) || (e instanceof Error && e.message === "offline")) {
        await enqueue({ kind: "message", input: { orderId, body, sentAt: new Date().toISOString() }, createdAt: new Date().toISOString() });
        setText(""); setStatus(t.queued);
      } else setStatus(e instanceof Error ? e.message : "Error");
    }
  });
  return (
    <form className="card space-y-2 p-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <h2 className="font-semibold">{t.messageDispatch}</h2>
      <div className="flex gap-2">
        <input className="input flex-1 text-base" value={text} onChange={(e) => setText(e.target.value)} placeholder={t.typeMessage} maxLength={4000} aria-label={t.typeMessage} />
        <button className="btn btn-primary" disabled={pending || !text.trim()}>{pending ? t.sending : t.send}</button>
      </div>
      {status && <p role="status" className="text-sm">{status}</p>}
    </form>
  );
}
