import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

export async function localDatabase(path) {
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
    const file = new URL('../supabase/migrations/20261223085239_center_operations.sql', import.meta.url)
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
  if (
    !(
      await db.query(
        "select 1 from information_schema.columns where table_schema='app' and table_name='bills' and column_name='payer_deleted'",
      )
    ).rows.length
  ) {
    const file = new URL(
      '../supabase/migrations/20261228125312_debt_guarded_customer_delete.sql',
      import.meta.url,
    )
    await db.exec('begin;' + (await readFile(file, 'utf8')) + '\ncommit;')
  }
  if (!(await db.query("select 1 from app.prices where activity='PS5 1 hour'")).rows.length) {
    const file = new URL('../supabase/migrations/20270102093850_ps5_hourly_rental.sql', import.meta.url)
    await db.exec('begin;' + (await readFile(file, 'utf8')) + '\ncommit;')
  }
  if (
    !(
      await db.query(
        "select 1 from information_schema.columns where table_schema='app' and table_name='sessions' and column_name='rental_hours'",
      )
    ).rows.length
  ) {
    const file = new URL(
      '../supabase/migrations/20270102113435_ps5_extensions_and_doubles.sql',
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
  return { local: true, pinKey, tx: (fn) => db.transaction(fn), close: () => db.close() }
}
