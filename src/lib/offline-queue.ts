"use client";
// Keeps driver updates, messages and scanned documents on the phone while there's no signal, and sends them in
// order when the connection returns. Stored in IndexedDB so they survive the app being closed.

export type QueuedStep = { kind: "step"; input: Record<string, unknown> };
export type QueuedMessage = { kind: "message"; input: { orderId?: string | null; body: string; sentAt: string } };
export type QueuedUpload = { kind: "upload"; orderId: string | null; docType: string; file: Blob; fileName: string; driverId: string | null };
export type QueueItem = (QueuedStep | QueuedMessage | QueuedUpload) & { id?: number; createdAt: string };

const DB = "ifl-driver", STORE = "outbox";

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

export const enqueue = (item: QueueItem) => tx("readwrite", (s) => s.add(item)).then(() => window.dispatchEvent(new Event("ifl-queue")));
export const listQueue = () => tx<QueueItem[]>("readonly", (s) => s.getAll() as IDBRequest<QueueItem[]>);
export const removeQueued = (id: number) => tx("readwrite", (s) => s.delete(id));

/** True when the failure looks like no connection rather than a refusal from the server. */
export function isOffline(e: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const m = e instanceof Error ? e.message : String(e);
  return /fetch|network|Failed to fetch|Load failed|NetworkError|connection/i.test(m);
}

let flushing = false;
/**
 * Sends queued items oldest first. `send` returns "done" (remove), "drop" (server refused: remove and report),
 * or throws when still offline (stop and keep the rest).
 */
export async function flushQueue(send: (item: QueueItem) => Promise<"done" | { drop: string }>): Promise<{ sent: number; dropped: string[] }> {
  if (flushing) return { sent: 0, dropped: [] };
  flushing = true;
  const out = { sent: 0, dropped: [] as string[] };
  try {
    for (const item of await listQueue()) {
      try {
        const r = await send(item);
        await removeQueued(item.id!);
        if (r === "done") out.sent++; else out.dropped.push(r.drop);
      } catch (e) {
        if (isOffline(e)) break;
        await removeQueued(item.id!);
        out.dropped.push(e instanceof Error ? e.message : "Could not send");
      }
    }
  } finally {
    flushing = false;
    window.dispatchEvent(new Event("ifl-queue"));
  }
  return out;
}
