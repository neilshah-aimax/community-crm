import Link from 'next/link'
import { Health, Heat, many, type SP, Who } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { q } from '@/lib/db'
import { loadPeople, VISIT } from '@/lib/people'
import { DAYS, dayAndSlot, SLOTS } from '@/lib/rules'
import { getSettings } from '@/lib/settings'
export default async function Plan({ searchParams }: { searchParams: SP }) {
  await requireStaff(); const s = await getSettings(), sp = await searchParams, type = s.lists.types.includes(sp.type ?? '') ? sp.type! : s.lists.types[0]
  const v = (await q(`select b.person_id, e.type, e.starts_at from bookings b join events e on e.id = b.event_id where ${VISIT} and e.status <> 'cancelled' and e.starts_at > now() - interval '1 year'`)).map(x => ({ ...x, ...dayAndSlot(new Date(x.starts_at)) }))
  // The best time is the one with the highest average turnout, not simply the one used most often.
  const avg = await q(`select e.starts_at, count(*)::int n from events e join bookings b on b.event_id = e.id where ${VISIT} and e.type = $1 and e.status <> 'cancelled' and e.starts_at > now() - interval '1 year' group by e.id`, [type]), cells = new Map<string, number[]>()
  for (const x of avg) { const k = dayAndSlot(new Date(x.starts_at)), c = k.day + '|' + k.slot; cells.set(c, [...(cells.get(c) ?? []), x.n]) }
  const best = [...cells].filter(c => c[1].length > 1).map(([k, a]) => ({ k, m: a.reduce((x, y) => x + y) / a.length, n: a.length })).sort((a, b) => b.m - a.m)[0], [bd, bs] = best?.k.split('|') ?? ['0', 'Morning'], day = DAYS[+(sp.day ?? bd)] ? +(sp.day ?? bd) : 0, slot = SLOTS.includes(sp.slot ?? '') ? sp.slot! : bs
  const people = new Map((await loadPeople(s.rules)).filter(p => !p.not_interested).map(p => [p.id, p])), score = new Map<string, { t: number; d: number; s: number }>()
  for (const x of v) { const c = score.get(x.person_id) ?? { t: 0, d: 0, s: 0 }; c.t += +(x.type === type); c.d += +(x.day === day); c.s += +(x.slot === slot); score.set(x.person_id, c) }
  const fit = [...score].filter(([id, c]) => people.has(id) && c.t && c.d && c.s).sort((a, b) => b[1].t - a[1].t).map(([id]) => people.get(id)!)
  return <><Link href="/events">Back to events</Link><h1>Find a good time</h1><section className="card"><form className="row" action="/events/plan"><select name="type" aria-label="Type" defaultValue={type}>{s.lists.types.map(t => <option key={t}>{t}</option>)}</select><select name="day" aria-label="Day" defaultValue={day}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select><select name="slot" aria-label="Time" defaultValue={slot}>{SLOTS.map(t => <option key={t}>{t}</option>)}</select><button className="go">Show who fits</button></form>
    {best && <p>Best turnout for {type.toLowerCase()} so far: <b>{DAYS[+bd]} {bs.toLowerCase()}</b>, about {many(Math.round(best.m), 'person', 'people')} each time over {best.n} events.</p>}<h2>{many(fit.length, 'person fits', 'people fit')} {type.toLowerCase()} on a {DAYS[day]} {slot.toLowerCase()}</h2><p>{fit.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Who p={p} />{p.info.health !== 'Active' && <> <Health h={p.info.health} /></>}</span>)}</p><p className="dim">They have come to this type of event before, and have come on this day and at this time of day.</p><div><Link className="btn" href={'/events/new?' + new URLSearchParams({ type, slot })}>Create this event</Link></div></section>
    <section className="card"><h2>When people come to {type.toLowerCase()}</h2><Heat spots={v.filter(x => x.type === type)} /><p className="dim">Total visits in the past 12 months.</p></section></>
}
