// The sums behind the Insights screens. Pure functions, so every number can be tested. Months look like '2026-12'.
export type MonthVisit = { p: string; m: string }
export const monthNo = (m: string) => +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1
export const monthOf = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null)

function byPerson(visits: MonthVisit[]) {
  const by = new Map<string, Set<number>>()
  for (const v of visits) (by.get(v.p) ?? by.set(v.p, new Set()).get(v.p)!).add(monthNo(v.m))
  return by
}

export type Cohort = { month: string; size: number; came: number[] }
/** Groups members by the month of their first event, then counts how many came in each later month.
 *  'month' counts people who came in that very month. 'still' counts people who came in that month or any later one. */
export function cohorts(visits: MonthVisit[], thisMonth: string, mode: 'month' | 'still' = 'month', rows = 12): Cohort[] {
  const now = monthNo(thisMonth), out: Cohort[] = Array.from({ length: rows }, (_, i) => ({ month: monthOf(now - rows + 1 + i), size: 0, came: Array(rows - i).fill(0) }))
  for (const months of byPerson(visits).values()) {
    const first = Math.min(...months), last = Math.max(...months), c = out[first - (now - rows + 1)]
    if (!c) continue
    c.size++
    c.came.forEach((_, k) => { if (mode === 'still' ? last >= first + k : months.has(first + k)) c.came[k]++ })
  }
  return out
}
/** The average line: all groups that have finished month k, added together. The current, unfinished month is left out. */
export function averageRetention(cs: Cohort[]) {
  return Array.from({ length: Math.max(0, ...cs.map(c => c.came.length)) }, (_, k) => {
    const done = cs.filter(c => c.came.length - 1 > k && c.size)
    return pct(done.reduce((n, c) => n + c.came[k], 0), done.reduce((n, c) => n + c.size, 0))
  })
}

export type Month = { month: string; leads: number; joined: number; active: number; stayed: number; back: number; missed: number; kept: number | null; paid: number }
/** One line per month: new leads, first-timers, and how last month's members behaved. */
export function monthly(visits: MonthVisit[], leads: string[], paid: { m: string; amount: number }[], thisMonth: string, rows = 12): Month[] {
  const now = monthNo(thisMonth), people = [...byPerson(visits).values()].map(s => ({ s, first: Math.min(...s) }))
  return Array.from({ length: rows }, (_, i) => {
    const m = now - rows + 1 + i, month = monthOf(m), here = people.filter(p => p.s.has(m)), before = people.filter(p => p.s.has(m - 1)), stayed = here.filter(p => p.s.has(m - 1)).length, joined = here.filter(p => p.first === m).length
    return { month, leads: leads.filter(l => l === month).length, joined, active: here.length, stayed, back: here.length - stayed - joined, missed: before.length - stayed, kept: pct(stayed, before.length), paid: paid.filter(x => x.m === month).reduce((n, x) => n + x.amount, 0) }
  })
}

/** Of everyone who came once, how many reached 2, 3, 5 and 10 events. */
export const ladder = (counts: number[]) => [1, 2, 3, 5, 10].map(n => ({ n, people: counts.filter(c => c >= n).length }))

/** Of people whose first event was at least `days` ago, the share who came again within `days`. */
export function secondVisit(people: Date[][], days: number, now = new Date()) {
  const l = people.map(v => v.map(Number).sort((a, b) => a - b)).filter(v => v.length && +now - v[0] >= days * 864e5)
  return { of: l.length, share: pct(l.filter(v => v[1] && v[1] - v[0] <= days * 864e5).length, l.length) }
}

/** Dates chosen on screen, as YYYY-MM-DD in India time. Anything unreadable falls back to the past 90 days. */
export function range(sp: { period?: string; from?: string; to?: string }, now = new Date()) {
  const t = new Date(+now + 5.5 * 36e5), today = t.toISOString().slice(0, 10), y = t.getUTCFullYear(), m = t.getUTCMonth(), day = (...a: [number, number, number]) => new Date(Date.UTC(...a)).toISOString().slice(0, 10)
  const ok = (d?: string) => !!d && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(+new Date(d)) && new Date(d).toISOString().startsWith(d)
  if (ok(sp.from) || ok(sp.to)) { const a = ok(sp.from) ? sp.from! : '2000-01-01', b = ok(sp.to) ? sp.to! : today; return { period: 'custom', from: a < b ? a : b, to: a < b ? b : a } }
  switch (sp.period) {
    case 'month': return { period: 'month', from: day(y, m, 1), to: today }
    case 'last-month': return { period: 'last-month', from: day(y, m - 1, 1), to: day(y, m, 0) }
    case 'year': return { period: 'year', from: day(y, 0, 1), to: today }
    case '12-months': return { period: '12-months', from: day(y - 1, m, t.getUTCDate() + 1), to: today }
    case 'all': return { period: 'all', from: '2000-01-01', to: today }
    default: return { period: '90-days', from: day(y, m, t.getUTCDate() - 89), to: today }
  }
}
