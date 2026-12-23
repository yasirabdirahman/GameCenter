import { useState } from 'react'
import { Trophy, Trash2, Plus } from 'lucide-react'
import { useCenter, Empty, Avatar, GameIcon, date, cash } from './ui'

export function PinInput({ login = false }) {
  return (
    <label>
      6-digit PIN
      <input
        name="pin"
        type="password"
        inputMode="numeric"
        autoComplete={login ? 'current-password' : 'new-password'}
        pattern="[0-9]{6}"
        minLength={6}
        maxLength={6}
        required
      />
    </label>
  )
}

export function Employees() {
  const { data, open } = useCenter()
  return (
    <section className="panel card">
      <h2>Employee access</h2>
      <p>Each employee signs in with a unique six-digit PIN. Resetting a PIN signs them out.</p>
      {!data.employees.length && <Empty>No employees yet.</Empty>}
      {data.employees.map((x) => (
        <div className="listrow staffRow" key={x.id}>
          <Avatar name={x.name} />
          <div className="grow">
            <b>{x.name}</b>
            <small>{x.ready ? 'PIN enabled' : 'Needs a PIN'}</small>
          </div>
          <button className="sub" onClick={() => open('employeePin', x)}>
            {x.ready ? 'Reset PIN' : 'Set PIN'}
          </button>
          <button
            className="icon owed"
            aria-label={'Delete ' + x.name}
            onClick={() => open('dismiss', x)}
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
    </section>
  )
}

function Queue({ kind }) {
  const { data, submit, open, busy } = useCenter()
  const waiting = data.waiting.filter((x) => x.kind === kind)
  const [name, set] = useState('')
  async function add(e) {
    e.preventDefault()
    if (await submit('/waiting', { name, kind }, name.trim() + ' added to ' + kind)) set('')
  }
  return (
    <section className="card panel" aria-label={kind + ' queue'}>
      <div className="sectionHead">
        <div className="inline">
          <GameIcon game={kind} />
          <h2>{kind}</h2>
        </div>
        <span className="tag">{waiting.length} waiting</span>
      </div>
      <form className="inline" onSubmit={add}>
        <input
          aria-label={kind + ' player name'}
          placeholder="Player name"
          value={name}
          maxLength={80}
          required
          disabled={busy}
          onChange={(e) => set(e.target.value)}
        />
        <button className="primary" disabled={busy || !name.trim()}>
          <Plus />
          Add
        </button>
      </form>
      {!waiting.length && <Empty>No one waiting for {kind}.</Empty>}
      {waiting.map((x, i) => (
        <div key={x.id} className="listrow staffRow">
          <b className="place">{i + 1}</b>
          <div className="grow">
            <b>{x.name}</b>
            <small>{date(x.created_at)}</small>
          </div>
          <button className="sub" onClick={() => open('start', { waitingId: x.id, kind, name: x.name })}>
            Start
          </button>
          <button
            className="icon owed"
            aria-label={'Remove ' + x.name}
            onClick={() => open('dequeue', x)}
          >
            <Trash2 size={17} />
          </button>
        </div>
      ))}
    </section>
  )
}

export function Waiting() {
  return (
    <div className="queueGrid">
      <Queue kind="Pool" />
      <Queue kind="PS5" />
    </div>
  )
}

export function Tournament({ cup, entries }) {
  const { data, open, submit, busy } = useCenter()
  const active = entries.filter((e) => !e.eliminated_round)
  const current = active.filter((e) => e.round_no === cup.round_no)
  const [pair, setPair] = useState(['', ''])
  const first = current.find((e) => e.id === pair[0]) || current[0]
  const second = current.find((e) => e.id === pair[1] && e !== first) || current.find((e) => e !== first)
  const names = new Map(
    entries.map((e) => [
      e.id,
      e.members.map((id) => data.customers.find((x) => x.id === id)?.name).join(' & '),
    ]),
  )
  const results = data.results.filter((r) => r.cup_id === cup.id)
  function decide(winner, loser) {
    open('result', {
      ...cup,
      winner: winner.id,
      loser: loser.id,
      winning: names.get(winner.id),
      out: names.get(loser.id),
      final: active.length === 2,
    })
  }
  if (!cup.round_no)
    return (
      <div className="row inset">
        <b>
          {entries.length} {cup.capacity ? ' / ' + cup.capacity : ''}{' '}
          {cup.format === '1v1' ? 'players' : 'teams'}
        </b>
        {cup.capacity ? (
          <button
            className="sub"
            disabled={busy || entries.length !== cup.capacity}
            onClick={() => submit('/cups/' + cup.id + '/round', { version: cup.version }, 'Cup started')}
          >
            Start Cup
          </button>
        ) : (
          <button className="sub" onClick={() => open('fee', cup)}>
            Set size
          </button>
        )}
      </div>
    )
  return (
    <div className="inset stack">
      {cup.champion_id ? (
        <h3 className="inline">
          <Trophy size={21} />
          Champion · {names.get(cup.champion_id)}
        </h3>
      ) : (
        <>
          <div className="row">
            <h3>{active.length === 2 ? 'Final' : 'Round ' + cup.round_no}</h3>
            <small>{current.length} left to play</small>
          </div>
          <div className="pairGrid">
            {[first, second].map((player, i) => {
              const opponent = i ? first : second
              return (
                <div key={i} className="stack">
                  <select
                    aria-label={'Competitor ' + (i + 1)}
                    value={player.id}
                    onChange={(e) => {
                      const id = e.target.value
                      const next = [first.id, second.id]
                      if (id === opponent.id) next[1 - i] = player.id
                      next[i] = id
                      setPair(next)
                    }}
                  >
                    {current.map((x) => (
                      <option value={x.id} key={x.id}>
                        {names.get(x.id)}
                      </option>
                    ))}
                  </select>
                  <div className="inline">
                    <button className="sub" onClick={() => decide(player, opponent)}>
                      Winner
                    </button>
                    <button className="owed" onClick={() => decide(opponent, player)}>
                      Eliminate
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
          {current.length % 2 === 1 && <small>The last unpaired entry advances automatically.</small>}
        </>
      )}
      {!!results.length && (
        <details>
          <summary>Round history ({results.length})</summary>
          {results.map((r) => (
            <p key={r.id}>
              R{r.round_no} · {names.get(r.winner_id)}{' '}
              {r.loser_id ? 'beat ' + names.get(r.loser_id) : 'advanced without a match'}
            </p>
          ))}
        </details>
      )}
    </div>
  )
}

export function Settlement({ bills }) {
  const { submit, busy, close, data } = useCenter()
  const [chosen, set] = useState(() => bills.filter((x) => x.selected).map((x) => x.id))
  const items = bills.filter((x) => chosen.includes(x.id))
  const total = items.reduce((sum, b) => sum + b.balance, 0)
  const payer = items.find((b) => b.payer_id)?.payer_id
  const stale = items.some(
    (x) =>
      !data.bills.some(
        (b) => b.id === x.id && !b.frozen && b.version === x.version && b.balance === x.balance,
      ),
  )
  const counts = new Map(data.sessions.map((s) => [s.id, s.matches.length]))
  async function pay(e) {
    e.preventDefault()
    const method = new FormData(e.currentTarget).get('method')
    if (
      await submit(
        '/settle',
        { method, items: items.map(({ id, balance, version }) => ({ id, balance, version })) },
        items.length + ' bills paid · ' + cash(total),
      )
    )
      close()
  }
  return (
    <form className="stack" onSubmit={pay}>
      <small>Choose bills for one person. Check walk-in bill numbers before paying.</small>
      <div className="billSelection">
        {bills.map((b) => (
          <label className="listrow" key={b.id}>
            <input
              type="checkbox"
              checked={chosen.includes(b.id)}
              disabled={!!(b.payer_id && payer && b.payer_id !== payer)}
              onChange={(e) =>
                set(e.target.checked ? [...chosen, b.id] : chosen.filter((id) => id !== b.id))
              }
            />
            <span className="grow">
              {b.customer} · #GC-{b.reference}
              <small>
                {b.activity}
                {b.session_id ? ' · ' + counts.get(b.session_id) + ' games' : ''}
              </small>
            </span>
            <b>{cash(b.balance)}</b>
          </label>
        ))}
      </div>
      <label>
        Method
        <select name="method">
          <option>ZAAD</option>
          <option>eDahab</option>
          <option>Cash</option>
        </select>
      </label>
      {stale && <small role="alert">Balances changed. Close and review these bills again.</small>}
      {items.length > 200 && <small role="alert">Select up to 200 bills per payment.</small>}
      <button className="primary" disabled={busy || stale || !items.length || items.length > 200}>
        {busy ? 'Saving…' : 'Mark paid (' + items.length + ') · ' + cash(total)}
      </button>
    </form>
  )
}
