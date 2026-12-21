"use client";

import "leaflet/dist/leaflet.css";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Map as LMap, CircleMarker } from "leaflet";
import { browserClient } from "@/lib/supabase/browser";
import { fmtDateTime } from "@/lib/format";
import { STATUS_LABEL, type OrderStatus } from "@/lib/orders";

export type MapTruck = {
  id: string; name: string; linked: boolean; lat: number; lng: number; heading: number | null; speed: number | null;
  where: string | null; engine: string | null; at: string; equipmentId: string | null;
  load: { id: string; number: string; status: string; driver: string | null } | null;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const color = (t: MapTruck) => (t.engine === "On" ? ((t.speed ?? 0) > 3 ? "#16a34a" : "#d97706") : "#64748b");

export function TruckMap({ trucks: initial }: { trucks: MapTruck[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const markers = useRef(new Map<string, CircleMarker>());
  const [trucks, setTrucks] = useState(initial);
  const [selected, setSelected] = useState<string | null>(null);

  // A fresh server render (after Sync now) replaces the list.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (prevInitial !== initial) { setPrevInitial(initial); setTrucks(initial); }

  // Live updates: each Samsara sync replaces rows in vehicle_locations.
  useEffect(() => {
    const ch = browserClient().channel("truck-map")
      .on("postgres_changes", { event: "*", schema: "public", table: "vehicle_locations" }, (p: { new?: unknown }) => {
        const r = p.new as Record<string, unknown> | undefined;
        if (!r?.samsara_vehicle_id) return;
        setTrucks((list) => list.map((t) => t.id === r.samsara_vehicle_id ? {
          ...t, lat: Number(r.latitude), lng: Number(r.longitude), speed: r.speed_kmh === null ? null : Number(r.speed_kmh),
          heading: r.heading_degrees === null ? null : Number(r.heading_degrees), where: (r.location_text as string) ?? null,
          engine: (r.engine_state as string) ?? null, at: String(r.located_at),
        } : t));
      }).subscribe();
    return () => { browserClient().removeChannel(ch); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      if (!map.current) {
        map.current = L.map(el.current, { zoomControl: true });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map.current);
      }
      const m = map.current;
      const seen = new Set<string>();
      for (const t of trucks) {
        seen.add(t.id);
        const popup = `<strong>${esc(t.name)}</strong><br>${esc(t.where ?? `${t.lat.toFixed(4)}, ${t.lng.toFixed(4)}`)}<br>${esc(fmtDateTime(t.at))}${t.speed ? ` · ${Math.round(t.speed)} km/h` : ""}${t.load ? `<br>${esc(t.load.number)}${t.load.driver ? ` · ${esc(t.load.driver)}` : ""}` : ""}`;
        let mk = markers.current.get(t.id);
        if (!mk) {
          mk = L.circleMarker([t.lat, t.lng], { radius: 8, weight: 2, color: "#0b1f3a", fillOpacity: 0.9 }).addTo(m);
          mk.on("click", () => setSelected(t.id));
          markers.current.set(t.id, mk);
        }
        mk.setLatLng([t.lat, t.lng]).setStyle({ fillColor: color(t) }).bindPopup(popup).bindTooltip(esc(t.name), { permanent: true, direction: "right", offset: [8, 0], className: "truck-label" });
      }
      for (const [id, mk] of markers.current) if (!seen.has(id)) { mk.remove(); markers.current.delete(id); }
      if (!m.getZoom() && trucks.length) m.fitBounds(L.latLngBounds(trucks.map((t) => [t.lat, t.lng])).pad(0.2), { maxZoom: 11 });
    })();
    return () => { cancelled = true; };
  }, [trucks]);

  useEffect(() => () => { map.current?.remove(); map.current = null; markers.current.clear(); }, []);

  const focus = (t: MapTruck) => { setSelected(t.id); map.current?.setView([t.lat, t.lng], 13); markers.current.get(t.id)?.openPopup(); };

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
      <div ref={el} className="card h-[70vh] min-h-[420px] overflow-hidden" role="region" aria-label="Map of truck positions" />
      <div className="card max-h-[70vh] overflow-y-auto">
        <div className="card-h"><h2 className="card-t">{trucks.length} trucks</h2></div>
        <ul className="divide-y divide-slate-100 text-sm dark:divide-navy-800">
          {trucks.map((t) => (
            <li key={t.id} className={`px-3 py-2 ${selected === t.id ? "bg-slate-50 dark:bg-navy-900" : ""}`}>
              <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => focus(t)}>
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color(t) }} aria-hidden />
                <span className="font-medium">{t.name}</span>
                {!t.linked && <span className="pill bg-amber-100 text-amber-800">not matched</span>}
                <span className="muted ml-auto text-xs">{t.speed && t.speed > 3 ? `${Math.round(t.speed)} km/h` : t.engine === "On" ? "Idle" : "Off"}</span>
              </button>
              <div className="muted mt-0.5 text-xs">{t.where ?? `${t.lat.toFixed(4)}, ${t.lng.toFixed(4)}`} · {fmtDateTime(t.at)}</div>
              {t.load && <div className="mt-0.5 text-xs"><Link className="link" href={`/orders/${t.load.id}`}>{t.load.number}</Link> · {STATUS_LABEL[t.load.status as OrderStatus]}{t.load.driver ? ` · ${t.load.driver}` : ""}</div>}
              {!t.linked && <div className="muted mt-0.5 text-xs">Set this truck&apos;s unit number or VIN to match the Samsara name, or enter the Samsara vehicle ID on the truck.</div>}
            </li>
          ))}
        </ul>
        <p className="muted border-t border-slate-200 px-3 py-2 text-xs dark:border-navy-800">Green: moving · Amber: engine on, stopped · Grey: engine off or unknown.</p>
      </div>
    </div>
  );
}
