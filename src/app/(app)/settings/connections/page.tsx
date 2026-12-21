import Link from "next/link";
import { requirePerm } from "@/lib/supabase/server";
import { PageHeader, Notice } from "@/components/ui";
import { SyncSamsaraButton } from "@/components/sync-button";
import { samsaraConfigured } from "@/lib/samsara";
import { aiConfigured } from "@/lib/intake-extract";
import { siteUrl } from "@/lib/site-url";
import { fmtDateTime } from "@/lib/format";

export const metadata = { title: "Connections" };

type Run = { integration: string; started_at: string; ok: boolean | null; error: string | null; summary: Record<string, unknown> | null; trigger: string };

function Status({ on, label }: { on: boolean; label?: string }) {
  return <span className={`pill ${on ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-700"}`}>{label ?? (on ? "Connected" : "Not connected")}</span>;
}

function LastRun({ run }: { run?: Run }) {
  if (!run) return <p className="muted text-xs">No activity yet.</p>;
  return (
    <p className={`text-xs ${run.ok ? "muted" : "text-red-700"}`}>
      Last {run.trigger} run {fmtDateTime(run.started_at)}: {run.ok ? "OK" : `failed${run.error ? ` (${run.error})` : ""}`}
      {run.ok && run.summary ? ` · ${Object.entries(run.summary).filter(([, v]) => typeof v === "number").map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(", ")}` : ""}
    </p>
  );
}

export default async function ConnectionsPage() {
  const s = await requirePerm("settings.manage");
  const { data } = await s.sb.from("integration_runs").select("integration,started_at,ok,error,summary,trigger").order("started_at", { ascending: false }).limit(200);
  const last = new Map<string, Run>();
  for (const r of (data ?? []) as Run[]) if (!last.has(r.integration)) last.set(r.integration, r);
  const samsara = samsaraConfigured();
  const edi = Boolean(process.env.RAIL_EDI_TOKEN && process.env.RAIL_EDI_TOKEN.length >= 24);
  const ai = aiConfigured();
  const base = await siteUrl();

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Connections" subtitle="Outside systems IFL-TMS talks to. Nothing is shown as connected until its secret is set and it has worked." />
      <Notice tone="info">Secrets are added in Cloudflare (Workers &amp; Pages → ifl-tms → Settings → Variables and secrets), never in this screen, so they stay on the server.</Notice>

      <section className="card space-y-2 p-4">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Samsara: live truck tracking</h2><Status on={samsara && last.get("samsara")?.ok === true} label={samsara ? (last.get("samsara")?.ok ? "Connected" : "Token set, not yet synced") : undefined} /></div>
        <p className="text-sm">Every 5 minutes: truck positions for the <Link className="link" href="/fleet/map">truck map</Link> and the dispatch board&apos;s Truck location column, plus odometer and engine hours on each truck.</p>
        <ol className="muted list-decimal pl-5 text-sm">
          <li>In Samsara: Settings → API Tokens → Add token, with read access to Vehicles and Vehicle Statistics only.</li>
          <li>In Cloudflare: add the secret <code>SAMSARA_API_TOKEN</code>.</li>
          <li>Trucks are matched to Samsara vehicles by VIN, then by unit number = Samsara vehicle name. You can also enter the Samsara vehicle ID on a truck.</li>
        </ol>
        <div className="flex items-center justify-between gap-2"><LastRun run={last.get("samsara")} />{samsara && <SyncSamsaraButton />}</div>
      </section>

      <section className="card space-y-2 p-4">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">CN and CPKC rail EDI (322 / 315)</h2><Status on={edi && last.get("rail_edi")?.ok === true} label={edi ? (last.get("rail_edi")?.ok ? "Receiving" : "Address ready, nothing received yet") : undefined} /></div>
        <p className="text-sm">The railways send container status (arrived, available, holds, out-gate) as EDI. Each message updates the matching load and raises alerts, with no one typing anything.</p>
        <ol className="muted list-decimal pl-5 text-sm">
          <li>In Cloudflare: add the secret <code>RAIL_EDI_TOKEN</code> (a random value of at least 24 characters).</li>
          <li>Ask CN (EDI support) and CPKC (customer EDI team) to send 322 intermodal status for your containers, or ask your EDI provider to forward them, to:<br />
            <code className="break-all">POST {base || "https://<your address>"}/api/rail/edi?rail=CN</code> (or <code>?rail=CPKC</code>) with header <code>Authorization: Bearer &lt;RAIL_EDI_TOKEN&gt;</code>.</li>
          <li>Until then, EDI or CSV files can be uploaded by hand on <Link className="link" href="/rail?tab=imports">Rail tracking → Imports</Link>.</li>
        </ol>
        <LastRun run={last.get("rail_edi")} />
      </section>

      <section className="card space-y-2 p-4">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">CN customer API</h2><Status on={false} label="Waiting for CN access" /></div>
        <p className="text-sm">CN offers shipment status and ETA APIs to customers through its API support team. Once CN gives IFL the API documentation and keys, an adapter will be added here. Until then, use EDI above.</p>
      </section>

      <section className="card space-y-2 p-4">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">CPKC</h2><Status on={false} label="EDI only" /></div>
        <p className="text-sm">CPKC offers container status to customers by EDI; no public customer API was found. Use the EDI address above. IFL-TMS never logs in to railway websites or works around their sign-in.</p>
      </section>

      <section className="card space-y-2 p-4">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">AI reading of load emails and PDFs</h2><Status on={ai} /></div>
        <p className="text-sm">Reads pasted emails and rate confirmations into a <Link className="link" href="/intake">load request</Link> for a person to check. Needs the secret <code>ANTHROPIC_API_KEY</code> (a paid Anthropic account).</p>
      </section>
    </div>
  );
}
