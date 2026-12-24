import { mkdir, readdir, readFile } from 'node:fs/promises'
import pg from 'pg'
import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

// Simple-query batches accept only internal SQL and the verified, validated staff UUID.
// SET LOCAL and the read share a transaction. No identity survives pool reuse.
function staffSetup(id) {
  const actor = pg.escapeLiteral(z.uuid().parse(id))
  return (
    'set local role game_api; set local search_path=app,pg_catalog; set local app.actor=' +
    actor +
    '; select * from staff where active and id=' +
    actor +
    ';'
  )
}

/** @param {{local?: boolean, path?: string, url?: string, ca?: string, serverless?: boolean}} [options] */
export async function database({ local = false, path, url, ca, serverless = false } = {}) {
  if (local) {
    if (path) await mkdir(path, { recursive: true })
    const { PGlite } = await import('@electric-sql/pglite')
    const db = await PGlite.create(path)
    if (!(await db.query("select to_regclass('app.staff') as staff")).rows[0].staff) {
      const migrations = new URL('../supabase/migrations/', import.meta.url)
      const files = (await readdir(migrations)).filter((f) => /^\d+_.*\.sql$/.test(f)).sort()
      const sql = (await Promise.all(files.map((f) => readFile(new URL(f, migrations), 'utf8')))).join(
        '\n',
      )
      await db.exec(`begin;
        create role anon; create role authenticated;
        create schema auth;
        create table auth.users(id uuid primary key default gen_random_uuid(), email text unique not null, secret text not null);
        create table auth.tokens(digest text primary key,user_id uuid references auth.users,expires timestamptz not null);
        ${sql}
        commit;`)
    } else if (
      !(
        await db.query(
          "select 1 from information_schema.columns where table_schema='app' and table_name='sessions' and column_name='cancelled_at'",
        )
      ).rows.length
    ) {
      const file = new URL('../supabase/migrations/20261222134954_simple_sessions.sql', import.meta.url)
      await db.exec('begin;' + (await readFile(file, 'utf8')) + '\ncommit;')
    }
    if (
      !(
        await db.query(
          "select 1 from information_schema.columns where table_schema='app' and table_name='customers' and column_name='archived_at'",
        )
      ).rows.length
    ) {
      const file = new URL(
        '../supabase/migrations/20261222143552_walk_in_and_archive.sql',
        import.meta.url,
      )
      await db.exec('begin;' + (await readFile(file, 'utf8')) + '\ncommit;')
    }
    if (!(await db.query("select to_regclass('app.employee_logins') as accounts")).rows[0].accounts) {
      const file = new URL(
        '../supabase/migrations/20261223085239_center_operations.sql',
        import.meta.url,
      )
      await db.exec('begin;' + (await readFile(file, 'utf8')) + '\ncommit;')
    }
    if (
      !(
        await db.query(
          "select 1 from information_schema.columns where table_schema='app' and table_name='employee_logins' and column_name='email'",
        )
      ).rows.length
    ) {
      const file = new URL(
        '../supabase/migrations/20261224121915_employee_email_access.sql',
        import.meta.url,
      )
      await db.exec('begin;' + (await readFile(file, 'utf8')) + '\ncommit;')
    }
    let pinKey = randomBytes(32).toString('hex')
    if (path) {
      const keyFile = join(path, 'gc-pin.key')
      try {
        await writeFile(keyFile, pinKey, { flag: 'wx', mode: 0o600 })
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
        pinKey = await readFile(keyFile, 'utf8')
      }
    }
    return { local, pinKey, tx: (fn) => db.transaction(fn), close: () => db.close() }
  }
  if (!url) throw Error('Configure DATABASE_URL for Supabase, or use npm run local.')
  const address = new URL(url)
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl'])
    address.searchParams.delete(key)
  const pool = new pg.Pool({
    connectionString: address.href,
    max: serverless ? 2 : 5,
    idleTimeoutMillis: serverless ? 5000 : 60000,
    connectionTimeoutMillis: 10000,
    ssl: { rejectUnauthorized: true, ca: ca?.replaceAll('\\n', '\n') },
  })
  pool.on('error', (err) => console.error('Idle database connection closed', err.name))
  return {
    local,
    close: () => pool.end(),
    async employeeSession(digest) {
      // One implicit transaction avoids five network trips for every employee request.
      const token = pg.escapeLiteral(
        z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .parse(digest),
      )
      const results = await pool.query(
        'set local role game_api;set local app.employee_token=' +
          token +
          ";select id from app.employee_logins where token_hash=current_setting('app.employee_token') and expires_at>now()",
      )
      if (!Array.isArray(results)) throw Error('Expected a PostgreSQL login batch.')
      return results.at(-1).rows[0]
    },
    async readBatch(sql, actor) {
      const prefix = actor ? staffSetup(actor) : "set local role game_api; set local app.branding='on';"
      // A single simple-query message runs as one implicit transaction in PostgreSQL.
      const results = await pool.query(prefix + sql)
      if (!Array.isArray(results)) throw Error('Expected a PostgreSQL read batch.')
      const user = actor ? results.at(-2).rows[0] : undefined
      if (actor) requireThat(user, 'This account has no active staff access.', 403)
      return { user, row: results.at(-1).rows[0] }
    },
    async tx(fn, actor = undefined, readOnly = false) {
      const c = await pool.connect()
      try {
        let staff
        if (actor) {
          const result = await c.query(
            (readOnly ? 'begin isolation level repeatable read read only;' : 'begin;') +
              staffSetup(actor),
          )
          if (!Array.isArray(result)) throw Error('Expected a PostgreSQL staff transaction.')
          staff = result.at(-1).rows[0]
          requireThat(staff, 'This account has no active staff access.', 403)
        } else await c.query('begin')
        const result = await fn(c, staff)
        await c.query('commit')
        return result
      } catch (e) {
        await c.query('rollback')
        throw e
      } finally {
        c.release()
      }
    },
  }
}
export const rows = async (c, sql, ...params) => (await c.query(sql, params)).rows
export const one = async (...args) => (await rows(...args))[0]

