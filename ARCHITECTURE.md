# Game Center Management System

Implementation reference for PRD v1.0 · Single center · One owner and multiple employees

**One Next.js application with Supabase Auth and PostgreSQL.** See [README.md](README.md) for local and hosted setup and [TASKS.md](TASKS.md) for the verification checklist. The hosted target is Supabase. Local development uses the same business migration with PGlite, an embedded PostgreSQL engine. Preview records live only in a separate local database.

## Vercel hosting

Next.js App Router owns page URLs and `app/api/[...path]/route.js` handles the existing JSON contracts. `server/runtime.js` initializes the restricted Supabase connection lazily and accepts the platform client IP for login throttling only on Vercel. Each warm instance shares the initial permission checks and a pool of up to two PostgreSQL connections. Failed initialization returns a generic 503 and the next request retries. Runtime settings belong in the Vercel Production environment. The existing Supabase project remains the source of accounts and business records.

## How the app fits together

```text
Phone or laptop
  Next.js screens ── owner session refresh     ──> Supabase Auth
       |
       | HTTPS requests with the signed-in user's access token
       v
  Next.js API       ── verify identity ───────────> Supabase Auth
       |
       | permission checks, pricing and database transactions
       v
  Supabase PostgreSQL ── shared sessions, bills and history
```

The browser talks directly to Supabase only for owner session management and recovery. Every business read and write goes through the API. Staff enter match results and confirm wallet or cash payments manually. The app needs an internet connection.

### Selected stack

| Part | Choice | Why it fits |
| --- | --- | --- |
| Frontend | Next.js App Router, React, plain CSS | One responsive interface with a URL for each screen. |
| Backend | Supabase Auth, PostgreSQL and Next.js Route Handlers | Supabase enforces RLS and transaction constraints. The Node.js server layer validates requests and applies pricing, identity and retry rules. |
| Data | Supabase Postgres, plain SQL migrations, `pg` | Database constraints protect shared records. One SQL transaction can save a complete checkout. |
| Sign-in | Supabase Auth and `@supabase/supabase-js` | Supabase handles the owner. The API handles employee email and password sessions. |
| Tests | Node's test runner, a test database and Playwright | Check calculations, database behavior and real browser flows separately. |
| Hosting | Vercel static hosting and Functions plus Supabase | One web address for the screens and API, with a managed database. |

The shared layout keeps the authenticated workspace and dialogs mounted during navigation. Page components use the existing responsive UI. Static HTML contains a loading screen only. User-specific reads and writes use uncached same-origin requests. A loopback adapter attaches isolated PGlite fixtures for browser tests and offline use. Production never falls back to that database.

### Authentication by environment

- **Owner** uses Supabase email and password. The API validates the bearer token with Supabase and requires an active owner profile. A trusted setup command creates the first owner. Disable public registration before release.
- **Employees** have unique, normalized email addresses and randomly salted scrypt password hashes in the private employee login table. A successful sign-in replaces the existing session with an eight-hour opaque token. Only its digest is stored in the database. Reset, removal and logout revoke it. The API checks active staff status and role on each request.
- **Local only** uses an explicit loopback-only mode with randomly salted scrypt password hashes and eight-hour opaque sessions stored as token hashes. Logout revokes the token. There is no automatic fallback from failed hosted configuration. Local tests exercise the same API, SQL grants and policies but cannot verify the Supabase identity service.

### Database access

The hosted login must be a restricted member of the non-login `game_api` role. The API begins a transaction, switches to that role and sets the verified staff UUID in the transaction-local `app.actor` setting. Row-level security (RLS) reveals only that active staff profile. Both staff share this center's operational records. RLS restricts expenses, Cup administration and audits to owners, limits request replay to the original actor and restricts configuration and correction writes. The API additionally checks ownership of each action and the current record state. Payment and discount histories are readable to both roles for individual bills. The browser has no SQL access. The shared operational snapshot is appropriate for a small center. Paginate historical sessions and bills before data volume makes polling expensive.

Hosted startup checks the login and switches to the restricted role inside a transaction. The server starts only if RLS applies to the private tables, browser roles lack schema access, and the API role cannot rewrite staff roles or audit history. The existing Supabase project now serves production directly. The desktop launcher checks the project fingerprint, and hosted QA rejects the same target before connecting. The production launcher uses a loopback listener and a restricted session pooler login with verified TLS. Owner-only customer updates and deletions are enforced in both the API and RLS.

