# Game Center implementation checklist

- [x] Add the PS5 expiry alarm, hourly extensions, PS5 doubles, and daily play history with separate rental-hour counts.

- [x] Add a fixed one-hour PS5 rental with owner pricing, persistent start time, countdown and separate collections reporting.

**Live database.** The Vercel function is ready for manual deployment with the five production settings from the existing Supabase project. Keep the current account IDs, database, certificate and server credential key. Use isolated local tests only. Previous staging entries below describe historical tests.

| Check | Verified result | Remaining verification |
| --- | --- | --- |
| Production build | Next.js production build and API routing passed locally | Manual Vercel deployment and HTTPS check |
| Unit and API tests | 28 passed locally. Covered CRUD, database restart, staff access, role downgrade and retry, rollback, duplicate requests and reporting dates | Operating-day trial |
| Supabase production | Existing database retained, public signup disabled, RLS on 22 tables, anonymous dashboard denied | Review historical QA records and reconcile actual balances |
| Chrome layout checks | Owner at 1440 and 390 pixels, employee at 1280 and 360 pixels passed | Physical phone and laptop on the same hosted database |
| Browser checkout | PS5, pool 1v1, pool 2v2, Cup registration, partial payment and report totals passed on an isolated database | End-of-day reconciliation against real cash and wallet records |
| Browser QA | Keyboard, form, role redirects, error recovery, ten internal URLs and thirteen assets passed. Automated accessibility checks passed | Screen reader, touch, high zoom and other browsers |
| Code quality | Type checking, ESLint and formatting checks passed | Review the ESLint 9 deprecation before the next tooling upgrade |

See the [QA report](TEST_REPORT.md) for commands, acceptance results, fixes and release blockers.

Use [ARCHITECTURE.md](ARCHITECTURE.md) for the design and database relationships. Work through the phases in order. Each phase ends with a check you can demonstrate before continuing. The FR numbers refer to the Game Center PRD v1.0.

**First working milestone — finish phases 1–3.** An employee records four PS5 matches on a phone, selects customers and checks out. The owner opens the same bills on a laptop and collects the remaining debt. Leave pool, Cups and reports until this works.

## Email access

- [x] Apply `20261224121915_employee_email_access` to the live project. Verify the restricted server role and private owner lookup without changing business records.
- [x] Add shared sign-in, admin-controlled staff registration and session revocation.
- [x] Test admin-only recovery with an isolated provider and browser simulation.
- [ ] Confirm the SMTP sender and test real mail delivery after deployment.

## Next.js and Supabase migration

- [x] Move all pages and the shared workspace to Next.js App Router. Keep existing URLs, permissions and staff sessions.
- [x] Replace the development proxy and separate API server with one same-origin Next.js Route Handler. Keep Supabase Auth for owners and private Supabase PostgreSQL storage for employee credentials, access controls and business records.
- [x] Retain isolated local preview and offline development. Keep fixture data out of the production build.
- [x] Run production build, Node checks, browser workflows, accessibility and mocked recovery. Verify hosted health, public configuration and anonymous denial without production writes.
- [ ] Complete Vercel sign-in and verify a production deployment, both roles and recovery delivery on the final domain.

## Vercel hosting

