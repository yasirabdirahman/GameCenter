import { one, rows } from './db.js'
import { day, gameCharge, price, sum } from './pricing.js'

export const billSQL = `select b.*,case when b.payer_deleted then 'Deleted customer' else coalesce(c.name,'Walk-in') end as customer,coalesce(s.activity,'Pool Cup') activity,
  s.state='reopened' as frozen, s.rental_hours,
  coalesce((select sum(p.amount) from payments p left join payment_reversals r on r.payment_id=p.id
    where p.bill_id=b.id and r.payment_id is null),0)::int paid,
  coalesce((select sum(d.amount) from discounts d where d.bill_id=b.id),0)::int discount
  from bills b left join customers c on c.id=b.payer_id left join sessions s on s.id=b.session_id`
export function balance(b) {
  return { ...b, total: b.gross - b.discount, balance: b.gross - b.discount - b.paid }
}
export async function sessionInfo(c, s) {
  const { matches, members } = await one(
    c,
    `select
    (select json_agg(m order by seq) from matches m where session_id=$1 and removed_at is null) matches,
    (select json_agg(sm) from side_members sm where session_id=$1) members`,
    s.id,
  )
  return { ...s, ...price(s, matches || []), members: members || [] }
}
export async function billInfo(c, id) {
  const b = await one(c, billSQL + ' where b.id=$1', id)
  if (!b) return null
  const payments = await rows(
    c,
    `select p.*,r.posted_at reversed_at,r.reason,r.actor reversed_by from payments p
  left join payment_reversals r on r.payment_id=p.id where bill_id=$1 order by p.posted_at`,
    id,
  )
  const discounts = await rows(c, 'select * from discounts where bill_id=$1 order by posted_at', id)
  return { ...balance(b), payments, discounts }
}
const paymentEvents = `select p.bill_id,p.method,p.amount,p.posted_at from payments p
  union all select p.bill_id,p.method,-p.amount,r.posted_at from payments p join payment_reversals r on p.id=r.payment_id`
// RLS limits Cup rows to owners even when this statement is used for both roles.
export const snapshotSQL = `
    select (now() at time zone 'Africa/Mogadishu')::date::text today, (select row_to_json(t) from settings t) settings,
      (select json_object_agg(activity,rate) from prices) prices,
      (select json_agg(w order by created_at,id) from waiting w) waiting,
      (select json_agg(x order by name) from (select id,name,email,email is not null as ready from employee_logins) x) employees,
      (select json_agg(r order by created_at) from cup_results r) results,
      (select json_agg(st order by created_at,name) from stations st) stations,
      (select json_agg(c order by name) from customers c) customers,
      (select json_agg(t order by opened_at desc) from (
        select s.*,st.name from sessions s join stations st on st.id=s.station_id
        where s.cancelled_at is null) t) sessions,
      (select json_agg(m order by session_id,seq) from matches m where removed_at is null) matches,
      (select json_agg(m) from side_members m) members,
      (select json_agg(t order by created_at desc,reference desc) from (${billSQL} where b.voided_at is null) t) bills,
      (select json_object_agg(d,amount) from (
        select (posted_at at time zone 'Africa/Mogadishu')::date::text d,sum(amount) amount
        from (${paymentEvents}) events
        where posted_at >= ((now() at time zone 'Africa/Mogadishu')::date-1)::timestamp at time zone 'Africa/Mogadishu'
        and posted_at < ((now() at time zone 'Africa/Mogadishu')::date+1)::timestamp at time zone 'Africa/Mogadishu' group by 1
      ) totals) collections
      ,(select json_agg(c order by created_at desc) from cups c) cups,
      (select json_agg(t) from (select r.*,array_agg(m.customer_id) members from cup_registrations r
        join cup_members m on m.registration_id=r.id group by r.id) t) entries`
