# Game Center QA report

## Rental extensions, doubles and play history

31 automated tests, lint, typecheck, production build and browser suites passed. A browser audio analyser detected the alert signal at simulated expiry. A physical speaker and suspended mobile browser were not tested. Isolated tests verified an early extension, a late extension, stale requests, retry, combined checkout, zero rental matches, PS5 doubles including the fourth match, and active and unpaid report entries. No live booking was created.

## PS5 one-hour rental

All 30 automated checks passed. The API test verified the 18,000 SLSH default, owner permissions, a rate change during a rental, rejection of Pool and match operations, charge limits, repeat checkout, unchanged match count and separate collections. Chrome verified the saved setting, countdown after navigation, simulated expiry and walk-in checkout. The clock was advanced in an isolated browser. No live rental was charged.

## Customer deletion

- All 29 automated tests, lint, typecheck and production build passed. Isolated PostgreSQL tests covered reversed payments, a discount, a partial payment, two combined debts, employee denial, settlement, profile removal and retained bills and Cup membership slots.
- Checkout, browser, QA and simulated recovery suites passed. Chrome verified that a 7,000 SLSH balance disabled deletion and that four paid receipts remained after removal. Two initial selectors matched hidden tournament history or expected a name without its bill reference. The corrected tests use the visible player label and receipt rows.
- Verified the database migration and enabled trigger on Supabase. No live customer transaction, real password recovery email or second commercial site was used for testing.

## Next.js and Supabase migration

- Next.js 16.5 production build passed. The App Router built nine workspace routes, password recovery and a dynamic Node API. The server trace excluded PGlite, SQL migrations, tests and local environment files.
- All 28 Node tests passed with isolated accounts and embedded PostgreSQL. Coverage includes authentication, permissions, CRUD, database restart, transaction rollback, duplicate writes, login limits, role changes and recovery from a simulated failed API startup.
- Playwright and Chrome passed `test:browser`, `test:checkout`, `test:qa` and `test:recovery`. Verified shared sign-in, employee management, queues, sessions, PS5 and both Pool formats, optional customers, combined bills, payments, manual Cups, reports, protected redirects and logout. Checked keyboard navigation, mobile and desktop layouts, metadata, 10 URLs and 13 assets. Automated axe checks passed.
- Fixed a stale tab title after changing the Bills filter and an expired-link warning that disappeared during URL cleanup. Scoped alert checks to the form or dialog to avoid the route announcer. Ensured failed browser assertions set a failing process exit status. Reran the affected suites successfully.
- Read-only hosted smoke test through a local Next.js production build passed. Supabase runtime privilege and RLS checks succeeded. Health and configuration returned 200. Dashboard and reports rejected anonymous reads with 401. No schema or production record changes were required.
- The write tests used isolated local databases. Hosted concurrent writes on independent connections, live owner and employee sign-in, actual mail delivery, Vercel HTTPS and its recovery callback remain unverified for this build. Test mail was mocked. Existing credential rotation, backup, recovery and shared rate-limiting work remains open.

## Previous releases

The sections below record earlier versions and their test results.

## Shared staff sign-in and admin recovery

- Supabase recorded migration `20261224121915_employee_email_access`. Read-only checks confirmed one active admin, one employee awaiting setup, RLS on all application tables, restricted runtime access and no anonymous or authenticated browser execution of the owner lookup. The security advisor reported that leaked password protection is disabled.
- The isolated API suite verified owner-only registration, invalid and duplicate addresses, password validation, role isolation, login, reset, logout and session revocation after access removal. A mock mail provider recorded one request for the active admin and none for an employee or unknown address.
- Chrome verified the single sign-in form, employee registration, password reset, employee login, reload and removal. The checkout and QA suites also passed, including mobile navigation, keyboard and accessibility checks.
- The recovery browser test simulated the mail link, expired token, password confirmation mismatch and successful update with a local mock. No real messages were sent. Live Gmail delivery and the final Vercel callback remain unverified.
- Historical PIN results below describe previous releases. The current app no longer accepts PIN sign-in.

## Vercel readiness · local verification only