- [x] Configure Next.js App Router with a single Node.js API entry point and native deep links.
- [x] Verify local API startup retry, permissions, email login rate limiting, logout, waiting list persistence and report query handling.
- [x] Validate Vercel routing rules and check the JavaScript API entry point with local HTTP requests.
- [ ] Complete the [manual Vercel deployment](README.md#deploy-to-vercel) and verify HTTPS, deep links, owner and employee email login on the assigned domain.
- [x] Block the live project in all three hosted QA entry points before opening any database connection.
- [ ] Add shared login rate limiting before accepting real payments.

## Operations update · 2026-12-23

- [x] Apply the fifth migration to staging and verify the restricted login, RLS and both server ports.
- [x] Split waiting lists by game. Add, remove or start on an available station in the same transaction.
- [x] Let the owner choose Cup size, fee, matchup and outcome through the final. Keep entry fees and results in history.
- [x] Let the owner add, reset or remove email-based employees. Test logout, revocation, persistence and role restrictions.
- [x] Collect all or selected eligible bills for one person. Verify 5 Pool and 4 PS5 games, stale balances and replay protection.
- [ ] Admin assigns email and password to the existing employee through Employees → Set login.
- [ ] Rotate keys and passwords before deployment. Keep private values out of synced files.
- [ ] Exercise competing bulk settlements on two live database connections and check shared sign-in limits before a multi-instance deployment.

## Phase 1 — Connect the app and sign in

- [x] Use a single Next.js project with App Router and same-origin `/api` routes. Add scripts for development, tests, production build and start.
- [x] Complete the original hosted staging checks before using this database for production. Apply the schema and subsequent migrations, create the restricted login and verify browser roles cannot access the private schema.
- [x] Keep local secrets in an ignored environment file. Document the public Supabase URL, publishable key and server-only database connection in `.env.example` with placeholders.
- [ ] Verify deployed login for each role, logout and Gmail recovery after configuring the Vercel URL.
- [x] Verify Supabase Auth reports `disable_signup=true`.
- [ ] Review leaked password protection before using real accounts.
- [ ] Test the hosted Admin API provisioning command in an isolated environment without disturbing existing QA accounts.
- [x] Build sign-in, sign-out, token verification, `GET /api/me` and a reusable owner check. Return readable errors when a session expires or access is denied.
- [x] Build the responsive navigation and an empty dashboard. Show owner links only for the owner.

**Ready when** both users can sign in independently. A missing token gets `401`, an inactive profile gets `403`, and the employee cannot access an owner endpoint or query business tables directly.

## Phase 2 — Run a live PS5 session

FR-01, FR-02, FR-03, FR-09

- [x] Add migrations for sessions, sides, matches, audit history and request IDs. Enforce a single live session per station and unique match order within a session.
- [x] Set default prices of 3,000 SLSH for PS5 and pool 1v1 and 4,000 for pool 2v2. Add sample equipment only in the test project.
- [x] Build owner settings for the center name, station and table names, activation and prices. Prevent deactivation during a live session.
- [x] Build the station dashboard. Open a PS5 session with start time and a copy of the current rate. Show why an unavailable station cannot open.
- [x] Write and test one server pricing function. Use it for live totals and checkout. Mark every fourth valid PS5 match free, regardless of the loser.
- [x] Add PS5 and Pool buttons, game history and a single Add game action. Return updated totals and a new version after each change. Refresh the second device on focus and periodically while visible.
- [x] Handle retries and stale versions. A repeated tap or lost response must not add a second match for the same request.

**Ready when** four PS5 games cost 9,000 SLSH with a free fourth game. Empty sessions can be cancelled without billing and an occupied station cannot be opened twice.

## Phase 3 — Check out and collect debt

FR-04, FR-05, FR-06, FR-07, FR-09

- [x] Add customers, side members, bills, payments, payment reversals and discounts. Add unique bill references, bill source checks and one valid bill per owing side.
- [x] Build customer search, registration by name with optional phone, and customer detail with bills and current debt. Allow registration during checkout.
- [x] Build the checkout preview. Allow an optional customer or Walk-in, show the total and accept multiple rows for ZAAD, eDahab or cash. Make zero, partial and full payment explicit choices.
- [x] Save checkout in one transaction. Check the request ID, lock and validate the session, calculate charges again, assign players, save bills and payments, close the session and commit. Return the original receipt on a safe retry.
- [x] Add bill search, payment history, remaining balance and later payments against the same bill. Lock the bill before accepting money. Reject negative, fractional and excessive amounts.
- [x] Show completed sessions, recent bills, today's match count and updated availability. Include today's collections for both roles. Keep total outstanding debt owner-only.

**Ready when** one customer can pay 7,000 against a 9,000 bill and settle the final 2,000 later.

## Phase 4 — Add pool and owner corrections

FR-02, FR-03, FR-04, FR-05, FR-07

- [x] Enable pool 1v1 and 2v2 on pool tables. Reject incompatible games on the server. Reuse the PS5 session screen with the free-match rule disabled.
- [x] Use one bill with an optional payer for new Pool sessions and preserve existing split bills on owner corrections.
- [ ] Confirm how the owner wants to handle match removal and reopening. The proposed rules in [ARCHITECTURE.md](ARCHITECTURE.md) preserve old entries, recount valid matches and protect payments already received.
- [x] Build owner-only removal and reopen actions. Check station availability, retain original results in history and prevent duplicate billing on reclose. Show a clear reason if an existing payment blocks the edit.
- [x] Add owner discounts and full payment reversals. Correct a wrong payment by reversing it and entering the right one. Require a reason and save the original, correction, operator and time together.
- [x] Display correction history and test every protected action with an employee token.

**Ready when** two 2v2 losses produce one 8,000 SLSH bill for the selected team member. A reversal restores the correct debt, preserves the original payment and cannot be repeated.

## Phase 5 — Register Cup entrants

FR-08

- [ ] Confirm whether a player may enter the same Cup on more than one team. The proposed default is one entry per customer per Cup.
- [x] Add Cups, registrations and members. Add a database uniqueness rule for the agreed duplicate policy and enforce one valid entry bill per registration.
- [x] Build owner-only Cup setup, format choice, fee changes and registration. Require one player or a two-person team and a payer from that entry.
- [x] Save members, the current fee and the entry bill in the same transaction. Reuse the bill payment flow. Show the roster, registration status, amount paid and balance.

**Ready when** a 10,000 SLSH entry keeps its original fee after a change to 12,000. The next entrant owes 12,000. Retrying a registration creates no extra bill.

## Phase 6 — Reconcile the day

FR-09, FR-10

- [x] Add expenses and linked corrections. Require an owner reason for changes. Keep earlier versions visible in history and count the effective expense once.
- [x] Build owner reports with inclusive local dates in `Africa/Mogadishu`. Group bills by creation date, matches by play time, payments and reversals by their own posting dates, and expenses by incurred date.
- [x] Show billed totals, match counts, net collections by activity and method, expenses and collections after expenses. Label current outstanding debt separately from the date range.
- [x] Compare the dashboard and reports to the same sample transactions. Verify split payments do not multiply billed amounts.

**Ready when** a 9,000 bill paid with 4,000 ZAAD and 2,000 cash on day one, with 1,000 in expenses, shows 9,000 billed, 6,000 collected and 5,000 after expenses. A 3,000 eDahab collection on day two settles the bill. Day one's collections stay at 6,000 and current debt becomes zero.

## Test checklist

Write the tests as each feature is built. Use invented customer data and a separate test project. Never run destructive test setup against production.

| Layer | What to verify | Expected result |
| --- | --- | --- |
| Unit | PS5 matches 4 and 8, then a new session | Both are free. The new session starts at match 1 and charges normally. |
| Unit | Pool 1v1 and 2v2 | One loss costs 3,000 per player in 1v1 or 4,000 per team in 2v2. No pool match is free. |
| Unit | Zero payment, discounts and split methods | Zero leaves full debt. Discounts reduce the total. Reject any negative balance. |
| API and database | Change a price after opening a session | The old session keeps its rate. The next session uses the new price. |
| API and database | Two devices open the same station or edit the same version | One succeeds. The other gets a conflict and current data. |
| API and database | Force a failure after the first bill, then retry checkout | No partial bills or payments survive. The session stays open. A successful retry creates exactly one set of bills. |
| API and database | Replay a completed checkout or payment after a timeout | The original result returns. A reused ID with different input fails. |
| API and database | Two devices pay the last 3,000 at once | Only 3,000 is accepted. The balance never goes below zero. |
| API and database | Employee attempts a price change, removal, reopen, reversal, discount, Cup edit, expense or report request | Each returns `403` with no protected data or side effects. An authorized owner correction records the reason, operator and time. |
| API and database | Owner reopens and recloses a paid session | Payments stay linked to the correct payer. There are no duplicate charges. A conflicting correction is blocked. |
| API and database | Duplicate Cup entry or reversed team order | The agreed uniqueness rule holds even with simultaneous submissions. |
| Reports | Pay just before local midnight and reverse just after | The first day shows the payment. The second shows a negative collection under the same method and activity. Debt reappears once. |
| Browser | Run PS5, pool 1v1, pool 2v2 and Cup flows on phone and laptop layouts | Totals stay visible, buttons are usable, and the other device shows committed changes after refresh. |

## Session updates

- [x] Serve screens and API on one port with the Next.js launcher.
- [x] Rename the center across login, navigation and page titles.
- [x] Confirm empty cancellation on staging, release the station and block cancellation after scoring in API tests.
- [x] Combine dashboard data queries and update games directly from confirmed write responses.

## Walk-ins and customer history

- [x] Support full, partial and deferred walk-in payment. Keep Cup entrants required.
- [x] Replace archive and restore with owner-only customer deletion protected by an outstanding-balance check. Keep paid receipts and Cup results.
- [x] Document independent Vercel and Supabase installations and initial owner setup in Somali.
- [x] Batch hosted reads, return refreshed data with writes and compare query times.
- [ ] Measure full workflow latency under representative load and unreliable network conditions.

## QA follow-up

- [x] Run isolated API, persistence and browser suites. Confirm a former owner cannot retrieve a saved expense response after changing to employee.
- [x] Retest station conflicts, keyboard focus, contrast, metadata and dashboard trend direction.
- [x] Verify hosted Auth, schema grants and RLS, including employee denial of customer edits and deletions. Repeat simultaneous station, match, payment and Cup requests across independent database connections.
- [x] Verify the Next.js pages reach the application API. Confirm both QA roles can sign in, reload and sign out in Chrome.
- [x] Match both migration filenames to Supabase history and verify the two RLS query plans with EXPLAIN.
- [ ] Repeat the staff workflows on physical devices, including touch and screen reader checks.

## Phase 7 — Deploy and run a one-day trial

- [x] Run the automated tests and production build. Apply all migrations to an empty test database and repeat the key workflows with sample transactions.
- [x] Keep the existing Supabase database for production and verify the restricted connection and access policies.
- [ ] Verify backup recovery in isolation and review possible QA records before reconciling reports.
- [ ] Configure the two real staff accounts, actual station and table inventory, center name and agreed prices. Keep sample customers, bills and expenses out of production.
- [ ] Verify the Vercel Production function uses the intended Supabase project with preview access to production secrets disabled.
- [ ] Review the production Auth site URL and rotate any credentials disclosed during setup.
- [ ] Check HTTPS, health status, direct page reloads, both logins, role restrictions and station availability on the real phone and laptop. Confirm logs and browser files contain no database credentials.
- [ ] Trial one operating day with a parallel manual record. Compare individual bills, customer debts, ZAAD and eDahab confirmations, cash receipts, expenses and the closing report. Record discrepancies by bill reference.
- [ ] If totals disagree, pause new app entries, keep using the manual record and investigate. For a release defect, restore the previous compatible app version if available. Preserve posted transactions and reconcile any manual entries before resuming.

**Release when** the owner can explain every difference, all payment methods reconcile, outstanding balances match the customer records and both staff can complete their daily tasks.
