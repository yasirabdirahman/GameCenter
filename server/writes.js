import { employeeFields, employeeHash } from './auth.js'
import { cupAction, payTogether } from './operations.js'
import { z } from 'zod'
import { one, requireThat } from './db.js'
import { billInfo, sessionInfo } from './queries.js'
import { sum } from './pricing.js'
import { PS5_HOUR, PS5_DOUBLES } from '../shared/rental.js'

const id = z.uuid(),
  name = z.string().trim().min(1).max(80),
  reason = z.string().trim().min(1).max(300)
const amount = z.int().min(1).max(1_000_000_000),
  version = z.int().positive(),
  loser = z.enum(['A', 'B'])
const activity = z.enum(['PS5', PS5_HOUR, PS5_DOUBLES, 'Pool 1v1', 'Pool 2v2'])
// Older clients may save the original three rates without touching the rental price.
const prices = z.strictObject({
  PS5: amount,
  [PS5_HOUR]: amount.optional(),
  [PS5_DOUBLES]: amount.optional(),
  'Pool 1v1': amount,
  'Pool 2v2': amount,
})
const obj = z.strictObject
const person = {
  name,
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+ ()-]{0,30}$/)
    .optional(),
}
const payment = { amount, method: z.enum(['Cash', 'ZAAD', 'eDahab']) }
const roster = { members: z.array(id).min(1).max(2), payer: id }
const side = obj({ ...roster, payments: z.array(obj(payment)).max(10) })
const expense = { description: name, amount }
const capacity = z.int().min(2).max(256)

