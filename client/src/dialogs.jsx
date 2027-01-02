import { useEffect, useLayoutEffect, useState, useRef } from 'react'
import { ArrowRight, Plus, Trash2, X, CheckCircle2 } from 'lucide-react'
import { useCenter, Empty, SearchBox, Bills, Status, date, cash, GameIcon, Duration } from './ui'
import { PS5_HOUR, PS5_DOUBLES, rentalEnd, activityLabel } from '../../shared/rental'
import { Settlement } from './operations'
import { api } from './api'

const methods = ['ZAAD', 'eDahab', 'Cash']
const titles = {
  employee: 'Add employee',
  employeeAccess: 'Set employee login',
  dismiss: 'Delete employee',
  dequeue: 'Remove from waiting list',
  settle: 'Pay multiple bills',
  result: 'Confirm Cup result',
  start: 'New session',
  cancel: 'Cancel session?',
  checkout: 'Checkout',
  newCustomer: 'Add customer',
  editCustomer: 'Edit customer',
  deleteCustomer: 'Delete customer',
  station: 'Station details',
  reopen: 'Reopen session',
  cup: 'Create Cup',
  entry: 'Register entry',
  fee: 'Cup size and entry fee',
  expense: 'Expense details',
  search: 'Search',
  receipt: 'Session closed',
  remove: 'Remove match',
  discount: 'Apply discount',
  reverse: 'Reverse payment',
  payment: 'Record payment',
  alerts: 'Activity',
  account: 'Account',
}
function Amount({
  value,
  change = undefined,
  max = 1000000000,
  name = 'amount',
  label = 'Amount · SLSH',
  min = 1,
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        inputMode="numeric"
        name={name}
        required
        min={min}
        max={max || 1000000000}
        {...(change ? { value, onChange: (e) => change(e.target.value) } : { defaultValue: value })}
      />
    </label>
  )
}
function Method({ value = undefined, change = undefined }) {
  return (
    <label>
      Method
      <select name="method" value={value} onChange={change}>
        {methods.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
    </label>
  )
}
function Pick({ value, change, ids = undefined, optional = false }) {
  const { data } = useCenter()
  return (
    <select
      aria-label={ids ? 'Bill payer' : 'Select customer'}
      required={!optional}
      value={value || ''}
      onChange={(e) => change(e.target.value)}
    >
      <option value="">{optional ? 'Walk-in (no customer)' : 'Select customer'}</option>
      {data.customers
        .filter((c) => !ids || ids.includes(c.id))
        .map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} {c.phone ? '· ' + c.phone : ''}
          </option>
        ))}
    </select>
  )
}
function Team({ count, team, set }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Pick
          key={i}
          value={team.members[i]}
          change={(v) => {
            const members = team.members.slice()
            members[i] = v
            set({
              ...team,
              members,
              payer: members.includes(team.payer) ? team.payer : members[0] || '',
            })
          }}
        />
      ))}
      {count === 2 && (
        <label>
          Bill payer
          <Pick value={team.payer} ids={team.members} change={(payer) => set({ ...team, payer })} />
        </label>
      )}
    </>
  )
}
function Checkout({ s }) {
  const { data: d, open, submit, busy } = useCenter()
  const single = s.state !== 'reopened' || s.single_bill
  function initial(label) {
    const members = s.members.filter((m) => m.label === label).map((m) => m.customer_id)
    return {
      members,
      payer:
        d.bills.find((b) => b.session_id === s.id && b.label === label)?.payer_id || members[0] || '',
      payments: [],
    }
  }
  const [teams, set] = useState(() => ({ A: initial('A'), B: initial('B') }))
  const [adding, add] = useState(false)
  const save = async (e) => {
    e.preventDefault()
    const r = await submit(
      '/sessions/' + s.id + '/checkout',
      single
        ? { version: s.version, payer: teams.A.payer || null, payments: teams.A.payments }
        : { version: s.version, ...teams },
      'Session closed',
    )
    if (r) open('receipt', r)
  }
  return (
    <>
      {adding ? (
        <form
          className="inset stack"
          onSubmit={async (e) => {
            e.preventDefault()
            const result = await submit(
              '/customers',
              Object.fromEntries(new FormData(e.currentTarget)),
              'Customer added',
            )
            if (result) {
              if (single) set({ ...teams, A: { ...teams.A, payer: result.id } })
              add(false)
            }
          }}
        >
          <Person />
          <button className="sub" disabled={busy}>
            Save customer
          </button>
          <button type="button" onClick={() => add(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button className="link inline" onClick={() => add(true)}>
          <Plus size={16} />
          Register a new customer
        </button>
      )}
      <form className="stack" onSubmit={save}>
        {(single ? ['A'] : ['A', 'B']).map((l) => {
          const t = teams[l],
            update = (v) => set({ ...teams, [l]: v })
          const bill = d.bills.find((b) => b.session_id === s.id && b.label === l)
          const gross = single ? s.totals.A + s.totals.B : s.totals[l]
          const due = gross - (bill ? bill.paid + bill.discount : 0)
          const remaining = due - t.payments.reduce((n, p) => n + Number(p.amount), 0)
          const payments = (next) => update({ ...t, payments: next })
          return (
            <section className="inset stack" key={l}>
              <div className="row">
                <h3>{single ? 'Customer (optional)' : 'Original bill ' + (l === 'A' ? 1 : 2)}</h3>
                <b>{cash(gross)}</b>
              </div>
              {single ? (
                <Pick optional value={t.payer} change={(payer) => update({ ...t, payer })} />
              ) : (
                <Team count={s.activity === 'Pool 2v2' ? 2 : 1} team={t} set={update} />
              )}
              {single && !t.payer && remaining > 0 && (
                <small>{cash(remaining)} unpaid. Keep the bill number to collect it later.</small>
              )}
              {bill && <small>Already paid or discounted · {cash(bill.paid + bill.discount)}</small>}
              {t.payments.map((p, i) => {
                const change = (fields) =>
                  payments(t.payments.map((x, j) => (i === j ? { ...x, ...fields } : x)))
                return (
                  <div className="fields pay" key={i}>
                    <Method value={p.method} change={(e) => change({ method: e.target.value })} />
                    <Amount
                      value={p.amount}
                      change={(v) => change({ amount: v === '' ? '' : Number(v) })}
                    />
                    <button
                      type="button"
                      className="icon"
                      aria-label="Remove payment"
                      onClick={() => payments(t.payments.filter((_, j) => i !== j))}
                    >
                      <X size={16} />
                    </button>
                  </div>
                )
              })}
              {due > 0 && (
                <div className="row">
                  <button
                    type="button"
                    className="link"
                    disabled={remaining <= 0 || t.payments.length >= 10}
                    onClick={() => payments([...t.payments, { amount: remaining, method: 'ZAAD' }])}
                  >
                    + Add payment
                  </button>
                  <b className={remaining < 0 ? 'owed' : ''}>{cash(remaining)} left</b>
                </div>
              )}
              {remaining < 0 && <span className="error">Payments exceed the total.</span>}
            </section>
          )
        })}
        <small>Add the money received. Any unpaid balance stays on the bill.</small>
        <button disabled={busy || adding} className="primary" aria-busy={busy}>
          {busy ? 'Saving…' : 'Confirm checkout'} · {cash(s.totals.A + s.totals.B)}
        </button>
      </form>
    </>
  )
}
function Live({ session }) {
  const { data, owner, open, submit, busy } = useCenter()
  const s = data.sessions.find((x) => x.id === session.id)
  if (!s || s.state === 'closed') return <Empty>This session has already closed.</Empty>
  const locked = !owner && s.state === 'reopened'
  if (s.activity === PS5_HOUR)
    return (
      <>
        <div className="stack inset">
          <div className="row">
            <h3>{activityLabel(s)}</h3>
            <b>{cash(s.totals.A)}</b>
          </div>
          <h2>
            <Duration session={s} />
          </h2>
          <span>Ends at {date(rentalEnd(s))}</span>
          <small>
            {s.rental_hours} × {cash(s.rate)} · One bill
          </small>
          {s.state === 'open' && (
            <button
              className="sub"
              aria-label="Add hour"
              disabled={busy}
              onClick={() =>
                submit('/sessions/' + s.id + '/add-hour', { version: s.version }, 'Hour added')
              }
            >
              <Plus size={16} /> Add hour · +{cash(s.rate)}
            </button>
          )}
        </div>
        {locked && <p>Owner correction in progress.</p>}
        <button className="primary" disabled={busy || locked} onClick={() => open('checkout', s)}>
          Checkout · {cash(s.totals.A)} <ArrowRight />
        </button>
        {owner && s.state === 'open' && (
          <button className="sub owed" disabled={busy} onClick={() => open('cancel', s)}>
            Cancel rental
          </button>
        )}
      </>
    )
  return (
    <>
      <div className="row">
        <span>
          {s.activity} · {cash(s.rate)} per match
        </span>
        <span className="tag green dot">Active</span>
      </div>
      <div className="stack inset">
        <div className="row">
          <span>Session total</span>
          <h3>{cash(s.totals.A + s.totals.B)}</h3>
        </div>
        <button
          className="primary"
          disabled={busy || locked}
          onClick={() => submit('/sessions/' + s.id + '/matches', { version: s.version }, 'Game added')}
        >
          <Plus size={18} /> {busy ? 'Saving…' : 'Add game'}
        </button>
        <small>Tap once when each game ends.</small>
      </div>
      {locked ? (
        <p>Owner correction in progress.</p>
      ) : (
        s.activity === 'PS5' && (
          <small>
            Every fourth match is free. Next free match · #{4 * Math.ceil((s.matches.length + 1) / 4)}
          </small>
        )
      )}
      <div>
        <h3>Matches ({s.matches.length})</h3>
        {!s.matches.length && <Empty>No games recorded yet.</Empty>}
        {s.matches.map((m, i) => (
          <div className="listrow" key={m.id}>
            <b className="grow">Game {i + 1}</b>
            {m.amount ? cash(m.amount) : <span className="tag green">Free</span>}
            {owner && (
              <button
                className="icon"
                title="Remove match"
                aria-label="Remove match"
                onClick={() => open('remove', { ...m, version: s.version })}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        ))}
      </div>
      {s.state === 'open' && !s.matches.length ? (
        <button className="sub owed" disabled={busy} onClick={() => open('cancel', s)}>
          Cancel session
        </button>
      ) : (
        <button
          className="primary"
          disabled={!s.matches.length || busy || locked}
          onClick={() => open('checkout', s)}
        >
          Checkout · {cash(s.totals.A + s.totals.B)}
          <ArrowRight />
        </button>
      )}
    </>
  )
}
function BillDetail({ bill }) {
  const { open, owner } = useCenter()
  const [b, set] = useState(/** @type {import('./models').Bill | null} */ (null)),
    [error, E] = useState(''),
    [retry, R] = useState(0)
  useEffect(() => {
    let current = true
    E('')
    api('/bills/' + bill.id)
      .then((v) => current && set(v))
      .catch((e) => current && E(e.message))
    return () => {
      current = false
    }
  }, [bill.id, retry])
  if (error)
    return (
      <div className="error">
        {error} <button onClick={() => R(retry + 1)}>Retry</button>
      </div>
    )
  if (!b) return <Empty>Loading bill…</Empty>
  return (
    <>
      <div className="row">
        <div>
          <h3>{b.customer}</h3>
          <small>
            {activityLabel(b)} · {date(b.created_at)}
          </small>
        </div>
        <Status bill={b} />
      </div>
      <section className="inset stack">
        {Object.entries({
          Charges: b.gross,
          Discounts: b.discount,
          Total: b.total,
          Paid: b.paid,
          Outstanding: b.balance,
        }).map(([label, n]) => (
          <div key={label} className="row">
            <span>{label}</span>
            <b>{cash(n)}</b>
          </div>
        ))}
      </section>
      {b.frozen ? (
        <p>Payments paused during owner correction.</p>
      ) : (
        b.balance > 0 && (
          <div className="fields">
            <button className="primary" onClick={() => open('payment', b)}>
              Record payment
            </button>
            {owner && (
              <button className="sub" onClick={() => open('discount', b)}>
                Apply discount
              </button>
            )}
          </div>
        )
      )}
      <h3>Payment history</h3>
      {!b.payments.length && !b.discounts.length && <Empty>No entries yet.</Empty>}
      {b.payments.map((p) => (
        <div className="listrow" key={p.id}>
          <div className="grow">
            <b>
              {p.method} · {cash(p.amount)}
            </b>
            <small>{date(p.posted_at)}</small>
            {p.reversed_at && (
              <small>
                Reversed {date(p.reversed_at)} · {p.reason}
              </small>
            )}
          </div>
          {owner && !p.reversed_at && !b.frozen && (
            <button className="link" onClick={() => open('reverse', { ...p, version: b.version })}>
              Reverse
            </button>
          )}
        </div>
      ))}
      {b.discounts.map((x) => (
        <div className="listrow" key={x.id}>
          Discount · {cash(x.amount)} · {x.reason}
        </div>
      ))}
    </>
  )
}
function Person({ v = { name: '', phone: '' } }) {
  return (
    <>
      <label>
        Name
        <input required name="name" maxLength={80} defaultValue={v.name} />
      </label>
      <label>
        Phone (optional)
        <input name="phone" type="tel" defaultValue={v.phone} />
      </label>
    </>
  )
}
function Editor({ kind, v }) {
  const { data: d, open, submit, busy, close } = useCenter()
  const available = d.stations.filter(
    (st) => st.active && !d.sessions.some((s) => s.station_id === st.id && s.state !== 'closed'),
  )
  const [game, setGame] = useState(v.kind || available[0]?.kind || 'PS5')
  const [pool, setPool] = useState('Pool 1v1')
  const [ps5, setPs5] = useState('PS5')
  const options = available.filter((x) => x.kind === game)
  const activity = game === 'PS5' ? ps5 : pool
  const [station, choose] = useState(v.id || options[0]?.id)
  const [format, setFormat] = useState(v.format || '1v1')
  const [team, setTeam] = useState({ members: [], payer: '' })
  const st = options.find((x) => x.id === station)
  const version = v.version
  const save = async (e) => {
    e.preventDefault()
    /** @type {Record<string, FormDataEntryValue | number>} */
    const body = Object.fromEntries(new FormData(e.currentTarget))
    for (const field of ['amount', 'fee', 'capacity'])
      if (field in body) body[field] = Number(body[field])
    const { id } = v
    const operations = {
      employee: ['/employees', body, 'Employee added'],
      employeeAccess: ['/employees/' + id, body, 'Login saved', 'PATCH'],
      dismiss: ['/employees/' + id, {}, 'Employee account deleted', 'DELETE'],
      dequeue: ['/waiting/' + id, {}, 'Removed from waiting list', 'DELETE'],
      result: [
        '/cups/' + id + '/round',
        { version, winner: v.winner, loser: v.loser },
        v.final ? 'Champion recorded' : 'Result saved',
      ],
      start: ['/sessions', { stationId: station, activity, waitingId: v.waitingId }, 'Session started'],
      cancel: ['/sessions/' + id + '/cancel', { version }, 'Session cancelled'],
      station: id
        ? [
            '/stations/' + id,
            { name: body.name, active: !!body.active, version },
            'Station updated',
            'PATCH',
          ]
        : ['/stations', body, 'Station added'],
      newCustomer: ['/customers', body, 'Customer registered'],
      editCustomer: ['/customers/' + id, { ...body, version }, 'Customer saved', 'PATCH'],
      deleteCustomer: ['/customers/' + id, { version }, 'Customer deleted', 'DELETE'],
      payment: ['/bills/' + id + '/payments', { ...body, version }, 'Payment recorded'],
      reverse: ['/payments/' + id + '/reverse', { ...body, version }, 'Payment reversed'],
      discount: ['/bills/' + id + '/discounts', { ...body, version }, 'Discount applied'],
      remove: ['/matches/' + id, { ...body, version }, 'Match removed', 'DELETE'],
      reopen: ['/sessions/' + id + '/reopen', { ...body, version }, 'Session reopened'],
      cup: ['/cups', body, 'Cup created'],
      fee: ['/cups/' + id, { ...body, version }, 'Entry fee saved', 'PATCH'],
      entry: ['/cups/' + id + '/registrations', { ...team, version }, 'Entry registered'],
      expense: [id ? '/expenses/' + id + '/correct' : '/expenses', body, 'Expense saved'],
    }
    const result = await submit(...operations[kind])
    if (!result) return
    if (['start', 'reopen'].includes(kind)) open('session', result)
    else if (['discount', 'payment', 'reverse', 'entry'].includes(kind)) open('bill', result)
    else close()
  }
  return (
    <form onSubmit={save} className="stack">
      {kind === 'employee' && (
        <label>
          Employee name
          <input name="name" maxLength={80} required />
        </label>
      )}
      {kind === 'employeeAccess' && <p>Update the login for {v.name}. This ends any open session.</p>}
      {['employee', 'employeeAccess'].includes(kind) && (
        <>
          <label>
            Employee email
            <input
              type="email"
              name="email"
              required
              maxLength={254}
              autoComplete="off"
              defaultValue={v.email || ''}
            />
          </label>
          <label>
            Employee password
            <input
              type="password"
              name="password"
              required
              minLength={12}
              maxLength={256}
              autoComplete="new-password"
              placeholder="At least 12 characters"
            />
          </label>
        </>
      )}
      {kind === 'dismiss' && (
        <p>
          Delete {v.name}’s account and end their access immediately? Their transaction history will be
          kept.
        </p>
      )}
      {kind === 'dequeue' && (
        <p>
          Remove {v.name} from the {v.kind} queue?
        </p>
      )}
      {kind === 'result' && (
        <p>
          {v.winning} {v.final ? 'wins the Cup' : 'advances'} and {v.out} is eliminated. This result is
          final.
        </p>
      )}
      {kind === 'cancel' && (
        <p>
          {v.activity === PS5_HOUR
            ? 'Cancel this rental without charging ' + cash(v.totals.A) + '?'
            : 'Release ' + v.name + ' without creating a bill? No games have been recorded.'}
        </p>
      )}
      {kind === 'start' && (
        <>
          {v.waitingId && <b>Next player · {v.name}</b>}
          <div className="game-options" role="group" aria-label="Game type">
            {['PS5', 'Pool'].map((k) => (
              <button
                type="button"
                key={k}
                disabled={!!v.waitingId && game !== k}
                aria-pressed={game === k}
                onClick={() => {
                  setGame(k)
                  choose(available.find((x) => x.kind === k)?.id || '')
                }}
              >
                <GameIcon game={k} />
                {k}
              </button>
            ))}
          </div>
          {game === 'PS5' && (
            <div className="game-options ps5-options" role="group" aria-label="PS5 pricing">
              <button type="button" aria-pressed={ps5 === 'PS5'} onClick={() => setPs5('PS5')}>
                1v1
              </button>
              <button
                type="button"
                aria-pressed={ps5 === PS5_DOUBLES}
                onClick={() => setPs5(PS5_DOUBLES)}
              >
                2v2
              </button>
              <button type="button" aria-pressed={ps5 === PS5_HOUR} onClick={() => setPs5(PS5_HOUR)}>
                1 hour
              </button>
            </div>
          )}
          {game === 'Pool' && (
            <div className="game-options" role="group" aria-label="Pool format">
              {['Pool 1v1', 'Pool 2v2'].map((k) => (
                <button type="button" key={k} aria-pressed={pool === k} onClick={() => setPool(k)}>
                  {k}
                </button>
              ))}
            </div>
          )}
          <div className="row">
            <b>{game === 'Pool' ? 'Pool table' : 'PS5 station'}</b>
            <small>
              {cash(d.prices[activity])} {activity === PS5_HOUR ? 'for 1 hour' : 'per game'}
            </small>
          </div>
          {!options.length ? (
            <Empty>
              {d.stations.some((x) => x.kind === game && x.active)
                ? 'All ' + game + ' stations are busy.'
                : 'No active ' + game + ' stations. Add one in Settings.'}
            </Empty>
          ) : (
            <>
              {!st && <span role="status">Select another available station</span>}
              <div className="game-options stations-choice" role="group" aria-label="Available stations">
                {options.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    aria-pressed={station === x.id}
                    onClick={() => choose(x.id)}
                  >
                    {x.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {kind === 'station' && (
        <>
          <label>
            Station name
            <input name="name" required defaultValue={v.name} />
          </label>
          {v.id ? (
            <label className="inline">
              <input type="checkbox" name="active" defaultChecked={v.active} />
              Enabled
            </label>
          ) : (
            <label>
              Type
              <select name="kind">
                <option>PS5</option>
                <option>Pool</option>
              </select>
            </label>
          )}
        </>
      )}
      {['newCustomer', 'editCustomer'].includes(kind) && <Person v={v} />}
      {kind === 'deleteCustomer' && (
        <p>
          Permanently delete {v.name}? Bills and payments will stay in reports as “Deleted customer”.
          This cannot be undone.
        </p>
      )}
      {kind === 'cup' && (
        <>
          <label>
            Cup name
            <input name="name" required />
          </label>
          <label>
            Format
            <select name="format" value={format} onChange={(e) => setFormat(e.target.value)}>
              <option>1v1</option>
              <option>2v2</option>
            </select>
          </label>
        </>
      )}
      {['cup', 'fee'].includes(kind) && (
        <>
          <Amount
            label={format === '1v1' ? 'Number of players' : 'Number of teams'}
            name="capacity"
            value={v.capacity || Math.max(8, d.entries.filter((x) => x.cup_id === v.id).length)}
            min={2}
            max={256}
          />
          <Amount label="Entry fee · SLSH" name="fee" value={v.fee} />
        </>
      )}
      {kind === 'entry' && (
        <>
          <p>
            {v.name} · {v.format} · {cash(v.fee)}
          </p>
          <Team count={v.format === '1v1' ? 1 : 2} team={team} set={setTeam} />
        </>
      )}
      {kind === 'expense' && (
        <>
          <label>
            Description
            <input required name="description" defaultValue={v.description} />
          </label>
          <Amount value={v.amount} />
        </>
      )}
      {kind === 'payment' && <Method />}
      {['payment', 'discount'].includes(kind) && (
        <>
          <p>Outstanding · {cash(v.balance)}</p>
          <Amount max={v.balance} value={kind === 'payment' ? v.balance : ''} />
        </>
      )}
      {kind === 'reverse' && (
        <p>
          Reverse {cash(v.amount)} received by {v.method}?
        </p>
      )}
      {(['reverse', 'discount', 'reopen', 'remove'].includes(kind) || (kind === 'expense' && v.id)) && (
        <label>
          Reason
          <input required name="reason" maxLength={300} />
        </label>
      )}
      <button className="primary" disabled={busy || (kind === 'start' && !st)}>
        {busy
          ? 'Saving…'
          : {
              employee: 'Save employee',
              employeeAccess: 'Save login',
              dismiss: 'Delete account',
              dequeue: 'Remove',
              result: 'Confirm result',
              start: 'Start session',
              cancel: 'Confirm cancellation',
              deleteCustomer: 'Confirm deletion',
              reverse: 'Confirm reversal',
              remove: 'Confirm removal',
              entry: 'Register and create bill',
              payment: 'Record payment',
            }[kind] || 'Save'}
      </button>
    </form>
  )
}

function Lookup() {
  const { data: d, open } = useCenter()
  const [q, set] = useState('')
  const list = [
    ...d.customers.map((c) => ['customer', c, c.name + ' ' + (c.phone || '')]),
    ...d.bills.map((b) => ['bill', b, '#GC-' + b.reference + ' · ' + b.customer]),
    ...d.sessions.filter((s) => s.state !== 'closed').map((s) => ['session', s, s.name]),
  ]
    .filter((r) => r[2].toLowerCase().includes(q.toLowerCase()))
    .slice(0, 12)
  return (
    <>
      <SearchBox autoFocus value={q} onChange={set} placeholder="Customers, bills or active sessions" />
      {!list.length && <Empty>No results found.</Empty>}
      {list.map(([type, v, text]) => (
        <button className="listrow" key={v.id} onClick={() => open(type, v)}>
          <b className="grow">{text}</b>
          <small>{type}</small>
        </button>
      ))}
    </>
  )
}
export function Dialog({ modal: { kind, v }, error }) {
  const { close, open, data: d, owner, signOut, busy } = useCenter()
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null))
  useLayoutEffect(() => {
    const element = dialog.current
    element.showModal()
    if (kind === 'search') element.querySelector('input')?.focus()
    return () => element.close()
  }, [kind])
  const list = d.bills.filter((b) => b.payer_id === v.id)
  const debt = list.reduce((n, b) => n + b.balance, 0)
  const title =
    kind === 'customer'
      ? v.name
      : kind === 'bill'
        ? 'Bill #GC-' + v.reference
        : kind === 'session'
          ? d.stations.find((st) => st.id === v.station_id)?.name
          : titles[kind]
  let content
  switch (kind) {
    case 'search':
      content = <Lookup />
      break
    case 'account':
      content = (
        <>
          <h3>{d.user.name}</h3>
          <small>
            {d.user.role} · {d.settings.name}
          </small>
          <button className="sub" onClick={signOut}>
            Sign out
          </button>
        </>
      )
      break
    case 'alerts':
      content = d.bills.slice(0, 6).map((b) => (
        <button key={b.id} className="listrow" onClick={() => open('bill', b)}>
          <span className="grow">
            Bill #GC-{b.reference} · {b.customer}
            <small>{date(b.created_at)}</small>
          </span>
          <Status bill={b} />
        </button>
      ))
      if (!content.length) content = <Empty>No activity yet.</Empty>
      break
    case 'checkout':
      content = <Checkout s={v} />
      break
    case 'session':
      content = <Live session={v} />
      break
    case 'bill':
      content = <BillDetail bill={v} />
      break
    case 'settle':
      content = <Settlement bills={v.bills} />
      break
    case 'customer':
      content = (
        <>
          <p>{v.phone || 'No phone number'}</p>
          <h3>Outstanding · {cash(debt)}</h3>
          {list.some((b) => b.balance && !b.frozen) && (
            <button
              className="primary"
              onClick={() =>
                open('settle', {
                  bills: list
                    .filter((b) => b.balance && !b.frozen)
                    .map((b) => ({ ...b, selected: true })),
                })
              }
            >
              Pay all outstanding bills
            </button>
          )}
          <Bills list={list} />
          {owner && debt > 0 && (
            <p className="owed" role="status">
              Cannot delete this customer. Outstanding balance: {cash(debt)}. Settle the balance first.
            </p>
          )}
          {owner && (
            <div className="row">
              <button className="sub" onClick={() => open('editCustomer', v)}>
                Edit customer
              </button>
              <button className="owed" disabled={debt > 0} onClick={() => open('deleteCustomer', v)}>
                Delete customer
              </button>
            </div>
          )}
        </>
      )
      break
    case 'receipt':
      content = (
        <>
          <p className="inline">
            <CheckCircle2 />
            Checkout complete. Station released.
          </p>
          {d.bills
            .filter((b) => v.bills.includes(b.id) && !b.payer_id)
            .map((b) => (
              <div key={b.id} className="inset stack">
                <b>Walk-in · #GC-{b.reference}</b>
                <span>
                  {b.balance
                    ? cash(b.balance) + ' due. Keep this number for later payment.'
                    : 'Paid in full'}
                </span>
              </div>
            ))}
          <Bills list={d.bills.filter((b) => v.bills.includes(b.id))} />
          <button className="primary" onClick={close}>
            Done
          </button>
        </>
      )
      break
    default:
      content = <Editor kind={kind} v={v} />
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current && !busy) close()
      }}
      aria-label={title}
    >
      <div className="stack dialogBody">
        <div className="row">
          <h2>{title}</h2>
          <button className="icon" disabled={busy} aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {content}
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
      </div>
    </dialog>
  )
}
