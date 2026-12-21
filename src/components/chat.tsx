"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markConversationRead, sendMessage } from "@/app/actions/driver";
import { browserClient } from "@/lib/supabase/browser";
import { enqueue, isOffline } from "@/lib/offline-queue";
import { fmtDateTime } from "@/lib/format";

export type ChatMessage = { id: string; from_driver: boolean; body: string | null; document_id: string | null; read_at: string | null; created_at: string; order_number?: string | null };
export type ChatLabels = { typeMessage: string; send: string; sending: string; read: string; delivered: string; queued: string; file: string };

/**
 * One driver ↔ dispatch conversation. `side` is who is looking at it. New messages arrive live; opening the
 * conversation marks the other side's messages read, which shows "Read" on their phone or screen.
 */
export function Chat({ side, driverId, initial, labels, orderId }: { side: "driver" | "dispatch"; driverId: string; initial: ChatMessage[]; labels: ChatLabels; orderId?: string | null }) {
  const router = useRouter();
  const [messages, setMessages] = useState(initial);
  const [prevInitial, setPrevInitial] = useState(initial);
  if (prevInitial !== initial) { setPrevInitial(initial); setMessages(initial); }
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const mine = (m: ChatMessage) => (side === "driver" ? m.from_driver : !m.from_driver);

  useEffect(() => { markConversationRead(side === "dispatch" ? driverId : undefined); }, [side, driverId, initial]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length]);
  useEffect(() => {
    const ch = browserClient().channel(`chat-${driverId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `driver_id=eq.${driverId}` }, (p: { eventType: string; new: unknown }) => {
        const m = p.new as ChatMessage;
        if (p.eventType === "INSERT") {
          setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
          if ((side === "driver") !== m.from_driver) markConversationRead(side === "dispatch" ? driverId : undefined);
        } else if (p.eventType === "UPDATE") setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, read_at: m.read_at } : x)));
      }).subscribe();
    return () => { browserClient().removeChannel(ch); };
  }, [driverId, side]);

  const send = () => start(async () => {
    const body = text.trim();
    if (!body) return;
    setError(null);
    try {
      if (!navigator.onLine) throw new Error("offline");
      const r = await sendMessage({ driverId, orderId: orderId ?? null, body });
      if (!r.ok) { setError(r.error); return; }
      setText("");
      router.refresh();
    } catch (e) {
      if (side === "driver" && (isOffline(e) || (e instanceof Error && e.message === "offline"))) {
        await enqueue({ kind: "message", input: { orderId: orderId ?? null, body, sentAt: new Date().toISOString() }, createdAt: new Date().toISOString() });
        setText("");
        setError(labels.queued);
      } else setError(e instanceof Error ? e.message : "Error");
    }
  });

  return (
    <div className="flex flex-col gap-2">
      <ol className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto" aria-live="polite">
        {messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${mine(m) ? "self-end bg-navy-800 text-white" : "self-start bg-white shadow-sm dark:bg-navy-900"}`}>
            {m.order_number && <div className="text-[10px] font-semibold opacity-70">{m.order_number}</div>}
            {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
            {m.document_id && <a className="underline" href={`/documents/${m.document_id}`} target="_blank" rel="noreferrer">📎 {labels.file}</a>}
            <div className="mt-0.5 text-right text-[10px] opacity-70">{fmtDateTime(m.created_at).slice(5)}{mine(m) && ` · ${m.read_at ? labels.read : labels.delivered}`}</div>
          </li>
        ))}
        <div ref={end} />
      </ol>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input className="input flex-1 text-base" value={text} onChange={(e) => setText(e.target.value)} placeholder={labels.typeMessage} maxLength={4000} aria-label={labels.typeMessage} />
        <button className="btn btn-primary" disabled={pending || !text.trim()}>{pending ? labels.sending : labels.send}</button>
      </form>
      {error && <p role="status" className="text-sm text-amber-700">{error}</p>}
    </div>
  );
}
