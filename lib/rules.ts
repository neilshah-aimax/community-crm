// The business rules, with no database or screens involved, so they are easy to read, test and change.
export type Rules = { retainedAfter: number; quietDays: number; riskDays: number }
export type Visit = { at: Date; type: string }
export type Insight = {
  stage: 'New lead' | 'New member' | 'Retained member'; health: '' | 'Active' | 'Going quiet' | 'At risk'
  visits: number; first: Date | null; last: Date | null; since: number; usualGap: number
  type: string | null; day: number | null; slot: string | null
}
export const TZ = 'Asia/Kolkata'
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const SLOTS = ['Morning', 'Afternoon', 'Evening']
const DAY = 864e5

const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', hour: 'numeric', hour12: false })
export function dayAndSlot(at: Date) {
  const p = Object.fromEntries(parts.formatToParts(at).map(x => [x.type, x.value])), h = +p.hour % 24
  return { day: DAYS.indexOf(p.weekday), slot: h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening' }
}
export function most<T>(items: T[]): T | null {
  const c = new Map<T, number>()
  for (const i of items) c.set(i, (c.get(i) || 0) + 1)
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** Stage and churn risk for one person. A person is compared with their own usual gap between visits. */
export function insight(visits: Visit[], rules: Rules, hasMembership = false, now = new Date()): Insight {
  const v = [...visits].sort((a, b) => +a.at - +b.at), n = v.length, last = n ? v[n - 1].at : null
  const gaps = v.slice(1).map((x, i) => (+x.at - +v[i].at) / DAY).sort((a, b) => a - b)
  const usualGap = gaps.length > 1 ? gaps[gaps.length >> 1] : 14
  const since = last ? Math.max(0, Math.floor((+now - +last) / DAY)) : 0
  const spots = v.map(x => dayAndSlot(x.at))
  return {
    visits: n, first: n ? v[0].at : null, last, since, usualGap,
    stage: n >= rules.retainedAfter ? 'Retained member' : n || hasMembership ? 'New member' : 'New lead',
    health: !n ? '' : since > Math.max(rules.riskDays, usualGap * 2.5) ? 'At risk' : since > Math.max(rules.quietDays, usualGap * 1.5) ? 'Going quiet' : 'Active',
    type: most(v.map(x => x.type)), day: most(spots.map(s => s.day)), slot: most(spots.map(s => s.slot)),
  }
}

export type Cover = { discount_percent: number; included_per_month: number | null; used_this_month: number } | null
/** What this person pays for an event, in paise. Without a membership it is simply the event price. */
export function priceFor(price: number, cover: Cover) {
  if (!price) return { price: 0, status: 'free' as const, member: false }
  if (!cover || !cover.discount_percent || (cover.included_per_month !== null && cover.used_this_month >= cover.included_per_month)) return { price, status: 'unpaid' as const, member: false }
  const p = Math.round((price * (100 - cover.discount_percent)) / 100)
  return p ? { price: p, status: 'unpaid' as const, member: true } : { price: 0, status: 'membership' as const, member: true }
}

/** Puts Indian mobile numbers into one format (+919876543210) so the same person is never added twice. */
export function cleanPhone(raw: unknown): string | null {
  const s = String(raw ?? '').trim(), d = s.replace(/\D/g, '')
  if (s.startsWith('+') || s.startsWith('00')) { const x = d.replace(/^00/, ''); return x.length >= 8 && x.length <= 15 ? '+' + x : null }
  if (d.length === 10) return '+91' + d
  if (d.length === 11 && d[0] === '0') return '+91' + d.slice(1)
  if (d.length === 12 && d.startsWith('91')) return '+' + d
  return null
}
/** Names given automatically when a tool sends a number without a name. */
export const NO_NAME = /^(name not given|whatsapp \+)/i
const words = (n: string) => n.toLowerCase().normalize('NFKC').replace(/[.,'’()-]/g, ' ').split(/\s+/).filter(w => w && !['mr', 'mrs', 'ms', 'miss', 'dr', 'shri', 'smt', 'ji'].includes(w))
/** Whether two names on the SAME phone are one person: "Asha", "Mrs. Asha Rao" and "A. Rao" are; "Asha Rao" and "Anil Rao" are not. */
export function sameName(a: string, b: string) {
  let [s, l] = [words(a), words(b)]; if (s.length > l.length) [s, l] = [l, s]
  const left = [...l]
  return s.length > 0 && s.every(w => { const i = left.findIndex(x => x === w || (Math.min(x.length, w.length) === 1 && x[0] === w[0])); if (i < 0) return false; left.splice(i, 1); return true })
}
/** Picks the person with this name from those who share a phone. Returns nothing if it is not clear. */
export function pickByName<T extends { name: string }>(name: string, people: T[]): T | undefined {
  const exact = people.filter(p => words(p.name).join(' ') === words(name).join(' ')); if (exact.length) return exact[0]
  const near = people.filter(p => sameName(p.name, name)); return near.length === 1 ? near[0] : undefined
}
export const memberNo = (n: number) => 'M-' + String(n).padStart(5, '0')
export const maskPhone = (p: string | null) => (p ? p.slice(0, 5) + ' ••• •' + p.slice(-3) : 'Not given')

/** Fills {{first_name}} style blanks in a message template. */
export const fill = (body: string, v: Record<string, string>) => body.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? '')
export const blanks = (body: string) => [...body.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1])

/** Reads a spreadsheet saved as CSV, including quoted commas and line breaks. Some computers separate with ; or tab. */
export function readCsv(text: string): string[][] {
  const rows: string[][] = [[]]; let cell = '', quoted = false
  text = text.replace(/^\uFEFF/, '')
  const line = text.split('\n', 1)[0], sep = [',', ';', '\t'].sort((a, b) => line.split(b).length - line.split(a).length)[0]
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c }
    else if (c === '"') quoted = true
    else if (c === sep) { rows.at(-1)!.push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1)!.push(cell.replace(/\r$/, '')); cell = ''; rows.push([]) }
    else cell += c
  }
  rows.at(-1)!.push(cell)
  return rows
}
