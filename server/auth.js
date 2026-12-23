import { createClient } from '@supabase/supabase-js'
import { randomBytes, createHmac, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { one, requireThat } from './db.js'
const derive = promisify(scrypt)
export const hash = (s) => createHash('sha256').update(s).digest('hex')
const credentials = z.strictObject({
  email: z.email().max(254).toLowerCase(),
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
  if (token.startsWith('pin.')) {
    const digest = hash(token)
    const session = db.pinSession
      ? await db.pinSession(digest)
      : await db.tx(async (c) => {
          await c.query('set local role game_api')
          await one(c, "select set_config('app.pin_token',$1,true)", digest)
          return one(
            c,
            'select id from app.employee_logins where token_hash=$1 and expires_at>now()',
            digest,
          )
        })
    requireThat(session, 'Your session expired. Please sign in again.', 401)
    return { id: session.id, token, pin: true }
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

export function pinKey(db, pin) {
  const secret = db.local ? db.pinKey : process.env.PIN_SECRET
  requireThat(secret?.length >= 32, 'PIN access needs a server key.', 503)
  return createHmac('sha256', secret)
    .update(
      'staff-pin:' +
        z
          .string()
          .regex(/^\d{6}$/)
          .parse(pin),
    )
    .digest('hex')
}
export async function pinLogin(db, input) {
  const { pin } = z.strictObject({ pin: z.string() }).parse(input)
  const key = pinKey(db, pin)
  const token = 'pin.' + randomBytes(32).toString('hex')
  const result = await db.tx(async (c) => {
    await c.query('set local role game_api')
    await one(c, "select set_config('app.pin_key',$1,true)", key)
    return one(
      c,
      "update app.employee_logins set token_hash=$1,expires_at=now()+interval '8 hours' where pin_key=$2 returning id",
      hash(token),
      key,
    )
  })
  requireThat(result, 'Invalid employee PIN.', 401)
  return { token }
}
