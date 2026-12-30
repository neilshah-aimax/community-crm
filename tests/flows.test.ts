// Whole journeys against a real database. Uses TEST_DATABASE_URL if set, otherwise the built-in one.
import assert from 'node:assert/strict'
import { before, beforeEach, test } from 'node:test'
delete process.env.DATABASE_URL
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
Object.assign(process.env, { TEST_DB: '1', APP_SECRET: 'x'.repeat(40), RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'whsec', INTERAKT_API_KEY: 'i', INTERAKT_WEBHOOK_SECRET: 'isec', NEODOVE_WEBHOOK_KEY: 'n'.repeat(30), MEMBER_APP_API_KEY: 'm'.repeat(30), MEMBER_APP_WEBHOOK_URL: 'https://app.test/hook' })
const { connect, migrate, q, tx } = await import('../lib/db.ts')
const { DEFAULTS, getSettings, saveSetting } = await import('../lib/settings.ts')
const { runOutbox, enqueue } = await import('../lib/outbox.ts')
const { book, cancel, saveAttendance } = await import('../lib/bookings.ts')
const { erasePerson, exportPerson, duplicates, hasConsent, loadPeople, mergePeople, setConsent, upsertPerson } = await import('../lib/people.ts')
const { handle, process: replay } = await import('../lib/inbound.ts')
const { linkPayment } = await import('../lib/connectors/razorpay.ts')
const { send } = await import('../lib/messages-out.ts')
const { tick } = await import('../lib/tick.ts')
const { addSample, removeSample } = await import('../lib/sample.ts')
const { eventResults, ranking, referrers, sources, SORTS } = await import('../lib/insights-data.ts')
const { apply, loadExisting, plan, readFile } = await import('../lib/import.ts')
const { exportFile, template } = await import('../lib/export.ts')
const { default: writeXlsx } = await import('write-excel-file/node')
const { audit } = await import('../lib/audit.ts')

let calls: { url: string; body: any }[] = [], reply: (url: string) => Response | Promise<Response>, n = 0
globalThis.fetch = (async (url: any, o: any) => { calls.push({ url: String(url), body: JSON.parse(o.body) }); return reply(String(url)) }) as any
before(async () => { const d = await connect(); if (process.env.DATABASE_URL) await d.run('drop schema public cascade; create schema public'); await migrate(d); await migrate(d) })
beforeEach(async () => {
  await q('truncate uploads, staff, sessions, people, events, plans, outbox, inbound, payments, settings, followups, error_log, rate_hits cascade')
  await saveSetting('features', { memberships: true, razorpay: true, interakt: true, neodove: true, member_app: false, note_ai: false })
  calls = []; reply = u => Response.json(u.includes('razorpay') ? { id: 'plink_' + ++n, short_url: 'https://rzp.io/l/' + n } : { result: true, id: 'wa_' + ++n })
})
const person = async (name = 'Asha Rao', phone = '98765' + String(++n).padStart(5, '0')) => (await upsertPerson({ name, phone })).id
const event = async (o: any = {}) => (await q(`insert into events (code, title, type, starts_at, ends_at, price, capacity, status, pay_mode, payment_url, owner_id) values ($1,'Chair yoga','Wellness', now() + make_interval(hours => $2::int), now() + make_interval(hours => $2::int + 1), $3, $4, 'published', $5, $6, $7) returning *`, [o.code ?? 'WA-' + String(++n).padStart(5, '0'), o.hours ?? 48, o.price ?? 30000, o.capacity ?? null, o.pay ?? 'auto', o.url ?? null, o.owner ?? null]))[0]
const S = () => getSettings(), one = async (sql: string, p: any[] = []) => (await q(sql, p))[0]
const paid = (o: any) => JSON.stringify({ event: o.kind ?? 'payment.captured', created_at: 1798000000, payload: { payment: { entity: { id: o.id, amount: o.amount ?? 30000, method: 'upi', contact: o.phone ?? '+919999900000', email: null, notes: o.notes ?? [], description: o.desc ?? '', created_at: 1798000000 } }, ...(o.ref && { payment_link: { entity: { id: o.link ?? 'plink_x', reference_id: o.ref, notes: null } } }) } })
const status = async (id: string) => (await one('select payment_status p from bookings where id = $1', [id])).p

