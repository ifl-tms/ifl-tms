"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { driverStep, type StepInput } from "@/app/actions/driver";
import { enqueue, isOffline } from "@/lib/offline-queue";
import { DELIVERY_DETAILS, DICT, PICKUP_DETAILS, STEP_NUMBER, type DriverStep, type Lang } from "@/lib/driver-i18n";
import { fmtDateTime, fromLocalInput, toLocalInput } from "@/lib/format";

type Props = {
  lang: Lang; orderId: string; current: DriverStep | null; next: DriverStep[]; lastUpdate: string | null; waitingReason: string | null;
  containerNumber: string | null; chassis: string | null; seal: string | null; loadType: string; hasPod: boolean; hasEir: boolean;
};

const NEEDS_ETA: DriverStep[] = ["leaving_for_pickup", "leaving_for_delivery", "leaving_for_empty_return"];
const WITH_GPS: DriverStep[] = ["arrived_pickup", "arrived_delivery", "empty_returned", "delivered", "loaded", "checked_in_pickup"];

/** Current position if the phone allows it within a few seconds; never blocks the update. */
function position(): Promise<{ lat: number; lng: number; accuracy: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((res) => {
    const done = setTimeout(() => res(null), 6000);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(done); res({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); },
      () => { clearTimeout(done); res(null); },
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 5000 },
    );
  });
}