- Type checking, ESLint, the Vite production build, all 28 Node tests and the isolated Chrome checkout suite passed. The browser suite covered PS5 and Pool, customers, Cup progression, payments, queues and employee PIN access.
- The Vercel handler ran on a local Node HTTP server with isolated data. Checks covered a simulated startup failure returning 503, retry, concurrent requests sharing startup, configuration, rejected anonymous access, owner reports with query parameters, employee role checks, queue writes, logout and login limits for separate client addresses.
- Vercel's routing utility confirmed static file precedence and 12 API and browser paths. The public config schema used numeric exclusive minima in its unrelated trigger definitions despite declaring Draft 4. After converting those minima to equivalent Draft 4 syntax in memory, the validator accepted the unchanged project configuration.
- No Vercel deployment was requested or performed. The actual production environment, domain, live routing, real sign-in and cold start performance on Vercel require verification after manual deployment. The write tests did not target hosted business data.

## Existing Supabase project and previous host

- The existing Supabase project was retained for live use. The restricted login and all 22 application tables passed the RLS checks. Public sign-up was disabled at the last verification. The hosted QA scripts reject the live project even if copied to the test configuration. Historical test records still require reconciliation.
- Before this migration the previous HTTPS host served the React app, deep links and health endpoint. The anonymous dashboard returned 401. A retired QA account received 403 while the active owner could sign in, reload and sign out. Those checks apply only to the previous deployment.

## Waiting lists, manual Cups, employee PINs and combined payments · 2026-12-23

The [fifth migration](supabase/migrations/20261223085239_center_operations.sql) was applied to the configured Supabase staging project. PostgreSQL reported RLS enabled on all 22 application tables. The local Express and Vite endpoints both returned HTTP 200 for health and configuration checks after startup. Production remains unverified.

| Check | Result |
| --- | --- |
| `npm test` | 23 passes including parent tests, zero failures. New checks cover invalid and duplicate PINs, leading zeroes, permissions, reset, logout, removal, incompatible stations, queue removal, fee bills, elimination, automatic advancement, the final, mixed customers, stale and duplicate bills, replay and one payment group across 5 Pool and 4 PS5 matches. Disk restart also preserved PIN access. |
| `npm run typecheck`, `npm run lint`, `npm run build` | Passed. |
| `node tests/checkout.js` | Passed in Chrome. Tested both queues, start and cancel, a three-player Cup, the final, two sessions plus a partial Cup fee paid together, walk-in selection initially empty, employee creation, PIN reset, employee login, reload and removal. |
| `node tests/qa.js`, `node tests/browser.js` | Passed. Tested owner and employee navigation, 10 internal URLs, 4 assets, keyboard, role redirects, loading and error recovery, automated axe scans and desktop/mobile layouts. |
| `node tests/staging-browser.js` | Passed on ports 5173 and 3000 with a QA owner and temporary PIN-only employee. Repeated successfully after batching the server-side PIN check. Each temporary login was deleted. Audit history remains. |
| `node tests/staging-operations.js` | Passed with the restricted PostgreSQL login and QA owner authentication. Created temporary queues and stations, recorded a Cup champion, checked employee visibility and paid 5 Pool plus 4 PS5 games in one group. Rolled back the transaction and checked for missing fixture records afterward. |

**Issues and fixes.** The first Chrome payment test expected a second unpaid balance even though the earlier checkout had paid in full. Added explicit unpaid sessions for both games and verified all three outstanding bills. The filter test read the table before the new tab had rendered. It now waits for the selected state. The startup probe initially reached Vite before Express was listening. Both endpoints passed after startup. The example environment file contains placeholders only. The app uses the restricted database login and a separate private PIN secret.

**Limits and release checks.** One migrated employee needs an owner-assigned PIN. No PIN was assigned to existing users. The earlier four hosted write races below belong to the previous version. The persistent staging race suite was not rerun in this update. Simultaneous bulk settlement on separate hosted connections, physical devices, sustained load and Vercel deployment remain unverified. PIN throttling is per server process. Keep public signup disabled.

## Optional checkout and archive · 2026-12-22

The fourth [migration](supabase/migrations/20261222143552_walk_in_and_archive.sql) was applied to staging. Session bills can omit the payer. Cup registrations retain their payer constraints. No existing customer was archived or deleted during the checks.

