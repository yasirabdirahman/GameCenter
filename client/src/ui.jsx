import { createContext, useContext, useEffect, useState } from 'react'
import {
  ArrowRight,
  Clock3,
  Gamepad2,
  Inbox,
  Search,
  ChevronRight,
  MonitorPlay,
  Wallet,
  ReceiptText,
  TrendingUp,
  TrendingDown,
  Minus,
  ArrowUpRight,
} from 'lucide-react'
import Link from 'next/link'
import { PS5_HOUR, rentalEnd, activityLabel } from '../../shared/rental'

export const Center = createContext(null)
export const useCenter = () => useContext(Center)
export const money = (n) => Number(n).toLocaleString('en-US')
export const cash = (n) => money(n) + ' SLSH'
/** @param {string|number} d @param {Intl.DateTimeFormatOptions} [options] */
export const date = (
  d,
  options = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
) => new Date(d).toLocaleString('en-US', { ...options, timeZone: 'Africa/Mogadishu' })
export const initials = (s) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
export function Logo({ name, heading = false }) {
  const Tag = heading ? 'h1' : 'div'
  return (
    <Tag className="logo">
      <img src="/mark.svg" alt="" />
      <span title={name}>
        {name === 'Game Center' ? (
          <>
            Game<span>Center</span>
          </>
        ) : (
          name
        )}
      </span>
    </Tag>
  )
}
export function Empty({ children }) {
  return (
    <div className="empty">
      <Inbox size={26} />
      {children}
    </div>
  )
}
export function SearchBox({ value, onChange, placeholder = 'Search', autoFocus = false }) {
  return (
    <label className="search">
      <Search size={17} />
      <input
        autoFocus={autoFocus}
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
export function Tabs({ items, value, onChange }) {
  return (
    <div className="tabs">
      {items.map((item) => (
        <button
          key={item}
          className={item === value ? 'selected' : ''}
          aria-pressed={item === value}
          onClick={() => onChange(item)}
        >
          {item}
        </button>
      ))}
    </div>
  )
}
export function GameIcon({ game }) {
  return game.startsWith('Pool') ? (
    <span className="game pool" aria-hidden="true">
      <span>8</span>
    </span>
  ) : (
    <span className="game">
      <Gamepad2 size={25} strokeWidth={2.1} />
    </span>
  )
}
export function Avatar({ name }) {
  return <span className={'avatar color' + (name.charCodeAt(0) % 5)}>{initials(name)}</span>
}
export function Status({ bill }) {
  return (
    <span className={'tag ' + (!bill.balance ? 'green' : bill.paid ? 'orange' : 'red')}>
      {!bill.balance ? 'Paid' : bill.paid ? 'Partial' : 'Unpaid'}
    </span>
  )
}
export function Bills({ list, recent = false }) {
  const { open } = useCenter()
  if (!list.length) return <Empty>No bills to show.</Empty>
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {['Bill ID', 'Customer', 'Activity', 'Amount', 'Status', 'Time', ''].map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((b) => (
            <tr key={b.id} onClick={() => open('bill', b)}>
              <td>
                <button className="ref">#GC-{b.reference}</button>
              </td>
              <td>
                <span className="customer">
                  <Avatar name={b.customer} />
                  <span>
                    {b.customer}
                    <button className="ref mobileRef">#GC-{b.reference}</button>
                  </span>
                </span>
              </td>
              <td>
                <span className="inline">
                  <GameIcon game={b.activity} />
                  {activityLabel(b)}
                </span>
              </td>
              <td>
                <b>{money(b.total)}</b> <small>SLSH</small>
              </td>
              <td>
                <Status bill={b} />
              </td>
              <td>{date(b.created_at, recent ? { hour: 'numeric', minute: '2-digit' } : undefined)}</td>
              <td>
                <ChevronRight size={16} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function Duration({ session }) {
  const countdown = session.activity === PS5_HOUR
  const [now, set] = useState(Date.now)
  const seconds = countdown
    ? Math.max(0, Math.ceil((rentalEnd(session) - now) / 1000))
    : Math.max(0, Math.floor((now - new Date(session.opened_at).getTime()) / 1000))
  const expired = countdown && seconds === 0
  useEffect(() => {
    if (expired) return
    const timer = setInterval(() => set(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [expired])
  if (expired)
    return (
      <span className="owed" role="status">
        Time’s up
      </span>
    )
  return (
    <span className="inline timer">
      <Clock3 size={15} />
      {[Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')}
      {countdown && ' left'}
    </span>
  )
}
export function Stations() {
  const { data, open, owner } = useCenter()
  const [kind, setKind] = useState('All')
  const list = data.stations.filter((s) => kind === 'All' || s.kind === kind)
  return (
    <section>
      <div className="sectionHead">
        <h2>Station overview</h2>
        <Tabs items={['All', 'PS5', 'Pool']} value={kind} onChange={setKind} />
      </div>
      {list.length ? (
        <div className="stations">
          {list.map((st) => {
            const session = data.sessions.find((s) => s.station_id === st.id && s.state !== 'closed')
            const rental = session?.activity === PS5_HOUR
            return (
              <button
                className="station card"
                key={st.id}
                disabled={!st.active}
                onClick={() => (session ? open('session', session) : open('start', st))}
              >
                <div className="row">
                  <GameIcon game={st.kind} />
                  <span className={'tag dot ' + (session ? 'green' : 'gray')}>
                    {!st.active
                      ? 'Inactive'
                      : rental
                        ? activityLabel(session).slice(4)
                        : session
                          ? 'Active'
                          : 'Available'}
                  </span>
                </div>
                <h3>{st.name}</h3>
                {session ? (
                  <div className="row details">
                    <Duration session={session} />
                    {rental ? (
                      <span>{cash(session.totals.A)}</span>
                    ) : (
                      <span>
                        {session.matches.length} {session.matches.length === 1 ? 'match' : 'matches'}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="row link">
                    {st.active ? (
                      <>
                        <span>Start session</span>
                        <ArrowRight size={17} />
                      </>
                    ) : (
                      'Unavailable'
                    )}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      ) : (
        <Empty>No stations here yet. {owner && <Link href="/settings">Manage stations</Link>}</Empty>
      )}
    </section>
  )
}
export function Overview() {
  const { data: d, owner } = useCenter()
  const live = d.sessions.filter((s) => s.state !== 'closed').length
  const available = d.stations.filter((s) => s.active).length
  const ratio = d.previous > 0 ? Math.round(((d.collected - d.previous) / d.previous) * 100) : null
  const Trend = ratio < 0 ? TrendingDown : ratio > 0 ? TrendingUp : Minus
  return (
    <>
      <div className={'metrics ' + (!owner ? 'staff' : '')}>
        {!owner && (
          <section className="hero card">
            <div className="inline">
              <Wallet size={19} />
              Today’s collections
            </div>
            <div className="value">
              {money(d.collected)} <small>SLSH</small>
            </div>
            <div className="compare">All payment methods</div>
            <img src="/controller.png" alt="" />
          </section>
        )}
        {owner && (
          <Link href="/reports" className="hero card">
            <div className="inline">
              <Wallet size={19} />
              Today’s collections
            </div>
            <div className="value">
              {money(d.collected)} <small>SLSH</small>
            </div>
            <div className="compare">
              {ratio !== null ? (
                <>
                  <span>
                    <Trend size={14} />
                    {ratio > 0 ? '+' : ''}
                    {ratio}%
                  </span>{' '}
                  vs yesterday
                </>
              ) : (
                <>
                  View report <ArrowUpRight size={15} />
                </>
              )}
            </div>
            <img src="/controller.png" alt="" />
          </Link>
        )}
        <Link href="/sessions" className="metric card">
          <div className="inline">
            <span className="tile blue">
              <MonitorPlay />
            </span>
            Active sessions
          </div>
          <div className="value">
            {live} <em>/ {available}</em>
          </div>
          <div className="meter">
            {Array.from({ length: Math.min(available, 20) }, (_, i) => (
              <i
                className={i < Math.round((live / available) * Math.min(available, 20)) ? 'filled' : ''}
                key={i}
              />
            ))}
          </div>
        </Link>
        <Link href="/sessions" className="metric card">
          <div className="inline">
            <span className="tile violet">
              <Gamepad2 />
            </span>
            Matches today
          </div>
          <div className="value">{d.matchCount}</div>
          <small>Across all stations</small>
        </Link>
        {owner && (
          <Link href="/bills?status=Outstanding" className="metric card">
            <div className="inline">
              <span className="tile amber">
                <ReceiptText />
              </span>
              Outstanding debt
            </div>
            <div className="value">
              {money(d.debt)} <small>SLSH</small>
            </div>
            <small>
              {d.debtors} {d.debtors === 1 ? 'customer' : 'customers'}
              {d.walkInDebt > 0 &&
                ' · ' + d.walkInDebt + ' walk-in ' + (d.walkInDebt === 1 ? 'bill' : 'bills')}
            </small>
          </Link>
        )}
      </div>
      <Stations />
      <section className="panel card">
        <div className="sectionHead">
          <h2>Recent bills</h2>
          <Link className="link inline" href="/bills">
            View all <ArrowRight size={16} />
          </Link>
        </div>
        <Bills list={d.bills.slice(0, 5)} recent />
      </section>
    </>
  )
}