test('a booking gets its own Razorpay link, and paying it marks the booking', async () => {
  const p = await person(), e = await event(), { booking } = await book(e.id, p, 'team', await S())
  await runOutbox()
  assert.equal(calls[0].body.reference_id, 'B' + booking.id); assert.equal(calls[0].body.amount, 30000); assert.ok(calls[0].body.reference_id.length <= 40)
  assert.match((await one('select payment_url u from bookings where id = $1', [booking.id])).u, /rzp\.io/)
  // Razorpay tells us twice, in the awkward order, and repeats itself.
  await handle('razorpay', paid({ id: 'pay_1' }), 'ev1'); assert.equal((await one("select match from payments where provider_id = 'pay_1'")).match, 'review')
  for (const ev of ['ev2', 'ev2', 'ev3']) await handle('razorpay', paid({ id: 'pay_1', kind: 'payment_link.paid', ref: 'B' + booking.id }), ev)
  assert.equal(await status(booking.id), 'paid')
  assert.deepEqual(await one("select match, count(*) over ()::int n from payments"), { match: 'matched', n: 1 })
})
test('a second payment for the same booking is held for review', async () => {
  const { booking } = await book((await event()).id, await person(), 'team', await S())
  for (const id of ['pay_a', 'pay_b']) await handle('razorpay', paid({ id, kind: 'payment_link.paid', ref: 'B' + booking.id }), id)
  assert.match((await one("select reason from payments where provider_id = 'pay_b' and match = 'review'")).reason, /already paid/)
})
test('underpaying does not mark a booking as paid', async () => {
  const { booking } = await book((await event()).id, await person(), 'team', await S())
  await handle('razorpay', paid({ id: 'pay_low', amount: 100, kind: 'payment_link.paid', ref: 'B' + booking.id }), 'low'); assert.equal(await status(booking.id), 'unpaid')
})
test('a shared page finds the event by code and the person by phone', async () => {
  const e = await event({ code: 'WA-ABCDE', pay: 'shared', url: 'https://rzp.io/x' }), p = await person('Asha Rao', '9876500001')
  await handle('razorpay', paid({ id: 'pay_s', phone: '+919876500001', desc: 'Yoga (WA-ABCDE)' }), 's1')
  assert.equal((await one('select payment_status p from bookings where event_id = $1 and person_id = $2', [e.id, p])).p, 'paid')
  await handle('razorpay', paid({ id: 'pay_new', phone: '+919876500009', desc: 'WA-ABCDE', notes: { attendee_name: 'New Person', attendee_phone: '9876500008' } }), 's2')
  assert.equal((await one("select source from people where phone = '+919876500008'")).source, 'Paid for an event')
})
test('a relative’s payment suggests the right member, and staff confirm it', async () => {
  const e = await event({ code: 'WA-FAMLY' }), p = await person('Lata Bhatt')
  await q("insert into family_contacts (person_id, name, phone) values ($1,'Rohan','+919876599999')", [p])
  await handle('razorpay', paid({ id: 'pay_f', phone: '+919876599999', desc: 'WA-FAMLY' }), 'f1')
  const y = await one("select * from payments where provider_id = 'pay_f'"); assert.equal(y.person_id, p); assert.match(y.reason, /Rohan, family of Lata/)
  await linkPayment(y.id, p, e.id, await S()); await linkPayment(y.id, p, e.id, await S())
  assert.equal((await one('select payment_status s from bookings where person_id = $1', [p])).s, 'paid')
})
test('refunds', async () => {
  const { booking } = await book((await event()).id, await person(), 'team', await S()); await handle('razorpay', paid({ id: 'pay_r', kind: 'payment_link.paid', ref: 'B' + booking.id }), 'r1')
  const rf = (amount: number) => JSON.stringify({ event: 'refund.processed', payload: { payment: { entity: { id: 'pay_r', amount_refunded: amount } }, refund: { entity: { payment_id: 'pay_r', amount } } } })
  await handle('razorpay', rf(100), 'r2'); await handle('razorpay', rf(100), 'r2-again'); assert.equal((await one('select refunded from payments')).refunded, 100); assert.equal(await status(booking.id), 'paid'); await handle('razorpay', rf(30000), 'r3'); assert.equal(await status(booking.id), 'refunded')
})
test('the last place is never sold twice, and the waiting list moves up', async () => {
  const e = await event({ capacity: 1 }), s = await S(), ids = await Promise.all([1, 2, 3, 4].map(() => person())), r = await Promise.all(ids.map(p => book(e.id, p, 'app', s)))
  assert.equal(r.filter(x => x.booking.status === 'booked').length, 1); assert.equal(r.filter(x => x.booking.status === 'waitlist').length, 3)
  await cancel(r.find(x => x.booking.status === 'booked')!.booking.id, s); assert.equal((await one("select count(*)::int n from bookings where event_id = $1 and status = 'booked'", [e.id])).n, 1)
  assert.equal((await book(e.id, ids[0], 'app', s)).booking.person_id, ids[0])
})
test('nobody can cancel someone else’s booking', async () => { const { booking } = await book((await event()).id, await person(), 'app', await S()); await assert.rejects(cancel(booking.id, DEFAULTS, await person())) })
test('memberships cover events until the monthly limit', async () => {
  const p = await person(), [l] = await q("insert into plans (name, price, months, discount_percent, included_per_month) values ('Gold', 600000, 12, 100, 1) returning id")
  const [m] = await q("insert into memberships (person_id, plan_id, starts_on, ends_on, price) values ($1,$2,current_date - 1,current_date + 300,600000) returning id", [p, l.id])
  assert.equal((await book((await event()).id, p, 'team', await S())).booking.payment_status, 'unpaid') // membership not paid yet
  await handle('razorpay', paid({ id: 'pay_m', amount: 600000, kind: 'payment_link.paid', ref: 'M' + m.id }), 'm1'); assert.equal((await one('select status from memberships')).status, 'active')
  assert.equal((await book((await event({ hours: 3 })).id, p, 'team', await S())).booking.payment_status, 'membership')
  assert.equal((await book((await event({ hours: 3 })).id, p, 'team', await S())).booking.payment_status, 'unpaid')
})
test('attendance: reminder, then marking, then the profile changes', async () => {
  const [boss] = await q("insert into staff (name, email, role, password_hash) values ('Boss','b@x.in','admin','h') returning id"), [host] = await q("insert into staff (name, email, phone, password_hash) values ('Host','h@x.in','+919800000001','h') returning id")
  const t = (await S()).templates.map(x => x.key === 'staff_attendance' ? { ...x, interakt: 'mark_attendance' } : x); await saveSetting('templates', t)
  const e = await event({ hours: -3, owner: host.id }), a = await person(), b = await person(), s = await S()
  const [x, y] = [(await book(e.id, a, 'team', s)).booking, (await book(e.id, b, 'team', s)).booking]
  await tick(); await tick()
  assert.equal((await one('select count(*)::int n from notifications where staff_id = $1', [host.id])).n, 1); assert.equal(calls.filter(c => c.body.template?.name === 'mark_attendance').length, 1)
  await q("update events set starts_at = now() - interval '51 hours', ends_at = now() - interval '50 hours' where id = $1", [e.id]); await tick()
  assert.equal((await one('select count(*)::int n from notifications where staff_id = $1', [boss.id])).n, 1)
  await assert.rejects(saveAttendance(e.id, { [x.id]: true }, true, host.id), /marks_missing/)
  assert.equal((await one('select attended from bookings where id = $1', [x.id])).attended, null) // nothing half-saved
  await saveAttendance(e.id, { [x.id]: true, [y.id]: false }, true, host.id)
  const l = await loadPeople(s.rules); assert.equal(l.find(p => p.id === a).info.visits, 1); assert.equal(l.find(p => p.id === b).info.visits, 0)
  assert.equal((await one('select count(*)::int n from notifications where read_at is null')).n, 0)
  await assert.rejects(saveAttendance((await event({ hours: 30 })).id, {}, false, host.id), /too_early/)
})
test('before attendance is taken, a paid place counts as a visit', async () => { const p = await person(), e = await event({ hours: -5, price: 0 }); await book(e.id, p, 'team', await S()); assert.equal((await loadPeople(DEFAULTS.rules))[0].info.visits, 1) })
test('WhatsApp: needs permission, sends once, follows the message, honours STOP', async () => {
  const p = await person('Asha Rao', '9876512345'); await saveSetting('templates', DEFAULTS.templates.map(t => ({ ...t, interakt: 'code_' + t.key })))
  await assert.rejects(send(p, 'hello', null as any), /no_consent/)
  await setConsent(p, 'whatsapp', true, 'test', 'v1', null); await send(p, 'hello', null as any); await assert.rejects(send(p, 'hello', null as any), /just_sent/); await assert.rejects(send(p, 'renewal', null as any), /blanks/)
  await runOutbox(); await runOutbox(); assert.equal(calls.length, 1); assert.deepEqual(calls[0].body.template.bodyValues, ['Asha']); assert.equal(calls[0].body.phoneNumber, '9876512345')
  const m = await one('select * from messages'), hook = (type: string, o: any = {}) => handle('interakt', JSON.stringify({ type, data: { customer: { channel_phone_number: '919876512345' }, message: { id: m.provider_id, ...o } } }), null)
  await hook('message_api_read'); await hook('message_api_delivered'); assert.equal((await one('select status from messages where id = $1', [m.id])).status, 'read')
  await hook('message_received', { id: 'in1', message: 'STOP' }); assert.equal(await hasConsent(p, 'whatsapp'), false)
})
test('an unclear failure never sends a WhatsApp message twice; Razorpay is retried', async () => {
  const p = await person(); await setConsent(p, 'whatsapp', true, 't', 'v', null); await saveSetting('templates', DEFAULTS.templates.map(t => ({ ...t, interakt: 'x' })))
  reply = () => Promise.reject(new Error('socket closed')); await send(p, 'hello', null as any); await book((await event()).id, p, 'team', await S()); await runOutbox()
  assert.equal((await one('select status from messages')).status, 'failed')
  const j = await one("select status, attempts, last_error from outbox where kind = 'razorpay.link'"); assert.equal(j.status, 'pending'); assert.match(j.last_error, /did not answer/)
  reply = () => Response.json({ id: 'plink_ok', short_url: 'https://rzp.io/ok' }); await q("update outbox set next_at = now() where status = 'pending'"); await runOutbox(); assert.equal((await one('select payment_url u from bookings')).u, 'https://rzp.io/ok')
})
test('NeoDove leads arrive under any field names, and can be replayed after fixing the names', async () => {
  await handle('neodove', JSON.stringify({ data: { lead: { 'Lead Name': 'Kamala Iyer', Mobile: '98765 11111', Campaign: 'Insta Dec' } } }), null)
  assert.equal((await one("select source from people where phone = '+919876511111'")).source, 'Instagram ad')
  await handle('neodove', JSON.stringify({ who: 'Usha', tel_no: '9876522222' }), null); const f = await one("select * from inbound where status = 'failed'"); assert.match(f.error, /No phone number/)
  const s = await S(); await saveSetting('neodove', { ...s.neodove, phone: 'tel_no', name: 'who' }); await replay(f.id); assert.equal((await one("select name from people where phone = '+919876522222'")).name, 'Usha')
})
test('a switched-off connection refuses data, so the sender tries again later', async () => { await saveSetting('features', { ...DEFAULTS.features }); assert.equal((await handle('razorpay', paid({ id: 'x' }), 'z')).status, 503); assert.equal((await one('select count(*)::int n from inbound')).n, 0) })
test('export and erase', async () => {
  const p = await person('Usha Nair', '9876533333'), { booking } = await book((await event()).id, p, 'team', await S()); await handle('razorpay', paid({ id: 'pay_e', phone: '+919876533333', kind: 'payment_link.paid', ref: 'B' + booking.id }), 'e1')
  assert.equal((await exportPerson(p)).payments.length, 1)
  await erasePerson(p, { id: null, name: 'Test' })
  for (const t of ['people', 'payments', 'inbound', 'messages', 'notes', 'outbox', 'audit_log']) { const all = JSON.stringify(await q(`select * from ${t}`)); assert.ok(!all.includes('9876533333') && !all.includes('Usha'), t) }
  assert.equal((await one('select sum(amount)::int n from payments')).n, 30000)
})
test('withdrawing profile permission removes those details', async () => { const p = await person(); await setConsent(p, 'profile', true, 't', 'v', null); await q("update people set family_note = 'x', birth_date = '1960-01-01' where id = $1", [p]); await setConsent(p, 'profile', false, 't', 'v', null); assert.deepEqual(await one('select family_note, birth_date from people where id = $1', [p]), { family_note: null, birth_date: null }) })
test('the activity record cannot be changed', async () => { await audit({ id: null, name: 'T' }, 'x'); await assert.rejects(q("update audit_log set action = 'y'")); await assert.rejects(q('delete from audit_log')) })
test('sample data loads, never leaves the building, and is fully removed', async () => {
  const s = await S(), real = await (async () => { await addSample(s); return person('Real Person') })()
  const b = await one("select b.id, b.person_id from bookings b join people p on p.id = b.person_id where p.is_sample and b.payment_status = 'unpaid' limit 1"); await enqueue('razorpay.link', { booking_id: b.id }, null); await runOutbox(); assert.equal(calls.length, 0)
  const l = await loadPeople(s.rules); assert.equal(l.length, 73); for (const h of ['Active', 'At risk']) assert.ok(l.some(p => p.info.health === h), h)
  await removeSample(); assert.deepEqual((await q('select id from people')).map(r => r.id), [real]); assert.equal((await one('select count(*)::int n from events')).n, 0); assert.equal((await one('select count(*)::int n from payments')).n, 0)
})
test('every table is closed to outside web access', async () => assert.deepEqual(await q("select tablename from pg_tables where schemaname = 'public' and not rowsecurity"), []))
test('a failed database step leaves nothing behind', async () => { await assert.rejects(tx(async t => { await t("insert into followups (key) values ('zz')"); throw new Error('stop') })); assert.equal((await q("select 1 from followups where key = 'zz'")).length, 0) })

