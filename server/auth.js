import { createClient } from '@supabase/supabase-js'
import { randomBytes, createHmac, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { one, requireThat } from './db.js'
const derive = promisify(scrypt)
export const hash = (s) => createHash('sha256').update(s).digest('hex')
const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(1).max(256),
})
const registration = credentials.extend({
  name: z.string().trim().min(1).max(80),
  role: z.literal('owner'),
  password: z.string().min(12).max(256),
})
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
export const authClient = (url, key) => createClient(url, key, options)

// Only the trusted setup command can provision an owner. No public registration endpoint.
export async function provision(db, input, admin) {
  const { email, password, role, name } = registration.parse(input)
  let id
  if (!db.local) {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (error)
      throw Error('Supabase could not create this account. Check the email and admin configuration.')
    id = data.user.id
  }
  try {
    return await db.tx(async (c) => {
      if (db.local) {
        const salt = randomBytes(16).toString('hex')
        const secret = salt + ':' + (await derive(password, salt, 64)).toString('hex')
        id = (
          await one(c, 'insert into auth.users(email,secret) values($1,$2) returning id', email, secret)
        ).id
      }
      return one(
        c,
        'insert into app.staff(id,name,role) values($1,$2,$3) returning id,name,role',
        id,
        name,
        role,
      )
    })
  } catch (e) {
    if (!db.local) await admin.auth.admin.deleteUser(id)
    throw e
  }
}
export async function localLogin(db, body) {
  requireThat(db.local, 'Unavailable', 404)
  const { email, password } = credentials.parse(body)
  const u = await db.tx((c) =>
    one(
      c,
      "select u.* from auth.users u join app.staff s on s.id=u.id where u.email=$1 and s.role='owner' and s.active",
      email,
    ),
  )
  const [salt, key] = u?.secret.split(':') ?? ['missing', '']
  const attempt = await derive(password, salt, 64)
  requireThat(u && timingSafeEqual(attempt, Buffer.from(key, 'hex')), 'Invalid email or password.', 401)
  const token = randomBytes(32).toString('hex')
  await db.tx((c) =>
    one(c, "insert into auth.tokens values($1,$2,now()+interval '8 hours')", hash(token), u.id),
  )
  return { token }
}
export async function verify(db, provider, header) {
  const token = header?.match(/^Bearer (\S+)$/)?.[1]
  requireThat(token, 'Please sign in.', 401)
  if (token.startsWith('employee.')) {
    const digest = hash(token)
    const session = db.employeeSession
      ? await db.employeeSession(digest)
      : await db.tx(async (c) => {
          await c.query('set local role game_api')
          await one(c, "select set_config('app.employee_token',$1,true)", digest)
          return one(
            c,
            'select id from app.employee_logins where token_hash=$1 and expires_at>now()',
            digest,
          )
        })
    requireThat(session, 'Your session expired. Please sign in again.', 401)
    return { id: session.id, token, employee: true }
  }
  let id
  if (db.local)
    id = (
      await db.tx((c) =>
        one(c, 'select user_id from auth.tokens where digest=$1 and expires>now()', hash(token)),
      )
    )?.user_id
  else {
    const { data, error } = await provider.auth.getUser(token)
    requireThat(
      !error || (error.status > 0 && error.status < 500),
      'Sign-in service unavailable. Check your connection and retry.',
      503,
    )
    if (!error) id = data.user?.id
  }
  requireThat(id, 'Your session expired. Please sign in again.', 401)
  return { id, token }
}

export const employeeFields = {
  email: credentials.shape.email,
  password: z.string().min(12).max(256),
}

export async function employeeHash(password) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(password, salt, 64)).toString('hex')
}

// Keep retry fingerprints from being an offline password check.
export function employeeFingerprint(db, value) {
  const secret = db.local ? db.pinKey : process.env.PIN_SECRET
  requireThat(secret?.length >= 32, 'Missing server credential key.', 503)
  return createHmac('sha256', secret)
    .update('employee-email-v1:' + value)
    .digest('hex')
}

async function lookup(db, email) {
  return db.tx(async (c) => {
    await c.query('set local role game_api')
    await one(c, "select set_config('app.login_email',$1,true)", email)
    return one(
      c,
      `select app.is_owner_email($1) as owner, e.id,e.password_hash
      from (select 1) x left join app.employee_logins e on e.email=$1`,
      email,
    )
  })
}

export async function staffLogin(db, config, input) {
  const { email, password } = credentials.parse(input)
  const row = await lookup(db, email)
  if (row.owner) {
    if (db.local) return localLogin(db, { email, password })
    // Never share a signed-in Supabase client between users.
    const client = authClient(config.url, config.key)
    const { data, error } = await client.auth.signInWithPassword({ email, password })
    requireThat(!error || (error.status > 0 && error.status < 500), 'Sign-in service unavailable.', 503)
    requireThat(data.session && !error, 'Invalid email or password.', 401)
    return { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
  }
  const [salt, key] = row.password_hash?.split(':') ?? ['missing', '']
  const attempt = await derive(password, salt, 64)
  requireThat(
    key && timingSafeEqual(attempt, Buffer.from(key, 'hex')),
    'Invalid email or password.',
    401,
  )
  const token = 'employee.' + randomBytes(32).toString('hex')
  const session = await db.tx(async (c) => {
    await c.query('set local role game_api')
    await one(c, "select set_config('app.login_email',$1,true)", email)
    return one(
      c,
      `update app.employee_logins set token_hash=$1,expires_at=now()+interval '8 hours'
      where id=$2 and email=$3 and password_hash=$4 returning id`,
      hash(token),
      row.id,
      email,
      row.password_hash,
    )
  })
  requireThat(session, 'Invalid email or password.', 401)
  return { token }
}

// Never derive the recovery URL from a client-controlled Host header.
export async function requestRecovery(db, provider, input, origin) {
  const { email } = credentials.pick({ email: true }).parse(input)
  requireThat(
    provider && origin && /^https:\/\/[a-z0-9.-]+\/?$/i.test(origin),
    'Password recovery is not configured for this site.',
    503,
  )
  if ((await lookup(db, email)).owner) {
    const { error } = await provider.auth.resetPasswordForEmail(email, {
      redirectTo: new URL('/reset-password', origin).href,
    })
    if (error) console.error('Recovery email failed', error.status)
  }
  return { ok: true }
}
