import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { asStaff, one, requireThat } from './db.js'
import { authClient, hash, staffLogin, verify, requestRecovery, employeeFingerprint } from './auth.js'
import { dashboard, dashboardResult, snapshotSQL, report, billInfo } from './queries.js'
import { authorizeWrite, routes, write } from './writes.js'

export function createApp(db, config = {}) {
  const app = express(),
    api = express.Router()
  const provider = db.local ? null : authClient(config.url, config.key)
  app.disable('x-powered-by')
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          connectSrc: ["'self'", ...(db.local ? [] : [new URL(config.url).origin])],
          upgradeInsecureRequests: db.local ? null : [],
        },
      },
      strictTransportSecurity: !db.local,
    }),
  )
  app.use('/api', api)
  api.use(express.json({ limit: '32kb' }), (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  api.get('/health', async (_req, res) => {
    await db.tx(async (c) => {
      await c.query('set local role game_api')
      await one(c, 'select id from app.staff limit 1')
    })
    res.json({ ok: true })
  })
  api.get('/config', async (_req, res) => {
    const { name } = db.readBatch
      ? (await db.readBatch('select name from app.settings')).row
      : await db.tx(async (c) => {
          await c.query('set local role game_api')
          await c.query("set local app.branding='on'")
          return one(c, 'select name from app.settings')
        })
    res.json(db.local ? { local: true, name } : { url: config.url, key: config.key, name })
  })
  api.post(
    '/login',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      skipSuccessfulRequests: true,
      message: { error: 'Too many attempts. Try again in 15 minutes.' },
    }),
    async (req, res) => res.json(await staffLogin(db, config, req.body)),
  )
  api.post(
    '/forgot-password',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 4,
      message: { error: 'Wait before requesting another email.' },
    }),
    async (req, res) => {
      const origin =
        process.env.APP_URL ||
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL
          : '')
      res.json(await requestRecovery(db, provider, req.body, origin))
    },
  )
  api.use(async (req, res, next) => {
    res.locals.account = await verify(db, provider, req.headers.authorization)
    next()
  })
  api.post('/logout', async (req, res, next) => {
    const account = res.locals.account
    if (!account.employee) return next()
    await db.tx(async (c) => {
      await asStaff(c, account.id)
      await one(
        c,
        'update employee_logins set token_hash=null,expires_at=null where id=$1 and token_hash=$2',
        account.id,
        hash(account.token),
      )
    })
    res.json({ ok: true })
  })
  if (db.local)
    api.post('/logout', async (req, res) => {
      await db.tx((c) =>
        one(c, 'delete from auth.tokens where digest=$1', hash(res.locals.account.token)),
      )
      res.json({ ok: true })
    })
  const handle = (fn) => async (req, res) => {
    const actor = res.locals.account.id
    const enforceLogin = (user) =>
      requireThat(
        res.locals.account.employee ? user.role === 'employee' : user.role === 'owner',
        'Sign in with your active staff account.',
        403,
      )
    if (db.readBatch && fn === dashboard) {
      const { row, user } = await db.readBatch(snapshotSQL, actor)
      enforceLogin(user)
      return res.json(dashboardResult(row, user))
    }
    const reading = req.method === 'GET'
    const result = await db.tx(
      async (c, staff) => {
        if (!staff && reading) await c.query('set transaction isolation level repeatable read')
        const user = staff || (await asStaff(c, actor))
        enforceLogin(user)
        const value = await fn(c, user, req)
        if (!reading && req.get('Prefer') === 'return=dashboard') {
          return { value, dashboard: await dashboard(c, user) }
        }
        return value
      },
      actor,
      reading,
    )
    res.json(result)
  }
  api.get(
    '/me',
    handle((_c, u) => u),
  )
  api.get('/dashboard', handle(dashboard))
  api.get(
    '/bills/:id',
    handle(async (c, _u, req) => {
      const bill = await billInfo(c, z.uuid().parse(req.params.id))
      requireThat(bill && !bill.voided_at, 'Bill not found.', 404)
      return bill
    }),
  )
  api.get(
    '/reports',
    handle((c, u, req) => {
      requireThat(u.role === 'owner', 'Only the owner can view reports.', 403)
      const range = z.strictObject({ from: z.iso.date(), to: z.iso.date() }).parse(req.query)
      requireThat(range.from <= range.to, 'Select a valid date range.')
      return report(c, range)
    }),
  )
  for (const route of routes) {
    const [method, path] = route.split(' ')
    api[method.toLowerCase()](
      path,
      handle(async (c, u, req) => {
        // Verify current access even when a previous request has already committed.
        authorizeWrite(u, route)
        const key = z.uuid().parse(req.get('Idempotency-Key'))
        const body = req.body
        const serialized = JSON.stringify([method, req.path, body])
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
          const old = await one(
            c,
            'select * from write_requests where actor=$1 and request_id=$2',
            u.id,
            key,
          )
          requireThat(
            old.fingerprint === fingerprint,
            'Use a new request ID for a different change.',
            409,
          )
          return old.result
        }
        const data = await write(c, u, route, req.params.id, body)
        await one(
          c,
          'update write_requests set result=$1 where actor=$2 and request_id=$3',
          JSON.stringify(data),
          u.id,
          key,
        )
        return data
      }),
    )
  }
  api.use((_req, res) => res.status(404).json({ error: 'API route not found.' }))
  app.use(express.static('dist'))
  app.get('/{*splat}', (_req, res) => res.sendFile('index.html', { root: 'dist' }))
  app.use((e, _req, res, _next) => {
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
    } else if (e.code === '23505') {
      status = 409
      message =
        {
          employee_logins_email_key: 'That email is already in use.',
          station_busy: 'This station is already in use.',
          cup_members_pkey: 'A player is already registered for this Cup.',
          stations_name_key: 'That station name is taken.',
        }[e.constraint] || 'This entry already exists or was already corrected.'
    } else if (e.code === '23503') {
      status = 409
      message =
        _req.method === 'DELETE' && _req.originalUrl.startsWith('/api/customers/')
          ? 'This customer has records. Use Archive to keep their history and balances.'
          : 'This record is in use or no longer exists.'
    } else if (e.code === '42501') {
      status = 403
      message = 'Access denied.'
    } else if (e.code?.startsWith?.('22') || e.code === '23514' || [400, 413].includes(e.status)) {
      status = 400
      message = 'Check the submitted values.'
    } else
      console.error('Request failed', e.code || e.name, process.env.NODE_ENV === 'test' ? e.message : '')
    res.status(status).json({ error: message })
  })
  return app
}
