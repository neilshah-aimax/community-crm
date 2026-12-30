import Link from 'next/link'
import { markDone, readNotice, sampleAdd, undoDone } from '@/app/actions'
import { ago, dayDate, Form, Go, many, Say, short, type SP, time, Who } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { q } from '@/lib/db'
import { loadPeople } from '@/lib/people'
import { getSettings } from '@/lib/settings'

const HIDE: Record<string, number> = { risk: 14, lead: 7, first: 3650, bday: 300, renew: 30 } // days a finished item stays hidden
export default async function Today({ searchParams }: { searchParams: SP }) {
  const me = await requireStaff(), s = await getSettings(), sp = await searchParams, people = await loadPeople(s.rules)
  const done = new Map((await q('select key, done_at from followups')).map(r => [r.key, +new Date(r.done_at)]))
  const open = (key: string) => { const d = done.get(key); return !d || Date.now() - d > HIDE[key.split(':')[0]] * 864e5 }
  const today = new Date(Date.now() + 5.5 * 36e5), year = today.getUTCFullYear(), base = Date.UTC(year, today.getUTCMonth(), today.getUTCDate())
  const bday = (b: string | null) => { if (!b) return 99; const [, m, d] = b.split('-').map(Number); let x = Date.UTC(year, m - 1, d); if (x < base) x = Date.UTC(year + 1, m - 1, d); return (x - base) / 864e5 }
  const since = (d: any) => Math.max(0, Math.floor((Date.now() - +new Date(d)) / 864e5)), live = people.filter(p => !p.not_interested)
  const ending = s.features.memberships ? await q("select p.id, p.name, max(m.ends_on)::text ends from memberships m join people p on p.id = m.person_id where m.status = 'active' group by p.id having max(m.ends_on) between current_date - 14 and current_date + 30 order by 3") : []
  const groups = [
    { k: 'risk', box: 'could leave', t: 'Members we could lose', d: 'Not seen for much longer than is usual for them. A phone call works best.', tpl: 'missed', l: live.filter(p => p.info.health === 'At risk').sort((a, b) => b.info.visits - a.info.visits).map(p => ({ p, key: 'risk:' + p.id, x: `Came to ${many(p.info.visits, 'event')}, last seen ${ago(p.info.since)}. Enjoys ${p.info.type.toLowerCase()}.` })) },
    { k: 'lead', box: 'new leads', t: 'New leads waiting for a hello', d: 'Newest first.', tpl: 'hello', l: live.filter(p => p.info.stage === 'New lead').sort((a, b) => +b.created_at - +a.created_at).map(p => ({ p, key: 'lead:' + p.id, x: `${p.source}, ${ago(since(p.created_at))}.${p.referrer ? ` Referred by ${p.referrer}.` : ''}` })) },
    { k: 'first', box: 'first-timers', t: 'Say thank you after a first event', d: 'A follow-up while the event is still fresh.', tpl: 'thanks', l: live.filter(p => p.info.visits === 1 && p.info.since <= 21).map(p => ({ p, key: 'first:' + p.id, x: `First event was ${ago(p.info.since)}.` })) },
    { k: 'bday', box: 'birthdays', t: 'Birthdays this week', d: '', tpl: 'birthday', l: people.map(p => ({ p, n: bday(p.birth_date) })).filter(x => x.n < 7).sort((a, b) => a.n - b.n).map(({ p, n }) => ({ p, key: `bday:${p.id}:${new Date(base + n * 864e5).getUTCFullYear()}`, x: n ? `On ${short(base + n * 864e5)}.` : 'Today.' })) },
    ...(s.features.memberships ? [{ k: 'renew', box: 'renewals', t: 'Memberships ending', d: '', tpl: 'renewal', l: ending.map(m => ({ p: m, key: `renew:${m.id}:${m.ends}`, x: `${m.ends < today.toISOString().slice(0, 10) ? 'Ended' : 'Ends'} on ${short(m.ends)}.` })) }] : []),
  ].map(g => ({ ...g, l: (g.l as { p: any; key: string; x: string }[]).filter(i => open(i.key)) }))
  const total = groups.reduce((n, g) => n + g.l.length, 0)
  const toMark = await q("select e.id, e.title, e.starts_at, e.ends_at, (select count(*)::int from bookings b where b.event_id = e.id and b.status = 'booked') n from events e where e.status = 'published' and e.attendance_closed_at is null and e.starts_at < now() + interval '2 hours' and e.ends_at > now() - interval '30 days' and exists (select 1 from bookings b where b.event_id = e.id and b.status = 'booked') order by e.starts_at desc")
  const [{ review }] = await q("select count(*)::int review from payments where match = 'review'")
  const notices = (await q('select id, title from notifications where staff_id = $1 and read_at is null order by id desc limit 5', [me.id])).filter(n => !/attendance/i.test(n.title))
  if (!people.length) return <><Say sp={sp} /><div className="card"><h1>Welcome to Community CRM</h1><p>There is nobody here yet. Start with invented people to explore, or go straight to real data.</p><div className="row">{me.role === 'admin' && <Form action={sampleAdd}><Go>Add sample data</Go></Form>}<Link className="btn" href="/people/new">Add a person</Link>{me.role === 'admin' && <Link className="btn" href="/data">Upload an Excel file</Link>}</div></div></>
  return <><Say sp={sp} />{sp.undo && <Form action={undoDone}><input type="hidden" name="key" value={sp.undo} /><button className="plain">Undo that</button></Form>}
    <div className="stackv"><div><h1>{many(total, 'person', 'people')} to reach out to</h1><p className="dim">{new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format()}</p></div>
      <div className="nums">{groups.map(g => <a href={'#' + g.k} key={g.k}><b>{g.l.length}</b>{g.box}</a>)}</div></div>
    {(toMark.length > 0 || review > 0 || notices.length > 0) && <section className="card"><h2>Needs a moment today</h2><div>
      {toMark.map(e => <div className="task" key={e.id}><div><b>Who came to {e.title}?</b><div className="dim">{dayDate(e.starts_at)}, {time(e.starts_at)}. {many(e.n, 'person', 'people')} booked.</div></div><Link className="btn go" href={`/events/${e.id}/attendance`}>Mark attendance</Link></div>)}
      {review > 0 && <div className="task"><div><b>{many(review, 'payment needs', 'payments need')} matching</b><div className="dim">We could not tell who they were for.</div></div><Link className="btn" href="/payments">Match payments</Link></div>}
      {notices.map(n => <div className="task" key={n.id}><div>{n.title}</div><Form action={readNotice}><input type="hidden" name="id" value={n.id} /><button>Open</button></Form></div>)}</div></section>}
    {groups.map(g => <section className="card" id={g.k} key={g.k}><div><h2>{g.t}</h2>{g.d && <p className="dim">{g.d}</p>}</div><div>{g.l.length ? g.l.slice(0, sp.all === g.k ? 500 : 4).map(i => <div className="task" key={i.key}><div><Who p={i.p} /><div className="dim">{i.x}</div></div><div className="row"><Link className="btn go" prefetch={false} href={`/people/${i.p.id}?write=${g.tpl}#message`}>Write message</Link><Form action={markDone}><input type="hidden" name="key" value={i.key} /><button>Done</button></Form></div></div>) : <p className="dim">All done here.</p>}</div>
      {g.l.length > 4 && <Link href={sp.all === g.k ? '/#' + g.k : `/?all=${g.k}#${g.k}`}>{sp.all === g.k ? 'Show fewer' : `Show all ${g.l.length}`}</Link>}</section>)}</>
}
