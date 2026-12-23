# Game Center

A React dashboard for a single PS5 and pool center. Express handles the business rules and all database operations. The production target is Supabase PostgreSQL with Supabase Auth. See [the architecture and API contracts](ARCHITECTURE.md) and [release checklist](TASKS.md).

## Daily operations

- **Employees** is owner-only. Choose **Add employee**, enter the name and a unique six-digit PIN, and share it privately. For a migrated employee choose **Set PIN**. Employees choose **Employee PIN** on the sign-in page. A new sign-in replaces the previous session. A PIN reset or account deletion ends access. The inactive staff identity stays with past payments. Old employee email credentials cannot access the application.
- **Waiting List** has separate Pool and PS5 queues. Add a name. Choose **Start** and confirm an available station to remove that entry automatically, or use the bin to remove it without starting a session.
- **Cups** lets the owner set a fee in SLSH and 2–256 players or teams. Register each entry with a customer, start the full Cup, choose the two competitors and select **Winner** or **Eliminate**. Review both names before confirming. Results are final. The last unpaired competitor automatically advances. Existing Cups without a size have a **Set size** button.
- For a single customer with several sessions, select the same payer on each checkout and leave the unpaid amount outstanding. Use **Customers → customer → Pay all outstanding bills**, review the games and amounts, select a method and confirm. The total includes any outstanding Cup entries. Uncheck any bill to exclude it. For walk-ins use **Bills → Pay multiple bills** and select the correct bill numbers manually. Reopened bills must be closed first. A payment can cover up to 200 bills.

## Deploy to Netlify

