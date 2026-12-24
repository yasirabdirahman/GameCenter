import { asStaff, one } from '../server/db.js'
import { employeeHash, provision } from '../server/auth.js'
import { price } from '../server/pricing.js'
import { randomBytes } from 'node:crypto'

export async function seedPreview(db) {
  if (!db.local) throw Error('Fictional records require a local database')
  const accounts = {
    owner: { email: 'owner@preview.example', password: randomBytes(16).toString('hex') },
    employee: { email: 'employee@preview.example', password: randomBytes(16).toString('hex') },
  }
  const owner = await provision(db, { role: 'owner', name: 'Ahmed Ali', ...accounts.owner })
  await db.tx(async (c) => {
    await asStaff(c, owner.id)
    await one(
      c,
      'insert into employee_logins(name,email,password_hash) values($1,$2,$3)',
      'Sahra Omar',
      accounts.employee.email,
      await employeeHash(accounts.employee.password),
    )
  })
  await db.tx(async (c) => {
    const q = (sql, ...p) => one(c, sql, ...p)
    await c.query('set local search_path=app,public')
    const actor = (await q("select id from staff where role='owner'")).id
    const stations = [],
      people = []
    for (const label of [
      'PS5 01',
      'PS5 02',
      'PS5 03',
      'PS5 04',
      'PS5 05',
      'Pool 01',
      'Pool 02',
      'Pool 03',
    ]) {
      stations.push(
        (
          await q(
            'insert into stations(name,kind) values($1,$2) returning id',
            label,
            label.slice(0, -3),
          )
        ).id,
      )
    }
    for (const name of [
      'Abdi Hassan',
      'Yasir Mohamed',
      'Khalid Omar',
      'Ibrahim Ahmed',
      'Hodan Yusuf',
      'Hamza Ali',
      'Amina Farah',
      'Said Jama',
      'Omar Ismail',
      'Ahmed Nur',
    ])
      people.push((await q('insert into customers(name) values($1) returning id', name)).id)
    const ago = (m) => new Date(Date.now() - m * 60000)
    async function session(i, minutes, n, closed, j) {
      const activity = i < 5 ? 'PS5' : i === 6 ? 'Pool 2v2' : 'Pool 1v1',
        rate = i === 6 ? 4000 : 3000
      const s = await q(
        'insert into sessions(station_id,activity,rate,state,opened_at,closed_at,actor) values($1,$2,$3,$4,$5,$6,$7) returning *',
        stations[i],
        activity,
        rate,
        closed ? 'closed' : 'open',
        ago(minutes),
        closed ? ago(minutes - n * 5) : null,
        actor,
      )
      await q("insert into session_sides values($1,'A'),($1,'B')", s.id)
      const matches = []
      for (let seq = 1; seq <= n; seq++) {
        const loser = closed ? 'A' : seq % 2 === 0 ? 'B' : 'A'
        matches.push({ loser })
        await q(
          'insert into matches(session_id,seq,loser,actor,played_at) values($1,$2,$3,$4,$5)',
          s.id,
          seq,
          loser,
          actor,
          ago(minutes - seq * 5),
        )
      }
      if (!closed) return
      const gross = price(s, matches).totals.A
      for (let k = 0; k < (i === 6 ? 4 : 2); k++)
        await q(
          'insert into side_members values($1,$2,$3)',
          s.id,
          k % 2 ? 'B' : 'A',
          people[(j + k) % 10],
        )
      const bill = await q(
        "insert into bills(session_id,label,payer_id,gross,actor,created_at) values($1,'A',$2,$3,$4,$5) returning *",
        s.id,
        people[j % 10],
        gross,
        actor,
        s.closed_at,
      )
      const paid = [1, 4, 8].includes(j) ? gross - 3000 : j === 3 || j === 7 ? 0 : gross
      if (paid)
        await q(
          'insert into payments(bill_id,amount,method,actor,posted_at) values($1,$2,$3,$4,$5)',
          bill.id,
          paid,
          ['ZAAD', 'Cash', 'eDahab'][j % 3],
          actor,
          s.closed_at,
        )
    }
    for (const [j, i] of [1, 5, 3, 6, 2, 0, 4, 7, 6, 3, 1, 5, 7, 3, 0, 1].entries())
      await session(
        i,
        (j < 10 ? 8 + j * 28 : 1480 + (j - 10) * 37) + 5 * ((j % 3) + 3),
        (j % 3) + 3,
        true,
        j,
      )
    for (const [i, m, n] of [
      [0, 42, 5],
      [2, 27, 3],
      [3, 17, 2],
      [5, 23, 3],
      [6, 55, 6],
    ])
      await session(i, m, n, false)
  })
  return accounts
}
