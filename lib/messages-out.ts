import { q } from './db.ts'
import { blanks, fill } from './rules.ts'
import { enqueue } from './outbox.ts'
import { UserError } from './errors.ts'
import { hasConsent } from './people.ts'
import { getSettings, isOn, type Settings } from './settings.ts'

const when = (d: any) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(d))

/** A template with this person's details filled in. `missing` lists blanks we have nothing for. */
export async function draft(personId: string, key: string, s: Settings) {
  const t = s.templates.find(x => x.key === key)
  const [p] = await q('select name from people where id = $1 and erased_at is null', [personId])
  if (!t || !p) throw new UserError('not_found')
  const [last] = await q("select e.title from bookings b join events e on e.id = b.event_id where b.person_id = $1 and b.attended order by e.starts_at desc limit 1", [personId])
  const [next] = await q("select e.title, case when e.pay_mode = 'shared' then e.payment_url else b.payment_url end url, b.payment_status from bookings b join events e on e.id = b.event_id where b.person_id = $1 and b.status = 'booked' and e.starts_at > now() order by e.starts_at limit 1", [personId])
  const [m] = await q("select ends_on::text e from memberships where person_id = $1 and status = 'active' order by ends_on desc limit 1", [personId])
  const v: Record<string, string> = { first_name: p.name.split(' ')[0], last_event: last?.title ?? '', next_event: next?.title ?? '', payment_link: next?.payment_status === 'unpaid' ? next.url ?? '' : '', membership_end: m ? when(m.e) : '' }
  const need = blanks(t.body)
  return { body: fill(t.body, v), params: need.map(k => v[k] ?? ''), missing: need.filter(k => !v[k]) }
}
export async function send(personId: string, key: string, staffId: string) {
  const s = await getSettings()
  if (!isOn(s, 'interakt')) throw new UserError('interakt_off')
  if (!(await hasConsent(personId, 'whatsapp'))) throw new UserError('no_consent')
  const d = await draft(personId, key, s)
  if (d.missing.length) throw new UserError('blanks')
  const [again] = await q("select 1 from messages where person_id = $1 and template = $2 and status <> 'failed' and created_at > now() - interval '10 minutes'", [personId, key])
  if (again) throw new UserError('just_sent')
  const [m] = await q("insert into messages (person_id, direction, template, params, body, status, sent_by) values ($1,'out',$2,$3::jsonb,$4,'queued',$5) returning id", [personId, key, JSON.stringify(d.params), d.body, staffId])
  await enqueue('interakt.send', { message_id: m.id, person_id: personId }, 'msg:' + m.id)
}
export async function logByHand(personId: string, body: string, staffId: string) {
  if (!body.trim()) throw new UserError('empty')
  await q("insert into messages (person_id, direction, body, status, sent_by) values ($1,'out',$2,'by hand',$3)", [personId, body.trim().slice(0, 4000), staffId])
}
export async function queueStaffReminder(staffId: string, event: string, href: string, s: Settings) {
  const [p] = await q('select name, phone from staff where id = $1', [staffId]), t = s.templates.find(x => x.key === 'staff_attendance')
  if (!p?.phone || !t?.interakt) return
  const v = { first_name: p.name.split(' ')[0], next_event: event, link: (process.env.APP_URL || '') + href } as Record<string, string>
  const [m] = await q("insert into messages (staff_id, direction, template, params, body, status) values ($1,'out',$2,$3::jsonb,$4,'queued') returning id", [staffId, t.key, JSON.stringify(blanks(t.body).map(k => v[k] ?? '')), fill(t.body, v)])
  await enqueue('interakt.send', { message_id: m.id }, 'msg:' + m.id)
}
