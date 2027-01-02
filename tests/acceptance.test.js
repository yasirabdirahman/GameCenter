import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { database, one } from '../server/db.js'
import { provision, hash, requestRecovery } from '../server/auth.js'
import { day } from '../server/pricing.js'
import { createApp } from '../server/loopback.js'

test('isolated PRD acceptance and permission checks', async (t) => {
  const db = await database({ local: true })
  const server = createApp(db).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await db.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  async function send(
    token,
    path,
    body,
    expected = 200,
    method = body === undefined ? 'GET' : 'POST',
    key = crypto.randomUUID(),
  ) {
    const headers = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = 'Bearer ' + token
    if (key) headers['Idempotency-Key'] = key
    const res = await fetch(base + path, {
      method,
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
    const result = await res.json()
    assert.equal(
      res.status,
      expected,
      method + ' ' + path + ' returned ' + res.status + ' ' + (result.error || ''),
    )
    if (expected >= 400) {
      assert.deepEqual(Object.keys(result), ['error'])
      assert.ok(result.error.length > 0)
      assert.doesNotMatch(result.error, /stack trace|insert into|select \* from|postgres:\/\//i)
    }
    return result
  }
  const accounts = {}
  for (const role of ['owner', 'employee']) {
    if (role === 'employee') {
      const login = { email: 'desk@example.test', password: crypto.randomUUID() }
      const profile = await accounts.owner.call('/employees', { name: role, ...login })
      const { token } = await send(null, '/login', login)
      accounts.employee = { profile, token, call: (...args) => send(token, ...args) }
      continue
    }
    const creds = { email: role + '@example.test', password: crypto.randomUUID() }
    const profile = await provision(db, { role, ...creds, name: role })
    const { token } = await send(null, '/login', creds)
    accounts[role] = { profile, creds, token, call: (...args) => send(token, ...args) }
  }
  const o = accounts.owner.call,
    e = accounts.employee.call
  const dashboard = () => o('/dashboard')
  await t.test(
    'only the active admin can receive recovery mail, with a fixed HTTPS callback',
    async () => {
      const requests = []
      const provider = {
        auth: {
          resetPasswordForEmail: async (email, options) => {
            requests.push({ email, options })
            return { error: null }
          },
        },
      }
      const origin = 'https://center.example.test'
      const reset = (email) => requestRecovery(db, provider, { email }, origin)
      assert.deepEqual(await reset('desk@example.test'), { ok: true })
      assert.deepEqual(await reset('unknown@example.test'), { ok: true })
      assert.equal(requests.length, 0)
      const email = accounts.owner.creds.email
      assert.deepEqual(await reset(email.toUpperCase()), { ok: true })
      await assert.rejects(requestRecovery(db, provider, { email, redirectTo: origin }, origin))
      await assert.rejects(requestRecovery(db, provider, { email }, 'http://unsafe.example.test'))
      assert.deepEqual(requests, [{ email, options: { redirectTo: origin + '/reset-password' } }])
      await send(null, '/forgot-password', { email: 'invalid' }, 400)
      await send(null, '/forgot-password', { email }, 503)
    },
  )
  await t.test(
    'administrator provisioning, duplicates, password validation and no public registration',
    async () => {
      const { creds } = accounts.owner
      await assert.rejects(provision(db, { ...creds, name: 'Another', role: 'owner' }), {
        code: '23505',
      })
      await assert.rejects(
        provision(db, { ...creds, email: 'second@example.test', name: 'Second', role: 'owner' }),
        { code: '23505' },
      )
      await assert.rejects(provision(db, { ...creds, password: 'short', name: 'New', role: 'owner' }), {
        name: 'ZodError',
      })
      assert.equal((await db.tx((c) => one(c, 'select count(*)::int n from auth.users'))).n, 1)
      await send(null, '/register', creds, 401)
      await e('/register', creds, 404)
    },
  )
  await t.test(
    'unauthenticated reads and writes, expired token, owner-only data and invalid JSON',
    async () => {
      for (const path of ['/me', '/dashboard', '/reports', '/bills/' + crypto.randomUUID()]) {
        await send(null, path, undefined, 401)
        await send('expired-or-invented', path, undefined, 401)
      }
      await send(null, '/customers', { name: 'Bad' }, 401)
      const old = await send(null, '/login', accounts.owner.creds)
      await db.tx((c) =>
        one(
          c,
          "update auth.tokens set expires=now()-interval '1 minute' where digest=$1",
          hash(old.token),
        ),
      )
      await send(old.token, '/dashboard', undefined, 401)
      const data = await e('/dashboard')
      for (const field of ['cups', 'entries', 'previous', 'debt', 'debtors', 'expenses', 'audit'])
        assert.ok(!(field in data))
      await e('/customers', '{"name":', 400)
      await e('/customers', { name: 'Bad', role: 'owner' }, 400)
      await e('/customers', { name: 'Bad' }, 400, 'POST', null)
      await e('/customers', { name: 'Bad', phone: 'abc' }, 400)
      await o('/reports?from=2026-02-30&to=2026-03-01', undefined, 400)
      await o('/reports?from=2026-02-02&to=2026-01-01', undefined, 400)
      await e('/bills/' + crypto.randomUUID(), undefined, 404)
      await e('/bills/no-id', undefined, 400)
      assert.equal((await dashboard()).customers.length, 0)
    },
  )
  const [a, b, c, d] = await Promise.all(
    ['Ali', 'Nura', 'Abdi', 'Sagal'].map(async (name) => (await e('/customers', { name })).id),
  )
  const station = await o('/stations', { name: 'One', kind: 'PS5' })
  let live
  await t.test(
    'station lifecycle, incompatible activities and overlapping requests from both roles',
    async () => {
      const path = '/stations/' + station.id
      const open = { stationId: station.id, activity: 'PS5' }
      await o(path, { version: 1, active: false, name: 'Renamed' }, 200, 'PATCH')
      await e('/sessions', open, 400)
      await o(path, { version: 2, active: true, name: 'Renamed' }, 200, 'PATCH')
      await e('/sessions', { ...open, activity: 'Pool 1v1' }, 400)
      const results = await Promise.all(
        [accounts.owner, accounts.employee].map(async (user) =>
          fetch(base + '/sessions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + user.token,
              'Idempotency-Key': crypto.randomUUID(),
            },
            body: JSON.stringify(open),
          }),
        ),
      )
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
      const view = await e('/dashboard')
      assert.equal(view.sessions.length, 1)
      live = view.sessions[0]
      assert.equal(live.name, 'Renamed')
      await o(path, { version: 3, active: false, name: 'Renamed' }, 409, 'PATCH')
    },
  )
  const roster = (members, payer = members[0], payments = []) => ({ members, payer, payments })
  const add = async (s, loser) => e('/sessions/' + s.id + '/matches', { version: s.version, loser })
  const checkout = (s, A, B) => e('/sessions/' + s.id + '/checkout', { version: s.version, A, B })
  await t.test(
    '9,000 single bill, 4,000 ZAAD + 2,000 cash and later 3,000 eDahab, payment retry and audit',
    async () => {
      for (let i = 0; i < 3; i++) live = await add(live, 'A')
      const receipt = await checkout(
        live,
        roster([a], a, [
          { amount: 4000, method: 'ZAAD' },
          { amount: 2000, method: 'Cash' },
        ]),
        roster([b]),
      )
      assert.equal(receipt.bills.length, 1)
      const path = '/bills/' + receipt.bills[0],
        bill = await e(path)
      assert.deepEqual([bill.total, bill.paid, bill.balance, bill.payer_id], [9000, 6000, 3000, a])
      const payload = { version: bill.version, amount: 3000, method: 'eDahab' }
      for (const amount of [0, -1, 0.5, 3001, '3000'])
        await e(path + '/payments', { ...payload, amount }, 400)
      await e(path + '/payments', { ...payload, method: 'Other' }, 400)
      const key = crypto.randomUUID()
      const settled = await e(path + '/payments', payload, 200, 'POST', key)
      assert.deepEqual(await e(path + '/payments', payload, 200, 'POST', key), settled)
      assert.equal(settled.balance, 0)
      assert.equal((await e(path)).payments.length, 3)
      const date = day(Date.now()),
        report = '/reports?from=' + date + '&to=' + date
      const r = await o(report)
      assert.deepEqual(r.byMethod, { Cash: 2000, ZAAD: 4000, eDahab: 3000 })
      assert.deepEqual(r.byActivity, { PS5: 9000 })
      assert.equal(r.billed, 9000)
      const payment = settled.payments.find((x) => x.method === 'eDahab')
      const rev = '/payments/' + payment.id + '/reverse',
        body = { version: settled.version, reason: 'Wrong bill' }
      await e(rev, body, 403)
      await o(rev, { ...body, reason: '  ' }, 400)
      assert.equal((await o(rev, body)).balance, 3000)
      const audit = (await o(report)).audit.find((x) => x.record_id === payment.id)
      assert.equal(audit.actor, accounts.owner.profile.id)
      assert.equal(audit.reason, 'Wrong bill')
      assert.equal(audit.before_data.amount, 3000)
      assert.ok(Date.parse(audit.created_at))
      const blocked = await o('/customers/' + a, { version: 1 }, 409, 'DELETE')
      assert.match(blocked.error, /Outstanding balance: 3,000 SLSH/)
      await e('/matches/' + live.matches[0].id, { loser: 'B', version: live.version + 1 }, 409, 'PATCH')
    },
  )
  await t.test(
    '2v2 wrong or duplicate payer rejected, one 4,000 debt charged to second member',
    async () => {
      const table = await o('/stations', { name: 'Table', kind: 'Pool' })
      const s = await add(await e('/sessions', { stationId: table.id, activity: 'Pool 2v2' }), 'A')
      const B = roster([c, d])
      for (const A of [roster([a]), roster([a, a]), roster([a, c]), roster([a, b], d)])
        await e('/sessions/' + s.id + '/checkout', { version: s.version, A, B }, 400)
      const receipt = await checkout(s, roster([a, b], b), B)
      assert.equal(receipt.bills.length, 1)
      const bill = await e('/bills/' + receipt.bills[0])
      assert.deepEqual([bill.payer_id, bill.balance, bill.paid], [b, 4000, 0])
      const r = await o('/reports?from=2001-01-01&to=2001-01-02')
      assert.deepEqual([r.collected, r.matches, r.billed, r.debt], [0, 0, 0, 7000])
    },
  )
  await t.test('Cup fee snapshots, duplicate entry rollback and new fee for next entry', async () => {
    const cup = await o('/cups', { name: 'Test', format: '1v1', fee: 10000 })
    const path = '/cups/' + cup.id,
      entry = path + '/registrations'
    const register = (payer, version, code = 200) => o(entry, { payer, members: [payer], version }, code)
    const first = await register(a, 1)
    await o(path, { version: 1, fee: 12000 }, 200, 'PATCH')
    await register(a, 2, 409)
    await register(b, 1, 409)
    const next = await register(b, 2)
    const view = await dashboard()
    assert.equal(view.entries.length, 2)
    assert.equal(view.bills.filter((x) => x.registration_id).length, 2)
    assert.deepEqual([(await e('/bills/' + first.id)).total, next.gross], [10000, 12000])
  })
  await t.test('empty cancellation, one payer and employee collections', async () => {
    const before = await dashboard()
    const station = await o('/stations', { kind: 'Pool', name: 'QA table' })
    const start = () => e('/sessions', { stationId: station.id, activity: 'Pool 2v2' })
    const first = await start()
    const cancelled = await e('/sessions/' + first.id + '/cancel', { version: first.version })
    assert.ok(cancelled.cancelled_at)
    await o('/sessions/' + first.id + '/reopen', { version: cancelled.version, reason: 'test' }, 409)
    assert.equal((await dashboard()).sessions.length, before.sessions.length)
    const session = await start()
    const path = '/sessions/' + session.id
    const match = await e(path + '/matches', { version: session.version })
    await e(path + '/cancel', { version: match.version }, 409)
    const payer = await e('/customers', { name: 'QA payer' })
    const result = await e(path + '/checkout', {
      version: match.version,
      payer: payer.id,
      payments: [{ amount: 4000, method: 'Cash' }],
    })
    assert.equal(result.bills.length, 1)
    const data = await e('/dashboard')
    assert.equal(data.collected, before.collected + 4000)
    assert.equal(data.matchCount, before.matchCount + 1)
    assert.equal(data.previous, undefined)
  })
  await t.test('walk-in checkout, replay, owner corrections, and balances', async () => {
    const old = await dashboard()
    const station = await o('/stations', { kind: 'PS5', name: 'Walk-in test' })
    const session = await e('/sessions', { stationId: station.id, activity: 'PS5' })
    const path = '/sessions/' + session.id
    const game = await e(path + '/matches', { version: session.version })
    await e(path + '/checkout', { version: game.version, payer: crypto.randomUUID(), payments: [] }, 409)
    const input = { version: game.version, payments: [{ method: 'Cash', amount: 1000 }] }
    const key = crypto.randomUUID()
    const receipt = await e(path + '/checkout', input, 200, 'POST', key)
    assert.deepEqual(await e(path + '/checkout', input, 200, 'POST', key), receipt)
    const billPath = '/bills/' + receipt.bills[0]
    const bill = await e(billPath)
    assert.deepEqual([bill.payer_id, bill.customer, bill.balance], [null, 'Walk-in', 2000])
    const after = await dashboard()
    assert.equal(after.customers.length, old.customers.length)
    assert.equal(after.walkInDebt, 1)
    assert.equal(after.debt, old.debt + 2000)
    const reopened = await o(path + '/reopen', {
      version: after.sessions.find((s) => s.id === session.id).version,
      reason: 'Check walk-in',
    })
    await o(path + '/checkout', { version: reopened.version, payer: b, payments: [] }, 409)
    await o(path + '/checkout', { version: reopened.version, payer: null, payments: [] })
    const paid = await e(billPath + '/payments', {
      version: (await e(billPath)).version,
      method: 'ZAAD',
      amount: 2000,
    })
    assert.equal(paid.balance, 0)
    assert.equal((await dashboard()).debt, old.debt)
  })
  await t.test('Email employee provisioning, permissions, reset, logout and removal', async () => {
    const email = 'cashier@example.test',
      password = crypto.randomUUID(),
      nextPassword = crypto.randomUUID()
    const body = { name: 'Cashier', email, password }
    await o('/employees', { ...body, email: 'bad' }, 400)
    await o('/employees', { ...body, email: accounts.owner.creds.email }, 409)
    await o('/employees', { ...body, role: 'owner' }, 400)
    await o('/employees', { ...body, password: '1234' }, 400)
    await e('/employees', body, 403)
    const employee = await o('/employees', body)
    const path = '/employees/' + employee.id
    await o('/employees', body, 409)
    assert.deepEqual(
      (await dashboard()).employees.find((x) => x.id === employee.id),
      { id: employee.id, name: body.name, email, ready: true },
    )
    await send(null, '/pin', { pin: '222222' }, 401)
    const login = async (password) =>
      (await send(null, '/login', { email: email.toUpperCase(), password })).token
    const first = await login(password)
    const view = await send(first, '/dashboard')
    assert.equal(view.user.role, 'employee')
    assert.ok(!view.employees && !view.results)
    await send(first, path, {}, 403, 'DELETE')
    await send(first, '/waiting', { name: 'Player', kind: 'Pool' })
    await send(first, '/logout', {})
    await send(first, '/dashboard', undefined, 401)
    const second = await login(password)
    await o(path, { email, password: nextPassword }, 200, 'PATCH')
    await send(second, '/dashboard', undefined, 401)
    await send(null, '/login', { email, password }, 401)
    const last = await login(nextPassword)
    await o(path, {}, 200, 'DELETE')
    await send(last, '/dashboard', undefined, 401)
    await send(null, '/login', { email, password: nextPassword }, 401)
    assert.ok(!(await dashboard()).employees.some((x) => x.id === employee.id))
  })
  await t.test(
    'separate waiting lists, compatible start, 5 Pool and 4 PS5 games paid together',
    async () => {
      const payer = (await o('/customers', { name: 'Combined' })).id
      const items = []
      for (const [kind, count] of [
        ['Pool', 5],
        ['PS5', 4],
      ]) {
        const { id: waitingId } = await e('/waiting', { kind, name: 'Combined' })
        const station = await o('/stations', { name: 'Multiple ' + kind, kind })
        const activity = kind === 'Pool' ? 'Pool 1v1' : 'PS5'
        const wrong = await o('/waiting', { name: 'Other', kind: kind === 'Pool' ? 'PS5' : 'Pool' })
        const start = { stationId: station.id, activity, waitingId }
        await e('/sessions', { ...start, waitingId: wrong.id }, 409)
        let game = await e('/sessions', start)
        const view = await dashboard()
        assert.ok(
          view.waiting.some((x) => x.id === wrong.id) && !view.waiting.some((x) => x.id === waitingId),
        )
        await e('/waiting/' + wrong.id, {}, 200, 'DELETE')
        for (let i = 0; i < count; i++) game = await add(game)
        const receipt = await e('/sessions/' + game.id + '/checkout', {
          version: game.version,
          payer,
          payments: [],
        })
        const { id, version, balance } = await e('/bills/' + receipt.bills[0])
        items.push({ id, version, balance })
      }
      const body = { method: 'Cash', items }
      const other = (await dashboard()).bills.find(
        (x) => x.payer_id && x.payer_id !== payer && x.balance,
      )
      const { id, version, balance } = other
      await e('/settle', { ...body, items: [...items, { id, version, balance }] }, 400)
      await e('/settle', { ...body, items: [items[0], items[0]] }, 400)
      await e('/settle', { ...body, items: [items[0], { ...items[1], version: 99 }] }, 409)
      const key = crypto.randomUUID()
      const result = await e('/settle', body, 200, 'POST', key)
      assert.deepEqual(await e('/settle', body, 200, 'POST', key), result)
      await e('/settle', body, 409)
      for (const i of items) {
        const bill = await e('/bills/' + i.id)
        assert.equal(bill.balance, 0)
        assert.deepEqual(
          bill.payments.map((x) => x.payment_group),
          [result.group],
        )
      }
    },
  )
  await t.test('manual Cup capacity, owner decisions, bye, elimination and final', async () => {
    const cup = await o('/cups', { name: 'Manual', fee: 1000, format: '1v1', capacity: 3 })
    const path = '/cups/' + cup.id
    const round = path + '/round'
    const register = (payer, status = 200) =>
      o(path + '/registrations', { payer, members: [payer], version: 1 }, status)
    await o(round, { version: 1 }, 409)
    const one = (await register(a)).registration_id,
      two = (await register(b)).registration_id,
      three = (await register(c)).registration_id
    await register(d, 409)
    await e(round, { version: 1 }, 403)
    await o(round, { version: 1 })
    await o(round, { version: 2, winner: one, loser: one }, 409)
    const next = await o(round, { version: 2, winner: one, loser: two })
    assert.equal(next.round_no, 2)
    await o(round, { version: 3, winner: two, loser: three }, 409)
    const final = await o(round, { version: 3, winner: three, loser: one })
    assert.equal(final.champion_id, three)
    assert.equal((await dashboard()).results.filter((x) => x.cup_id === cup.id).length, 3)
    await o(round, { version: 4, winner: one, loser: three }, 409)
  })
  await t.test('delete only after session and Cup balances clear, retaining both receipts', async () => {
    const payer = await e('/customers', { name: 'Delete after settlement' })
    const remove = (call, status) =>
      call('/customers/' + payer.id, { version: payer.version }, status, 'DELETE')
    const station = await o('/stations', { kind: 'PS5', name: 'Deletion test' })
    const session = await e('/sessions', { stationId: station.id, activity: 'PS5' })
    const path = '/sessions/' + session.id
    const game = await e(path + '/matches', { version: session.version })
    const receipt = await e(path + '/checkout', { version: game.version, payer: payer.id, payments: [] })
    const cup = await o('/cups', { name: 'Keep results', format: '1v1', fee: 10000 })
    const entry = await o('/cups/' + cup.id + '/registrations', {
      payer: payer.id,
      members: [payer.id],
      version: cup.version,
    })
    const bill = '/bills/' + entry.id
    const discounted = await o(bill + '/discounts', {
      version: entry.version,
      amount: 1000,
      reason: 'Promo',
    })
    await e(bill + '/payments', { version: discounted.version, amount: 8000, method: 'Cash' })
    assert.match((await remove(o, 409)).error, /4,000 SLSH/)
    const items = (await dashboard()).bills
      .filter((b) => b.payer_id === payer.id)
      .map(({ id, version, balance }) => ({ id, version, balance }))
    assert.equal(items.length, 2)
    await e('/settle', { method: 'Cash', items })
    await remove(e, 403)
    const before = await dashboard()
    await remove(o, 200)
    const after = await dashboard()
    assert.equal(
      after.customers.some((c) => c.id === payer.id),
      false,
    )
    assert.equal(after.debt, before.debt)
    assert.deepEqual(after.entries.find((r) => r.cup_id === cup.id).members, [null])
    for (const id of [entry.id, receipt.bills[0]]) {
      const saved = await e('/bills/' + id)
      assert.deepEqual([saved.customer, saved.payer_id, saved.balance], ['Deleted customer', null, 0])
      assert.equal(saved.paid, before.bills.find((b) => b.id === id).paid)
    }
  })
  await t.test('PS5 rental locks a single hour price without recording matches', async () => {
    const activity = 'PS5 1 hour'
    const before = await dashboard()
    assert.equal(before.prices[activity], 18000)
    const ps = await o('/stations', { name: 'Hourly', kind: 'PS5' })
    const pool = before.stations.find((s) => s.kind === 'Pool' && s.active)
    await e('/sessions', { stationId: pool.id, activity }, 400)
    const start = { stationId: ps.id, activity }
    const rental = await e('/sessions', start)
    const path = '/sessions/' + rental.id
    const version = rental.version
    await e('/sessions', start, 409)
    await e(path + '/matches', { version }, 409)
    await e(path + '/cancel', { version }, 403)
    const change = (rate) => ({
      name: before.settings.name,
      version: before.settings.version,
      prices: { ...before.prices, [activity]: rate },
    })
    await e('/settings', change(22000), 403, 'PATCH')
    await o('/settings', change(0), 400, 'PATCH')
    await o('/settings', change(22000), 200, 'PATCH')
    const active = (await dashboard()).sessions.find((s) => s.id === rental.id)
    assert.equal(active.totals.A, 18000)
    assert.equal(active.matches.length, 0)
    await e(path + '/checkout', { version, payments: [{ method: 'Cash', amount: 18001 }] }, 400)
    const extendKey = crypto.randomUUID()
    const extension = await e(path + '/add-hour', { version }, 200, 'POST', extendKey)
    assert.deepEqual(await e(path + '/add-hour', { version }, 200, 'POST', extendKey), extension)
    await o(path + '/add-hour', { version }, 409)
    await e(path + '/checkout', { version, payments: [] }, 409)
    assert.equal(extension.rental_hours, 2)
    assert.equal(Date.parse(extension.extra_hours[0]) - Date.parse(rental.opened_at), 3600000)
    const extended = (await dashboard()).sessions.find((s) => s.id === rental.id)
    assert.equal(extended.totals.A, 36000)
    assert.equal(extended.matches.length, 0)
    const body = { version: extension.version, payments: [{ method: 'Cash', amount: 36000 }] }
    const key = crypto.randomUUID()
    const receipt = await e(path + '/checkout', body, 200, 'POST', key)
    assert.deepEqual(await e(path + '/checkout', body, 200, 'POST', key), receipt)
    const bill = await e('/bills/' + receipt.bills[0])
    assert.deepEqual(
      [bill.activity, bill.total, bill.balance, bill.payer_id],
      [activity, 36000, 0, null],
    )
    const after = await dashboard()
    assert.equal(after.matchCount, before.matchCount)
    assert.equal(after.collected, before.collected + 36000)
    assert.equal(after.bills.length, before.bills.length + 1)
    const report = await o('/reports?from=' + after.today + '&to=' + day(extension.extra_hours[0]))
    assert.equal(report.byActivity[activity], 36000)
    assert.deepEqual(
      report.plays.filter((x) => x.session_id === rental.id).map((x) => [x.kind, x.amount, x.status]),
      [
        ['hour', 18000, 'Paid'],
        ['hour', 18000, 'Paid'],
      ],
    )
    await e(path + '/add-hour', { version: extension.version + 1 }, 409)
    const second = await e('/sessions', start)
    assert.equal(second.rate, 22000)
    await db.tx((c) =>
      one(
        c,
        "update app.sessions set opened_at=now()-interval '90 minutes' where id=$1 returning id",
        second.id,
      ),
    )
    const late = await o('/sessions/' + second.id + '/add-hour', { version: second.version })
    assert.ok(Math.abs(Date.parse(late.extra_hours[0]) - Date.now()) < 30000)
    await o('/sessions/' + second.id + '/cancel', { version: late.version })
    assert.equal((await dashboard()).bills.length, after.bills.length)
  })
  await t.test('PS5 doubles charges all matches and reports active and unpaid games', async () => {
    const ps = await o('/stations', { kind: 'PS5', name: 'Doubles' })
    const activity = 'PS5 2v2'
    const s = await e('/sessions', { activity, stationId: ps.id })
    const path = '/sessions/' + s.id
    assert.equal(s.rate, 5000)
    await e(path + '/add-hour', { version: s.version }, 409)
    let version = s.version
    for (let i = 1; i <= 4; i++) {
      const game = await e(path + '/matches', { version })
      assert.equal(game.totals.A + game.totals.B, i * 5000)
      version = game.version
    }
    const today = (await dashboard()).today
    const events = async () =>
      (await o('/reports?from=' + today + '&to=' + today)).plays.filter((x) => x.session_id === s.id)
    assert.equal((await events()).filter((x) => x.status === 'Active').length, 4)
    await e(path + '/checkout', { version, payments: [] })
    assert.equal((await events()).filter((x) => x.amount === 5000 && x.status === 'Due').length, 4)
  })
  await t.test('role downgrade prevents replay of previously authorized owner response', async () => {
    const key = crypto.randomUUID(),
      payload = { description: 'Owner only expense', amount: 2100 }
    await o('/expenses', payload, 200, 'POST', key)
    await db.tx(async (c) => {
      await one(c, "update app.staff set active=false where role='employee'")
      await one(c, "update app.staff set role='employee' where role='owner'")
    })
    await o('/expenses', payload, 403, 'POST', key)
  })
})
