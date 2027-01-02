import { Tournament } from './operations'
import { PS5_HOUR, PS5_DOUBLES, activityLabel } from '../../shared/rental'
import { useState, useEffect } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Plus, ChevronRight, Pencil, RotateCcw } from 'lucide-react'
import {
  useCenter,
  Avatar,
  GameIcon,
  Empty,
  Bills,
  Tabs,
  SearchBox,
  Stations,
  Status,
  date,
  cash,
} from './ui'
import { api } from './api'
export function Sessions() {
  const { data: d, open, owner } = useCenter()
  const closed = d.sessions.filter((s) => s.state === 'closed')
  return (
    <>
      <Stations />
      <section className="card panel">
        <h2>Completed sessions</h2>
        {!closed.length && <Empty>Completed sessions will appear here.</Empty>}
        {closed.map((s) => (
          <div key={s.id} className="listrow">
            <GameIcon game={s.activity} />
            <div className="grow">
              <b>{s.name}</b>
              <small>
                {activityLabel(s)} · {date(s.closed_at)}
              </small>
            </div>
            <div>
              {s.activity !== PS5_HOUR && s.matches.length + ' matches'}
              <small>{cash(s.totals.A + s.totals.B)}</small>
            </div>
            {owner && (
              <button className="sub" onClick={() => open('reopen', s)}>
                <RotateCcw size={15} />
                Reopen
              </button>
            )}
          </div>
        ))}
      </section>
    </>
  )
}
export function Customers() {
  const { data, open } = useCenter()
  const balances = new Map()
  for (const b of data.bills)
    if (b.payer_id) balances.set(b.payer_id, (balances.get(b.payer_id) || 0) + b.balance)
  const [query, set] = useState('')
  const list = data.customers.filter((c) =>
    (c.name + ' ' + (c.phone || '')).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <section className="card panel">
      <div className="sectionHead">
        <SearchBox value={query} onChange={set} placeholder="Search by name or phone" />
      </div>
      {!list.length && (
        <Empty>{query ? 'No matching customers.' : 'Register your first customer.'}</Empty>
      )}
      {list.map((c) => {
        const balance = balances.get(c.id) || 0
        return (
          <button key={c.id} className="listrow" onClick={() => open('customer', c)}>
            <Avatar name={c.name} />
            <div className="grow">
              <b>{c.name}</b>
              <small>{c.phone || 'No phone number'}</small>
            </div>
            <span className={balance ? 'owed' : 'muted'}>
              {balance ? cash(balance) + ' due' : 'No debt'}
            </span>
            <ChevronRight size={16} />
          </button>
        )
      })}
    </section>
  )
}
export function BillPage() {
  const { data, open } = useCenter()
  const [query, set] = useState('')
  const params = useSearchParams(),
    router = useRouter()
  const tab = params.get('status') || 'All'
  const list = data.bills.filter(
    (b) =>
      (tab === 'All' || (tab === 'Paid' ? !b.balance : b.balance > 0)) &&
      ('#GC-' + b.reference + ' ' + b.customer).toLowerCase().includes(query.toLowerCase().trim()),
  )
  return (
    <section className="panel card">
      <div className="sectionHead">
        <SearchBox value={query} onChange={set} placeholder="Bill ID or customer" />
        <Tabs
          items={['All', 'Outstanding', 'Paid']}
          value={tab}
          onChange={(status) =>
            router.push('/bills?status=' + encodeURIComponent(status), { scroll: false })
          }
        />
      </div>
      {list.some((b) => b.balance && !b.frozen) && (
        <button
          className="sub payMultiple"
          onClick={() => open('settle', { bills: list.filter((b) => b.balance && !b.frozen) })}
        >
          Pay multiple bills
        </button>
      )}
      <Bills list={list} />
    </section>
  )
}
export function Cups() {
  const { data: d, open } = useCenter()
  if (!d.cups.length) return <Empty>Create an 8-ball Cup to register players.</Empty>
  return d.cups.map((c) => {
    const entries = d.entries.filter((e) => e.cup_id === c.id)
    return (
      <section key={c.id} className="panel card">
        <div className="sectionHead">
          <div>
            <h2>{c.name}</h2>
            <p>
              8-ball · {c.format} · {cash(c.fee)} per entry
            </p>
          </div>
          {!c.round_no && (
            <div className="inline">
              <button className="sub" onClick={() => open('fee', c)}>
                Edit fee
              </button>
              <button
                className="primary"
                disabled={!!c.capacity && entries.length >= c.capacity}
                onClick={() => open('entry', c)}
              >
                <Plus />
                Register
              </button>
            </div>
          )}
        </div>
        <Tournament key={c.version} cup={c} entries={entries} />
        {!entries.length && <Empty>No entrants yet.</Empty>}
        {entries.map((e) => {
          const bill = d.bills.find((b) => b.registration_id === e.id)
          return (
            <button className="listrow" key={e.id} onClick={() => open('bill', bill)}>
              <div className="grow">
                <b>
                  {e.members
                    .map((id) => d.customers.find((x) => x.id === id)?.name || 'Deleted player')
                    .join(' & ')}
                </b>
                <small>
                  {e.eliminated_round
                    ? 'Eliminated · Round ' + e.eliminated_round
                    : c.champion_id === e.id
                      ? 'Champion'
                      : c.round_no
                        ? 'Round ' + e.round_no
                        : 'Registered'}{' '}
                  · {cash(e.fee)}
                </small>
              </div>
              <span>{cash(bill.balance)} due</span>
              <Status bill={bill} />
            </button>
          )
        })}
      </section>
    )
  })
}
export function Settings() {
  const { data: d, open, submit, busy } = useCenter()
  const [initial, setInitial] = useState(d.settings)
  const [name, setName] = useState(initial.name),
    [prices, set] = useState(d.prices)
  return (
    <>
      <form
        className="panel card stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const result = await submit(
            '/settings',
            { name, prices, version: initial.version },
            'Settings saved',
            'PATCH',
          )
          if (result) setInitial(result)
        }}
      >
        <h2>Center details</h2>
        <label>
          Center name
          <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="fields">
          {['PS5', PS5_DOUBLES, PS5_HOUR, 'Pool 1v1', 'Pool 2v2'].map((k) => (
            <label key={k}>
              {k === 'PS5' ? 'PS5 per game' : k} · SLSH
              <input
                type="number"
                min="1"
                required
                value={prices[k]}
                onChange={(e) => set({ ...prices, [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        <small>Updated prices apply to new sessions.</small>
        <div>
          <button disabled={busy} className="primary">
            Save changes
          </button>
        </div>
      </form>
      <section className="card panel">
        <div className="sectionHead">
          <h2>Stations and tables</h2>
          <button className="sub" onClick={() => open('station')}>
            <Plus />
            Add station
          </button>
        </div>
        {d.stations.map((st) => (
          <button className="listrow" key={st.id} onClick={() => open('station', st)}>
            <GameIcon game={st.kind} />
            <b className="grow">{st.name}</b>
            <span>{st.active ? 'Enabled' : 'Inactive'}</span>
            <Pencil size={16} />
          </button>
        ))}
        {!d.stations.length && <Empty>Add your first PS5 station or pool table.</Empty>}
      </section>
    </>
  )
}
/** @param {{ entry: import('./models').Report['audit'][number] }} props */
function Correction({ entry }) {
  const { action, before_data: before, after_data: after } = entry
  const removed = action === 'Match removed'
  const context = [
    entry.activity,
    entry.station,
    entry.game_number ? 'Game ' + entry.game_number : null,
    entry.reference ? '#GC-' + entry.reference : null,
    before?.name,
  ]
    .filter(Boolean)
    .join(' · ')
  const facts = [
    [removed ? 'Removed by' : 'Updated by', entry.operator_name || 'Staff member'],
    ['Reason', entry.reason],
  ]
  if (before?.played_at) facts.push(['Played', date(before.played_at)])
  if (removed && entry.games_before) {
    facts.push(['Session games', entry.games_before + ' → ' + (entry.games_before - 1)])
    if (entry.charge_reduction != null) facts.push(['Charge reduction', cash(entry.charge_reduction)])
  }
  if (action === 'Result corrected' && before?.loser && after?.loser)
    facts.push(['Losing side', before.loser + ' → ' + after.loser])
  if (action === 'Payment reversed' && before?.amount != null)
    facts.push(['Reversed', [cash(before.amount), before.method].filter(Boolean).join(' · ')])
  if (action === 'Discount applied' && after?.amount != null)
    facts.push(['Discount', cash(after.amount)])
  if (action === 'Bill corrected' && before?.gross != null && after?.gross != null)
    facts.push([
      'Bill amount',
      cash(before.gross) + ' → ' + (after.voided_at ? 'Voided' : cash(after.gross)),
    ])
  if (action === 'Expense corrected' && before?.amount != null && after?.amount != null)
    facts.push(
      ['Original expense', before.description + ' · ' + cash(before.amount)],
      ['Corrected expense', after.description + ' · ' + cash(after.amount)],
    )
  return (
    <details className="correction">
      <summary>
        <span className="grow">
          <b>{action}</b>
          {context && <small>{context}</small>}
        </span>
        <time dateTime={entry.created_at}>{date(entry.created_at)}</time>
        <ChevronRight size={17} aria-hidden="true" />
      </summary>
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

function PlayHistory({ plays }) {
  const groups = Object.groupBy(plays, (p) => {
    if (p.kind === 'hour') return 'PS5 · Rental hours'
    if (p.kind === 'round') return 'Cup matches'
    if (p.kind === 'entry') return 'Cup entries'
    return p.activity + ' · Matches'
  })
  return (
    <section className="card panel">
      <h2>Play history</h2>
      <small>
        By play time, including active and unpaid sessions. Prices before discounts. Payment status is
        for the whole bill.
      </small>
      {!plays.length && <Empty>No activity in this period.</Empty>}
      {Object.entries(groups).map(([label, events]) => (
        <details key={label} className="play-group">
          <summary>
            <b>
              {label} ({events.length})
            </b>
            <span>{cash(events.reduce((total, p) => total + p.amount, 0))}</span>
          </summary>
          {events.map((p, i) => (
            <div className="listrow" key={i}>
              <div className="grow">
                <b>{p.station}</b>
                <small>
                  {date(p.played_at)} ·{' '}
                  {p.kind === 'entry'
                    ? 'Entry'
                    : { hour: 'Hour', match: 'Match', round: 'Round' }[p.kind] + ' #' + p.position}
                </small>
              </div>
              <div>
                {p.amount
                  ? cash(p.amount)
                  : p.kind === 'match' && p.activity === 'PS5'
                    ? 'Free'
                    : 'Included'}
                <small>{p.status}</small>
              </div>
            </div>
          ))}
        </details>
      ))}
    </section>
  )
}

export function Reports() {
  const { data, open } = useCenter()
  const [from, F] = useState(data.today),
    [to, T] = useState(data.today),
    [r, set] = useState(/** @type {import('./models').Report | null} */ (null)),
    [error, E] = useState(''),
    [retry, R] = useState(0)
  useEffect(() => {
    let alive = true
    E('')
    set(null)
    api('/reports?from=' + from + '&to=' + to)
      .then((x) => alive && set(x))
      .catch((e) => alive && E(e.message))
    return () => {
      alive = false
    }
  }, [from, to, data, retry])
  return (
    <>
      <div className="inline wrap">
        <label>
          From
          <input type="date" value={from} onChange={(e) => F(e.target.value)} />
        </label>
        <label>
          Through
          <input type="date" value={to} onChange={(e) => T(e.target.value)} />
        </label>
        <small>Somalia time</small>
      </div>
      {error ? (
        <div className="error">
          {error} <button onClick={() => R(retry + 1)}>Retry</button>
        </div>
      ) : !r ? (
        <Empty>Loading report…</Empty>
      ) : (
        <>
          <div className="summary">
            {Object.entries({
              Billed: cash(r.billed),
              Collections: cash(r.collected),
              Expenses: cash(r.collected - r.after),
              'After expenses': cash(r.after),
              Matches: r.matches,
              'Current debt · all dates': cash(r.debt),
            }).map(([k, v]) => (
              <div className="card panel" key={k}>
                {k}
                <h2>{v}</h2>
              </div>
            ))}
          </div>
          <PlayHistory plays={r.plays} />
          <div className="fields">
            {Object.entries({
              'Collections by method': r.byMethod,
              'Collections by activity': r.byActivity,
            }).map(([label, totals]) => (
              <section className="card panel" key={label}>
                <h2>{label}</h2>
                {Object.entries(totals).map(([key, value]) => (
                  <div key={key} className="listrow">
                    <span className="grow">{key}</span>
                    {cash(value)}
                  </div>
                ))}
                {!Object.keys(totals).length && <Empty>No collections in this period.</Empty>}
              </section>
            ))}
          </div>
          <section className="panel card">
            <h2>Expenses</h2>
            {r.expenses.map((x) => (
              <button className="listrow" key={x.id} onClick={() => open('expense', x)}>
                <div className="grow">
                  {x.description}
                  <small>{date(x.incurred_at)}</small>
                </div>
                {cash(x.amount)} <Pencil size={16} />
              </button>
            ))}
            {!r.expenses.length && <Empty>No expenses in this period.</Empty>}
          </section>
          <section className="panel card">
            <h2>Correction history</h2>
            {r.audit.map((x) => (
              <Correction key={x.id} entry={x} />
            ))}
            {!r.audit.length && <Empty>No corrections in this period.</Empty>}
          </section>
        </>
      )}
    </>
  )
}
