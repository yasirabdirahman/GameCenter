# Game Center

[Hagaha Soomaaliga • Ku rakib xarun cusub oo samee admin](HAGAHA_MACAAMIISHA.md)

A Next.js App Router dashboard for one PS5 and pool center. Supabase PostgreSQL stores records and enforces row-level access. Supabase Auth manages the owner. Next.js Route Handlers check requests, validate employee sessions and run transactions against Supabase. See [the architecture and API contracts](ARCHITECTURE.md) and [release checklist](TASKS.md).

## Daily operations

- **PS5** supports 1v1, 2v2 (5,000 SLSH each game) and hourly rentals (18,000 SLSH per hour). The owner can edit rates in Settings. **Add hour** extends the countdown at the original rate. Checkout creates one combined bill. Only an owner can cancel a rental without a bill.
- Leave the app open with sound enabled and interact with the page to allow the expiry alert. Browser suspension or a muted device can prevent audio. **Reports → Play history** shows rental hours separately from individual matches.

- Admins and employees sign in with email and password. Both roles share the dashboard. The API limits management and financial reports to the owner.
- **Employees** is admin-only. Choose **Add employee**, enter the name, unique email and a password of at least 12 characters. Share credentials privately. Use **Set login** once for any existing employee who previously used a PIN. **Reset password** changes credentials and revokes the previous session. Removing access preserves transaction history.
- **Forgot password?** sends the admin a recovery link through Supabase. Employees ask their admin to reset their password. Offline PGlite mode cannot send mail.
- **Waiting List** has separate Pool and PS5 queues. Add a name. Choose **Start** and confirm an available station to remove that entry automatically, or use the bin to remove it without starting a session.
- **Cups** lets the owner set a fee in SLSH and 2–256 players or teams. Register each entry with a customer, start the full Cup, choose the two competitors and select **Winner** or **Eliminate**. Review both names before confirming. Results are final. The last unpaired competitor automatically advances. Existing Cups without a size have a **Set size** button.
- For a single customer with several sessions, select the same payer on each checkout and leave the unpaid amount outstanding. Use **Customers → customer → Pay all outstanding bills**, review the games and amounts, select a method and confirm. The total includes any outstanding Cup entries. Uncheck any bill to exclude it. For walk-ins use **Bills → Pay multiple bills** and select the correct bill numbers manually. Reopened bills must be closed first. A payment can cover up to 200 bills.

## Deploy to Vercel

Deploy the repository root with `app/`, `client/`, `server/`, `shared/`, `public/`, `next.config.mjs`, `package.json`, `package-lock.json` and `vercel.json`. Use the same Supabase project and credentials to retain business records, staff and prices. Apply any pending schema migrations before deploying the corresponding code. Never reset a live site to provision another center.