export async function dashboard(c, user) {
  return dashboardResult(await one(c, snapshotSQL), user)
}
export function dashboardResult(snapshot, user) {
  const owner = user.role === 'owner'
  const { settings, prices, today } = snapshot
  const yesterday = day(Date.parse(today) - 86400000)
  const stations = snapshot.stations || [],
    customers = snapshot.customers || [],
    sessions = snapshot.sessions || []
  const matches = snapshot.matches || [],
    members = snapshot.members || []
  const games = Object.groupBy(matches, (m) => m.session_id),
    players = Object.groupBy(members, (m) => m.session_id)
  for (const s of sessions)
    Object.assign(s, price(s, games[s.id] || []), { members: players[s.id] || [] })
  const bills = (snapshot.bills || []).map(balance)
  const out = {
    user,
    settings,
    prices,
    stations,
    customers,
    sessions,
    bills,
    today,
    waiting: snapshot.waiting || [],
    collected: Number(snapshot.collections?.[today] || 0),
    matchCount: matches.filter((m) => day(m.played_at) === today).length,
  }
  if (owner) {
    out.cups = snapshot.cups || []
    out.employees = snapshot.employees || []
    out.results = snapshot.results || []
    out.entries = snapshot.entries || []
    out.debt = sum(bills, (b) => b.balance)
    out.debtors = new Set(bills.filter((b) => b.balance && b.payer_id).map((b) => b.payer_id)).size
    out.walkInDebt = bills.filter((b) => b.balance && !b.payer_id).length
    out.previous = Number(snapshot.collections?.[yesterday] || 0)
  }
  return out
}
export async function report(c, { from, to }) {
  const range = (col) =>
    `${col} >= $1::date::timestamp at time zone 'Africa/Mogadishu' and ${col} < ($2::date+1)::timestamp at time zone 'Africa/Mogadishu'`
  const period = (sql) => rows(c, sql, from, to)
  const payments =
    await period(`select coalesce(s.activity,'Pool Cup') activity, p.method,sum(p.amount)::bigint amount
     from (${paymentEvents}) p join bills b on b.id=p.bill_id left join sessions s on s.id=b.session_id
     where ${range('p.posted_at')} group by 1,2`)
  const bills = (await rows(c, billSQL + ' where b.voided_at is null')).map(balance)
  const expenses = await period(`select * from expenses e where ${range('e.incurred_at')}
    and not exists(select 1 from expenses x where x.replaces_id=e.id) order by created_at desc`)
  // Keep the original session order when the date filter cuts through a free-game cycle.
  const plays = await period(`
    select * from (
      select s.id session_id, null::uuid registration_id, st.name station, s.activity, s.state,
        m.played_at, 'match' kind, s.rate,
        (select count(*)::int from matches g where g.session_id=s.id and g.removed_at is null and g.seq<=m.seq) position
      from matches m join sessions s on s.id=m.session_id join stations st on st.id=s.station_id
      where m.removed_at is null and s.cancelled_at is null and s.activity<>'PS5 1 hour' and ${range('m.played_at')}
      union all
      select s.id,null,st.name,s.activity,s.state,h.started,'hour',s.rate,h.n::int
      from sessions s join stations st on st.id=s.station_id
      cross join lateral unnest(array_prepend(s.opened_at,s.extra_hours)) with ordinality h(started,n)
      where s.activity='PS5 1 hour' and s.cancelled_at is null and ${range('h.started')}
      union all
      select null,r.id,c.name,'Pool Cup','closed',r.created_at,'entry',r.fee,0
      from cup_registrations r join cups c on c.id=r.cup_id where ${range('r.created_at')}
      union all
      select null,null,c.name,'Pool Cup','closed',r.created_at,'round',0,r.round_no
      from cup_results r join cups c on c.id=r.cup_id where r.loser_id is not null and ${range('r.created_at')}
    ) events order by played_at desc, position desc`)
  const balances = new Map()
  for (const bill of bills) {
    const id = bill.session_id || bill.registration_id
    balances.set(id, (balances.get(id) || 0) + bill.balance)
  }
  for (const p of plays) {
    p.amount = p.kind === 'match' ? gameCharge(p, p.position) : p.rate
    const id = p.session_id || p.registration_id
    p.status = !id ? 'Played' : p.state !== 'closed' ? 'Active' : balances.get(id) ? 'Due' : 'Paid'
  }
  const matches = plays.filter((p) => p.kind === 'match').length
  // Reconstruct the visible game number and count just before each removal.
  // Later additions and earlier removals must not change historical reports.
  const audit = await period(`
    select a.*, operator.name as operator_name, st.name as station, s.activity, s.rate,
      history.game_number, history.games_before, b.reference
    from audit_log a
    left join staff operator on operator.id=a.actor
    left join matches m on a.action in ('Match removed','Result corrected') and m.id=a.record_id
    left join payments p on a.action='Payment reversed' and p.id=a.record_id
    left join bills b on b.id=case when a.action in ('Bill corrected','Discount applied')
      then a.record_id else p.bill_id end
    left join sessions s on s.id=case when a.action in ('Session cancelled','Session reopened','Session reclosed')
      then a.record_id else coalesce(m.session_id,b.session_id) end
    left join stations st on st.id=s.station_id
    left join lateral (
      select (count(*) filter (where g.seq<=m.seq))::int game_number, count(*)::int games_before
      from matches g where g.session_id=m.session_id and g.played_at<=a.created_at
        and (g.removed_at is null or g.removed_at>=a.created_at)
    ) history on m.id is not null
    where ${range('a.created_at')} order by a.created_at desc, a.id`)
  for (const entry of audit) {
    if (entry.action === 'Match removed' && entry.games_before && entry.rate) {
      // Repricing shifts every later game down a slot, so the last slot's charge disappears.
      entry.charge_reduction = gameCharge(entry, entry.games_before)
    }
  }
  const collected = sum(payments, (p) => Number(p.amount))
  return {
    from,
    to,
    matches,
    plays,
    expenses,
    audit,
    collected,
    after: collected - sum(expenses, (e) => e.amount),
    debt: sum(bills, (b) => b.balance),
    billed: sum(
      bills.filter((b) => day(b.created_at) >= from && day(b.created_at) <= to),
      (b) => b.total,
    ),
    byMethod: group(payments, 'method'),
    byActivity: group(payments, 'activity'),
  }
}
function group(list, key) {
  const result = {}
  for (const item of list) result[item[key]] = (result[item[key]] || 0) + Number(item.amount)
  return result
}