## Frontend architecture

Use a blue-and-white layout with large touch targets, text labels for station status, and visible totals during checkout. Show station cards in a grid on a laptop and a single column on a phone.

| Screen | What staff can do |
| --- | --- |
| Sign-in | Enter email and password, see clear errors and sign out from the app header. |
| Dashboard | See available, occupied and inactive stations, active sessions, recent bills and today's match count. Both roles see today’s net collections. Only owners see center-wide debt and yesterday’s comparison. |
| Sessions | Start a compatible game, cancel an empty session or tap Add game after each game, see free matches and running totals, check out and view completed sessions. |
| Customers | Search by name or phone, register a customer, review their bills and see what they owe. |
| Bills | Search by reference, inspect payment history and collect a balance. Owners can discount a bill or reverse a payment with a reason. |
| Waiting List | Both roles add and remove named people in separate Pool and PS5 queues. |
| Employees | Owner can add an employee, reset their password or delete access. |
| Cups | Owner sets size, format and entry fee, registers individuals or teams and chooses each matchup and result through the final. |
| Reports | Owners filter dates, review totals, record expenses and inspect corrections. |
| Settings | Owners edit the center name, stations, tables and prices. |

Keep the signed-in profile in React context and form inputs in each screen. A single API helper attaches the token, handles errors and refreshes data after successful changes. Refresh the dashboard and open session on window focus and about every 10 seconds while visible. Preserve unsaved inputs and flag conflicts when another device changes a record.

**Checkout flow.** Choose Walk-in or a registered customer, then enter zero or more payments. A walk-in has a null payer and an independent bill reference for later collection. Previously closed split bills keep their original assignments when reopened. Show the server's charge, discount, paid amount and balance for each payer. Disable the submit button while saving. Show a receipt only after the API confirms the transaction. If the connection drops, offer a safe retry of the same request.

## Authentication and authorization

Authentication answers who signed in. Authorization determines what that person may do.