const rules = {
  'POST /waiting': [false, { name, kind: z.enum(['PS5', 'Pool']) }],
  'DELETE /waiting/:id': [false, {}],
  'POST /employees': [true, { name, ...employeeFields }],
  'PATCH /employees/:id': [true, employeeFields],
  'DELETE /employees/:id': [true, {}],
  'POST /settle': [
    false,
    {
      method: payment.method,
      items: z
        .array(obj({ id, version, balance: amount }))
        .min(1)
        .max(200),
    },
  ],
  'POST /cups/:id/round': [true, { version, winner: id.optional(), loser: id.optional() }],
  'POST /stations': [true, { name, kind: z.enum(['PS5', 'Pool']) }],
  'PATCH /stations/:id': [true, { name, active: z.boolean(), version }],
  'PATCH /settings': [true, { name, version, prices }],
  'POST /customers': [false, person],
  'PATCH /customers/:id': [true, { ...person, version }],
  'DELETE /customers/:id': [true, { version }],
  'POST /sessions': [false, { stationId: id, activity, waitingId: id.optional() }],
  'POST /sessions/:id/cancel': [false, { version }],
  'POST /sessions/:id/add-hour': [false, { version }],
  'POST /sessions/:id/matches': [false, { version, loser: loser.optional() }],
  'PATCH /matches/:id': [false, { version, loser }],
  'DELETE /matches/:id': [true, { version, reason }],
  'POST /sessions/:id/checkout': [
    false,
    {
      version,
      A: side.optional(),
      B: side.optional(),
      payer: id.nullable().optional(),
      payments: z.array(obj(payment)).max(10).optional(),
    },
  ],
  'POST /sessions/:id/reopen': [true, { version, reason }],
  'POST /bills/:id/payments': [false, { version, ...payment }],
  'POST /bills/:id/discounts': [true, { version, reason, amount }],
  'POST /payments/:id/reverse': [true, { version, reason }],
  'POST /cups': [
    true,
    { name, format: z.enum(['1v1', '2v2']), fee: amount, capacity: capacity.optional() },
  ],
  'PATCH /cups/:id': [true, { version, fee: amount, capacity: capacity.optional() }],
  'POST /cups/:id/registrations': [true, { version, ...roster }],
  'POST /expenses': [true, expense],
  'POST /expenses/:id/correct': [true, { ...expense, reason }],
}
export const routes = Object.keys(rules)
function validTeam(side, count) {
  requireThat(
    side.members.length === count &&
      new Set(side.members).size === count &&
      side.members.includes(side.payer),
    'Select the required players and a payer from this side.',
  )
}
function check(row, expected) {
  requireThat(row, 'Record not found.', 404)
  if (expected !== undefined)
    requireThat(
      row.version === expected,
      'Another change was saved. Refresh and review before trying again.',
      409,
    )
  return row
}
async function audit(c, u, action, record, from, to, why) {
  await one(
    c,
    'insert into audit_log(actor,action,record_id,before_data,after_data,reason) values($1,$2,$3,$4,$5,$6)',
    u.id,
    action,
    record,
    JSON.stringify(from),
    JSON.stringify(to),
    why,
  )
}
async function postPayment(c, u, bill, p) {
  return one(
    c,
    'insert into payments(bill_id,method,amount,actor) values($1,$2,$3,$4) returning *',
    bill,
    p.method,
    p.amount,
    u.id,
  )
}
async function checkout(c, u, s, b) {
  if (!b.A && !b.B) {
    requireThat(s.state === 'open' || s.single_bill, 'Check the bill payer.')
    b.A = { payer: b.payer ?? null, members: b.payer ? [b.payer] : [], payments: b.payments || [] }
    s.single_bill = true
  } else
    requireThat(!s.single_bill && b.A && b.B && !b.payments && b.payer === undefined, 'Select a payer.')
  const info = await sessionInfo(c, s)
  if (s.activity === PS5_HOUR) requireThat(s.single_bill, 'A rental uses one bill.')
  else requireThat(info.matches.length, 'Record a match before checkout.')
  requireThat(
    s.single_bill || !b.A.members.some((m) => b.B.members.includes(m)),
    'A player cannot play on both sides.',
  )
  // Fresh single bills need no prior financial history. Commit all related rows together.
  if (s.single_bill && s.state === 'open') {
    const gross = info.totals.A
    requireThat(gross >= sum(b.A.payments, (p) => p.amount), 'Payments cannot exceed the session total.')
    const bill = await one(
      c,
      `
      with created as (
        insert into bills(session_id,label,payer_id,gross,actor)
        select $1,'A',$2,$3,$4 where $2::uuid is null or exists(
          select from customers where id=$2)
        returning id,session_id,payer_id,actor
      ), member as (
        insert into side_members(session_id,label,customer_id) select session_id,'A',payer_id from created where payer_id is not null
      ), paid as (
        insert into payments(bill_id,method,amount,actor)
        select id,p.method,p.amount,actor from created cross join jsonb_to_recordset($5::jsonb) p(method text,amount int)
      ), finished as (
        update sessions set state='closed',closed_at=now(),single_bill=true,version=version+1
        where id in (select session_id from created)
      ) select id from created`,
      s.id,
      b.A.payer,
      gross,
      u.id,
      JSON.stringify(b.A.payments),
    )
    requireThat(bill, 'This customer is no longer active. Select another or use Walk-in.', 409)
    return { id: s.id, bills: [bill.id] }
  }
  const bills = []
  await one(c, 'delete from side_members where session_id=$1', s.id)
  for (const label of s.single_bill ? ['A'] : ['A', 'B']) {
    const side = b[label],
      gross = info.totals[label]
    if (!s.single_bill || side.payer)
      validTeam(side, !s.single_bill && s.activity === 'Pool 2v2' ? 2 : 1)
    for (const member of side.members) {
      const inserted = await one(
        c,
        'insert into side_members select $1,$2,id from customers where id=$3 returning customer_id',
        s.id,
        label,
        member,
      )
      requireThat(inserted, 'This customer is no longer active.', 409)
    }
    const prior = await one(
      c,
      'select * from bills where session_id=$1 and label=$2 and voided_at is null for update',
      s.id,
      label,
    )
    const old = prior && (await billInfo(c, prior.id))
    const committed = old ? old.paid + old.discount : 0
    requireThat(
      !old || !committed || old.payer_id === side.payer,
      'Existing payments or discounts cannot move to another player.',
      409,
    )
    requireThat(
      gross >= committed + sum(side.payments, (p) => p.amount),
      'Payments and discounts cannot exceed this side’s total.',
    )
    if (!gross && !old) continue
    let bill
    if (old) {
      bill = await one(
        c,
        `update bills set gross=case when $1::int>0 then $1 else gross end,payer_id=$2,
        payer_deleted=payer_deleted and $2::uuid is null,
        voided_at=case when $1=0 then now() end,version=version+1 where id=$3 returning *`,
        gross,
        side.payer,
        old.id,
      )
      await audit(c, u, 'Bill corrected', old.id, old, bill, 'Session reclosed after owner correction')
    } else {
      bill = await one(
        c,
        'insert into bills(session_id,label,payer_id,gross,actor) values($1,$2,$3,$4,$5) returning *',
        s.id,
        label,
        side.payer,
        gross,
        u.id,
      )
    }
    for (const p of side.payments) await postPayment(c, u, bill.id, p)
    if (gross) bills.push(bill.id)
  }
  if (s.state === 'reopened')
    await audit(
      c,
      u,
      'Session reclosed',
      s.id,
      info.members,
      { A: b.A.members, B: b.B?.members || [] },
      'Owner reclosed the session',
    )
  await one(
    c,
    "update sessions set state='closed',closed_at=now(),single_bill=$2,version=version+1 where id=$1",
    s.id,
    s.single_bill,
  )
  return { id: s.id, bills }
}

