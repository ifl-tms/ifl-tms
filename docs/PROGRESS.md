# IFL-TMS development progress

Last updated: 2026-12-21

| Phase | Scope | Status |
|---|---|---|
| 1 | Database, authentication, roles & permissions, application layout | **Done** |
| 2 | Customers ✅, dispatch ✅, rail tracking ✅ (manual + CSV), AI order intake ✅ (paste/PDF; mailbox not connected) | **Done** |
| 3 | Driver app, messaging, document scanning | **Done** as a mobile web app (EN/PA, installable, offline queue). Native App Store / Play Store builds (Expo) ⏳ need Apple and Google developer accounts |
| 4 | Accounting, invoicing, AR/AP | Invoicing, payments, AR aging, 24 h escalation and due-date reminders ✅; AP, GL, QuickBooks, emailing invoices ⏳ |
| 5 | Brokerage, outside container storage | Not started |
| 6 | Payroll, fuel, QuickBooks | Not started |
| 7 | Safety, fleet maintenance, compliance | Partly (expiry blocks on dispatch, driver/equipment files) |
| 8 | Owner portal, AI assistant, automation centre | Partly (live operations dashboard, alerts) |
| 9 | External integrations, end-to-end testing | Samsara truck tracking ✅, rail EDI upload + inbound address ✅ (waiting for tokens and railway EDI setup); CN API waits for CN access |
| 10 | Production deployment, security review, backups, docs | Cloudflare Workers setup ✅ (waiting for the owner to connect the repo) |

## Database (Supabase project `ifl-tms`, ref xfaxmppstazeaetqcrff)

Migrations applied: `core`, `dispatch_tables`, `dispatch_rules`, `dispatch_security`, `app_functions`, `hardening`, `first_owner_setup`,
`rail_tracking`, `intake`, `invoicing`, `scheduled_checks`, `integrations`, `driver_app`, `driver_app_search_path`. `pg_cron` also runs `run_driver_checks()` every 5 minutes (missed 30-minute updates). `pg_cron` runs `run_scheduled_checks()` every 15 minutes.
Supabase security advisor: search-path and anonymous-access warnings fixed. Remaining notices are intended
(signed-in users call `my_permissions`, `customer_exposure`, `create_invoice` and `run_scheduled_checks`, which check
permissions inside; `setup_needed` only says whether an owner exists).

## Tests

- 24 database tests: roles/permissions, privilege escalation, append-only audit, duplicate prevention, equipment
  and driver conflicts, expired documents, waiting-charge maths, charge approval rights, accounting hand-off,
  cancel rules, column protection, credit-limit alerts, driver/customer data isolation.
- 10 unit tests: Toronto 24-hour time handling across DST, board layout/permissions, cell value checks,
  ISO 6346 container check digit, CSV formula-injection protection.
- 16 Phase 2 database tests: rail event matching, late and duplicate events, unmatched events attaching later,
  intake duplicates and review stamps, invoice creation (approved charges only, no automatic tax), mixed-customer and
  permission refusals, rate locking while invoiced, payments and paid status, overpayment and immutability, sent-invoice
  locks and voiding, customer-portal isolation, AR aging, 24-hour escalation (once) and last-free-day alerts.
- 9 Phase 2 unit tests: AI extraction checks against the source text, check digit, enum/date validation, rail CSV
  parsing, status classification and Toronto date parsing.
- 5 integration unit tests (EDI 322/315 parsing, time zones, Samsara vehicle matching) and 2 database tests
  (truck positions readable but not writable by staff, hidden from customers; rail import channel).
- 7 Phase 3 database tests: full 14-step run to accounting, domestic loads finishing at delivery, mismatch reports
  instead of overwrites, paperwork required before delivery/return, other drivers and staff refused, reassignment reset,
  missed-update alerts (once per slot, cleared by the next update), messaging isolation and one-way read receipts,
  drivers filing their own receipts. 3 unit tests: step rules, English/Punjabi coverage, auto-crop.
- Total 76 tests pass. Type-check, lint, Next.js build and Cloudflare (OpenNext) build pass; the Worker ran in the
  local Workers runtime (sign-in redirect and login page).

## Open items / needs the owner

- Cloudflare: import `ifl-tms/ifl-tms` in Workers & Pages and set `SITE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (see README).
- `SUPABASE_SERVICE_ROLE_KEY` must be set on the server to invite users by email.
- Live end-to-end test: this build environment can't reach supabase.co, so the first live test happens on the deployed preview.
- Rail tracking: set `RAIL_EDI_TOKEN`, then ask CN and CPKC (or an EDI provider) to send 322 status to `/api/rail/edi`.
  CN's customer API needs CN to grant access. Manual entry, CSV and EDI file upload work now.
- Samsara: set `SAMSARA_API_TOKEN` (read-only) in Cloudflare; trucks match by VIN or unit number = Samsara vehicle name.
- AI reading of load requests needs `ANTHROPIC_API_KEY` (paid Claude API usage). Without it requests queue for manual entry.
  Reading the company mailbox automatically needs Gmail/Outlook access, not built yet.
- Invoices are printed / saved as PDF and emailed from the company mailbox; sending from IFL-TMS needs an email service.

## Next up

1. Phase 4: AP and carrier bills, GL and chart of accounts, invoice emailing (needs an email service), QuickBooks Online.
2. Brokerage and outside container storage (Phase 5).