1. Use a Vercel plan that permits commercial hosting for the business. In PowerShell at the repository root, sign in with `npx.cmd vercel@latest login`. Run [`npx.cmd vercel@latest link`](https://vercel.com/docs/cli/link), select the intended team, and create or select the Game Center project. Use `./` as the root. Keep Git integration disconnected for manual-only releases. Never overwrite a private local environment file if asked to pull settings.
2. Select **Next.js** with Node.js 24.x. Clear old output directory and routing overrides. Use `npm run build` and the framework output default. London is configured in [vercel.json](vercel.json). Next.js serves both pages and `/api/*`.
3. In the Vercel dashboard, open the project, then **Settings → Environment Variables**. Add only these five names for **Production**. Copy the values from the private desktop runtime file below. Use the sensitive option for the database login and PIN secret. Never put secrets in the repository, browser variables, shell arguments or preview deployments.

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | Existing project origin without `/rest/v1/` |
| `SUPABASE_PUBLISHABLE_KEY` | Same project's publishable key |
| `DATABASE_URL` | Existing restricted pooler connection |
| `DATABASE_CA` | Certificate with actual newlines or literal `\n` separators |
| `PIN_SECRET` | Existing server-only key for employee credential request fingerprints |

4. Save settings, run `npm.cmd run build` and `npx.cmd vercel@latest --prod`. Repeat the deploy command after changing environment variables. The CLI returns your actual HTTPS URL. See [Vercel CLI deployment](https://vercel.com/docs/cli/deploy).
5. Verify `/api/health` returns JSON with `ok` true. An anonymous visit to `/api/dashboard` should return JSON 401. Test owner login, refresh `/sessions`, sign out, and check employee email access. Confirm the intended center and balances before accepting payments. Review the Supabase Auth Site URL and allowed redirect URLs when switching domains. Keep the previous site available until verification is complete, then restrict the old endpoint to avoid two public entry points.

**Live database.** Keep the existing Supabase project. No schema reset, new project, test import or admin key is needed. Historical QA data remains. Review it before relying on reports. Rotate previously disclosed credentials, verify backups and add shared login rate limiting across function instances.

### Admin recovery setup

1. In Supabase **Authentication → URL Configuration**, set Site URL to the final HTTPS origin. Add the exact callback to Redirect URLs, for example `https://your-site.vercel.app/reset-password`. Remove unused origins. Keep the Supabase recovery email template link using `{{ .ConfirmationURL }}`.
2. The function uses `VERCEL_PROJECT_PRODUCTION_URL` automatically. For a different production address, set `APP_URL` in Vercel Production to your canonical HTTPS origin and redeploy.
3. Check [Supabase Auth SMTP settings](https://supabase.com/docs/guides/auth/auth-smtp). The built-in mail service is restricted to project team addresses. For other recipients configure a verified SMTP sender. Never add a Gmail password to this app.
4. After deployment use the admin email to test delivery. The generic response protects account privacy. Check spam, Auth logs, sender settings and email limits if the message does not arrive.

## Open the live Supabase app on this PC

**Windows.** Use the verified Vercel URL after deployment. For a local frontend, double-click [Start Game Center.cmd](Start%20Game%20Center.cmd) or run `npm.cmd run desktop` after a build. After updating the source, rebuild with `npm.cmd run build`. Use `npm.cmd run dev` for hot reload against live Supabase. Open [port 5173](http://127.0.0.1:5173) and leave the terminal open. The same Next.js process serves the screens and API.

**Built site only.** With Node.js 24.14 or newer, run `npm.cmd run build` then `npm.cmd run production`. Open [port 3000](http://127.0.0.1:3000). This launcher uses live Supabase. Any saved change affects the online app.

The production launcher reads `%LOCALAPPDATA%\GameCenter\production\.env` on Windows or `~/.config/GameCenter/production/.env` elsewhere. Keep the five runtime values, `PRODUCTION_PROJECT_REF` and `PRODUCTION_POOLER_HOST` outside Git and synced folders. The launcher checks the project fingerprint in `server/hosted.js` and the restricted database login. Only the public project URL and publishable key go to the browser. Do not copy the old setup credentials to production.

For a connection error, open [development health](http://127.0.0.1:5173/api/health) or [production health](http://127.0.0.1:3000/api/health) for the server you started. Check the private runtime settings and network connection if you receive 503. The next request retries startup.

Run `npm test` for isolated local checks. Legacy hosted QA scripts are disabled for this project, including when `ALLOW_ISOLATED_QA=yes` is set. Never run old versions of hosted test scripts against the live database. See the [QA report](TEST_REPORT.md) for the history.

## Review the application locally

Use Node.js 24 and npm. In Windows PowerShell, use `npm.cmd` if your execution policy blocks `npm.ps1`. Run commands from this folder.

```sh
npm ci
npm run build
npm run preview
```

Open [the local preview](http://127.0.0.1:4173). The private local fixture file `.local/preview-accounts.json` contains demo credentials. Never reuse them in production.

1. In Settings, update Center name and save. This changes the sign-in page, sidebar, mobile header and browser tab. Add or enable stations as needed.
2. Pick New session, PS5 or Pool, a format for Pool and a free station. You can cancel the session before the first game. At the end of each game tap Add game once. Four PS5 games at the default rate total 9,000 SLSH because the fourth is free.
3. Leave Walk-in selected or choose a customer. Add payments as received. For an unpaid walk-in keep the receipt number and find it in Bills to collect the remainder.
4. Compare Reports with the dashboard. Open the account menu at the bottom of the sidebar and sign out. Sign in as the employee to check the smaller set of permissions.
5. For a phone layout, use your browser's responsive device mode. The loopback preview is only accessible on this computer.

This command uses an isolated, disk-backed test database at `.local/preview` and inserts fictional records only on first initialization. Changes persist between runs. Never enter real customer data here. The regular local and hosted environments contain no preview users or transactions. Never commit, share or back up the preview credentials as production data.

## Customers with activity

Owners can permanently delete customer profiles with zero outstanding balance. The database rejects deletion with the exact amount due if any non-void bill remains unpaid. Paid receipts and tournament results remain available under Deleted customer or Deleted player.

## Start with an empty local database

1. Copy `.env.example` to `.env` or supply equivalent environment variables. For local setup set only `STAFF_NAME`, `STAFF_EMAIL`, `STAFF_PASSWORD` (at least 12 characters) and `STAFF_ROLE` (`owner`).
2. Run `npm run staff:local` once. Remove the temporary values. The owner adds employees in the application. Customers register from Customers or Checkout.
3. Run `npm run build`, then `npm run local`. Open [the local application](http://127.0.0.1:3000). Add stations and review prices in Settings. No external services are needed.
4. For offline hot reload, stop the local server and run `npm run local:dev`. The `npm run dev` launcher uses the live database.

PGlite runs the PostgreSQL migration at first startup and saves the local database in `.local/postgres`. Only one process should use a local data directory at a time. Stop it before provisioning another local account. Local identities, sessions and databases are separate from Supabase. Use local mode for development only. This workspace is inside OneDrive. Keep live secrets in a secret manager or environment variables outside synced folders.

## Reference for a fresh Supabase installation

The live project already has its migrations and restricted login. Skip these provisioning steps for the current site. For a new installation, update the desktop production fingerprint in `server/hosted.js` to the SHA-256 of the new project reference after verifying the destination.

1. Create an empty Supabase project. Disable [Allow new users to sign up](https://supabase.com/docs/guides/auth/general-configuration) and leave email/password sign-in enabled. Set the authorized site URL to the deployed origin. Leave the `app` schema outside the [Data API](https://supabase.com/docs/guides/api/securing-your-api).
2. For a fresh project, run [the initial schema](supabase/migrations/20261221223432_game_center.sql) followed by [the access policy and index migration](supabase/migrations/20261221224414_staging_access_checks.sql) and then [simple sessions](supabase/migrations/20261222134954_simple_sessions.sql) followed by [walk-ins and archiving](supabase/migrations/20261222143552_walk_in_and_archive.sql) and [center operations](supabase/migrations/20261223085239_center_operations.sql) and [employee email access](supabase/migrations/20261224121915_employee_email_access.sql) and [customer balance protection](supabase/migrations/20261228125312_debt_guarded_customer_delete.sql) and [PS5 hourly rentals](supabase/migrations/20270102093850_ps5_hourly_rental.sql) followed by [extensions and doubles](supabase/migrations/20270102113435_ps5_extensions_and_doubles.sql) once as the database administrator. The first file depends on Supabase's existing `auth.users`, `anon` and `authenticated`. It creates the non-login role `game_api` and the private business tables. Skip migrations already recorded for the target project.
3. Create a separate PostgreSQL login with a unique generated password. In a trusted psql session as the administrator, use the following commands. The password prompt avoids putting a literal password in SQL history.

```sql
CREATE ROLE game_web LOGIN NOINHERIT;
GRANT game_api TO game_web;
\password game_web
```

4. Set `DATABASE_URL` to the project's [direct or session pooler connection](https://supabase.com/docs/guides/database/connecting-to-postgres) using `game_web` (or `game_web.PROJECT_REF` for the session pooler) and the URL-encoded password. Use the exact host from Supabase. TLS certificate verification is mandatory. If necessary set `DATABASE_CA` to the project's trusted PEM CA, with literal `\n` for line breaks. Never use the administrator connection as the web login.
5. Set `SUPABASE_URL` and the project's `SUPABASE_PUBLISHABLE_KEY` beginning with `sb_publishable_`. These are the only hosted settings exposed through `GET /api/config`. Database credentials and administrative keys stay on the server.
6. In a separate trusted setup environment, supply `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ADMIN_DATABASE_URL` and the four staff values. Use the administrator connection only here. Run `npm run staff` once for the owner, then remove setup secrets and passwords from that environment. The command uses [Supabase admin user creation](https://supabase.com/docs/reference/javascript/auth-admin-createuser) and links the resulting UUID to the staff profile. If provisioning is interrupted, check Auth and the staff table for an incomplete account before retrying.
7. Set a server-only `PIN_SECRET` generated from 32 random bytes, encoded as 64 hex characters. Keep it stable in secure storage outside the synced workspace. This legacy variable name is retained for deployment compatibility. Use the Supabase project origin without `/rest/v1/`. Keep `.env.example` free of credentials.
8. Run `npm run build` and `npm start`. Verify both sign-ins, settings, permissions and checkout against this test project. Confirm billing and reversal totals across local midnight. Test concurrency with two separate browser sessions and independent PostgreSQL connections.

### Hosted startup checks

On the first API request, the Next.js handler rejects an administrator login, verifies that it can switch to `game_api`, and checks that row-level security applies to the private tables. It also rejects browser access to the `app` schema and unintended write access to staff or audit history. If startup fails, verify the migration, login membership, grants, and TLS settings. Keep the checks enabled.

## Checks

| Command | Coverage |
| --- | --- |
| `npm test` | Unit and HTTP integration tests with a fresh temporary PostgreSQL directory, restricted database role, rollback, retries, reports, authentication, permissions and restart persistence. |
| `npm run build` | Next.js production build in `.next`. |
| `npm run test:checkout` | Headless Google Chrome with a temporary in-memory database and newly provisioned test user. Exercises real forms and payments. Run after the build. |
| `npm run test:browser` | Starts an isolated test server, checks owner and employee screens, mobile layout, empty search and logout, then writes screenshots under `test-results/`. |
| `npm run test:qa` | Exercises keyboard navigation, simulated service failure and recovery, redirects from owner-only pages, links, page titles, two browser contexts and automated axe accessibility checks. |
| `npm run test:recovery` | Simulated owner recovery and invalid links. No mail is sent. |
| `npm run typecheck` | TypeScript checks the JavaScript and JSX application code without emitting files. |
| `npm run lint` | ESLint checks the client, server, tests and Next.js configuration. Warnings fail the check. |

Run `npm run build` before the Chrome suites. Each starts a temporary server with its own PGlite database and test accounts. No preview server, production settings or Supabase credentials are needed. The browser checks expect Google Chrome installed and use Playwright. Local tests use PGlite's serialized connection. They cannot certify hosted Supabase Auth, production TLS, connection pooling or multi-connection locking. See [TEST_REPORT.md](TEST_REPORT.md) for the last QA run and release gates.

## Before accepting real payments

The health endpoint verifies database reachability, role switching and table access. Review backups, restore in isolation and follow the one-day trial in [TASKS.md](TASKS.md) before regular use.
