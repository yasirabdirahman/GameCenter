import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { database, one, asStaff, verifyRuntime } from '../server/db.js'
import { provision } from '../server/auth.js'
import { createApp } from '../server/loopback.js'
import { price, day } from '../server/pricing.js'

process.env.NODE_ENV = 'test'
test('PS5 every fourth free, reset and pool 1v1', () => {
  const matches = Array.from('ABABABAB', (loser) => ({ loser }))
  const calc = (activity, n) => price({ activity, rate: 3000 }, matches.slice(0, n)).totals
  assert.deepEqual(calc('PS5', 4), { A: 6000, B: 3000 })
  assert.deepEqual(calc('PS5', 8), { A: 12000, B: 6000 })
  assert.deepEqual(calc('PS5', 1), { A: 3000, B: 0 })
  assert.deepEqual(calc('Pool 1v1', 4), { A: 6000, B: 6000 })
  assert.equal(day('2026-01-01T21:00:00Z'), '2026-01-02')
})
test('staff workflow on a fresh database', async (t) => {
  const path = await mkdtemp(join(tmpdir(), 'gc-test-'))
  let db = await database({ local: true, path })
  const start = async () => {
    const server = createApp(db).listen(0, '127.0.0.1')
    await once(server, 'listening')
    return server
  }
  let server = await start()
  const stop = async () => {
    server.close()
    await once(server, 'close')
    await db.close()
  }
  t.after(stop)
  await t.test('hosted preflight rejects admin access, exposed schemas and disabled RLS', async () => {
    await assert.rejects(db.tx(verifyRuntime), /restricted runtime login/)
    await db.tx(async (c) => {
      await c.query('create role game_web login noinherit')
      await c.query('grant game_api to game_web')
    })
    const preflight = (change) =>
      db.tx(async (c) => {
        if (change) await c.query(change)
        // Scope the simulated login to this transaction on PGlite's shared connection.
        await c.query('set local role game_web')
        assert.equal((await one(c, 'select current_user as name')).name, 'game_web')
        await verifyRuntime(c)
      })
    await preflight()
    await assert.rejects(preflight('grant usage on schema app to authenticated'), /schema grants/)
    await assert.rejects(preflight('alter table app.bills disable row level security'), /schema grants/)
    await preflight()
  })
  async function api(token, method, path, body, status = 200, key = crypto.randomUUID()) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
        'Idempotency-Key': key,
      },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    assert.equal(res.status, status, method + ' ' + path + ' ' + JSON.stringify(data).slice(0, 220))
    return data
  }
  async function staff(role) {
    if (role === 'employee') {
      const creds = { email: 'desk@example.test', password: crypto.randomUUID() }
      const user = await owner.call('POST', '/employees', { name: role, ...creds })
      const { token } = await api('', 'POST', '/login', creds)
      return { ...user, token, creds, call: (...args) => api(token, ...args) }
    }
    const creds = { email: role + '@example.com', password: crypto.randomUUID() }
    const user = await provision(db, { ...creds, role, name: role })
    const { token } = await api('', 'POST', '/login', creds)
    return { ...user, token, creds, call: (...args) => api(token, ...args) }
  }
  const owner = await staff('owner'),
    employee = await staff('employee'),
    o = owner.call,
    e = employee.call
  const view = () => o('GET', '/dashboard')
  await t.test('login, invalid credentials, inactive user and direct database policies', async () => {
    assert.deepEqual(await api('', 'GET', '/health'), { ok: true })
    assert.deepEqual(await api('', 'GET', '/config'), { local: true, name: 'Game Center' })
    await api('', 'GET', '/me', undefined, 401)
    await api('', 'POST', '/login', { ...owner.creds, password: 'wrong' }, 401)
    assert.equal((await o('GET', '/me')).role, 'owner')
    await db.tx((c) => one(c, "update app.staff set active=false where role='employee'"))
    await e('GET', '/me', undefined, 403)
    await db.tx((c) => one(c, "update app.staff set active=true where role='employee'"))
    await assert.rejects(
      db.tx(async (c) => {
        await c.query('set local role anon')
        await c.query('select * from app.customers')
      }),
      { code: '42501' },
    )
    await assert.rejects(
      db.tx(async (c) => {
        await asStaff(c, employee.id)
        await c.query('update prices set rate=1')
      }),
      { code: '42501' },
    )
    assert.equal((await e('GET', '/dashboard')).collected, 0)
    await e('GET', '/reports', undefined, 403)
    for (const [verb, path] of [
      ['POST', '/stations'],
      ['PATCH', '/stations/x'],
      ['PATCH', '/settings'],
      ['POST', '/expenses'],
      ['POST', '/expenses/x/correct'],
      ['POST', '/cups'],
      ['PATCH', '/cups/x'],
      ['POST', '/cups/x/registrations'],
      ['PATCH', '/customers/x'],
      ['DELETE', '/customers/x'],
      ['POST', '/sessions/x/reopen'],
      ['POST', '/payments/x/reverse'],
      ['DELETE', '/matches/x'],
      ['POST', '/bills/x/discounts'],
    ])
      await e(verb, path, {}, 403)
  })
  const customers = []
  await t.test('customer CRUD, validation, request replay and conflict', async () => {
    await e('POST', '/customers', { name: '  ' }, 400)
    const key = crypto.randomUUID(),
      c = await e('POST', '/customers', { name: 'Temp' }, 200, key)
    assert.equal((await e('POST', '/customers', { name: 'Temp' }, 200, key)).id, c.id)
    await e('POST', '/customers', { name: 'Other' }, 409, key)
    await o('PATCH', '/customers/' + c.id, { name: 'Edited', version: 1 })
    assert.equal((await view()).customers[0].name, 'Edited')
    await o('DELETE', '/customers/' + c.id, { version: 2 })
    assert.equal((await view()).customers.length, 0)
    for (const name of ['Amal', 'Ali', 'Fadumo', 'Mohamed'])
      customers.push((await e('POST', '/customers', { name })).id)
  })
  const station = await o('POST', '/stations', { name: 'PS5 01', kind: 'PS5' })
  const open = { stationId: station.id, activity: 'PS5' }
  let s = await e('POST', '/sessions', open),
    bill
  const match = async (loser) =>
    (s = await e('POST', '/sessions/' + s.id + '/matches', { version: s.version, loser }))
  const side = (members, payments = []) => ({ members, payer: members[0], payments })
  await t.test('station conflict, stale writes, rate snapshot, edit and removal', async () => {
    await e('POST', '/sessions', open, 409)
    await o('PATCH', '/settings', {
      version: 1,
      name: 'Club',
      prices: { PS5: 3500, 'Pool 1v1': 3000, 'Pool 2v2': 4000 },
    })
    await match('B')
    await e('POST', '/sessions/' + s.id + '/matches', { version: 1, loser: 'A' }, 409)
    s = await e('PATCH', '/matches/' + s.matches[0].id, { version: s.version, loser: 'A' })
    assert.equal(s.totals.A, 3000)
    await match('B')
    await match('A')
    await match('B')
    await match('A')
    s = await o('DELETE', '/matches/' + s.matches[4].id, { version: s.version, reason: 'Wrong result' })
    assert.deepEqual(s.totals, { A: 6000, B: 3000 })
    const { today, matchCount } = await view()
    const report = await o('GET', '/reports?from=' + today + '&to=' + today)
    assert.equal(matchCount, 4)
    assert.equal(report.matches, 4)
    const removed = report.audit.find((x) => x.action === 'Match removed')
    assert.equal(removed.operator_name, 'owner')
    assert.equal(removed.station, 'PS5 01')
    assert.equal(removed.activity, 'PS5')
    assert.equal(removed.game_number, 5)
    assert.equal(removed.games_before, 5)
    assert.equal(removed.charge_reduction, 3000)
  })
  await t.test(
    'partial checkout rollback, split payments, retry, debt collection and correction',
    async () => {
      const path = '/sessions/' + s.id + '/checkout'
      const body = {
        version: s.version,
        A: side(
          [customers[0]],
          [
            { amount: 3000, method: 'Cash' },
            { amount: 1000, method: 'ZAAD' },
          ],
        ),
        B: side([customers[1]]),
      }
      await e(
        'POST',
        path,
        { ...body, B: side([customers[1]], [{ amount: 4000, method: 'Cash' }]) },
        400,
      )
      assert.equal((await view()).bills.length, 0)
      const key = crypto.randomUUID(),
        receipt = await e('POST', path, body, 200, key)
      assert.deepEqual(await e('POST', path, body, 200, key), receipt)
      assert.equal((await view()).debt, 5000)
      const pay = '/bills/' + receipt.bills[0] + '/payments'
      const p = { version: 1, amount: 2000, method: 'eDahab' }
      await e('POST', pay, { ...p, amount: 2001 }, 400)
      const attempts = await Promise.all(
        [1, 2].map(async () =>
          fetch('http://127.0.0.1:' + server.address().port + '/api' + pay, {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + employee.token,
              'Content-Type': 'application/json',
              'Idempotency-Key': crypto.randomUUID(),
            },
            body: JSON.stringify(p),
          }).then((res) => res.status),
        ),
      )
      assert.deepEqual(attempts.sort(), [200, 409])
      bill = await o('GET', '/bills/' + receipt.bills[0])
      assert.equal(bill.balance, 0)
      const reverse = '/payments/' + bill.payments[0].id + '/reverse'
      bill = await o('POST', reverse, { reason: 'Incorrect amount', version: bill.version })
      await o('POST', reverse, { reason: 'Duplicate', version: bill.version }, 409)
      bill = await o('POST', '/bills/' + bill.id + '/discounts', {
        amount: 500,
        version: bill.version,
        reason: 'Member',
      })
      assert.equal(bill.balance, 2500)
      const closed = (await view()).sessions[0]
      const reopened = await o('POST', '/sessions/' + s.id + '/reopen', {
        version: closed.version,
        reason: 'Check score',
      })
      await e('POST', pay, { ...p, version: bill.version }, 409)
      await e('POST', path, { ...body, version: reopened.version }, 403)
      await o('POST', path, { ...body, version: reopened.version, A: side([customers[2]]) }, 409)
      await o('POST', path, { ...body, version: reopened.version, A: side([customers[0]]) })
      assert.equal((await view()).bills.length, 2)
      const reclosed = await o('GET', '/bills/' + bill.id)
      assert.equal(reclosed.payer_id, customers[0])
      assert.equal(reclosed.created_at, bill.created_at)
      assert.deepEqual(reclosed.payments, bill.payments)
      assert.equal(reclosed.balance, 2500)
      assert.equal((await e('POST', '/sessions', open)).rate, 3500)
    },
  )
  await t.test('pool team billing, Cup duplicate prevention and fee retention', async () => {
    const st = await o('POST', '/stations', { name: 'Pool 01', kind: 'Pool' })
    s = await e('POST', '/sessions', { stationId: st.id, activity: 'Pool 2v2' })
    await match('B')
    await match('B')
    const receipt = await e('POST', '/sessions/' + s.id + '/checkout', {
      version: s.version,
      A: side(customers.slice(0, 2)),
      B: side(customers.slice(2)),
    })
    assert.equal(receipt.bills.length, 1)
    assert.equal((await e('GET', '/bills/' + receipt.bills[0])).balance, 8000)
    const cup = await o('POST', '/cups', { name: 'Winter', format: '2v2', fee: 10000 })
    const path = '/cups/' + cup.id + '/registrations'
    await o('POST', path, { version: 1, members: customers.slice(0, 2), payer: customers[0] })
    await o(
      'POST',
      path,
      { version: 1, members: customers.slice(0, 2).reverse(), payer: customers[1] },
      409,
    )
    await o('PATCH', '/cups/' + cup.id, { version: 1, fee: 12000 })
    assert.equal((await view()).entries[0].fee, 10000)
  })
  await t.test('expense history, totals, date boundary and role isolation', async () => {
    const x = await o('POST', '/expenses', { amount: 1000, description: 'Supplies' })
    await o('POST', '/expenses/' + x.id + '/correct', {
      amount: 500,
      description: 'Supplies',
      reason: 'Read receipt',
    })
    await o(
      'POST',
      '/expenses/' + x.id + '/correct',
      { amount: 200, description: 'Supplies', reason: 'Stale correction' },
      409,
    )
    const date = day(Date.now()),
      r = await o('GET', '/reports?from=' + date + '&to=' + date)
    assert.equal(r.collected, 3000)
    assert.equal(r.after, 2500)
    assert.equal(r.matches, 6)
    assert.equal(r.billed, 26500)
    assert.equal(r.debt, 23500)
    assert.ok(r.audit.length >= 5)
    await db.tx(async (c) => {
      await asStaff(c, employee.id)
      assert.equal(await one(c, 'select * from expenses'), undefined)
    })
    await db.tx(async (c) => {
      await one(
        c,
        "update app.payments set posted_at='2026-01-01 20:59:00Z' where id=$1",
        bill.payments[0].id,
      )
      await one(c, "update app.payment_reversals set posted_at='2026-01-01 21:00:00Z'")
    })
    assert.equal((await o('GET', '/reports?from=2026-01-01&to=2026-01-01')).collected, 3000)
    assert.equal((await o('GET', '/reports?from=2026-01-02&to=2026-01-02')).collected, -3000)
  })
  await t.test(
    'disk persistence after closing and reopening the database, logout revocation',
    async () => {
      await stop()
      db = await database({ local: true, path })
      server = await start()
      assert.equal((await view()).customers.length, 4)
      const restored = await o('GET', '/bills/' + bill.id)
      assert.equal(restored.balance, 2500)
      assert.equal(restored.payments.length, 3)
      assert.equal(restored.discounts[0].reason, 'Member')
      await e('POST', '/logout', {})
      await e('GET', '/me', undefined, 401)
      await api('', 'POST', '/login', employee.creds)
    },
  )
})