- The customer in the screenshot had three bills, two session links and one Cup entry. Chrome showed Archive instead of Delete. The check stopped before confirmation. Local Chrome exercised archive and restore, paid walk-in checkouts for both Pool modes and named PS5 checkout. The receipt table hid the walk-in name at some sizes. An explicit walk-in reference and balance now appear above it.
- Node reported 20 passes including parent tests. Added coverage includes partial payment, replay, reopening, payer protection, collection, archive authorization, unchanged debt and restoration. A hosted transaction exercised a walk-in with a simulated partial payment and archiving of a new test customer. It rolled back and a new transaction confirmed that the test station and customer were absent.
- In four alternating pairs on a warmed staging connection, the previous sequential read path took 1,982 / 5,536 / 4,843 / 2,222 ms. The batched path took 372 / 583 / 246 / 238 ms with the same snapshot query. These measurements exclude authentication. Five full dashboard requests ranged from 1,885 to 10,331 ms before and 1,622 to 3,206 ms afterward. Their medians were 2,315 and 2,508 ms respectively. These small samples show no consistent end-to-end speedup.
- The server still verifies every token. Most writes return refreshed content without another authenticated request. Historical data still loads in snapshots. Physical devices and high-volume checks remain open.

## Session and dashboard update · 2026-12-22

These results supersede earlier expectations for two-sided checkout and employee visibility. The [third migration](supabase/migrations/20261222134954_simple_sessions.sql) was applied on staging. Two existing PS5 sessions were left untouched and a Pool 01 test table was added.

- The screenshot was reproduced with Vite returning 500 while Express was stopped. The new launcher starts both. Health and configuration returned 200 on 3000 and 5173 after startup. A temporary network timeout also affected Auth and the pooler. Both recovered. No offline writes or silent database fallback are enabled.
- Chrome passed real owner and employee sign-in, reload and logout. A 390-pixel employee check saw collections and matches, selected Pool 2v2, opened a QA session, checked the Add game control, cancelled before scoring and verified the station was available again.
- Initial employee cancellation hit the owner-only audit policy. Cancellation now preserves the closed session and operator request record without granting employee audit access. Local tests verify rejection after a game and rejection of reopening a cancelled session.
- All 19 Node tests passed including parent tests. Type checking, lint, production build, browser layouts, keyboard and axe checks passed. A decorative 8 in the Pool button initially changed its accessible name. The corrected button passed. Local checkout covered the center name change, empty cancellation, four PS5 games, one payer, Pool 1v1 and 2v2 and Cup payment. The updated scenario collected 25,000 SLSH.
- One SQL statement now loads dashboard data after access checks. Four hosted database transactions including staff lookup took 2,617 ms for a fresh connection, then 1,097, 1,126 and 1,075 ms. These exclude browser rendering and Auth. Network timeouts prevented a reliable before measurement. The dashboard still reads historical data and needs volume testing.
- Staff see payments net of reversals for the Somalia day. Reports, expenses, debt totals and the previous day comparison remain restricted. Branding and paid checkout were exercised with local fixtures to avoid changing the live center name or posting new staging payments. Physical phones, a full Windows restart and sustained load were not tested.

## Supabase staging verification · 2026-12-21 UTC

The dedicated test project was empty at intake. It had no public tables, private app schema, migration history, users or storage buckets. It is now dedicated to staging. No production service or existing preview database was changed. Two isolated, confirmed Auth fixtures were seeded via SQL with random credentials and linked to staff. No emails or real payments were sent. This checks Supabase login and session handling. The Admin API provisioning command was not exercised.

The [schema](supabase/migrations/20261221223432_game_center.sql) and [RLS and index changes](supabase/migrations/20261221224414_staging_access_checks.sql) were applied in that order. Both timestamps and SQL contents matched the hosted migration history after normalizing line endings and trimming exterior whitespace. The private schema contains 19 tables with RLS enabled and 32 policies. Neither `anon` nor `authenticated` has schema usage. Express connects over verified TLS via the session pooler as `game_web` and switches to `game_api` in each transaction.

### Results after fixes