1. Create the owner account in Supabase Auth. [Disable public sign-up](https://supabase.com/docs/guides/auth/general-configuration). Link the owner ID during setup. The owner manages employee access from Employees. Customers have no login.
2. For the owner, React signs in with the Supabase URL and publishable key. Send the access token as a bearer token on every business request. Let the SDK refresh the session. Clear cached business data on sign-out.
3. For owners the API verifies the token with [Supabase Auth getUser(token)](https://supabase.com/docs/reference/javascript/auth-getuser) and loads the active profile by verified user ID. Reject invalid or expired credentials with `401`. Deny inactive, missing or unauthorized profiles with `403`. Ignore roles and operator IDs supplied by the browser.
4. Check permissions on each route and check the record's current state before writing. Filter owner-only fields out of employee responses even when both roles share a screen.

| Action | Employee | Owner |
| --- | :---: | :---: |
| View operations, customers, individual bills and debt history | Yes | Yes |
| Open or cancel an empty session, add games, check out and see today’s collections | Yes | Yes |
| Register customers, record payments and collect existing debt | Yes | Yes |
| Remove matches, reopen closed sessions and correct posted finances | No | Yes |
| Manage prices, discounts, center details, stations, tables, employee access and Cups | No | Yes |
| Manage expenses, view reports, expense and debt totals and audit history | No | Yes |

Keep application tables in a private `app` schema outside the [Supabase Data API](https://supabase.com/docs/guides/api/securing-your-api). Grant no access to browser roles. Give the API a dedicated database login with only the required permissions, including read-only access to staff roles and insert/read access to audit history. Use separate credentials for migrations. Never expose a database password or service key in React.

## Backend architecture

Hosted dashboard reads batch the validated UUID, transaction-local role, active profile and snapshot in one database round trip. With `Prefer: return=dashboard`, writes return the value and fresh snapshot. Only the write result is stored for retries. Add game returns the updated session instead.

Keep routes short. Each route authenticates the request, checks permissions, validates inputs and calls a service. Services implement pricing and business rules. Use parameterized SQL for all user input. Return the saved record and fresh totals so both devices use the same calculations.

### API contracts

All paths below start with `/api`. Send JSON with `Authorization: Bearer <token>`. Send a fresh UUID in `Idempotency-Key` on every business write and reuse it only for an identical retry. `version` is the latest integer on the affected object. For match edits, send the session version. IDs are UUIDs and amounts are whole positive SLSH. Unexpected fields are rejected. The usual success response is HTTP 200 with the affected object. Errors have the form `{"error":"message"}` with 400 for invalid requests, 401 for missing credentials, 403 for access denials, 404 for missing records, 409 for conflicts or 500 for unexpected errors. The local login endpoint can return 429.

| Method and path | Request and result |
| --- | --- |
| GET `/health`, GET `/config` | Database reachability and public Auth configuration with the center name. A transaction-local branding flag lets the server read the name before login. |
| POST `/login`, POST `/logout` | Email and password sign-in. Hosted owners receive a Supabase session and sign out through Supabase Auth. Employees get a revocable application session. |
| POST `/forgot-password` | Generic acknowledgement. Only an active owner email triggers Supabase recovery to the fixed HTTPS reset path. |
| POST `/employees`, PATCH or DELETE `/employees/:id` | Owner only. Create with name, email and password, reset with email and password, remove with an empty object. Passwords and hashes never appear in responses. |
| POST `/waiting`, DELETE `/waiting/:id` | Add name and kind (Pool or PS5) or remove a queue entry. Optional waitingId on session creation must match the station kind. Both changes commit together. |
| POST `/settle` | Send method and 1–200 unique items with id, version and balance. Lock sessions then bills by ID. Require positive unchanged balances, no reopened sessions and at most one named payer. Each payment shares a payment_group UUID. Returns group, bills and amount. |
| POST `/cups/:id/round` | Owner sends version to start a full Cup. Subsequent calls include winner and loser registration IDs in the active round. Last unpaired entry advances. Final stores champion_id. |
| GET `/me`, GET `/dashboard` | Active profile or screen data containing settings, prices, stations, sessions with matches and totals, customers, bill summaries and today’s count and collections. Both roles receive queues. Owners additionally receive employee names and PIN readiness, Cups, results, entries, debt and yesterday’s total. |
| POST `/stations`, PATCH `/stations/:id` | Create with name and kind. Edit with name, active and version. Use deactivation for history. |
| PATCH `/settings` | Name, version and prices keyed by PS5, PS5 2v2, PS5 1 hour, Pool 1v1 and Pool 2v2. Older clients may omit the doubles and hourly rates. |
| POST `/sessions/:id/add-hour` | Send version. Only an open PS5 rental can be extended. Lock the session, append the next start time to extra_hours and advance the version. The generated rental_hours column counts the original hour plus all extensions. |
| POST `/customers`, PATCH or DELETE `/customers/:id` | Create with name and optional phone. Owner updates and deletes require version. DELETE returns 409 with the outstanding amount if the customer owes money. |
| POST `/sessions` | Send stationId and activity. Returns the opened session and its rate. |
| POST `/sessions/:id/matches`, PATCH or DELETE `/matches/:id` | Send version alone to add a game. The legacy API still accepts a loser for older clients. Owner removal uses version and reason. Returns recalculated session. |
| POST `/sessions/:id/cancel` | Send version to release an open station without a bill. Reject an active match, stale version or reopened session. Only owners can cancel an hourly rental. |
| POST `/sessions/:id/checkout` | Send version, optional payer UUID or null, and payments for a single bill. Older split sessions can still submit A and B objects. Each has members (customer IDs), payer (one member ID) and payments (array of amount and method objects, empty for no payment). Returns session id and an array of bill IDs. |
| POST `/sessions/:id/reopen` | Owner sends version and reason. Reopening pauses collections on existing bills. |
| GET `/bills/:id` | Bill details with paid, discount, total, balance, payments, reversals and discount history. |
| POST `/bills/:id/payments` | Version, amount and method (Cash, ZAAD or eDahab). Returns updated bill. |
| POST `/bills/:id/discounts`, POST `/payments/:id/reverse` | Owner sends bill version and reason. Discounts also require amount. Returns updated bill. |
| POST `/cups`, PATCH `/cups/:id` | Owner creates with name, format (1v1 or 2v2), fee and capacity. Before starting, send fee, capacity and version to edit. Earlier registrations keep their billed amounts. |
| POST `/cups/:id/registrations` | Cup version, members and payer. Returns the new fee bill. |
| POST `/expenses`, POST `/expenses/:id/correct` | Description and amount. Corrections require reason and return a replacement entry. |
| GET `/reports?from=YYYY-MM-DD&to=YYYY-MM-DD` | Owner totals, method and activity breakdowns, effective expenses and audit history, inclusive local dates. |

### Pricing and balances

Store whole Somaliland shillings (SLSH). Copy the rate when opening a session and the fee when registering a Cup entrant. Later price edits affect future records only.

| Activity | Default | Calculation |
| --- | ---: | --- |
| PS5 | 3,000 | Charge the session except on match 4, 8, 12 and so on. Count all valid matches in this session in order. Reset for a new session. |
| PS5 2v2 | 5,000 | Charge every match once. |
| PS5 1 hour | 18,000 | Each hour costs the original rate. Add time from the later of the previous deadline or server time. One checkout covers all hours. Rentals reject match writes. |
| Pool 1v1 | 3,000 | Charge every game. |
| Pool 2v2 | 4,000 | Charge the table once per game. |
| Pool Cup | Owner sets fee | Charge one registration fee to the entrant or designated team member. |

Four PS5 games at 3,000 SLSH each total 9,000 SLSH on a single bill. The fourth is free.

- **Bill total** = original charge minus approved discounts.
- **Effective payments** = recorded payments minus their reversals.
- **Balance** = bill total minus effective payments. Reject any payment or discount that would make the balance negative. A zero payment means no payment row.
- **Current debt** = sum of balances on valid bills. Calculate it from the records so collections immediately reduce debt.

### Safe writes from two devices

**Opening a session.** Lock the station row, check that it is active, available and compatible, then insert the session and sides A and B. A database uniqueness rule prevents two live sessions on a station. If the other device wins, return `409 Conflict` with the current availability.

**Checking out.** A transaction saves every step together or rolls them all back. Use [one database connection](https://node-postgres.com/features/transactions) for the entire transaction.

1. Check the request ID for a previous successful submission. Lock the session and verify its state and version.
2. Read the ordered, valid matches. Recalculate the session using the saved rate. Reject stale totals and return a fresh preview.
3. Validate the payer and payment amounts. Check roster membership for legacy split bills. Save the player assignments and finalize results.
4. Create a uniquely referenced session bill. Save its initial ZAAD, eDahab and cash payments. Reject overpayment even when split across methods.
5. Close the session, save the request result and commit. The station becomes available because it has no open session. On failure, roll back and keep the session available for another checkout attempt.

**Retries and edits.** Generate one request ID per intended write and reuse it after a timeout. Reserve it with a unique database key inside the transaction. For a repeat by the same operator with identical input, return the original result before checking the old version. Reject different input under the same key. Increment the session version on every match or roster change. Check versions for other editable records too. For payments, discounts and reversals, lock the bill and recalculate its balance before posting. Return readable validation errors and ask staff to review stale data before resubmitting.

## Database schema and relationships

The [initial schema](supabase/migrations/20261221223432_game_center.sql) and [additional RLS policies and indexes](supabase/migrations/20261221224414_staging_access_checks.sql) are followed by [simple sessions](supabase/migrations/20261222134954_simple_sessions.sql) and [walk-ins and archiving](supabase/migrations/20261222143552_walk_in_and_archive.sql). Cancelled rows carry `cancelled_at` and cannot reopen. The `single_bill` flag preserves one payer on reclose. Internal side identifiers remain for compatibility. IDs default to UUIDs. Monetary values use integer SLSH and timestamps use `timestamptz`.

| Tables | Keys, relationships and constraints |
| --- | --- |
| `staff`, `employee_logins` | The active admin maps to Supabase Auth. Employee email credentials link to stable staff IDs. A private trigger maintains employee roles and retires access without deleting financial history. |
| `waiting` | Kind, name, creating staff and creation time. Ordered by creation time then ID. |
| `cup_results` | Records the winner, optional loser, round and owner. Composite foreign keys enforce membership in the Cup. |
| `settings`, `prices` | Single settings row with name and version. Activity is the price key. All prices change under the settings version. |
| `stations`, `sessions` | Unique station name, kind, active and version. Multiple sessions per station with an activity, saved rate, actor, version and timestamps. A partial unique index prevents two open or reopened sessions. |
| `session_sides`, `side_members` | Session and label identify each side. A customer can appear only once per session. Checkout enforces team size and payer membership. |
| `matches` | Unique sequence per session. Session and loser reference one side. Removed rows keep their original play time and removal timestamp. |
| `customers` | Name, optional phone and version. The delete trigger locks bills, deducts discounts and unreversed payments and rejects unpaid balances. Settled bills retain a `payer_deleted` marker, session membership links are removed and Cup player slots become anonymous. The legacy `archived_at` column is ignored. |
| `cups`, `cup_registrations`, `cup_members` | A Cup has format, fee, version, capacity (2–256 players or teams), round number and optional champion. Older events must set capacity before starting. Many registrations each save a fee snapshot. A customer may appear only once per Cup. |
| `bills` | Unique generated reference, gross charge, payer, version, timestamps and actor. Exactly one source, either a session side or a Cup entry. One valid bill per side or entry. The bill identifies the entry payer. |
| `payments`, `payment_reversals`, `discounts` | Many positive amounts per bill. Each payment has a method and at most one full reversal. Corrections record reason, actor and time. |
| `expenses` | Append-only replacements with a unique replaces_id pointing at the prior record. |
| `audit_log`, `write_requests` | Append-only correction snapshots with actor, record, reason and time. Actor and request UUID identify a saved result and request fingerprint for safe replay. |

### Implemented defaults for owner review

The PRD leaves these cases open. Validate the defaults before live use.

- **Removing a match.** Keep the original row and reason. Recount remaining matches in their original order so the fourth valid PS5 match stays free. Changing only the loser never changes the order.
- **Reopening.** Require an available, active station and an owner reason. Reserve it for owner-only edits. Keep existing bills valid but pause collections on them during correction. On reclose, update the same bills with an audit snapshot, preserve payments and original dates, and void an unneeded unpaid bill. Block changes that would move a payment to another payer or leave a negative balance. Resolve actual money discrepancies before proceeding. Never silently erase or reverse money received.
- **Cup duplicates.** Allow a customer to enter each Cup once, including as a team member. This prevents the same pair entering again in reverse order.

## Reporting rules

Use `Africa/Mogadishu` for today and all selected dates. Convert local midnight on the first day and local midnight after the last day into timestamp bounds. Include the start and exclude the end.

| Metric | Which records count |
| --- | --- |
| Billed | Valid bill totals after discounts, grouped by original creation date. A later discount changes that bill's original period. |
| Net collections | Add payments on posting date. Subtract reversals on reversal date using the original method and activity. Include later debt payments and Cup fees. |
| Matches | Count valid matches by play time, including free games and active sessions. |
| Play history | Group valid matches, booked hours, Cup entries and played Cup rounds by local date and activity. Show gross prices and current bill status. Omit cancellations and byes. Rental hours are separate from match counts. |
| Expenses and collections after expenses | Sum effective expenses by incurred date. Subtract that amount from net collections. |
| Current outstanding debt | Show all valid unpaid balances separately, regardless of the selected dates. |

Aggregate payments and discounts per bill before joining them to bills. Otherwise a split payment could cause the same charge to appear twice.

## Project layout

```text
app/           Root layout, screen routes, recovery and api/[...path]/route.js
client/src/    main.jsx, api.js, ui.jsx, pages.jsx, dialogs.jsx and responsive CSS
public/        Dashboard illustration and brand mark
server/        runtime.js, app.js, db.js, auth.js, queries.js, writes.js, pricing.js
supabase/
  migrations/  Timestamped schema and policy SQL files
tests/         api.test.js, checkout.js, browser.js, preview.js
test-results/  Desktop and mobile screenshots from isolated browser checks
.env.example   Placeholder settings only
```

## Development, testing and deployment

The implemented flows cover staff access, stations, PS5, pool, checkout, debt collection, corrections, Cups, expenses and reports. Each phase in [TASKS.md](TASKS.md) ends with a result staff can verify.

**Testing.** Run pricing and balance tests on every change. Run API tests against a separate Supabase test project with real constraints and both staff roles. Exercise simultaneous requests and forced failures. Use Playwright for complete phone and laptop workflows. Reconcile a day of real transactions before routine use.

**Deployment.** Use separate test and production Supabase projects. Apply reviewed migrations to test first, then production. Connect the API using a small `pg` pool over TLS with a [direct connection or the session pooler for IPv4](https://supabase.com/docs/guides/database/connecting-to-postgres). Keep `DATABASE_URL` server-only. The public center name, Supabase URL and publishable key are returned to React at runtime by /api/config.

Use the [Vercel steps](README.md#deploy-to-vercel) to publish Next.js pages and Route Handlers together. Keep the framework defaults for routing and output. Verify HTTPS, a minimal health check, backups and a test restore. Keep the previous release available and make schema changes compatible with it. See the release checklist in [TASKS.md](TASKS.md) for the pilot and rollback procedure.
