import Link from 'next/link'
import type { range } from '@/lib/insights'
import { date } from './ui'
export const month = (m: string, long = false) => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-IN', { month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit', timeZone: 'UTC' })
export const Views = ({ now }: { now: string }) => <div className="row">{[['/insights', 'Months and retention'], ['/insights/members', 'Top members'], ['/insights/groups', 'Member trends'], ['/insights/events', 'What works']].map(([h, t]) => <Link key={h} className={'btn ' + (h === now ? 'go' : '')} href={h}>{t}</Link>)}</div>
const P = [['month', 'This month'], ['last-month', 'Last month'], ['90-days', '90 days'], ['year', 'This year'], ['12-months', '12 months'], ['all', 'All time']]
/** Quick periods plus any two dates. `keep` holds the other choices on the page. */
export function Period({ r, path, keep }: { r: ReturnType<typeof range>; path: string; keep: Record<string, string> }) {
  return <div className="card"><div className="row">{P.map(([k, t]) => <Link key={k} className={'btn ' + (r.period === k ? 'on' : '')} href={`${path}?${new URLSearchParams({ ...keep, period: k })}`}>{t}</Link>)}</div>
    <form className="row" action={path}>{Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}<label>From<input type="date" name="from" defaultValue={r.period === 'all' ? '' : r.from} /></label><label>To<input type="date" name="to" defaultValue={r.to} /></label><button style={{ alignSelf: 'end' }}>Show these dates</button></form>
    <p className="dim">Showing {r.period === 'all' ? 'everything up to' : date(r.from) + ' to'} {date(r.to)}.</p></div>
}
