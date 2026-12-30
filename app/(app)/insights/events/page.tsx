import Link from 'next/link'
import { Period, Views } from '@/components/insights'
import { rs, type SP } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { pct, range } from '@/lib/insights'
import { eventResults, type Group, isGroup } from '@/lib/insights-data'
const G: [Group, string][] = [['type', 'Type'], ['area', 'Area'], ['day', 'Day'], ['time', 'Time of day']]
export default async function Works({ searchParams }: { searchParams: SP }) {
  const me = await requireStaff(), admin = me.role === 'admin', sp = await searchParams, r = range({ period: '12-months', ...sp }), by: Group = isGroup(sp.by) ? sp.by : 'type', l = await eventResults(r.from, r.to, by), sum = (k: string) => l.reduce((n, x) => n + (x[k] ?? 0), 0), now: Record<string, string> = r.period === 'custom' ? { from: r.from, to: r.to } : { period: r.period }
  const share = (a: number, b: number) => { const p = pct(a, b); return p === null ? 'Not known' : p + '%' }
  return <><h1>{l[0] ? `Biggest crowds: ${l[0].g}` : 'What works'}</h1><Views now="/insights/events" /><Period r={r} path="/insights/events" keep={{ by }} />
    <div className="facts"><div><b>{sum('events')}</b>events held</div><div><b>{sum('events') ? (sum('came') / sum('events')).toFixed(1) : 0}</b>people at each, on average</div><div><b>{share(sum('absent'), sum('marked'))}</b>booked but did not come</div>{admin && <div><b>{rs(sum('paid'))}</b>received for these events</div>}</div>
    <section className="card"><h2>Compare events</h2><div className="row">{G.map(([k, t]) => <Link key={k} className={'btn ' + (by === k ? 'on' : '')} href={'/insights/events?' + new URLSearchParams({ ...now, by: k })}>By {t.toLowerCase()}</Link>)}</div>{l.length ? <table className="stack"><thead><tr><th>{G.find(g => g[0] === by)![1]}</th><th>Events</th><th>Average turnout</th><th>Places filled</th><th>No-shows</th><th>First-timers</th>{admin && <th>Received per event</th>}</tr></thead><tbody>{l.map(x => <tr key={x.g}><td data-l={G.find(g => g[0] === by)![1]}><b>{x.g}</b></td><td data-l="Events">{x.events}</td><td data-l="Turnout">{x.average}</td><td data-l="Filled">{share(x.filled ?? 0, x.places ?? 0)}</td><td data-l="No-shows">{share(x.absent, x.marked)}</td><td data-l="First-timers">{x.fresh}</td>{admin && <td data-l="Received" className="num">{rs(Math.round(x.paid / x.events / 100) * 100)}</td>}</tr>)}</tbody></table> : <p>No past events in these dates.</p>}<p className="dim">First-timers are people at their very first event, so a high number shows what brings new members in. Groups with only a few events can mislead.</p></section></>
}