export function authorizeWrite(u, route) {
  requireThat(!rules[route][0] || u.role === 'owner', 'Only the owner can perform this action.', 403)
}
export async function write(c, u, route, key, input) {
  const [, schema] = rules[route],
    owner = u.role === 'owner'
  if (key) id.parse(key)
  const b = obj(schema).parse(input),
    q = (sql, ...params) => one(c, sql, ...params)
  switch (route) {
    case 'POST /waiting':
      return q(
        'insert into waiting(name,kind,actor) values ($1,$2,$3) returning *',
        b.name,
        b.kind,
        u.id,
      )
    case 'DELETE /waiting/:id':
      return check(await q('delete from waiting where id=$1 returning id', key))
    case 'POST /employees':
    case 'PATCH /employees/:id': {
      const reserved = await q('select app.is_owner_email($1) as owner', b.email)
      requireThat(!reserved.owner, 'That email is already in use.', 409)
      const secret = await employeeHash(b.password)
      if (route === 'POST /employees')
        return q(
          'insert into employee_logins(name,email,password_hash) values ($1,$2,$3) returning id,name,email',
          b.name,
          b.email,
          secret,
        )
      return check(
        await q(
          'update employee_logins set email=$1,password_hash=$2,token_hash=null,expires_at=null where id=$3 returning id,name,email',
          b.email,
          secret,
          key,
        ),
      )
    }
    case 'DELETE /employees/:id': {
      const employee = check(await q('delete from employee_logins where id=$1 returning id,name', key))
      await audit(c, u, 'Employee removed', key, employee, null, 'Owner removed employee access')
      return employee
    }
    case 'POST /settle':
      return payTogether(c, u, b)
    case 'POST /customers':
      return q('insert into customers(name,phone) values($1,$2) returning *', b.name, b.phone || null)
    case 'PATCH /customers/:id':
    case 'DELETE /customers/:id': {
      check(await q('select * from customers where id=$1 for update', key), b.version)
      if (route.startsWith('DELETE')) return q('delete from customers where id=$1 returning id', key)
      return q(
        'update customers set name=$1,phone=$2,version=version+1 where id=$3 returning *',
        b.name,
        b.phone || null,
        key,
      )
    }
    case 'POST /stations':
      return q('insert into stations(name,kind) values($1,$2) returning *', b.name, b.kind)
    case 'PATCH /stations/:id': {
      check(await q('select * from stations where id=$1 for update', key), b.version)
      if (!b.active)
        requireThat(
          !(await q("select id from sessions where station_id=$1 and state<>'closed'", key)),
          'Finish the session before deactivating this station.',
          409,
        )
      return q(
        'update stations set name=$1,active=$2,version=version+1 where id=$3 returning *',
        b.name,
        b.active,
        key,
      )
    }
    case 'PATCH /settings': {
      check(await q('select * from settings for update'), b.version)
      for (const [game, rate] of Object.entries(b.prices))
        await q('update prices set rate=$1 where activity=$2', rate, game)
      return q('update settings set name=$1,version=version+1 returning *', b.name)
    }
    case 'POST /sessions': {
      const st = check(await q('select * from stations where id=$1 for update', b.stationId))
      requireThat(
        st.active && typeof b.activity === 'string' && b.activity.startsWith(st.kind),
        'This game is unavailable at the selected station.',
      )
      if (b.waitingId)
        requireThat(
          await q('delete from waiting where id=$1 and kind=$2 returning id', b.waitingId, st.kind),
          'The waiting list changed or the station type is incorrect.',
          409,
        )
      const s = await q(
        `with created as (
          insert into sessions(station_id,activity,rate,actor)
          select $1,activity,rate,$3 from prices where activity=$2 returning *
        ), sides as (
          insert into session_sides select id,label from created cross join (values('A'),('B')) sides(label)
        ) select * from created`,
        st.id,
        b.activity,
        u.id,
      )
      requireThat(s, 'This price is unavailable. Refresh and try again.', 409)
      return s
    }
    case 'POST /sessions/:id/add-hour': {
      const s = check(await q('select * from sessions where id=$1 for update', key), b.version)
      requireThat(
        s.activity === PS5_HOUR && s.state === 'open',
        'Only an active PS5 rental can be extended.',
        409,
      )
      requireThat(
        (s.rental_hours + 1) * s.rate <= 2147483647,
        'Check out this rental before adding more time.',
        409,
      )
      return q(
        `update sessions set version=version+1, extra_hours=array_append(extra_hours,
          greatest(coalesce(extra_hours[cardinality(extra_hours)],opened_at)+interval '1 hour',clock_timestamp()))
          where id=$1 returning *`,
        key,
      )
    }
    case 'POST /sessions/:id/cancel': {
      const s = check(await q('select * from sessions where id=$1 for update', key), b.version)
      requireThat(s.activity !== PS5_HOUR || owner, 'Only the owner can cancel a rental.', 403)
      requireThat(
        s.state === 'open' &&
          !(await q('select 1 from matches where session_id=$1 and removed_at is null limit 1', key)),
        'Only an empty open session can be cancelled.',
        409,
      )
      const cancelled = await q(
        "update sessions set state='closed',cancelled_at=now(),closed_at=now(),version=version+1 where id=$1 returning *",
        key,
      )
      if (owner)
        await audit(
          c,
          u,
          'Session cancelled',
          key,
          s,
          cancelled,
          s.activity === PS5_HOUR ? 'PS5 rental cancelled' : 'No matches recorded',
        )
      return cancelled
    }
    case 'POST /sessions/:id/reopen': {
      const s = check(await q('select * from sessions where id=$1 for update', key), b.version)
      requireThat(!s.cancelled_at, 'Cancelled sessions cannot be reopened.', 409)
      requireThat(s.state === 'closed', 'The session is already open.', 409)
      const st = await q('select * from stations where id=$1 for update', s.station_id)
      requireThat(st.active, 'Activate this station before reopening.', 409)
      const updated = await q(
        "update sessions set state='reopened',closed_at=null, version=version+1 where id=$1 returning *",
        key,
      )
      await audit(c, u, 'Session reopened', key, s, updated, b.reason)
      return updated
    }
    case 'POST /sessions/:id/matches':
    case 'PATCH /matches/:id':
    case 'DELETE /matches/:id':
    case 'POST /sessions/:id/checkout': {
      const edit = route.includes('/matches/:id')
      const mid = edit
        ? check(await q('select session_id from matches where id=$1', key)).session_id
        : key
      const s = check(await q('select * from sessions where id=$1 for update', mid), b.version)
      requireThat(s.state !== 'closed', 'Session is closed.', 409)
      requireThat(owner || s.state !== 'reopened', 'Only the owner may edit a reopened session.', 403)
      if (route.endsWith('/checkout')) return checkout(c, u, s, b)
      requireThat(s.activity !== PS5_HOUR, 'Rentals count hours only.', 409)
      if (edit) {
        const old = check(await q('select * from matches where id=$1 and removed_at is null', key))
        const updated = b.loser
          ? await q('update matches set loser=$1 where id=$2 returning *', b.loser, key)
          : await q('update matches set removed_at=now() where id=$1 returning *', key)
        if (owner)
          await audit(
            c,
            u,
            b.loser ? 'Result corrected' : 'Match removed',
            key,
            old,
            updated,
            b.reason || 'Changed losing side',
          )
      } else {
        const updated = await q(
          `with added as (
            insert into matches(session_id,seq,loser,actor) select $1,coalesce(max(seq),0)+1,$2,$3 from matches where session_id=$1
          ) update sessions set version=version+1 where id=$1 returning *`,
          mid,
          b.loser ?? 'A',
          u.id,
        )
        return sessionInfo(c, updated)
      }
      return sessionInfo(
        c,
        await q('update sessions set version=version+1 where id=$1 returning *', mid),
      )
    }
    case 'POST /bills/:id/payments':
    case 'POST /bills/:id/discounts':
    case 'POST /payments/:id/reverse': {
      const p = route.endsWith('/reverse')
        ? check(await q('select * from payments where id=$1', key))
        : null
      const bid = p?.bill_id ?? key
      const source = check(await q('select session_id from bills where id=$1', bid))
      if (source.session_id) await q('select id from sessions where id=$1 for update', source.session_id)
      check(await q('select * from bills where id=$1 and voided_at is null for update', bid), b.version)
      const bill = await billInfo(c, bid)
      requireThat(!bill.frozen, 'Finish the owner correction first.', 409)
      if (!p) requireThat(b.amount <= bill.balance, 'Amount exceeds the outstanding balance.')
      if (p) {
        const reversal = await q(
          'insert into payment_reversals(payment_id,reason,actor) values($1,$2,$3) returning *',
          p.id,
          b.reason,
          u.id,
        )
        await audit(c, u, 'Payment reversed', p.id, p, reversal, b.reason)
      } else if (b.reason) {
        const d = await q(
          'insert into discounts(bill_id,amount,reason,actor) values($1,$2,$3,$4) returning *',
          bid,
          b.amount,
          b.reason,
          u.id,
        )
        await audit(c, u, 'Discount applied', bid, bill, d, b.reason)
      } else await postPayment(c, u, bid, b)
      await q('update bills set version=version+1 where id=$1', bid)
      return billInfo(c, bid)
    }
    case 'POST /cups':
      return q(
        'insert into cups(name,format,fee,capacity) values($1,$2,$3,$4) returning *',
        b.name,
        b.format,
        b.fee,
        b.capacity ?? null,
      )
    case 'POST /cups/:id/round':
      return cupAction(
        c,
        u,
        check(await q('select * from cups where id=$1 for update', key), b.version),
        b,
      )
    case 'PATCH /cups/:id':
    case 'POST /cups/:id/registrations': {
      const cup = check(await q('select * from cups where id=$1 for update', key), b.version)
      requireThat(!cup.round_no, 'This Cup has started.', 409)
      const count = (await q('select count(*)::int as n from cup_registrations where cup_id=$1', key)).n
      if (b.fee) {
        requireThat(!b.capacity || b.capacity >= count, 'Capacity is below current registrations.')
        return q(
          'update cups set fee=$1,capacity=coalesce($3,capacity),version=version+1 where id=$2 returning *',
          b.fee,
          key,
          b.capacity ?? null,
        )
      }
      requireThat(!cup.capacity || count < cup.capacity, 'This Cup is full.', 409)
      validTeam(b, cup.format === '1v1' ? 1 : 2)
      const entry = await q(
        'insert into cup_registrations(cup_id,fee,actor) values($1,$2,$3) returning *',
        key,
        cup.fee,
        u.id,
      )
      for (const member of z.array(id).parse(b.members))
        requireThat(
          await q(
            'insert into cup_members(registration_id,cup_id,customer_id) select $1,$2,id from customers where id=$3 returning customer_id',
            entry.id,
            key,
            member,
          ),
          'This customer is no longer active.',
          409,
        )
      return q(
        'insert into bills(registration_id,payer_id,gross,actor) values($1,$2,$3,$4) returning *',
        entry.id,
        b.payer,
        cup.fee,
        u.id,
      )
    }
    case 'POST /expenses':
      return q(
        'insert into expenses(description,amount,actor) values($1,$2,$3) returning *',
        b.description,
        b.amount,
        u.id,
      )
    case 'POST /expenses/:id/correct': {
      // Expenses are immutable. The unique replaces_id prevents concurrent corrections.
      const old = check(await q('select * from expenses where id=$1', key))
      const replacement = await q(
        'insert into expenses(description,amount,actor,replaces_id,reason,incurred_at) values($1,$2,$3,$4,$5,$6) returning *',
        b.description,
        b.amount,
        u.id,
        key,
        b.reason,
        old.incurred_at,
      )
      await audit(c, u, 'Expense corrected', key, old, replacement, b.reason)
      return replacement
    }
  }
}