| Check | Observed result |
| --- | --- |
| [Hosted suite](tests/staging.js) · `npm run test:staging` | Passed. Owner and employee password login and token refresh succeeded. Incorrect password was rejected. Missing credentials and a previously valid token after logout returned 401. Both refresh attempts after logout failed. These observations cover the tested sessions only. |
| Staff permissions | Owner could read reports. Employee got 403 for reports and station creation. The employee dashboard omitted owner debt totals. Anonymous, owner and employee requests to the private schema through the Data API each returned 406. |
| Database controls | The active employee saw only their own staff row and could not read the owner expense or owner request history. Price and staff changes and expense insertion failed with SQLSTATE 42501. A pooled transaction without an actor saw no staff or settings. Owner access to the test expense was verified. |
| Customer protection | Before the fix, a rolled-back employee UPDATE through the restricted server role matched one QA customer. The API already restricted this operation. After new restrictive RLS policies, employee UPDATE and DELETE each affected zero rows. The owner UPDATE matched one row. An employee could still create customers. |
| [Chrome](tests/staging-browser.js) · `npm run test:staging:browser` | Passed twice. Owner on Vite port 5173 and employee on the built Express site at 3000 signed in, reloaded the dashboard, saw the appropriate Reports navigation, signed out and remained signed out after reload. Health and config endpoints returned 200 through both ports. |
| Local regression checks | Node reported 18 passed, including two parent tests. Type checking, lint, changed-file formatting and the Vite build passed. The earlier local browser suite results below are separate from this hosted pass. |

### Concurrent writes

The API test held both transactions open until two distinct PostgreSQL backend PIDs were observed. The labeled datasets remain in staging for inspection. Each repeat adds labeled records.

| Simultaneous requests | HTTP outcomes per run | Verified final state |
| --- | --- | --- |
| Open one PS5 station | 200 and 409 | One session |
| Record a loss on the same version | 200 and 409 | One match |
| Collect the same remaining 3,000 SLSH | 200 and 409 | One simulated cash payment and zero balance |
| Register the same Cup player twice as owner | 200 and 409 | One registration and one member |

### Failures, fixes and open settings

- The original Vite proxy reached no Express server on port 3000. The new `npm run staging` command loads configuration outside OneDrive, checks the intended project and starts Express on loopback. The Supabase origin excludes the REST suffix. The publishable key alone cannot open the PostgreSQL connection.
- The first connection failed certificate validation. Configuring the Supabase CA fixed it while keeping host and chain verification enabled. The migration administrator could not assume the API role in an exploratory query. Tests used the restricted web login without broadening administrator access.
- The second migration added foreign key indexes. The final health advisor returned no issues. The performance advisor still flagged [two actor lookups](https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan). EXPLAIN under the runtime role showed InitPlan results for both lookups. Revisit [unused index notices](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index) after representative traffic.
- **Open Auth settings.** Supabase returned `disable_signup=false`. Disable “Allow new users to sign up” in the staging project’s Auth settings and confirm the setting afterward. The connector lacks an Auth settings action and no authenticated management CLI was available. The app requires active staff membership and has no public registration route. The security advisor also reported [leaked password protection disabled](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). Review plan availability before enabling it.

## Earlier local QA scope and isolation

Reviewed the Game Center Management System PRD v1.0, [architecture](ARCHITECTURE.md), [task checklist](TASKS.md), React screens, Express handlers, [database migration](supabase/migrations/20261221223432_game_center.sql) and existing tests. The PRD is the source for FR-01 through FR-10. Reopening, removing a match and one entry per player per Cup follow the documented implementation defaults, pending business confirmation.

The tests ran on Windows with Node.js 24.14.0, React 19.3.1, Vite 7.3.8, Express 5.3.0, PGlite 0.6.3, Playwright 1.66.1 and Chrome 159. The production target is Supabase Postgres and Auth. Local testing used the application migration, simulated Auth tables and the local password and token provider. No hosted project, production data, real staff account or messaging service was used.

Each browser suite starts its own loopback server and in-memory database. The persistence test creates a temporary disk database, closes both server and database, and opens the same directory again. The browser tests no longer depend on the running preview or its saved accounts. The QA suite also blocks external browser requests. It simulates a configuration outage and uses a controlled financial comparison for one dashboard response. Billing, payment and report assertions use records written to the isolated database.

