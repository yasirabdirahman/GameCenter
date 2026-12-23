import { stage, directory } from '../server/staging.js'
import { authClient, pinKey } from '../server/auth.js'
import { database, verifyRuntime, one, asStaff } from '../server/db.js'
import { write } from '../server/writes.js'
import { dashboard, billInfo } from '../server/queries.js'
import { randomInt } from 'node:crypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const db = await database({ url: stage.DATABASE_URL, ca: stage.DATABASE_CA })
const auth = authClient(stage.SUPABASE_URL, stage.SUPABASE_PUBLISHABLE_KEY).auth
const accounts = JSON.parse(fs.readFileSync(directory + '/accounts.json'))
const name = 'QA ' + crypto.randomUUID().slice(0, 12)
process.env.PIN_SECRET = stage.PIN_SECRET
const rollback = Error('testing rollback')
try {
  await db.tx(verifyRuntime)
  const { data, error } = await auth.signInWithPassword(accounts.owner)
  if (error) throw Error(error.code || error.status)
  const actor = data.user.id
  try {
    await db.tx(async (c, u) => {
      const send = (path, body, id) => write(c, u, 'POST ' + path, id, body)
      const customer = await send('/customers', { name })
      const customer2 = await send('/customers', { name: name + ' 2' })
      const employee = await send('/employees', {
        name,
        pin: pinKey(db, String(randomInt(1_000_000)).padStart(6, '0')),
      })
      const cup = await send('/cups', { name, capacity: 2, format: '1v1', fee: 1000 })
      const entries = []
      for (const { id } of [customer, customer2]) {
        entries.push(
          (await send('/cups/:id/registrations', { version: 1, payer: id, members: [id] }, cup.id))
            .registration_id,
        )
      }
      await send('/cups/:id/round', { version: 1 }, cup.id)
      const result = await send(
        '/cups/:id/round',
        { version: 2, winner: entries[1], loser: entries[0] },
        cup.id,
      )
      assert.equal(result.champion_id, entries[1])
      const stations = []
      for (const kind of ['Pool', 'PS5'])
        stations.push(await send('/stations', { name: name + kind, kind }))
      const staff = await asStaff(c, employee.id)
      assert.equal(staff.role, 'employee')
      assert.equal(await one(c, 'select id from cup_results where cup_id=$1', cup.id), undefined)
      assert.equal(await one(c, 'select id from employee_logins where id<>$1', staff.id), undefined)
      const post = (path, body, id) => write(c, staff, 'POST ' + path, id, body)
      const items = []
      for (const { id, kind } of stations) {
        const queued = await post('/waiting', { name, kind })
        let s = await post('/sessions', {
          stationId: id,
          activity: kind === 'Pool' ? 'Pool 1v1' : 'PS5',
          waitingId: queued.id,
        })
        assert.equal(await one(c, 'select id from waiting where id=$1', queued.id), undefined)
        for (let i = 0; i < (kind === 'Pool' ? 5 : 4); i++)
          s = await post('/sessions/:id/matches', { version: s.version }, s.id)
        const receipt = await post(
          '/sessions/:id/checkout',
          { version: s.version, payer: customer.id, payments: [] },
          s.id,
        )
        const b = await billInfo(c, receipt.bills[0])
        items.push({ id: b.id, balance: b.balance, version: b.version })
      }
      const paid = await post('/settle', { items, method: 'Cash' })
      for (const item of items) {
        const b = await billInfo(c, item.id)
        assert.equal(b.balance, 0)
        assert.equal(b.payments[0].payment_group, paid.group)
      }
      await asStaff(c, actor)
      const view = await dashboard(c, u)
      assert.ok(view.results.some((r) => r.cup_id === cup.id))
      assert.ok(view.employees.some((e) => e.id === employee.id && e.ready))
      throw rollback
    }, actor)
  } catch (e) {
    if (e !== rollback) throw e
  }
  await db.tx(
    async (c, u) => {
      assert.equal(u.role, 'owner')
      assert.equal(await one(c, 'select id from stations where name=$1', name + 'PS5'), undefined)
      assert.equal(await one(c, 'select id from customers where name=$1', name), undefined)
    },
    actor,
    true,
  )
  console.log('PASS hosted queues, manual Cup, employee isolation, 5+4 bulk payment and rollback')
} finally {
  await auth.signOut({ scope: 'local' })
  await db.close()
}
