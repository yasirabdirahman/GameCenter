import { randomUUID } from 'node:crypto'
import { one, rows, requireThat } from './db.js'
import { billSQL, balance } from './queries.js'

export async function payTogether(c, user, b) {
  const ids = b.items.map((i) => i.id)
  requireThat(new Set(ids).size === ids.length, 'Each bill must appear once.')
  // Use the same lock order as individual payments and owner corrections.
  await c.query(
    'select id from sessions where id in (select session_id from bills where id=any($1::uuid[])) order by id for update',
    [ids],
  )
  await c.query('select id from bills where id=any($1::uuid[]) order by id for update', [ids])
  const bills = (
    await rows(c, billSQL + ' where b.id=any($1::uuid[]) and b.voided_at is null', ids)
  ).map(balance)
  const expected = new Map(b.items.map((i) => [i.id, i]))
  requireThat(
    bills.length === ids.length &&
      bills.every((row) => {
        const item = expected.get(row.id)
        return (
          item.version === row.version && item.balance === row.balance && row.balance > 0 && !row.frozen
        )
      }),
    'A bill has changed. Review the balances before paying.',
    409,
  )
  requireThat(
    new Set(bills.map((row) => row.payer_id).filter(Boolean)).size <= 1,
    'Choose bills for just one customer.',
  )
  const group = randomUUID()
  await c.query(
    `insert into payments(bill_id,method,amount,actor,payment_group)
    select id,$2,balance,$3,$4 from jsonb_to_recordset($1::jsonb) x(id uuid,balance int)`,
    [JSON.stringify(b.items), b.method, user.id, group],
  )
  await c.query('update bills set version=version+1 where id=any($1::uuid[])', [ids])
  return { group, bills: ids, amount: bills.reduce((total, row) => total + row.balance, 0) }
}

export async function cupAction(c, u, cup, b) {
  const id = cup.id,
    round = cup.round_no
  const active = await rows(
    c,
    'select id,round_no from cup_registrations where cup_id=$1 and eliminated_round is null order by created_at,id',
    id,
  )
  if (!round) {
    requireThat(
      cup.capacity && active.length === cup.capacity && !b.winner && !b.loser,
      'Fill all places before starting the Cup.',
      409,
    )
    return one(c, 'update cups set round_no=1,version=version+1 where id=$1 returning *', id)
  }
  const playing = active.filter((p) => p.round_no === round).map((p) => p.id)
  requireThat(
    !cup.champion_id && playing.includes(b.winner) && playing.includes(b.loser) && b.winner !== b.loser,
    'Select two different competitors in the current round.',
    409,
  )
  const record = (winner, loser) =>
    one(
      c,
      'insert into cup_results(cup_id,round_no,winner_id,loser_id,actor) values($1,$2,$3,$4,$5)',
      id,
      round,
      winner,
      loser,
      u.id,
    )
  await record(b.winner, b.loser)
  const advancing = [b.winner]
  if (playing.length === 3) {
    const bye = playing.find((p) => p !== b.winner && p !== b.loser)
    await record(bye, null)
    advancing.push(bye)
  }
  await c.query(
    `update cup_registrations set eliminated_round=case when id=$1 then $2::int end,
      round_no=round_no+case when id=$1 then 0 else 1 end where cup_id=$3 and (id=$1 or id=any($4::uuid[]))`,
    [b.loser, round, id, advancing],
  )
  const champion = active.length === 2 ? b.winner : null
  return one(
    c,
    'update cups set champion_id=$1,round_no=$2,version=version+1 where id=$3 returning *',
    champion,
    !champion && playing.length <= 3 ? round + 1 : round,
    id,
  )
}
