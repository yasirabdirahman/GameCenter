import { z } from 'zod'
import { asStaff, one, requireThat } from './db.js'
import { authClient, hash, staffLogin, verify, requestRecovery, employeeFingerprint } from './auth.js'
import { dashboard, dashboardResult, snapshotSQL, report, billInfo } from './queries.js'
import { authorizeWrite, routes, write } from './writes.js'

export function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function readBody(request) {
  if (!request.body) return undefined
  requireThat(
    request.headers.get('content-type')?.split(';')[0].trim() === 'application/json',
    'Expected JSON.',
  )
  const reader = request.body.getReader()
  const chunks = []
  let bytes = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 32768) {
      await reader.cancel()
      requireThat(false, 'Check the submitted values.')
    }
    chunks.push(value)
  }
  if (!bytes) return undefined
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    requireThat(false, 'Check the submitted values.')
  }
}

// Per warm instance. Reserve before awaiting authentication so parallel attempts count.
function attemptLimiter() {
  const attempts = new Map()
  let sweep = 0
  return async (path, ip, perform) => {
    const now = Date.now()
    if (now >= sweep) {
      for (const [key, bucket] of attempts) if (bucket.until <= now) attempts.delete(key)
      sweep = now + 60000
    }
    const key = path + ':' + ip
    const login = path === '/login'
    let bucket = attempts.get(key)
    if (!bucket || bucket.until <= now) {
      requireThat(attempts.size < 50000, 'Please try again later.', 429)
      bucket = { count: 0, until: now + 900000 }
      attempts.set(key, bucket)
    }
    requireThat(
      bucket.count < (login ? 10 : 4),
      login ? 'Too many attempts. Try again in 15 minutes.' : 'Wait before requesting another email.',
      429,
    )
    bucket.count++
    const result = await perform()
    if (login) bucket.count--
    return result
  }
}

const patterns = routes.map((route) => ({
  route,
  pattern: new RegExp('^' + route.replace(':id', '([^/]+)') + '$'),
}))

async function mutate(c, u, route, id, request, path, body, db) {
  const method = request.method
  // Verify current access even when a previous request has already committed.
  authorizeWrite(u, route)
  const key = z.uuid().parse(request.headers.get('Idempotency-Key'))
  const serialized = JSON.stringify([method, path, body])
  const fingerprint = route.includes('/employees')
    ? employeeFingerprint(db, serialized)
    : hash(serialized)
  const reserved = await one(
    c,
    'insert into write_requests(actor,request_id,fingerprint) values($1,$2,$3) on conflict do nothing returning request_id',
    u.id,
    key,
    fingerprint,
  )
  if (!reserved) {
    const old = await one(c, 'select * from write_requests where actor=$1 and request_id=$2', u.id, key)
    requireThat(old.fingerprint === fingerprint, 'Use a new request ID for a different change.', 409)
    return old.result
  }
  const data = await write(c, u, route, id, body)
  await one(
    c,
    'update write_requests set result=$1 where actor=$2 and request_id=$3',
    JSON.stringify(data),
    u.id,
    key,
  )
  return data
}