1. [Game Center](https://game-center-sl.netlify.app) uses a manual Netlify deployment. From the repository root, run `netlify status` to confirm the linked project is `game-center-sl`. On a new machine, sign in and run `netlify link --name game-center-sl`. The local `.netlify/` directory is ignored by Git. [netlify.toml](netlify.toml) configures the Vite build, the `dist` directory and the [Express API](netlify/functions/api.js).
2. Open Project configuration → Environment variables. Set `SUPABASE_URL` (project origin), `SUPABASE_PUBLISHABLE_KEY`, `DATABASE_URL` (restricted pooler login), `DATABASE_CA` (PEM with literal `\n` line breaks) and `PIN_SECRET` (stable for this database). Use the Production context and include Functions. Mark `DATABASE_URL` and `PIN_SECRET` as secrets. On this site the secrets are also available to Builds and Runtime, so review any build script before running it on Netlify. Keep post-processing excluded from both secrets. Keep production secrets out of pull request previews. A private `netlify.env` containing only these five values can be imported here. Never upload the full setup file or use a `VITE_` prefix for private values.
3. After saving settings, run `npm ci --include=dev`, `npm run build` and `netlify deploy --prod --no-build`. GitHub pushes alone do not publish this site. Check `/api/health` for JSON, verify sign-in, then reload `/sessions`. Requests under `/api/` go to Express before the React fallback. A 503 at startup means the function could not verify configuration or database access.

Use a dedicated production database for live payments. Before handling real data, rotate disclosed credentials, restrict public signup and configure shared PIN rate limiting across function instances. The built-in limit is per instance. The staging runtime file connects to the existing test database.

## Open the configured Supabase staging site on this PC

**Start both services on Windows.** Double-click [Start Game Center.cmd](Start%20Game%20Center.cmd) or run `npm.cmd run dev` in this folder. Leave the window open. Once the API is running, open [the dashboard](http://127.0.0.1:5173). This reuses a running port 3000 server. Otherwise it starts staging using the private configuration on this PC. An internet connection is required. If the browser was already showing an error, refresh it.

**Built site only.** Use Node.js 24.14 or newer. From this project folder in PowerShell, run `npm.cmd run staging` and leave the terminal open. Visit [Game Center on port 3000](http://127.0.0.1:3000). Run `npm.cmd run build` first if you changed the frontend or have no `dist` folder. The local Express process uses the separate hosted test project. Keep real customer data and payments out of it.

The launcher reads `%LOCALAPPDATA%\GameCenter\staging\.env` on Windows or `~/.config/GameCenter/staging/.env` on other systems. Keep this file outside the repository and synced directories. Use [.env.example](.env.example) as the blank template. Set the runtime values, the expected `STAGING_PROJECT_REF` and exact `STAGING_POOLER_HOST` to match the staging project and its session pooler. The launcher forwards only runtime fields. Administrator credentials are excluded. The browser receives the public project origin and publishable key for Supabase Auth. Never put a secret key or database URL in a Vite setting.

[Vite on port 5173](http://127.0.0.1:5173) forwards `/api` to port 3000. If it says “Server unavailable”, check [API health](http://127.0.0.1:3000/api/health) and run the launcher again if necessary. Refresh the page. Only one Express environment can listen on port 3000 at a time.

Use `npm.cmd run test:staging` only to write a new QA run against this hosted test project. It starts a temporary API on a random port and leaves labeled test transactions in staging. With both ports running, `npm.cmd run test:staging:browser` checks real login and logout in Chrome. Use these commands only in a dedicated QA environment with an active test owner in a private sibling `accounts.json` file and a disposable PIN login. These tests are unavailable once the QA owner is retired. Never substitute real owner credentials or live customer data. The browser run removes that login and keeps its inactive audit identity. For checks without saved game or payment fixtures, run `node tests/staging-operations.js`. It verifies the queues, Cup final, role isolation and combined payment inside a rolled-back transaction. The [QA report](TEST_REPORT.md) lists the results and remaining Auth settings.

## Review the application locally

Use Node.js 24 and npm. In Windows PowerShell, use `npm.cmd` if your execution policy blocks `npm.ps1`. Run commands from this folder.

```sh
npm ci
npm run build
npm run preview
```

Open [the local preview](http://127.0.0.1:4173). If it is already running, go directly to the link. Find the generated preview-only owner login and employee PIN in `.local/preview-accounts.json`. Older previews need an owner to assign a PIN in Employees. Never reuse these credentials elsewhere.

1. In Settings, update Center name and save. This changes the sign-in page, sidebar, mobile header and browser tab. Add or enable stations as needed.
2. Pick New session, PS5 or Pool, a format for Pool and a free station. You can cancel the session before the first game. At the end of each game tap Add game once. Four PS5 games at the default rate total 9,000 SLSH because the fourth is free.
3. Leave Walk-in selected or choose a customer. Add payments as received. For an unpaid walk-in keep the receipt number and find it in Bills to collect the remainder.
4. Compare Reports with the dashboard. Open the account menu at the bottom of the sidebar and sign out. Sign in as the employee to check the smaller set of permissions.
5. For a phone layout, use your browser's responsive device mode. The loopback preview is only accessible on this computer.

This command uses an isolated, disk-backed test database at `.local/preview` and inserts fictional records only on first initialization. Changes persist between runs. Never enter real customer data here. The regular local and hosted environments contain no preview users or transactions. Never commit, share or back up the preview credentials as production data.

## Customers with activity

Owners can archive customers who have bills, sessions or Cup entries. This hides them from active lists and new selections while keeping balances and history. Use Customers → Archived → Restore customer to bring them back. Only unused customers can be permanently deleted.

## Start with an empty local database

1. Copy `.env.example` to `.env` or supply equivalent environment variables. For local setup set only `STAFF_NAME`, `STAFF_EMAIL`, `STAFF_PASSWORD` (at least 12 characters) and `STAFF_ROLE` (`owner`).
2. Run `npm run staff:local` once. Remove the temporary values. The owner adds employees in the application. Customers register from Customers or Checkout.
3. Run `npm run build`, then `npm run local`. Open [the local application](http://127.0.0.1:3000). Add stations and review prices in Settings. No external services are needed.
4. For hot reload, keep that server running on port 3000, open another terminal and run `npm run dev`. Open the Vite URL shown in the terminal. It proxies API requests to Express.

PGlite runs the PostgreSQL migration at first startup and saves the local database in `.local/postgres`. Only one process should use a local data directory at a time. Stop it before provisioning another local account. Local identities, sessions and databases are separate from Supabase. Use local mode for development only. This workspace is inside OneDrive. Keep live secrets in a secret manager or environment variables outside synced folders.

## Connect a dedicated Supabase project

The server intentionally fails if hosted settings are missing. It never switches to a test database on its own. Use a separate test project before touching production.

1. Create an empty Supabase project. Disable [Allow new users to sign up](https://supabase.com/docs/guides/auth/general-configuration) and leave email/password sign-in enabled. Set the authorized site URL to the deployed origin. Leave the `app` schema outside the [Data API](https://supabase.com/docs/guides/api/securing-your-api).
2. For a fresh project, run [the initial schema](supabase/migrations/20261221223432_game_center.sql) followed by [the access policy and index migration](supabase/migrations/20261221224414_staging_access_checks.sql) and then [simple sessions](supabase/migrations/20261222134954_simple_sessions.sql) followed by [walk-ins and archiving](supabase/migrations/20261222143552_walk_in_and_archive.sql) and [center operations](supabase/migrations/20261223085239_center_operations.sql) once as the database administrator. The first file depends on Supabase's existing `auth.users`, `anon` and `authenticated`. It creates the non-login role `game_api` and the private business tables. Skip migrations already recorded for the target project.
3. Create a separate PostgreSQL login with a unique generated password. In a trusted psql session as the administrator, use the following commands. The password prompt avoids putting a literal password in SQL history.

```sql
CREATE ROLE game_web LOGIN NOINHERIT;
GRANT game_api TO game_web;
\password game_web
```

4. Set `DATABASE_URL` to the project's [direct or session pooler connection](https://supabase.com/docs/guides/database/connecting-to-postgres) using `game_web` (or `game_web.PROJECT_REF` for the session pooler) and the URL-encoded password. Use the exact host from Supabase. TLS certificate verification is mandatory. If necessary set `DATABASE_CA` to the project's trusted PEM CA, with literal `\n` for line breaks. Never use the administrator connection as the web login.
5. Set `SUPABASE_URL` and the project's `SUPABASE_PUBLISHABLE_KEY` beginning with `sb_publishable_`. These are the only hosted settings exposed through `GET /api/config`. Database credentials and administrative keys stay on the server.
6. In a separate trusted setup environment, supply `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ADMIN_DATABASE_URL` and the four staff values. Use the administrator connection only here. Run `npm run staff` once for the owner, then remove setup secrets and passwords from that environment. The command uses [Supabase admin user creation](https://supabase.com/docs/reference/javascript/auth-admin-createuser) and links the resulting UUID to the staff profile. If provisioning is interrupted, check Auth and the staff table for an incomplete account before retrying.
7. Set a server-only `PIN_SECRET` generated from 32 random bytes, encoded as 64 hex characters. Keep it stable in secure storage outside the synced workspace. A change requires resetting every PIN. Use the Supabase project origin without `/rest/v1/`. Keep `.env.example` free of credentials.
8. Run `npm run build` and `npm start`. Verify both sign-ins, settings, permissions and checkout against this test project. Confirm billing and reversal totals across local midnight. Test concurrency with two separate browser sessions and independent PostgreSQL connections.

### Hosted startup checks

Before accepting traffic, Express rejects an administrator login, verifies that it can switch to `game_api`, and checks that row-level security applies to the private tables. It also rejects browser access to the `app` schema and unintended write access to staff or audit history. If startup fails, verify the migration, login membership, grants, and TLS settings. Keep the checks enabled.

## Checks

| Command | Coverage |
| --- | --- |
| `npm test` | Unit and HTTP integration tests with a fresh temporary PostgreSQL directory, restricted database role, rollback, retries, reports, authentication, permissions and restart persistence. |
| `npm run build` | Production React build in `dist`. |
| `npm run test:checkout` | Headless Google Chrome with a temporary in-memory database and newly provisioned test user. Exercises real forms and payments. Run after the build. |
| `npm run test:browser` | Starts an isolated test server, checks owner and employee screens, mobile layout, empty search and logout, then writes screenshots under `test-results/`. |
| `npm run test:qa` | Exercises keyboard navigation, simulated service failure and recovery, redirects from owner-only pages, links, page titles, two browser contexts and automated axe accessibility checks. |
| `npm run typecheck` | TypeScript checks the JavaScript and JSX application code without emitting files. |
| `npm run lint` | ESLint checks the client, server, tests and Vite configuration. Warnings fail the check. |

Run `npm run build` before the Chrome suites. Each starts a temporary server with its own PGlite database and test accounts. No preview server, production settings or Supabase credentials are needed. The browser checks expect Google Chrome installed and use Playwright. Local tests use PGlite's serialized connection. They cannot certify hosted Supabase Auth, production TLS, connection pooling or multi-connection locking. See [TEST_REPORT.md](TEST_REPORT.md) for the last QA run and release gates.

## Before accepting real payments

The health endpoint verifies database reachability, role switching and table access. Review backups, restore in isolation and follow the one-day trial in [TASKS.md](TASKS.md) before regular use.