export function StepPanel(p: Props) {
  const t = DICT[p.lang];
  const router = useRouter();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState<DriverStep | null>(p.next.length === 1 ? p.next[0] : null);
  const [prevNext, setPrevNext] = useState(p.next);
  if (prevNext !== p.next) { setPrevNext(p.next); setChosen(p.next.length === 1 ? p.next[0] : null); }
  const [eta, setEta] = useState("");
  const [detail, setDetail] = useState("");
  const [note, setNote] = useState("");
  const [container, setContainer] = useState(p.containerNumber ?? "");
  const [chassis, setChassis] = useState(p.chassis ?? "");
  const [seal, setSeal] = useState(p.seal ?? "");
  const [msg, setMsg] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);

  if (!p.next.length) return null;
  const isWaiting = chosen === "waiting_pickup" || chosen === "unloading";
  const details = chosen === "unloading" ? DELIVERY_DETAILS : PICKUP_DETAILS;
  const blocked = (chosen === "delivered" && !p.hasPod) || (chosen === "empty_returned" && !p.hasEir);
  const repeat = chosen !== null && chosen === p.current;

  const submit = () => start(async () => {
    if (!chosen) return;
    setMsg(null);
    const gps = WITH_GPS.includes(chosen) ? await position() : null;
    const input: StepInput = {
      orderId: p.orderId, step: chosen, detail: isWaiting ? detail || null : null, note: note || null,
      eta: NEEDS_ETA.includes(chosen) ? fromLocalInput(eta) : null, lat: gps?.lat ?? null, lng: gps?.lng ?? null, accuracy: gps?.accuracy ?? null,
      recordedAt: new Date().toISOString(),
      container: chosen === "loaded" ? container : null, chassis: chosen === "loaded" ? chassis : null, seal: chosen === "loaded" ? seal : null,
    };
    try {
      if (!navigator.onLine) throw new Error("offline");
      const r = await driverStep(input);
      if (!r.ok) { setMsg({ tone: "err", text: r.error }); return; }
      setMsg(r.issues?.length ? { tone: "warn", text: `${t.saved} ${r.issues.join("; ")}` } : { tone: "ok", text: t.saved });
      setNote(""); setEta(""); setDetail("");
      router.refresh();
    } catch (e) {
      if (isOffline(e) || (e instanceof Error && e.message === "offline")) {
        await enqueue({ kind: "step", input: input as unknown as Record<string, unknown>, createdAt: new Date().toISOString() });
        setMsg({ tone: "warn", text: t.queued });
      } else setMsg({ tone: "err", text: e instanceof Error ? e.message : "Error" });
    }
  });

  const canSend = chosen && !blocked && (!NEEDS_ETA.includes(chosen) || eta) && (!isWaiting || detail) && (chosen !== "loaded" || p.loadType === "trailer" || container.trim());

  return (
    <section className="card space-y-3 p-3" aria-label={t.nextStep}>
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">{t.nextStep}</h2>
        {p.lastUpdate && <span className="muted text-xs">{t.lastUpdate}: {fmtDateTime(p.lastUpdate).slice(11)}</span>}
      </div>
      {p.next.length > 1 && (
        <div className="grid gap-2">
          {p.next.map((s) => (
            <button key={s} type="button" onClick={() => setChosen(s)} aria-pressed={chosen === s}
              className={`rounded-lg border px-3 py-3 text-left text-base font-medium ${chosen === s ? "border-navy-700 bg-navy-900 text-white" : "border-slate-300 bg-white dark:border-navy-700 dark:bg-navy-900"}`}>
              <span className="mr-2 text-xs opacity-70">{STEP_NUMBER[s] === 5 && s === p.current ? 6 : STEP_NUMBER[s]}</span>
              {s === p.current && s === "waiting_pickup" ? t.stillWaiting : t.steps[s]}
            </button>
          ))}
        </div>
      )}
      {chosen && p.next.length === 1 && <div className="text-lg font-semibold">{STEP_NUMBER[chosen]}. {t.steps[chosen]}</div>}

      {chosen && NEEDS_ETA.includes(chosen) && (
        <label className="block"><span className="label">{t.eta} *</span>
          <input type="datetime-local" className="input text-base" value={eta} min={toLocalInput(new Date().toISOString())} onChange={(e) => setEta(e.target.value)} required />
          <span className="muted text-xs">{t.etaHelp}</span>
        </label>
      )}
      {isWaiting && (
        <fieldset>
          <legend className="label">{t.whatsHappening} *</legend>
          <div className="grid grid-cols-2 gap-2">
            {details.map((d) => (
              <button key={d} type="button" onClick={() => setDetail(d)} aria-pressed={detail === d}
                className={`rounded border px-2 py-2 text-sm ${detail === d ? "border-navy-700 bg-navy-100 font-semibold dark:bg-navy-800" : "border-slate-300 dark:border-navy-700"}`}>
                {t.details[d]}
              </button>
            ))}
          </div>
          {repeat && p.waitingReason && <p className="muted mt-1 text-xs">{t.lastUpdate}: {t.details[p.waitingReason as keyof typeof t.details] ?? p.waitingReason}</p>}
        </fieldset>
      )}
      {chosen === "loaded" && (
        <fieldset className="space-y-2">
          <legend className="label">{t.confirmDetails}</legend>
          <label className="block"><span className="text-xs">{t.container}{p.loadType !== "trailer" && " *"}</span><input className="input font-mono uppercase" value={container} onChange={(e) => setContainer(e.target.value)} maxLength={13} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-xs">{t.chassis}</span><input className="input uppercase" value={chassis} onChange={(e) => setChassis(e.target.value)} maxLength={20} /></label>
            <label className="block"><span className="text-xs">{t.seal}</span><input className="input uppercase" value={seal} onChange={(e) => setSeal(e.target.value)} maxLength={30} /></label>
          </div>
        </fieldset>
      )}
      {chosen && (
        <label className="block"><span className="label">{t.noteOptional}</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
      )}
      {blocked && chosen && <p role="alert" className="rounded bg-amber-100 p-2 text-sm text-amber-900">{t.needs[chosen as "delivered" | "empty_returned"]}</p>}
      {chosen && WITH_GPS.includes(chosen) && <p className="muted text-xs">{t.gpsOn}</p>}
      <button type="button" onClick={submit} disabled={!canSend || pending} className="btn btn-primary w-full py-3 text-base">
        {pending ? t.sending : t.send}
      </button>
      {msg && <p role={msg.tone === "err" ? "alert" : "status"} className={`text-sm ${msg.tone === "ok" ? "text-emerald-700" : msg.tone === "warn" ? "text-amber-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}
