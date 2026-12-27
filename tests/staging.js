// Explicitly opt in with npm run test:staging. This writes QA records only in the pinned staging project.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { directory, stage } from '../server/staging.js'
import { authClient } from '../server/auth.js'
import { database, verifyRuntime, asStaff, one, rows } from '../server/db.js'
import { createApp } from '../server/loopback.js'

const accounts = JSON.parse(readFileSync(join(directory, 'accounts.json'), 'utf8'))
const url = stage.SUPABASE_URL,
  key = stage.SUPABASE_PUBLISHABLE_KEY
const db = await database({ url: stage.DATABASE_URL, ca: stage.DATABASE_CA })
const clients = {},
  tokens = {},
  ids = {}
const label = 'QA ' + randomUUID().slice(0, 8)
process.env.PIN_SECRET = stage.PIN_SECRET
const roles = ['owner', 'employee']
let barrier
// Both transactions must be open on different Postgres backends before either write proceeds.
const app = createApp(
  {
    ...db,
    tx: (fn, actor) =>
      db.tx(async (c) => {
        const waiting = barrier
        if (waiting && actor) {
          const { pid } = await one(c, 'select pg_backend_pid() as pid')
          waiting.pids.add(pid)
          if (waiting.pids.size === 2) waiting.release()
          await waiting.ready
        }
        return fn(c)
      }),
  },
  { url, key },
)
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + '/api'
async function request(role, path, body, requestId = randomUUID()) {
  const headers = {}
  if (role) headers.Authorization = 'Bearer ' + tokens[role]
  if (body) {
    headers['Content-Type'] = 'application/json'
    headers['Idempotency-Key'] = requestId
  }
  const r = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: JSON.stringify(body),
  })
  return { status: r.status, data: await r.json() }
}
async function check(role, path, body, expected = 200) {
  const { status, data } = await request(role, path, body)
  assert.equal(status, expected, path + ' ' + status + ' ' + (data.error || ''))
  return data
}
async function race(path, body, pair = roles) {
  const { promise: ready, resolve: release } = Promise.withResolvers()
  const pids = new Set()
  barrier = { ready, release, pids }
  const timer = setTimeout(release, 15000)
  const started = Date.now()
  try {
    const results = await Promise.all(pair.map((role) => request(role, path, body)))
    assert.equal(pids.size, 2)
    assert.ok(Date.now() - started < 15000, 'Race timed out')
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
    console.log(path.split('/').at(-1), '200 + 409, database PIDs', ...pids)
    return results.find((r) => r.status === 200).data
  } finally {
    clearTimeout(timer)
    release()
    barrier = null
  }
}
async function direct(role, fn) {
  return db.tx(async (c) => {
    await asStaff(c, ids[role])
    return fn(c)
  })
}
async function signIn(role) {
  if (role === 'employee') {
    const creds = { email: randomUUID() + '@example.test', password: randomUUID() }
    ids.employee = (await check('owner', '/employees', { name: label + ' staff', ...creds })).id
    tokens.employee = (await check(null, '/login', creds)).token
    const user = await check(role, '/me')
    assert.equal(user.role, role)
    assert.equal(user.id, ids.employee)
    return
  }
  const account = accounts[role]
  assert.match(account.email, new RegExp('^gc-' + role + '-[a-f0-9]{12}@example[.]com$'))
  const auth = authClient(url, key).auth
  clients[role] = auth
  if (role === 'owner') {
    const bad = await auth.signInWithPassword({ ...account, password: randomUUID() })
    assert.equal(bad.error?.code, 'invalid_credentials')
  }
  const { data, error } = await auth.signInWithPassword(account)
  assert.ok(!error, error?.code)
  const fresh = await auth.refreshSession()
  assert.ok(fresh.data.session)
  assert.equal(fresh.data.user.id, data.user.id)
  tokens[role] = fresh.data.session.access_token
  const me = await check(role, '/me')
  assert.equal(me.role, role)
  assert.equal(me.id, data.user.id)
  assert.equal(me.name, 'QA ' + role[0].toUpperCase() + role.slice(1))
  ids[role] = me.id
}
async function removeTestEmployee() {
  if (!ids.employee) return
  const response = await fetch(base + '/employees/' + ids.employee, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
      Authorization: 'Bearer ' + tokens.owner,
    },
    body: '{}',
  })
  assert.equal(response.status, 200)
  delete ids.employee
}
try {
  await db.tx(verifyRuntime)
  await check(null, '/me', undefined, 401)
  for (const role of roles) await signIn(role)
  const reports = '/reports?from=2026-01-01&to=2026-12-31'
  await check('employee', reports, undefined, 403)
  await check('owner', reports)
  await check('employee', '/stations', { name: label, kind: 'PS5' }, 403)
  assert.ok(!('debt' in (await check('employee', '/dashboard'))))
  for (const role of [null, 'owner']) {
    const headers = { apikey: key, 'Accept-Profile': 'app' }
    if (role) headers.Authorization = 'Bearer ' + tokens[role]
    const result = await fetch(url + '/rest/v1/staff?select=id', { headers })
    assert.ok([401, 403, 406].includes(result.status), 'Private schema exposed')
    console.log('Data API', role || 'anonymous', result.status)
  }
  console.log('Auth, refresh, invalid password, API permissions passed', label)
  const expense = await check('owner', '/expenses', { description: label, amount: 10 })
  await direct('owner', async (c) =>
    assert.ok(await one(c, 'select id from expenses where id=$1', expense.id)),
  )
  await direct('employee', async (c) => {
    assert.deepEqual(await rows(c, 'select id from staff'), [{ id: ids.employee }])
    assert.equal(await one(c, 'select id from expenses where id=$1', expense.id), undefined)
    assert.equal(await one(c, 'select actor from write_requests where actor=$1', ids.owner), undefined)
  })
  for (const sql of [
    "update prices set rate=rate where activity='PS5'",
    "insert into expenses(description,amount,actor) values('QA denied',1,current_setting('app.actor')::uuid)",
    'update staff set role=role',
  ]) {
    await assert.rejects(
      direct('employee', async (c) => {
        await c.query(sql)
        throw Error('Unexpected write allowed, rolling back')
      }),
      { code: '42501' },
    )
  }
  await db.tx(async (c) => {
    await c.query('set local role game_api')
    assert.equal(await one(c, 'select id from app.staff'), undefined)
    assert.equal(await one(c, 'select id from app.settings'), undefined)
  })
  console.log('RLS, grants, pooled actor isolation passed')
  const station = await check('owner', '/stations', { name: label, kind: 'PS5' })
  const a = await check('employee', '/customers', { name: label + ' A' })
  const b = await check('employee', '/customers', { name: label + ' B' })
  await direct('employee', async (c) => {
    for (const op of ['update customers set name=name', 'delete from customers']) {
      assert.equal((await c.query(op + ' where id=$1 returning id', [a.id])).rowCount, 0)
    }
  })
  await direct('owner', async (c) =>
    assert.equal(
      (await c.query('update customers set name=name where id=$1 returning id', [a.id])).rowCount,
      1,
    ),
  )
  const s = await race('/sessions', { stationId: station.id, activity: 'PS5' })
  const match = await race('/sessions/' + s.id + '/matches', { version: s.version, loser: 'A' })
  const side = (p) => ({ members: [p.id], payer: p.id, payments: [] })
  const receipt = await check('employee', '/sessions/' + s.id + '/checkout', {
    version: match.version,
    A: side(a),
    B: side(b),
  })
  assert.equal(receipt.bills.length, 1)
  const billPath = '/bills/' + receipt.bills[0]
  const bill = await check('owner', billPath)
  assert.equal(bill.balance, 3000)
  await race(billPath + '/payments', { version: bill.version, method: 'Cash', amount: bill.balance })
  const paid = await check('employee', billPath)
  assert.equal(paid.balance, 0)
  assert.equal(paid.payments.length, 1)
  const cup = await check('owner', '/cups', { name: label, format: '1v1', fee: 10000 })
  await race(
    '/cups/' + cup.id + '/registrations',
    { version: cup.version, members: [a.id], payer: a.id },
    ['owner', 'owner'],
  )
  await direct('owner', async (c) => {
    for (const [table, col, id] of [
      ['sessions', 'station_id', station.id],
      ['matches', 'session_id', s.id],
      ['cup_registrations', 'cup_id', cup.id],
      ['cup_members', 'cup_id', cup.id],
    ]) {
      assert.equal((await rows(c, 'select 1 from ' + table + ' where ' + col + '=$1', id)).length, 1)
    }
  })
  await check('employee', '/logout', {})
  await check('employee', '/me', undefined, 401)
  await removeTestEmployee()
  for (const role of ['owner']) {
    const client = clients[role]
    const session = (await client.getSession()).data.session
    const out = await client.signOut({ scope: 'local' })
    assert.ok(!out.error)
    await check(role, '/me', undefined, 401)
    const expired = await authClient(url, key).auth.refreshSession({
      refresh_token: session.refresh_token,
    })
    assert.ok(expired.error && !expired.data.session)
  }
  console.log('Post-logout access and refresh denied. QA run complete', label)
} finally {
  await removeTestEmployee().catch(() => {
    console.error('Could not remove temporary employee', label)
    process.exitCode = 1
  })
  for (const a of Object.values(clients)) await a.signOut({ scope: 'local' }).catch(() => {})
  server.close()
  await db.close()
}
