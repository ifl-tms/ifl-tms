# IFL-TMS development progress

Last updated: 2026-12-20

| Phase | Scope | Status |
|---|---|---|
| 1 | Database, authentication, roles & permissions, application layout | **Done** |
| 2 | Customers ✅, dispatch ✅, rail tracking ⏳, AI order processing ⏳ | **In progress** |
| 3 | Driver app, messaging, document scanning | Not started |
| 4 | Accounting, invoicing, AR/AP | Not started (completed loads already queue as *Ready to invoice*) |
| 5 | Brokerage, outside container storage | Not started |
| 6 | Payroll, fuel, QuickBooks | Not started |
| 7 | Safety, fleet maintenance, compliance | Partly (expiry blocks on dispatch, driver/equipment files) |
| 8 | Owner portal, AI assistant, automation centre | Partly (live operations dashboard, alerts) |
| 9 | External integrations, end-to-end testing | Not started |
| 10 | Production deployment, security review, backups, docs | Not started |

## Database (Supabase project `ifl-tms`, ref xfaxmppstazeaetqcrff)

Migrations applied: `core`, `dispatch_tables`, `dispatch_rules`, `dispatch_security`, `app_functions`, `hardening`, `first_owner_setup`.
Supabase security advisor: search-path and anonymous-access warnings fixed. Remaining notices are intended
(signed-in users call `my_permissions` and `customer_exposure`, which check permissions inside).

## Tests

- 24 database tests: roles/permissions, privilege escalation, append-only audit, duplicate prevention, equipment
  and driver conflicts, expired documents, waiting-charge maths, charge approval rights, accounting hand-off,
  cancel rules, column protection, credit-limit alerts, driver/customer data isolation.
- 10 unit tests: Toronto 24-hour time handling across DST, board layout/permissions, cell value checks,
  ISO 6346 container check digit, CSV formula-injection protection.
- Type-check, lint and production build pass.

## Open items / needs the owner

- GitHub: push to `ifl-tms/ifl-tms` once Claude's GitHub link uses the ifl-tms account.
- `SUPABASE_SERVICE_ROLE_KEY` must be set on the server to invite users by email.
- Live end-to-end test: this build environment can't reach supabase.co, so the first live test happens on the deployed preview.
- Rail tracking (CN/CPKC) needs authorized API/EDI access; a manual + CSV fallback will be built first.
- AI email intake needs the company mailbox connected (Gmail/Outlook OAuth) and a Claude API key.

## Next up

1. Rail tracking module (advance bookings, manual/CSV/EDI updates, LFD and availability alerts, auto-move to *Available*).
2. AI carrier-confirmation intake with confidence scores and review queue.
3. Accounting: invoices from completed loads, one-click email, 24-hour unsent escalation, AR aging, reminders.
