import { PS5_HOUR } from '../shared/rental.js'

export function gameCharge(session, position) {
  return session.activity === 'PS5' && position % 4 === 0 ? 0 : session.rate
}

export function price(session, matches) {
  if (session.activity === PS5_HOUR)
    return { matches: [], totals: { A: session.rate * (session.rental_hours ?? 1), B: 0 } }
  const totals = { A: 0, B: 0 }
  const scores = matches.map((m, i) => {
    const amount = gameCharge(session, i + 1)
    totals[session.single_bill ? 'A' : m.loser] += amount
    return { ...m, amount }
  })
  return { matches: scores, totals }
}
const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Mogadishu' })
export const day = (value) => localDay.format(new Date(value))
export const sum = (list, fn) => list.reduce((a, b) => a + fn(b), 0)