// Check the hosted login before serving traffic. The setup command has separate credentials.
export async function verifyRuntime(c) {
  const login = await one(
    c,
    `
    select rolname, rolsuper or rolbypassrls or rolcreaterole or rolcreatedb
      or has_schema_privilege(current_user, 'app', 'CREATE') as privileged
    from pg_roles where rolname=current_user`,
  )
  if (!login || login.privileged || login.rolname === 'postgres')
    throw Error('DATABASE_URL must use a restricted runtime login, not an administrator.')

  await c.query('set local role game_api')
  const checks = await one(
    c,
    `
    select
      not has_schema_privilege('anon','app','USAGE')
      and not has_schema_privilege('authenticated','app','USAGE') as private_schema,
      not has_table_privilege('app.staff','INSERT,UPDATE,DELETE')
      and not has_table_privilege('app.audit_log','UPDATE,DELETE') as restricted_writes,
      bool_and(row_security_active(oid)) as protected
    from pg_class where relnamespace='app'::regnamespace and relkind='r'`,
  )
  if (!checks.private_schema || !checks.restricted_writes || !checks.protected)
    throw Error('Check app schema grants, game_api privileges and row-level security.')
  await c.query('select id from app.staff limit 1')
}
export function requireThat(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status, safe: true })
}
export async function asStaff(c, id) {
  await c.query('set local role game_api')
  await one(
    c,
    "select set_config('search_path','app,pg_catalog',true),set_config('app.actor',$1,true)",
    id,
  )
  const user = await one(c, 'select * from staff where id=$1 and active', id)
  requireThat(user, 'This account has no active staff access.', 403)
  return user
}