## Local checks

Run from the project root after `npm ci`. Build before the browser suites. The browser tests require Chrome, with no separate preview process. See [setup instructions](README.md).

| Command | Final result | Evidence |
| --- | --- | --- |
| `npm test` | Pass | Node reported 18 passed, 0 failed, 0 skipped. This count includes two parent workflow tests. [API and persistence](tests/api.test.js) and [PRD regression tests](tests/acceptance.test.js). |
| `npm run build` | Pass | Vite transformed 1,732 modules and generated the production files in `dist/`. |
| `npm run test:checkout` | Pass | [Chrome checkout](tests/checkout.js) submitted PS5, pool 1v1 and 2v2 checkouts, created a Cup registration and posted a partial payment. The report showed 22,000 SLSH collected. |
| `npm run test:browser` | Pass | [Responsive checks](tests/browser.js) passed for owner at 1440 × 1060 and 390 × 844 and employee at 1280 × 800. Browser screenshots are generated in `test-results/`. |
| `npm run test:qa` | Pass | [Keyboard, accessibility and two-user checks](tests/qa.js) passed in 1440 × 850 and 360 × 850 Chrome contexts. Eight internal URLs and four referenced assets passed. |
| `npm run typecheck` | Pass | TypeScript 5.9.3 with JavaScript checking and no output. Covers client and server application files and Vite config. This is incremental type checking, not a strict TypeScript conversion. |
| `npm run lint` | Pass | ESLint 9.39.5 on application, server, tests and Vite config with zero warnings allowed. |
| Prettier `--check` | Pass | Client JS, JSX, CSS and declaration files, server and test JS, ESLint and JavaScript project configuration. |

## Requirements and observed results

| Coverage | Verified locally |
| --- | --- |
| Staff access | Trusted provisioning accepted two separate roles. Duplicate identity, second active owner and short password were rejected. No extra Auth record remained after failed provisioning. Public registration was unavailable. Invalid passwords, missing or expired tokens, inactive accounts and post-logout requests were rejected. |
| Permissions | Employee requests to owner-only writes and financial reports returned 403. Employee dashboard responses omitted owner financial totals, entries and Cups. Direct employee navigation to Cups, Reports and Settings returned to Dashboard. Tests checked anonymous schema denial, restricted price updates, employee isolation from expenses and startup checks for an unsafe login, schema grants and inactive RLS. |
| FR-01, FR-02 | Created, renamed, disabled and re-enabled equipment. Disabled and incompatible sessions were rejected. An occupied station could not be disabled. Two overlapping open requests yielded 200 and 409 with one session. Two browser users selecting one station saw updated availability and the second could select an alternative. Existing PS5 sessions retained 3,000 SLSH when the new rate became 3,500. |
| FR-03 | A, B, A, B produced 6,000 and 3,000 SLSH. Matches four and eight were free and a new session restarted counting. An employee changed an open result. A stale version and a post-close edit were rejected. An owner removed a mistaken result. |
| FR-04, FR-05 | Customer creation, search, edit, detail, deletion of an unused customer and rejection of deletion when linked were exercised. A customer was registered and selectable from checkout. Invalid team sizes, duplicate players and an outside payer were rejected. A failed second bill rolled back the first. Retrying the same checkout returned its original receipt. |
| FR-06, FR-07 | A 9,000 bill accepted 4,000 ZAAD and 2,000 cash, left 3,000 debt and settled after 3,000 eDahab. The retry left three payments. A zero-payment pool 2v2 checkout assigned one 4,000 debt to the second designated team member. Two losses produced one 8,000 bill. Concurrent final payments yielded one success and one conflict. Excessive, negative, fractional and unknown-method inputs were rejected. |
| Corrections and persistence | A reversal restored debt. A second reversal failed. The audit entry preserved original amount, operator, reason and time. An owner discount reduced the balance. Reopening blocked collection, employee reclose and reassignment of an already paid bill. Reclose preserved the payer, date and payment history. Customer count, balance, payment count and discount reason survived reopening the disk database. |
| FR-08 | A 10,000 entry kept its fee while a subsequent entry received 12,000. Duplicate, reversed-team and stale-fee registrations failed. The browser submitted a 10,000 Cup bill and a 9,000 payment, leaving 1,000. |
| FR-09, FR-10 | Station filters, recent bill navigation, outstanding-bill filters and a match entered on one device and read after refresh on another were exercised. Report assertions covered activity and method breakdowns, matches, billed totals, effective expenses, collections after expenses and current debt outside the selected range. A payment at 20:59 UTC and reversal at 21:00 UTC fell on consecutive Somalia reporting days. |
| API and screen states | Checked 400, 401, 403, 404 and 409 responses with JSON errors, missing request IDs, mismatched retries, malformed JSON, invalid dates and extra fields. Simulated a 503 during startup, verified loading, error and retry, and checked bad login, empty results, empty customer bills, required input validation and a successful registration toast. |
| Navigation and accessibility | Used keyboard login, Ctrl+K, Tab, Enter, Escape, sidebar links, mobile menu, filters and modal controls. Checked focus on search, menu open and close, and return to the session launcher. Verified headings, input labels, page titles, language, description, viewport, internal destinations and asset responses. No page-level horizontal overflow was found in the tested layouts. |

