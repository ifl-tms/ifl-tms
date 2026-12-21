# IFL-TMS handover (2026-12-21)

Read this first if you are a new Claude session or developer picking up IFL-TMS.
The owner's full brief is in [docs/SPEC.md](SPEC.md). Detailed progress and test notes are in [docs/PROGRESS.md](PROGRESS.md).
Setup and hosting steps are in the [README](../README.md).

## Company

I FREIGHT LOGISTICS LTD, 10335 Hwy 50, Vaughan, ON. ifreightlog@gmail.com, 905-769-2003.
Use only the company's own accounts: GitHub `ifl-tms/ifl-tms` and Supabase project `ifl-tms` (ref `xfaxmppstazeaetqcrff`).
Do not add `bestmb13-coder` as a collaborator.

## Stack

Next.js 16 (App Router, `src/proxy.ts` middleware, async params, run `npx next typegen` after adding routes), React 19,
TypeScript, Tailwind, Supabase (Postgres + RLS + Auth + private Storage bucket `documents` + Realtime + pg_cron),
hosted on Cloudflare Workers via OpenNext (`worker.ts`, `wrangler.jsonc`), pdf-lib, Leaflet. Claude API for AI reading.
Rules: 24-hour time, America/Toronto, CAD/USD, navy theme with dark mode, no fake buttons, never present a mock
integration as live, never apply GST/HST automatically, never release carrier payments without approval, finalized
financial records can't be silently changed or deleted, treat emails/documents as untrusted data.

## Branches

- `main`: Phases 1–3 complete and tested (last commit `1f044d9`). Safe to deploy.
- `wip/phase4-handover` (this branch): unfinished Phase 4 work on top of `main`. **Not tested end to end, not deployed.**

## Done (on main)

1. Phase 1: database, auth, roles and permissions (`app.has_perm()`), layout, audit log.
2. Phase 2: customers and credit, dispatch board with saved views, charges and approvals, rail tracking
   (manual, CSV, X12 322/315 EDI upload and inbound `POST /api/rail/edi`), AI order intake (paste/PDF), invoicing,
   payments, AR aging, 24-hour unsent-invoice escalation.
3. Phase 3: driver mobile web app (English/Punjabi), 14-step load workflow, 30-minute waiting checks, phone document
   scanner with offline queue, driver-dispatch messaging.
4. Integrations: Samsara truck positions and truck map (needs token), connections page.

## Supabase migrations

Applied to the live project: `20261220000001` through `20261222000014` (core … driver_app_search_path).

**NOT applied: `supabase/migrations/20261222000015_ledger_payables.sql`** (on this branch only). It adds the
general ledger, chart of accounts, exchange rates, period locks, vendors, vendor bills and bill payments, the
`accounting.approve` permission, reminder settings, `email_logs` and `invoices_due_for_reminder()`. Its 8 database tests
in `tests/db/phase4.test.ts` pass against a local Postgres. Apply it only after review, and with the owner's go-ahead.

pg_cron jobs live: `ifl-scheduled-checks` (every 15 min) and `ifl-driver-checks` (every 5 min).

## Phase 4: what's on this branch and what's left

Written:
- Migration 0015 and its tests (above). `tests/db/rules.test.ts` expects 32 permissions.
- `src/lib/invoice-data.ts`, `invoice-pdf.ts` (PDF is built in the browser: server PDF was too close to the Workers
  free-plan 10 ms CPU limit), `email.ts` (Resend HTTP API), `invoice-link.ts` (signed customer link),
  `invoice-email.ts` (invoice and reminder text).
- `src/app/actions/invoice-email.ts`: `emailInvoice` (one-click send to customer dispatch + accounting emails with
  selectable load documents, logs to `email_logs`, marks the draft sent only after the email service accepts it) and
  `setReminderState` (disputed / payment arrangement pauses reminders).
- Invoice page: email form, reminder controls, email history (`src/app/(app)/accounting/invoices/[id]/`).
- Public read-only invoice page `/i/[token]` (excluded from login in `src/proxy.ts`).
- Cron routes `POST /api/cron/reminders` (08:00–18:00 Toronto, one per invoice per day) and `POST /api/cron/fx`
  (Bank of Canada USD/CAD rate), called hourly from `worker.ts`.
- Type-check and lint passed on the last run; vitest was 84/84 before the UI files were added. Re-run everything.

Still to do in Phase 4:
- Accounting screens: bills (list, new bill with lines, approve, pay, void, attach document/order), vendors,
  exchange rates, ledger (journal list, manual entry, reverse, trial balance, P&L, balance sheet, period lock,
  chart of accounts), AP aging, deposit account on Record payment.
- Settings → Company: reminders on/off (default off), days before due, interval, payment instructions.
- Connections page: Email (Resend) card.
- Unit tests for invoice-link, invoice-email, invoice PDF.
- Spec items not yet covered: credit notes, customer statements, cash flow, bank reconciliation, profitability reports,
  GST/HST reporting, QuickBooks import/sync.
- Then: tests, `next build`, `opennextjs-cloudflare build`, apply 0015 with approval, update PROGRESS.md, merge.

Then Phases 5–10 in the spec's order.

## Setup still owed by the owner

- Cloudflare: not deployed as far as we know. Import `ifl-tms/ifl-tms` in Workers & Pages and set the secrets below.
- Supabase Auth URL configuration: set the site URL to the deployed address.
- Ask CN and CPKC (or an EDI provider) to send 322 status messages to `/api/rail/edi`.
- Create driver logins in Settings → Users with the Driver role. Have a native speaker check the Punjabi text.
- Email: a Resend account and a company domain to send from (free tier). Reminders stay off until turned on.

## Secrets / environment variables (names only; never commit values)

Public, committed in `.env.production`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

Set as Cloudflare secrets:
- `SUPABASE_SERVICE_ROLE_KEY` (required: invites, cron jobs, public invoice link)
- `SITE_URL` (required: public address used in emails and links)
- `ANTHROPIC_API_KEY` (optional: AI reading of carrier confirmations)
- `SAMSARA_API_TOKEN` (optional: truck tracking, read-only)
- `RAIL_EDI_TOKEN` (optional: inbound rail EDI, 24+ random characters)
- `CRON_SECRET` (optional: internal cron calls; service-role key used otherwise)
- `RESEND_API_KEY`, `EMAIL_FROM` (address on a verified domain), `EMAIL_REPLY_TO` (optional): invoice email
- `INVOICE_LINK_SECRET` (optional: signs customer invoice links; service-role key used otherwise)

## Working locally

`npm install`, `npm test` (vitest; database tests need a local Postgres: `service postgresql start`),
`npx tsc --noEmit`, `npx eslint src`, `npx next build`, `npx opennextjs-cloudflare build`.
