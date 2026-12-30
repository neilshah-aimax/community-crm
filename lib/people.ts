import { q, tx, type Q } from './db.ts'
import { audit, SYSTEM } from './audit.ts'
import { UserError } from './errors.ts'
import { cleanPhone, insight, NO_NAME, pickByName, type Insight, type Rules } from './rules.ts'

/** A visit is a booking marked as attended. If attendance was never taken, a paid place counts until someone says otherwise. */
export const VISIT = `(b.attended or (b.attended is null and b.status = 'booked' and e.attendance_closed_at is null and b.payment_status in ('paid','free','membership') and e.ends_at < now()))`

export type Person = any & { info: Insight }
export async function loadPeople(rules: Rules, run: Q = q): Promise<Person[]> {
  const [people, visits] = [
    await run(`select p.*, p.birth_date::text birth_date, r.name referrer,
      exists (select 1 from memberships m where m.person_id = p.id and m.status = 'active' and current_date between m.starts_on and m.ends_on) member,
      coalesce((select granted from consents c where c.person_id = p.id and purpose = 'whatsapp' order by c.id desc limit 1), false) whatsapp_ok
      from people p left join people r on r.id = p.referrer_id where p.erased_at is null order by p.name`),
    await run(`select b.person_id, e.starts_at at, e.type from bookings b join events e on e.id = b.event_id where ${VISIT} and e.status <> 'cancelled'`),
  ]
  const by = new Map<string, any[]>()
  for (const v of visits) (by.get(v.person_id) ?? by.set(v.person_id, []).get(v.person_id)!).push({ at: new Date(v.at), type: v.type })
  return people.map(p => ({ ...p, tried: [...new Set((by.get(p.id) || []).map(v => v.type))], info: insight(by.get(p.id) || [], rules, p.member) }))
}

export type NewPerson = { name: string; phone?: string | null; email?: string | null; source?: string; area?: string | null; birth_date?: string | null; sample?: boolean }
/** A person is identified by phone number and name together. Adds them, or returns the match and fills in any blanks. */
export async function upsertPerson(n: NewPerson, run: Q = q): Promise<{ id: string; created: boolean }> {
  const phone = cleanPhone(n.phone), name = n.name.trim().replace(/\s+/g, ' ').slice(0, 120)
  if (!name) throw new UserError('name_needed')
  if (!phone) throw new UserError(n.phone ? 'bad_phone' : 'phone_needed')
  const more = [n.email?.trim().toLowerCase() || null, n.area || null, n.birth_date || null]
  const here = await onPhone(phone, run), noName = NO_NAME.test(name)
  // A number that arrived without a name takes the first real name we learn for it.
  const match = noName ? (here.length === 1 ? here[0] : undefined) : pickByName(name, here.filter(p => !NO_NAME.test(p.name))) ?? here.find(p => NO_NAME.test(p.name))
  if (match) {
    await run('update people set name = case when $5 then $6 else name end, email = coalesce(email, $2), area = coalesce(area, $3), birth_date = coalesce(birth_date, $4::date), updated_at = now() where id = $1', [match.id, ...more, !noName && NO_NAME.test(match.name), name])
    return { id: match.id, created: false }
  }
  const [r] = await run(`insert into people (name, phone, email, area, birth_date, source, is_sample) values ($1,$2,$3,$4,$5::date,$6,$7)
    on conflict (phone, name_key) do update set updated_at = now() returning id, (xmax = 0) created`, [name, phone, ...more, n.source || 'Added by team', !!n.sample])
  return r
}
/** Everyone who uses this phone number, the one we messaged most recently first. */
export const onPhone = (phone: string, run: Q = q) => run<{ id: string; name: string }>(`select id, name from people p where phone = $1 and erased_at is null
  order by (select max(created_at) from messages m where m.person_id = p.id) desc nulls last, member_no`, [phone])

