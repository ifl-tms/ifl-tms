import { getSession } from "@/lib/supabase/server";
import { DICT, asLang } from "@/lib/driver-i18n";
import { fmtDateTime } from "@/lib/format";
import { Scanner } from "../scanner";

export const metadata = { title: "Documents" };

export default async function DriverDocuments() {
  const s = await getSession();
  const lang = asLang(s.profile.preferred_language);
  const t = DICT[lang];
  const { data: docs } = await s.sb.from("documents").select("id,doc_type,file_name,created_at").eq("driver_id", s.profile.driver_id!).is("order_id", null)
    .order("created_at", { ascending: false }).limit(50);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-bold">{t.myDocuments}</h1>
      <p className="muted text-sm">{t.myDocumentsHelp}</p>
      <div className="card p-3">
        <Scanner lang={lang} driverId={s.profile.driver_id!} types={["fuel_receipt", "repair_invoice", "mto_inspection", "scale_ticket", "incident_photo", "equipment_photo", "other"]} defaultType="fuel_receipt" />
      </div>
      <ul className="card divide-y divide-slate-100 text-sm dark:divide-navy-800">
        {docs?.length ? docs.map((d) => (
          <li key={d.id} className="flex justify-between px-3 py-2">
            <a className="link" href={`/documents/${d.id}`} target="_blank" rel="noreferrer">{t.docTypes[d.doc_type as keyof typeof t.docTypes] ?? d.doc_type}</a>
            <span className="muted text-xs">{fmtDateTime(d.created_at)}</span>
          </li>
        )) : <li className="muted px-3 py-2">{t.none}</li>}
      </ul>
    </div>
  );
}
