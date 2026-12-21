# IFL-TMS development progress

Last updated: 2026-12-21

| Phase | Scope | Status |
|---|---|---|
| 1 | Database, authentication, roles & permissions, application layout | **Done** |
| 2 | Customers ✅, dispatch ✅, rail tracking ✅ (manual + CSV), AI order intake ✅ (paste/PDF; mailbox not connected) | **Done** |
| 3 | Driver app, messaging, document scanning | Not started |
| 4 | Accounting, invoicing, AR/AP | Invoicing, payments, AR aging, 24 h escalation and due-date reminders ✅; AP, GL, QuickBooks, emailing invoices ⏳ |
| 5 | Brokerage, outside container storage | Not started |
| 6 | Payroll, fuel, QuickBooks | Not started |
| 7 | Safety, fleet maintenance, compliance | Partly (expiry blocks on dispatch, driver/equipment files) |
| 8 | Owner portal, AI assistant, automation centre | Partly (live operations dashboard, alerts) |
| 9 | External integrations, end-to-end testing | Not started |
| 10 | Production deployment, security review, backups, docs | Cloudflare Workers setup ✅ (waiting for the owner to connect the repo) |

## Database (Supabase project `ifl-tms`, ref xfaxmppstazeaetqcrff)

Migrations applied: `core`, `dispatch_tables`, `dispatch_rules`, `dispatch_security`, `app_functions`, `hardening`, `first_owner_setup`,
`rail_tracking`, `intake`, `invoicing`, `scheduled_checks`. `pg_cron` runs `run_scheduled_checks()` every 15 minutes.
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
- Total 59 tests pass. Type-check, lint, Next.js build and Cloudflare (OpenNext) build pass; the Worker ran in the
  local Workers runtime (sign-in redirect and login page).

## Open items / needs the owner

- Cloudflare: import `ifl-tms/ifl-tms` in Workers & Pages and set `SITE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (see README).
- `SUPABASE_SERVICE_ROLE_KEY` must be set on the server to invite users by email.
- Live end-to-end test: this build environment can't reach supabase.co, so the first live test happens on the deployed preview.
- Rail tracking: live CN/CPKC feeds need authorized API/EDI access from the railways; manual entry and CSV import work now.
- AI reading of load requests needs `ANTHROPIC_API_KEY` (paid Claude API usage). Without it requests queue for manual entry.
  Reading the company mailbox automatically needs Gmail/Outlook access, not built yet.
- Invoices are printed / saved as PDF and emailed from the company mailbox; sending from IFL-TMS needs an email service.

## Next up

1. Phase 3: driver mobile app (English + Punjabi), 14-step load workflow, 30-minute waiting updates, document scanning.
2. Accounting follow-ups: AP and carrier bills, GL export, QuickBooks Online sync, invoice emailing.
3. Brokerage and outside container storage (Phase 5).