/** Pairs that may be one person entered twice: the same phone, or the same name with another phone. */
export const duplicates = () => q(`select a.id a, b.id b, a.name an, b.name bn, a.phone ap, b.phone bp, a.member_no ano, b.member_no bno, a.phone = b.phone same_phone,
    (select count(*)::int from bookings where person_id = a.id) abooks, (select count(*)::int from bookings where person_id = b.id) bbooks
  from people a join people b on a.member_no < b.member_no and (a.phone = b.phone or a.name_key = b.name_key)
  where a.erased_at is null and b.erased_at is null and a.is_sample = b.is_sample and not exists (select 1 from followups f where f.key = 'different:' || a.id || ':' || b.id) order by a.name limit 100`)

/** Joins two entries for one person. Everything moves to `keep`, then the other entry is deleted. */
export function mergePeople(keep: string, drop: string, who: { id: string | null; name: string }) {
  return tx(async run => {
    if (keep === drop) throw new UserError('not_found')
    const l = await run('select *, birth_date::text born from people where id = any($1::uuid[]) and erased_at is null order by id for update', [[keep, drop]])
    const k = l.find(p => p.id === keep), d = l.find(p => p.id === drop); if (!k || !d) throw new UserError('not_found')
    // Both booked the same event: keep one booking, with the better of the two answers.
    await run(`update payments y set booking_id = b1.id from bookings b1 join bookings b2 on b2.event_id = b1.event_id where b1.person_id = $1 and b2.person_id = $2 and y.booking_id = b2.id`, [keep, drop])
    await run(`update bookings b1 set attended = case when b1.attended or b2.attended then true else coalesce(b1.attended, b2.attended) end,
        status = case when 'booked' in (b1.status, b2.status) then 'booked' else b1.status end,
        payment_status = case when 'paid' in (b1.payment_status, b2.payment_status) then 'paid' else b1.payment_status end,
        price = case when b1.payment_status <> 'paid' and b2.payment_status = 'paid' then b2.price else b1.price end
      from bookings b2 where b1.person_id = $1 and b2.person_id = $2 and b2.event_id = b1.event_id`, [keep, drop])
    await run('delete from bookings where person_id = $2 and event_id in (select event_id from bookings where person_id = $1)', [keep, drop])
    // A "no" on either entry stays a "no".
    const no = await run(`select purpose, max(notice_version) v from (select distinct on (person_id, purpose) purpose, granted, notice_version from consents where person_id = any($1::uuid[]) order by person_id, purpose, id desc) x where not granted group by purpose`, [[keep, drop]])
    for (const t of ['bookings', 'payments', 'messages', 'notes', 'memberships', 'family_contacts', 'consents']) await run(`update ${t} set person_id = $1 where person_id = $2`, [keep, drop])
    for (const c of no) await run("insert into consents (person_id, purpose, granted, source, notice_version, staff_id) values ($1,$2,false,'Kept when two entries were joined',$3,$4)", [keep, c.purpose, c.v, who.id])
    await run('update people set referrer_id = nullif($1::uuid, id) where referrer_id = $2', [keep, drop])
    await run(`update outbox set payload = jsonb_set(payload, '{person_id}', to_jsonb($1::text)) where payload->>'person_id' = $2`, [keep, drop])
    await run('delete from people where id = $1', [drop])
    await run(`update people set email = coalesce(email, $2), area = coalesce(area, $3), language = coalesce(language, $4), work_status = coalesce(work_status, $5), family_note = coalesce(family_note, $6), interests = coalesce(interests, $7), availability = coalesce(availability, $12),
      birth_date = coalesce(birth_date, $8::date), app_user_id = coalesce(app_user_id, $9), referrer_id = coalesce(referrer_id, nullif($10::uuid, id)), created_at = least(created_at, $11::timestamptz), updated_at = now() where id = $1`,
      [keep, d.email, d.area, d.language, d.work_status, d.family_note, d.interests, d.born, d.app_user_id, d.referrer_id, new Date(d.created_at).toISOString(), d.availability])
    await audit(who, 'Joined two entries for one person', 'person', keep, { removed: d.member_no }, run)
  })
}
export async function setConsent(personId: string, purpose: 'whatsapp' | 'profile', granted: boolean, source: string, version: string, staffId: string | null, run: Q = q) {
  const [c] = await run('select granted from consents where person_id = $1 and purpose = $2 order by id desc limit 1', [personId, purpose])
  if (c?.granted === granted) return
  await run('insert into consents (person_id, purpose, granted, source, notice_version, staff_id) values ($1,$2,$3,$4,$5,$6)', [personId, purpose, granted, source, version, staffId])
  // Without permission to hold profile details, they are removed.
  if (purpose === 'profile' && !granted) {
    await run('update people set work_status = null, family_note = null, interests = null, availability = null, birth_date = null, updated_at = now() where id = $1', [personId])
    await run('delete from family_contacts where person_id = $1', [personId])
    await run("delete from note_changes where field in ('work_status','interests','family_note','availability','birth_date') and note_id in (select id from notes where person_id = $1)", [personId])
  }
}
export const hasConsent = async (personId: string, purpose: 'whatsapp' | 'profile', run: Q = q) =>
  !!(await run('select granted from consents where person_id = $1 and purpose = $2 order by id desc limit 1', [personId, purpose]))[0]?.granted