**Accessibility scope.** axe-core 4.14.1 reported no violations under the WCAG 2.0 and 2.1 A/AA tags on the sign-in page, all seven owner pages, the new-session, checkout and bill dialogs, and the employee phone dashboard. This covers 12 states. Automated findings and the selected keyboard paths do not establish full WCAG conformance.

## Findings and fixes

| Finding | Change and retest |
| --- | --- |
| High — an owner changed to employee could replay a prior expense request and retrieve its saved response. The retry did not insert another expense. | Express checks the active role before request lookup. The same actor and key now receive 403 after a downgrade. Ordinary payment and checkout retries still return the saved response. |
| The mobile sidebar was reachable while visually closed. Search focus, menu focus and accessible names were inconsistent. | Hid the closed sidebar from keyboard navigation, made the background inert while the menu is open, and added explicit focus targets and restoration. Updated search and account labels. Keyboard and axe reruns passed. |
| Several labels and status badges had insufficient contrast. Page titles did not distinguish screens and the document had no description. | Darkened affected colors, added metadata and assigned titles by screen. The same scans and metadata checks passed. |
| A competing session could leave a stale station selection visible. | The form now asks for another available station and keeps submission disabled until a valid selection is made. Two browser contexts verified recovery. |
| The dashboard showed an upward symbol even for falling collections. | Trend direction now follows the value. A controlled 50% decrease rendered a downward icon. |
| The project lacked reproducible lint and type checks. Initial checks flagged optional props, form values, untyped refs, hook dependencies, unused imports and request context. | Added scripts and configuration, corrected the affected code and declared bill and report shapes. Type checking and linting passed. |
| The tests depended on a mutable preview. Two new assertions also produced false positives. | Extracted isolated fixtures. Narrowed a pattern that mistook a player-selection message for SQL. Verified that Chrome clears non-empty search text on the first Escape before closing Search on the second. The test now waits for the named New session dialog. |

## Failed, blocked and untested checks

No final local command failed. The following checks remain open.

- **Hosted services.** The staging results above cover real Auth and the database. Hosted Admin API staff provisioning, production credential rotation and the Vercel deployment remain open.
- **Concurrency.** Four pairs of concurrent writes passed on staging. Sustained load, long-term performance and intermittent networks remain untested.
- **Accessibility and devices.** Physical phones and laptops, touch input, screen readers, high zoom, Safari, Firefox and Edge were not exercised. The link check covers app links and referenced assets in the tested screens. It does not crawl external documentation.
- **Operations.** No real cash or wallet transactions, actual inventory, backup restoration, rollback drill or full operating-day trial were tested. npm warned that the installed ESLint 9 line is deprecated. The lint command passed. Plan a compatible tooling upgrade separately.

## Deployment blockers

Verify Vercel HTTPS, sign-in and access controls after deployment. Review historical QA data before relying on totals. Rotate disclosed credentials, verify a backup restore in isolation and reconcile a complete trial day with manual payment records.
