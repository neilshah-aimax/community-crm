// Splits a group of members by one detail, such as what people in Juhu enjoy most. Pure sums, so they can be tested.
import { DAYS, SLOTS } from './rules.ts'

type P = any
type Detail = { name: string; get: (p: P) => (string | null | undefined)[]; many?: true; order?: string[]; admin?: true; title: (v: string) => string }
export const AGES = ['Under 55', '55 to 59', '60 to 64', '65 to 69', '70 to 74', '75 and over'], EVENTS = ['1 event', '2 to 4', '5 to 9', '10 or more'], SPEND = ['Nothing yet', 'Up to ₹1,000', '₹1,001 to ₹3,000', '₹3,001 to ₹6,000', 'Over ₹6,000']
export function ageBand(birth: string | null, today = new Date()) {
  if (!birth) return null
  const [y, m, d] = birth.split('-').map(Number), t = new Date(+today + 5.5 * 36e5), a = t.getUTCFullYear() - y - (t.getUTCMonth() + 1 < m || (t.getUTCMonth() + 1 === m && t.getUTCDate() < d) ? 1 : 0)
  return AGES[a < 55 ? 0 : a >= 75 ? 5 : Math.floor((a - 50) / 5)]
}
export const spendBand = (paise: number) => SPEND[paise <= 0 ? 0 : paise <= 1e5 ? 1 : paise <= 3e5 ? 2 : paise <= 6e5 ? 3 : 4]
/** "Bandra West" counts under "Bandra" when only Bandra is on the Setup list. */
export const mainArea = (a: string | null, areas: string[]) => (a ? areas.find(x => x.toLowerCase() === a.toLowerCase()) ?? [...areas].sort((x, y) => y.length - x.length).find(x => a.toLowerCase().startsWith(x.toLowerCase() + ' ')) ?? a : null)
const words = (s: string | null) => [...new Set((s ?? '').split(/[,;]/).map(x => x.trim()).filter(Boolean).map(x => x[0].toUpperCase() + x.slice(1).toLowerCase()))]

export const DETAILS: Record<string, Detail> = {
  enjoys: { name: 'What they come to most', get: p => [p.info.type], title: v => `come mostly for ${v.toLowerCase()}` },
  tried: { name: 'Every type they have been to', many: true, get: p => p.tried, title: v => `have been to ${v.toLowerCase()}` },
  interests: { name: 'Interests they told us', many: true, get: p => words(p.interests), title: v => `told us they like ${v.toLowerCase()}` },
  area: { name: 'Area', get: p => [p.zone], title: v => `live in ${v}` },
  age: { name: 'Age', get: p => [ageBand(p.birth_date)], order: AGES, title: v => `are aged ${v.toLowerCase()}` },
  work: { name: 'Work', get: p => [p.work_status], title: v => `are in this group: ${v.toLowerCase()}` },
  language: { name: 'Language', get: p => [p.language], title: v => `prefer ${v}` },
  source: { name: 'How they found us', get: p => [p.source], title: v => `found us through: ${v.toLowerCase()}` },
  day: { name: 'Day they usually come', get: p => [p.info.day === null ? null : DAYS[p.info.day]], order: DAYS, title: v => `usually come on a ${v}` },
  time: { name: 'Time they usually come', get: p => [p.info.slot], order: SLOTS, title: v => `usually come in the ${v.toLowerCase()}` },
  events: { name: 'Number of events', get: p => [p.info.visits ? EVENTS[p.info.visits > 9 ? 3 : p.info.visits > 4 ? 2 : p.info.visits > 1 ? 1 : 0] : null], order: EVENTS, title: v => `have been to ${v}${v === EVENTS[0] ? '' : ' events'}` },
  health: { name: 'Attendance', get: p => [p.info.health || null], order: ['Active', 'Going quiet', 'At risk'], title: v => `are ${v.toLowerCase()}` },
  plan: { name: 'Membership', get: p => [p.member ? 'Has a membership' : 'Pays per event'], title: v => (v[0] === 'H' ? 'have a membership' : 'pay per event') },
  spend: { name: 'Spent in 12 months', admin: true, get: p => [spendBand(p.spent ?? 0)], order: SPEND, title: v => `spent ${v.toLowerCase()} in 12 months` },
}
export const WHO = ['Members', 'Everyone', 'New lead', 'New member', 'Retained member']
export const inWho = (p: P, who: string) => who === 'Everyone' || (who === 'Members' ? p.info.stage !== 'New lead' : p.info.stage === who)
const of = (p: P, k: string) => DETAILS[k].get(p).filter((x): x is string => !!x)
export const matches = (p: P, f: Record<string, string>) => Object.entries(f).every(([k, v]) => of(p, k).includes(v))
/** Every answer present, most common first, or in natural order for things like age. */
export function answers(people: P[], k: string) {
  const c = new Map<string, number>(); for (const p of people) for (const v of of(p, k)) c.set(v, (c.get(v) ?? 0) + 1)
  const o = DETAILS[k].order; return [...c].sort((a, b) => (o ? o.indexOf(a[0]) - o.indexOf(b[0]) : b[1] - a[1] || a[0].localeCompare(b[0]))).map(x => x[0])
}
export type Slice = { value: string; n: number; share: number; all: number | null }
/** Shares are of the people whose answer is known. `all` is the same share among everyone, for comparison. */
export function split(group: P[], everyone: P[], k: string) {
  const count = (l: P[]) => { const known = l.filter(p => of(p, k).length), c = new Map<string, number>(); for (const p of known) for (const v of of(p, k)) c.set(v, (c.get(v) ?? 0) + 1); return { known: known.length, c } }
  const g = count(group), e = count(everyone), rows: Slice[] = answers(group, k).map(value => ({ value, n: g.c.get(value)!, share: g.c.get(value)! / g.known, all: e.known ? (e.c.get(value) ?? 0) / e.known : null }))
  return { known: g.known, unknown: group.length - g.known, rows }
}