/** Everything held about one person, for when they ask for a copy. */
export async function exportPerson(id: string) {
  const one = (sql: string) => q(sql, [id])
  const [person] = await one('select member_no, name, phone, email, birth_date::text, area, language, work_status, family_note, interests, availability, source, created_at from people where id = $1 and erased_at is null')
  if (!person) throw new UserError('not_found')
  return {
    person,
    family_contacts: await one('select name, relation, phone from family_contacts where person_id = $1'),
    permissions: await one('select purpose, granted, source, notice_version, at from consents where person_id = $1 order by id'),
    bookings: await one('select e.title, e.starts_at, b.status, b.payment_status, b.price price_in_paise, b.attended from bookings b join events e on e.id = b.event_id where b.person_id = $1 order by e.starts_at'),
    memberships: await one('select p.name, m.starts_on::text, m.ends_on::text, m.status from memberships m join plans p on p.id = m.plan_id where m.person_id = $1'),
    payments: await one('select provider_id, amount amount_in_paise, refunded refunded_in_paise, method, paid_at, status from payments where person_id = $1 order by paid_at'),
    messages: await one('select direction, body, status, created_at from messages where person_id = $1 order by created_at'),
    notes: await one('select kind, body, at from notes where person_id = $1 order by at'),
  }
}
/** Removes who the person is. Attendance counts and payment amounts stay, without a name, so accounts still add up. */
export async function erasePerson(id: string, who: { id: string | null; name: string }) {
  await tx(async run => {
    const [p] = await run('select phone from people where id = $1 and erased_at is null for update', [id])
    if (!p) throw new UserError('not_found')
    await run(`update bookings set status = 'cancelled' where person_id = $1 and event_id in (select id from events where starts_at > now())`, [id])
    for (const t of ['notes', 'messages', 'family_contacts']) await run(`delete from ${t} where person_id = $1`, [id])
    await run('update payments set payer_name = null, payer_phone = null, payer_email = null where person_id = $1 or (person_id is null and payer_phone = $2)', [id, p.phone])
    // Copies of what other tools sent about this person.
    if (p.phone) await run(`delete from inbound where payload::text like '%' || $1 || '%'`, [p.phone.slice(-10)])
    await run(`delete from outbox where payload->>'person_id' = $1`, [id])
    await run('delete from uploads')
    await run(`update people set name = 'Removed person', phone = null, email = null, birth_date = null, area = null, language = null, work_status = null,
      family_note = null, interests = null, availability = null, app_user_id = null, erased_at = now(), updated_at = now() where id = $1`, [id])
    await audit(who, 'Erased a person', 'person', id, undefined, run)
  })
}
export { SYSTEM }