const T = { id: null, name: 'Test' }
test('a person is a name and a phone together', async () => {
  const a = await upsertPerson({ name: 'Asha Rao', phone: '9876560001' }), b = await upsertPerson({ name: 'Anil Rao', phone: '9876560001' }), c = await upsertPerson({ name: 'asha rao', phone: '+91 98765 60001', email: 'a@x.in' }), d = await upsertPerson({ name: 'Asha Rao', phone: '9876560002' })
  assert.ok(a.created && b.created && d.created && !c.created); assert.equal(c.id, a.id); assert.equal((await one('select email from people where id = $1', [a.id])).email, 'a@x.in')
  await assert.rejects(upsertPerson({ name: 'No Phone' }), /phone_needed/); assert.equal((await duplicates()).length, 2)
  const r = await Promise.all([1, 2, 3].map(() => upsertPerson({ name: 'Same Time', phone: '9876560003' }))); assert.equal(new Set(r.map(x => x.id)).size, 1)
})
test('a number first seen without a name takes the real name later', async () => {
  await handle('interakt', JSON.stringify({ type: 'message_received', data: { customer: { channel_phone_number: '919876560010' }, message: { id: 'm1', message: 'hi' } } }), null)
  const p = await upsertPerson({ name: 'Kamala Iyer', phone: '9876560010' }); assert.equal(p.created, false); assert.equal((await one('select name from people')).name, 'Kamala Iyer')
})
test('a couple on one phone: payments go by name, or wait for a person', async () => {
  const e = await event({ code: 'WA-COUPL' }); const [h, w] = [(await upsertPerson({ name: 'Anil Rao', phone: '9876560020' })).id, (await upsertPerson({ name: 'Asha Rao', phone: '9876560020' })).id]
  await handle('razorpay', paid({ id: 'pay_c1', phone: '+919876560020', desc: 'WA-COUPL' }), 'c1'); assert.match((await one("select reason from payments where provider_id = 'pay_c1' and match = 'review'")).reason, /shared by Anil Rao and Asha Rao/)
  await handle('razorpay', paid({ id: 'pay_c2', phone: '+919876560020', desc: 'WA-COUPL', notes: { attendee_name: 'Asha', attendee_phone: '9876560020' } }), 'c2'); assert.equal((await one("select person_id p from payments where provider_id = 'pay_c2'")).p, w)
  for (const p of [h, w]) await setConsent(p, 'whatsapp', true, 't', 'v', null)
  await handle('interakt', JSON.stringify({ type: 'message_received', data: { customer: { channel_phone_number: '919876560020' }, message: { id: 's1', message: 'stop' } } }), null); assert.ok(!(await hasConsent(h, 'whatsapp')) && !(await hasConsent(w, 'whatsapp')))
})
test('joining two entries loses nothing', async () => {
  const s = await S(), a = await person('Usha Nair'), b = await person('Usha Nair'), both = await event({ hours: -5 }), only = await event({ hours: -9 })
  await book(both.id, a, 'team', s); const x = (await book(both.id, b, 'team', s)).booking, y = (await book(only.id, b, 'team', s)).booking
  await handle('razorpay', paid({ id: 'pay_j', kind: 'payment_link.paid', ref: 'B' + x.id }), 'j1'); await saveAttendance(both.id, { [x.id]: true }, false, null as any); await saveAttendance(only.id, { [y.id]: true }, false, null as any)
  await setConsent(a, 'whatsapp', true, 't', 'v', null); await setConsent(b, 'whatsapp', false, 't', 'v', null); await q("update people set birth_date = '1960-01-31', app_user_id = 'app9' where id = $1", [b]); await q('update people set referrer_id = $1 where id = $2', [a, b])
  await mergePeople(a, b, T)
  assert.deepEqual(await q('select person_id p, attended, payment_status s from bookings order by payment_status'), [{ p: a, attended: true, s: 'paid' }, { p: a, attended: true, s: 'unpaid' }])
  assert.deepEqual(await one('select person_id p, booking_id is not null b from payments'), { p: a, b: true }); assert.equal(await hasConsent(a, 'whatsapp'), false)
  assert.deepEqual(await q('select id, birth_date::text d, app_user_id u, referrer_id r from people'), [{ id: a, d: '1960-01-31', u: 'app9', r: null }]); await assert.rejects(mergePeople(a, a, T))
})
test('members pay per event at a discount, up to a monthly limit', async () => {
  const p = await person(), [l] = await q("insert into plans (name, price, months, discount_percent, included_per_month) values ('Silver', 300000, 12, 25, 1) returning id"); await q("insert into memberships (person_id, plan_id, starts_on, ends_on, price, status) values ($1,$2,current_date - 1,current_date + 300,300000,'active')", [p, l.id])
  const get = async () => { const { booking: b } = await book((await event({ hours: 3 })).id, p, 'team', await S()); return [b.price, b.payment_status, b.member_price] }
  assert.deepEqual(await get(), [22500, 'unpaid', true]); assert.deepEqual(await get(), [30000, 'unpaid', false])
})
test('top members: rupees after refunds, visits, dates and order', async () => {
  const s = await S(), [a, b, c] = [await person('Aa'), await person('Bb'), await person('Cc')], pay = (p: string, amount: number, day: string, refunded = 0, m: string | null = null) => q("insert into payments (provider_id, amount, refunded, paid_at, person_id, match, membership_id) values ($1,$2,$3,$4,$5,'matched',$6)", ['t' + ++n, amount, refunded, day + 'T10:00:00+05:30', p, m])
  await pay(a, 90000, '2026-06-10', 50000); await pay(b, 60000, '2026-06-30'); await pay(b, 99900, '2026-07-01'); await pay(c, 10000, '2026-06-01'); await q("insert into payments (provider_id, amount, paid_at, person_id) values ('rev', 999999, '2026-06-05', $1)", [c]) // unmatched money is not counted
  const june = await ranking('2026-06-01', '2026-06-30', 'paid', null); assert.deepEqual(june.map(x => [x.name, x.paid]), [['Bb', 60000], ['Aa', 40000], ['Cc', 10000]])
  const e1 = await event({ hours: -30, price: 0 }), e2 = await event({ hours: -50, price: 0 }), k = (await one('select current_date - 10 a, current_date + 1 b')); for (const e of [e1, e2]) await book(e.id, c, 'team', s); const x = (await book(e1.id, a, 'team', s)).booking; await saveAttendance(e1.id, { [x.id]: false }, false, null as any)
  const now = await ranking(new Date(k.a).toISOString().slice(0, 10), new Date(+new Date(k.b) + 864e5).toISOString().slice(0, 10), 'events', null); assert.deepEqual(now.map(x => [x.name, x.events]), [['Cc', 2]]) // Aa booked but did not come
  for (const sort of Object.keys(SORTS)) await ranking('2000-01-01', '2100-01-01', sort as any, 'Wellness')
  const [w] = await eventResults('2000-01-01', '2100-01-01', 'type'); assert.deepEqual([w.events, w.came, w.absent, w.marked, w.fresh], [2, 2, 1, 1, 1])
  for (const g of ['area', 'day', 'time'] as const) assert.ok((await eventResults('2000-01-01', '2100-01-01', g)).length)
  await q('update people set referrer_id = $1 where id = $2', [b, c]); assert.deepEqual((await referrers()).map(r => [r.name, r.brought, r.joined, r.paid]), [['Bb', 1, 1, 10000]]); assert.equal((await sources())[0].joined, 1)
})
const D = (s: string) => ({ value: new Date(s + 'Z'), type: Date, format: 'dd/mm/yyyy' }), xlsx = (o: Record<string, any[][]>) => writeXlsx(Object.entries(o).map(([sheet, rows]) => ({ sheet, data: rows.map(r => r.map(c => (c === null || c?.type ? c : { value: c, type: c.constructor }))) })) as any).toBuffer() as Promise<Buffer>
const total = async () => one('select (select count(*)::int from people) p, (select count(*)::int from bookings) b, (select count(*)::int from payments) y, (select count(*)::int from events) e')
test('Excel: a messy real-life workbook', async () => {
  const s = await S(), known = await person('Asha Rao', '9876570001'); await q("update people set area = 'Juhu' where id = $1", [known]); await setConsent(known, 'whatsapp', false, 'STOP', 'v', null)
  const file = await xlsx({
    Members: [['Community members 2026'], [null], ['Full Name', 'Mobile', 'Location', 'DOB', 'WhatsApp OK', 'Profile OK', 'Join Date', 'Notes'],
      ['Asha', 9876570001, 'Bandra', null, 'yes', null, null, 'x'], ['Bina Shah', '98765 70002', 'bandra', D('1960-04-30T00:00:00'), 'Yes', 'yes', D('2026-03-05T00:00:00'), null], ['Chand Mehta', '+91-98765-70002', null, '01/02/1958', 'no', null, null, null], ['No Phone', null, null, null, null, null, null, null], ['Bad Phone', 12345, null, null, null, null, null, null]],
    Log: [['Attendee', 'Phone', 'Activity', 'Event Date', 'Start time', 'Category', 'Amount Paid', 'Came', 'Razorpay ID'],
      ['Bina Shah', 9876570002, 'Chair Yoga', D('2026-04-02T00:00:00'), { value: 0.75, type: Number, format: 'hh:mm' }, 'wellness', 300, 'yes', 'pay_OLD1'], ['Asha Rao', 9876570001, 'chair yoga ', '02/04/2026', null, null, '₹300', 'no', 'pay_OLD1'], ['Bina Shah', 9876570002, 'Chair Yoga', '2 Apr 2026', '6 PM', null, 300, 'yes', null], ['Deep New', '9876570004', 'Fort walk', '10/05/2026', null, null, null, null, null], ['Bina Shah', 9876570002, 'Later', '01/01/2090', null, null, 5, null, null], ['Bina Shah', 9876570002, 'Fort walk', '10/05/2026', null, null, 'lots', null, null]],
    Totals: [['Month', 'Sum'], ['April', 600]],
  })
  const sheets = await readFile('members.xlsx', file); assert.deepEqual(sheets.map(x => x.kind), ['people', 'history', 'skip'])
  const look = plan(sheets, await loadExisting(q), false, s); assert.equal((await total()).p, 1) // looking changes nothing
  const p = await apply(sheets, false, s, T); assert.deepEqual([p.people.length, p.events.length, p.bookings.length, p.problems.length], [look.people.length, look.events.length, look.bookings.length, look.problems.length])
  assert.deepEqual(p.problems.map(x => [x.sheet, x.row]), [['Members', 7], ['Members', 8], ['Log', 6], ['Log', 7]]); assert.deepEqual([p.people.length, p.events.length, p.bookings.length, p.saidNo, p.heldBack], [3, 2, 3, 1, 1])
  assert.equal(await hasConsent(known, 'whatsapp'), false); assert.equal((await one('select area from people where id = $1', [known])).area, 'Juhu') // kept: not replacing
  assert.deepEqual(await one("select area, birth_date::text b, to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') c from people where name = 'Bina Shah'"), { area: 'Bandra', b: '1960-04-30', c: '2026-03-05' }); assert.equal((await one("select birth_date from people where name = 'Chand Mehta'")).birth_date, null)
  assert.deepEqual(await one("select title, type, to_char(starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') t, price from events where title = 'Chair Yoga'"), { title: 'Chair Yoga', type: 'Wellness', t: '2026-04-02 18:00', price: 30000 })
  assert.deepEqual((await ranking('2026-04-01', '2026-04-30', 'paid', null)).map(x => [x.name, x.paid, x.events]), [['Bina Shah', 30000, 1], ['Asha Rao', 30000, 0]]) // past money now counts
  const again = await apply(await readFile('members.xlsx', file), false, s, T); assert.deepEqual([again.people.length, again.changed.length, again.events.length, again.bookings.length, again.payments.length, again.consents.length], [0, 0, 0, 0, 0, 0])
  await apply(await readFile('members.xlsx', file), true, s, T); assert.equal((await one('select area from people where id = $1', [known])).area, 'Bandra')
})
test('Excel: downloads can be uploaded again, and unknown files are refused kindly', async () => {
  const s = await S(); await addSample(s); const was = await total()
  for (const k of ['people', 'bookings']) { const [sh] = await readFile(k + '.xlsx', (await exportFile(k, {}))!); assert.equal(sh.kind, k === 'people' ? 'people' : 'history'); const p = await apply([sh], true, s, T); assert.deepEqual([p.people.length, p.changed.length, p.consents.length, p.bookings.length, p.events.length, p.problems.filter(x => !/future/.test(x.why)).length], [0, 0, 0, 0, 0, 0], k) }
  assert.deepEqual(await total(), was); assert.ok((await exportFile('everything', {}))!.length > 5e4); assert.equal(await exportFile('constructor', {}), null)
  await assert.rejects(readFile('t.xlsx', await template()), /no_rows/); await assert.rejects(readFile('a.xls', Buffer.from('\xd0\xcf old')), /old_excel/); await assert.rejects(readFile('a.xlsx', Buffer.from('PK nonsense')), /not_excel/); await assert.rejects(readFile('a.pdf', Buffer.from('%PDF')), /not_excel/)
})
test('Excel: ten thousand rows', async () => {
  const s = await S(), rows = ['name,phone,event,date,amount', ...Array.from({ length: 9999 }, (_, i) => `Person ${String.fromCharCode(65 + (i % 26))}${i % 1500},98${70000000 + (i % 1500)},Event ${i % 60},${(i % 28) + 1}/0${(i % 9) + 1}/2025,300`)].join('\n'), t = Date.now()
  const p = await apply(await readFile('big.csv', Buffer.from(rows)), false, s, T); assert.equal(p.problems.length, 0); assert.ok(p.bookings.length > 9000); assert.ok(Date.now() - t < 20000)
})
const { decide, saveNote } = await import('../lib/notes.ts')
const me = async () => (await one("insert into staff (name, email, password_hash) values ('Riya', 'r' || random() || '@x.in', 'h') returning id, name")), prof = (p: string) => one('select area, interests, work_status w, family_note f, availability a from people where id = $1', [p]), change = (field: string) => one('select id, status from note_changes where field = $1 order by at desc limit 1', [field])
test('a note fills blanks by itself, asks before replacing, and can be undone', async () => {
  const p = await person(), who = await me(); await setConsent(p, 'profile', true, 't', 'v', null); await q("update people set area = 'Dadar', interests = 'Yoga' where id = $1", [p]); const text = 'Moved to Bandra. Loves carrom and yoga.  Retired.\nPrefers weekday mornings'
  const r = await saveNote(p, 'Phone call', text, who.id); assert.deepEqual([r.filled, r.waiting], [3, 1]); assert.equal((await one('select body from notes')).body, text) // the words are kept exactly
  assert.deepEqual(await prof(p), { area: 'Dadar', interests: 'Yoga, Carrom', w: 'Retired', f: null, a: 'Weekday mornings' })
  await decide((await change('area')).id, 'yes', who); assert.equal((await prof(p)).area, 'Bandra'); await decide((await change('area')).id, 'undo', who); assert.equal((await prof(p)).area, 'Dadar')
  await q("update people set interests = interests || ', Cooking' where id = $1", [p]); await decide((await change('interests')).id, 'undo', who); assert.equal((await prof(p)).interests, 'Yoga, Cooking')
  await q("update people set work_status = 'Working' where id = $1", [p]); await assert.rejects(decide((await change('work_status')).id, 'undo', who), /changed_since/)
  const again = await saveNote(p, 'Phone call', 'Loves cooking', who.id); assert.equal(again.filled, 0)
})
test('private details in a note wait for permission, and go when it is withdrawn', async () => {
  const p = await person(), who = await me(), r = await saveNote(p, 'Phone call', 'Lives in Juhu. Loves carrom. Daughter in Pune.', who.id); assert.deepEqual([r.filled, r.waiting], [1, 2]); assert.deepEqual(await prof(p), { area: 'Juhu', interests: null, w: null, f: null, a: null })
  const c = await change('interests'); await assert.rejects(decide(c.id, 'yes', who), /profile_consent/); await setConsent(p, 'profile', true, 't', 'v', null); await decide(c.id, 'yes', who); assert.equal((await prof(p)).interests, 'Carrom')
  await setConsent(p, 'profile', false, 't', 'v', null); assert.equal((await prof(p)).interests, null); assert.deepEqual((await q('select field from note_changes')).map(x => x.field), ['area'])
})
test('call remarks from NeoDove fill in the profile too', async () => { await handle('neodove', JSON.stringify({ name: 'Usha Iyer', mobile: '9876590001', disposition: 'Interested', remarks: 'Stays in Mulund, speaks Marathi' }), null); assert.deepEqual(await one('select area, language from people'), { area: 'Mulund', language: 'Marathi' }) })
test('the AI reader: hides who it is, is checked, and falls back to the rules', async () => {
  process.env.NOTE_AI_KEY = 'k'; await saveSetting('features', { ...DEFAULTS.features, note_ai: true }); const p = await person('Asha Rao'), who = await me(); await setConsent(p, 'profile', true, 't', 'v', null)
  reply = () => Response.json({ choices: [{ message: { content: 'Sure! {"found":[{"field":"interests","value":"Bhajans"},{"field":"area","value":"dadar"},{"field":"role","value":"admin"},{"field":"birth_date","value":"unknown"}]}' } }] })
  await saveNote(p, 'Phone call', 'Asha Rao ko bhajan pasand hai, Dadar mein rehti hai, 98765 43210', who.id); assert.ok(!/Asha|98765/.test(JSON.stringify(calls[0].body.messages[1]))); assert.equal(calls[0].url, 'https://api.sarvam.ai/v1/chat/completions'); assert.deepEqual(await prof(p), { area: 'Dadar', interests: 'Bhajans', w: null, f: null, a: null })
  reply = () => new Response('busy', { status: 500 }); const r = await saveNote(p, 'Phone call', 'Loves carrom', who.id); assert.ok(r.aiDown); assert.equal((await prof(p)).interests, 'Bhajans, Carrom'); delete process.env.NOTE_AI_KEY
})
