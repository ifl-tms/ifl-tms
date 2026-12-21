# IFL-TMS – Intelligent Transportation Management System

Cloud TMS for **I FREIGHT LOGISTICS LTD** (10335 Hwy 50, Vaughan, ON · 905-769-2003 · ifreightlog@gmail.com).
Intermodal container dispatch first (≈95% of the business), trailers second.

Built with Next.js 16 (App Router, TypeScript), Tailwind CSS 4 and Supabase (PostgreSQL, Auth, Storage, Realtime).

## What works today (Phases 1–2 and core invoicing)

- **Logins, roles and permissions** – 14 roles (owner, administrator, dispatch manager, dispatcher, brokerage manager, accountant, payroll, safety, fleet, yard, mechanic, driver, customer, carrier). The owner edits what every role can do. Enforced in the database with row-level security, not just the screens.
- **Dispatch board** – 14 tabs (CN/CPKC upcoming imports, available, export, to dispatch … ready for accounting, cancelled/on hold), spreadsheet editing with keyboard navigation, sort, per-column filters, search, customer filter, bulk updates, saved views, shared default layout, add/rename/reorder/resize/hide columns and owner-defined custom columns, CSV and Excel export of exactly what's on screen, live updates when anyone changes an order.
- **Orders** – create, edit, duplicate, cancel/hold (reason required), status workflow with full history, documents (BOL, POD, EIR…) in private storage, additional charges with evidence and approval.
- **Business rules in the database** – no duplicate open containers, customer references or carrier confirmations; no truck/chassis/driver on two moving loads; expired licence, registration or inspection, or equipment in repair blocks dispatch; chassis size must fit the container; waiting time and waiting charges calculated from the customer's free time and hourly rate (pending approval); completing a load sends it to accounting as *Ready to invoice*; invoiced loads are locked; every change is written to an append-only audit log.
- **Customers** – billing, mandatory dispatch + accounting emails, Net 7/15/20/30 or custom terms, credit limit and approval, exposure, credit warnings before booking, contacts, lane rates, documents.
- **Rail tracking** – CN/CPKC events by hand, CSV or EDI 322/315 file upload, or automatically through the inbound EDI
  address `POST /api/rail/edi` (Bearer `RAIL_EDI_TOKEN`) once the railway or an EDI provider sends to it. No logging in
  to railway sites. Rail status column on the dispatch board, auto-match to the open load by container, *Upcoming → Available* on availability,
  holds and last free day on the load, alerts for availability, holds and LFD today/tomorrow.
- **Load requests (AI intake)** – paste an email or upload a carrier/rate confirmation PDF; Claude proposes the order
  fields with confidence, every value is checked against the source text, duplicates are flagged, and a person creates
  the order from the pre-filled form. Needs `ANTHROPIC_API_KEY`; without it items queue for manual entry.
- **Accounting** – Ready to invoice queue, draft invoices from one customer's loads (base, fuel, approved charges),
  tax chosen per invoice (never automatic), printable invoice / PDF, mark sent, payments and reversals, void, AR aging,
  24-hour not-invoiced escalation, reminders 2 days before due and past-due alerts.
- **Samsara truck tracking** – every 5 minutes (Cloudflare cron → `/api/cron/telematics`): live positions on the truck
  map (`/fleet/map`, OpenStreetMap) and the dispatch board's Truck location column, odometer and engine hours on trucks.
  Needs `SAMSARA_API_TOKEN`. Settings → Connections shows what is connected.
- **Driver app (English / ਪੰਜਾਬੀ)** – drivers sign in at `/driver` on their phone (installable to the home screen):
  their loads, the 14-step workflow (accept → … → empty returned, completion goes to accounting automatically), ETA and
  GPS on arrivals, 30-minute waiting updates with reminders and dispatch alerts, phone scanning (auto-crop, enhance,
  multi-page PDF) of BOL/POD/EIR/receipts, messages with dispatch with read receipts, and offline saving that sends
  when signal returns. Dispatch sees updates live on the order page, the board's Driver update column and Driver messages.
- **Drivers, fleet & equipment, terminals & locations, charge approvals, notifications, global search, audit log, company & automation settings, user invitations.**

## Setup

1. Supabase project `ifl-tms` (Canada Central) already has the schema (`supabase/migrations`, applied in order).
2. Copy `.env.example` to `.env.local` and fill in the values (Project Settings → API in Supabase).
3. `npm install`, then `npm run dev`.
4. Open the app: the first visit offers **Create the owner account**. After that, invite everyone from Settings → Users.
5. In Supabase → Authentication → Providers, turn off **Allow new users to sign up** once the owner exists.

## Hosting on Cloudflare Workers (free plan)

The app runs on Cloudflare Workers through the OpenNext adapter (`@opennextjs/cloudflare`, config in `wrangler.jsonc`
and `open-next.config.ts`). Supabase stays the database, sign-in and file store.

- `npm run preview` builds the Worker and runs it locally in the Workers runtime (http://localhost:8787).
- `npm run deploy` builds and deploys with Wrangler (needs `wrangler login`).
- Cloudflare dashboard → Workers & Pages → Create → Import a repository → `ifl-tms/ifl-tms`:
  - Build command: `npx opennextjs-cloudflare build`
  - Deploy command: `npx wrangler deploy`
- Runtime variables (Worker → Settings → Variables and Secrets):
  - `SUPABASE_SERVICE_ROLE_KEY` (Secret) for user invites
  - `SITE_URL`, the public address used in invite and password-reset emails
  - `ANTHROPIC_API_KEY` (Secret) for AI reading of carrier confirmations (optional)
  - `SAMSARA_API_TOKEN` (Secret) for truck tracking (optional, read-only Samsara token)
  - `RAIL_EDI_TOKEN` (Secret, 24+ random characters) to turn on the inbound rail EDI address (optional)
  - `CRON_SECRET` (Secret, optional) for the internal cron call; the service-role key is used when it isn't set
- `worker.ts` wraps the OpenNext worker and adds the `scheduled` handler for the 5-minute Samsara sync
  (`triggers.crons` in `wrangler.jsonc`). It does nothing until `SAMSARA_API_TOKEN` is set.
- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are committed in `.env.production`. They are public by
  design, and Next.js needs them at build time.
- Supabase → Authentication → URL Configuration: Site URL = the Worker address; add `https://<address>/auth/confirm`
  to the redirect URLs.
- Scheduled alerts (invoice escalation, reminders, last free day, expiries) run inside Supabase via `pg_cron`,
  independent of hosting.
- Free plan limits: 100,000 requests/day and 10 ms CPU per request. If pages fail with "exceeded CPU", upgrade to
  Workers Paid (US$5/month); no code change is needed.

## Tests

```bash
npm test          # unit tests + database rule/security tests
```

The database tests need a local PostgreSQL (see `tests/db/helpers.ts`; set `TEST_PG_ADMIN_URL`). They load
`supabase/local/00_supabase_shim.sql` (local only) and every migration into a scratch database.

See `docs/PROGRESS.md` for the phase-by-phase status.
