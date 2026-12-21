"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { uploadDocuments } from "@/app/actions/documents";
import { enqueue, isOffline } from "@/lib/offline-queue";
import { pagesToPdf, processPage } from "@/lib/scan";
import { DICT, type Lang } from "@/lib/driver-i18n";

type Page = { id: string; file: File; url: string; rotate: number };
const PHOTO_TYPES = new Set(["incident_photo", "equipment_photo"]);

/** Multi-page phone scanner: photos are cropped, cleaned up and joined into one PDF (photos of damage stay photos). */
export function Scanner({ lang, orderId, driverId, types, defaultType }: { lang: Lang; orderId?: string; driverId?: string; types: string[]; defaultType: string }) {
  const t = DICT[lang];
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [docType, setDocType] = useState(defaultType);
  const [pages, setPages] = useState<Page[]>([]);
  const [enhance, setEnhance] = useState(true);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [prevDefault, setPrevDefault] = useState(defaultType);
  if (prevDefault !== defaultType) { setPrevDefault(defaultType); setDocType(defaultType); }

  // Free the preview images when the scanner closes.
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const add = (files: FileList | null) => {
    if (!files) return;
    const next = [...files].filter((f) => f.type.startsWith("image/") || f.type === "application/pdf")
      .map((f) => ({ id: crypto.randomUUID(), file: f, url: f.type.startsWith("image/") ? URL.createObjectURL(f) : "", rotate: 0 }));
    urls.current.push(...next.map((n) => n.url).filter(Boolean));
    setPages((p) => [...p, ...next]);
    setMsg(null);
  };

  const upload = () => start(async () => {
    setMsg(null);
    try {
      const photos = pages.filter((p) => p.file.type.startsWith("image/"));
      const pdfs = pages.filter((p) => p.file.type === "application/pdf").map((p) => p.file);
      const out: File[] = [...pdfs];
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "");
      if (photos.length) {
        const processed = await Promise.all(photos.map((p) => processPage(p.file, { enhance: enhance && !PHOTO_TYPES.has(docType), rotate: p.rotate })));
        if (PHOTO_TYPES.has(docType)) processed.forEach((b, i) => out.push(new File([b], `${docType}-${stamp}-${i + 1}.jpg`, { type: "image/jpeg" })));
        else out.push(new File([await pagesToPdf(processed)], `${docType}-${stamp}.pdf`, { type: "application/pdf" }));
      }
      for (const f of out) {
        const fd = new FormData();
        fd.append("files", f);
        fd.append("doc_type", docType);
        if (orderId) fd.append("order_id", orderId); else if (driverId) fd.append("driver_id", driverId);
        try {
          if (!navigator.onLine) throw new Error("offline");
          const r = await uploadDocuments(null, fd);
          if (r?.error) { setMsg({ tone: "err", text: r.error }); return; }
        } catch (e) {
          if (!(isOffline(e) || (e instanceof Error && e.message === "offline"))) throw e;
          await enqueue({ kind: "upload", orderId: orderId ?? null, driverId: driverId ?? null, docType, file: f, fileName: f.name, createdAt: new Date().toISOString() });
          setMsg({ tone: "warn", text: t.queued });
        }
      }
      setPages([]);
      setMsg((m) => m ?? { tone: "ok", text: t.uploaded });
      router.refresh();
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Error" });
    }
  });

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-slate-300 p-2 dark:border-navy-700">
      <label className="block"><span className="label">{t.docType}</span>
        <select className="input text-base" value={docType} onChange={(e) => setDocType(e.target.value)}>
          {types.map((d) => <option key={d} value={d}>{t.docTypes[d as keyof typeof t.docTypes] ?? d}</option>)}
        </select>
      </label>
      <input ref={input} type="file" accept="image/*,application/pdf" capture="environment" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      {!!pages.length && (
        <ul className="grid grid-cols-3 gap-2">
          {pages.map((p, i) => (
            <li key={p.id} className="relative rounded border border-slate-200 p-1 text-center text-xs dark:border-navy-700">
              {p.url
                // eslint-disable-next-line @next/next/no-img-element -- local preview of a photo not yet uploaded
                ? <img src={p.url} alt={`${i + 1}`} className="mx-auto h-24 object-contain" style={{ transform: `rotate(${p.rotate * 90}deg)` }} />
                : <div className="flex h-24 items-center justify-center">PDF</div>}
              <div className="mt-1 flex justify-center gap-1">
                {p.url && <button type="button" className="rounded bg-slate-100 px-1.5 dark:bg-navy-800" aria-label={t.rotate} onClick={() => setPages((ps) => ps.map((x) => x.id === p.id ? { ...x, rotate: (x.rotate + 1) % 4 } : x))}>↻</button>}
                <button type="button" className="rounded bg-slate-100 px-1.5 dark:bg-navy-800" aria-label={t.remove} onClick={() => setPages((ps) => ps.filter((x) => x.id !== p.id))}>✕</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!PHOTO_TYPES.has(docType) && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enhance} onChange={(e) => setEnhance(e.target.checked)} />{t.enhance}</label>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn btn-secondary flex-1 py-3" onClick={() => input.current?.click()}>📷 {pages.length ? t.addPage : t.scan}</button>
        {!!pages.length && <button type="button" className="btn btn-primary flex-1 py-3" disabled={pending} onClick={upload}>{pending ? t.sending : `${t.uploadPdf} (${pages.length} ${t.pages})`}</button>}
      </div>
      {msg && <p role={msg.tone === "err" ? "alert" : "status"} className={`text-sm ${msg.tone === "ok" ? "text-emerald-700" : msg.tone === "warn" ? "text-amber-700" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