export function createApi(db, config = {}) {
  const provider = db.local ? null : authClient(config.url, config.key)
  const limit = attemptLimiter()
  async function dispatch(request, ip, url) {
    const path = url.pathname.slice(4)
    const method = request.method
    const action = method + ' ' + path
    if (action === 'GET /health') {
      await db.tx(async (c) => {
        await c.query('set local role game_api')
        await one(c, 'select id from app.staff limit 1')
      })
      return { ok: true }
    }
    if (action === 'GET /config') {
      const { name } = db.readBatch
        ? (await db.readBatch('select name from app.settings')).row
        : await db.tx(async (c) => {
            await c.query('set local role game_api')
            await c.query("set local app.branding='on'")
            return one(c, 'select name from app.settings')
          })
      return db.local ? { local: true, name } : { url: config.url, key: config.key, name }
    }
    const body = await readBody(request)
    if (action === 'POST /login') return limit(path, ip, () => staffLogin(db, config, body))
    if (action === 'POST /forgot-password') {
      const origin =
        process.env.APP_URL ||
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL
          : '')
      return limit(path, ip, () => requestRecovery(db, provider, body, origin))
    }
    const account = await verify(db, provider, request.headers.get('authorization'))
    if (action === 'POST /logout' && (account.employee || db.local)) {
      if (account.employee) {
        await db.tx(async (c) => {
          await asStaff(c, account.id)
          await one(
            c,
            'update employee_logins set token_hash=null,expires_at=null where id=$1 and token_hash=$2',
            account.id,
            hash(account.token),
          )
        })
      } else await db.tx((c) => one(c, 'delete from auth.tokens where digest=$1', hash(account.token)))
      return { ok: true }
    }
    const billMatch = /^GET \/bills\/([^/]+)$/.exec(action)
    const mutation = patterns.find(({ pattern }) => pattern.test(action))
    requireThat(
      mutation || billMatch || ['GET /me', 'GET /reports', 'GET /dashboard'].includes(action),
      'API route not found.',
      404,
    )
    const actor = account.id
    const enforceLogin = (user) =>
      requireThat(
        user.role === (account.employee ? 'employee' : 'owner'),
        'Sign in with your active staff account.',
        403,
      )
    if (db.readBatch && action === 'GET /dashboard') {
      const { row, user } = await db.readBatch(snapshotSQL, actor)
      enforceLogin(user)
      return dashboardResult(row, user)
    }
    const reading = method === 'GET'
    return db.tx(
      async (c, staff) => {
        if (!staff && reading) await c.query('set transaction isolation level repeatable read')
        const user = staff || (await asStaff(c, actor))
        enforceLogin(user)
        if (action === 'GET /me') return user
        if (action === 'GET /dashboard') return dashboard(c, user)
        if (billMatch) {
          const bill = await billInfo(c, z.uuid().parse(billMatch[1]))
          requireThat(bill && !bill.voided_at, 'Bill not found.', 404)
          return bill
        }
        if (action === 'GET /reports') {
          requireThat(user.role === 'owner', 'Only the owner can view reports.', 403)
          const range = z
            .strictObject({ from: z.iso.date(), to: z.iso.date() })
            .parse(Object.fromEntries(url.searchParams))
          requireThat(range.from <= range.to, 'Select a valid date range.')
          return report(c, range)
        }
        const value = await mutate(
          c,
          user,
          mutation.route,
          mutation.pattern.exec(action)[1],
          request,
          path,
          body,
          db,
        )
        return request.headers.get('Prefer') === 'return=dashboard'
          ? { value, dashboard: await dashboard(c, user) }
          : value
      },
      actor,
      reading,
    )
  }
  return async (request, ip = 'local') => {
    const url = new URL(request.url)
    try {
      return json(await dispatch(request, ip, url))
    } catch (e) {
      let status = 500,
        message = 'Unable to complete this request. Try again.'
      if (e.safe) {
        status = e.status
        message = e.message
      } else if (e instanceof z.ZodError) {
        status = 400
        message = 'Check ' + (e.issues[0].path.join('.') || 'the request') + '. ' + e.issues[0].message
      } else if (
        ['ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'EAI_AGAIN'].includes(e.code) ||
        e.message?.includes('connection timeout')
      ) {
        status = 503
        message = 'Cannot reach the database. Check your internet connection and try again.'
      } else if (e.code === 'GC001' && /^\d+$/.test(e.detail)) {
        status = 409
        message =
          'Cannot delete this customer. Outstanding balance: ' +
          BigInt(e.detail).toLocaleString('en-US') +
          ' SLSH. Settle the balance first.'
      } else if (e.code === '23505') {
        status = 409
        message =
          {
            employee_logins_email_key: 'That email is already in use.',
            station_busy: 'This station is already in use.',
            unique_cup_player: 'A player is already registered for this Cup.',
            stations_name_key: 'That station name is taken.',
          }[e.constraint] || 'This entry already exists or was already corrected.'
      } else if (e.code === '23503') {
        status = 409
        message = 'This record is in use or no longer exists.'
      } else if (e.code === '42501') {
        status = 403
        message = 'Access denied.'
      } else if (e.code?.startsWith?.('22') || e.code === '23514' || [400, 413].includes(e.status)) {
        status = 400
        message = 'Check the submitted values.'
      } else
        console.error(
          'Request failed',
          e.code || e.name,
          process.env.NODE_ENV === 'test' ? e.message : '',
        )
      return json({ error: message }, status)
    }
  }
}
