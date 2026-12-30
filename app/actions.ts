'use server'
import { randomInt } from 'node:crypto'
import { act, int, ip, run, str } from '@/lib/act'
import { audit } from '@/lib/audit'
import { endSession, getPending, limit, setPending, startSession, currentStaff } from '@/lib/auth'
import { book, cancel, saveAttendance, tellApp } from '@/lib/bookings'
import { linkPayment } from '@/lib/connectors/razorpay'
import { checkPassword, checkTotp, hashPassword, same, seal, sha, token, unseal } from '@/lib/crypto'
import { q, resetDemo, tx } from '@/lib/db'
import { UserError } from '@/lib/errors'
import { process as replay } from '@/lib/inbound'
import { logByHand, send } from '@/lib/messages-out'
import { enqueue, runOutbox } from '@/lib/outbox'
import { erasePerson, hasConsent, mergePeople, setConsent, upsertPerson } from '@/lib/people'
import { apply, matchColumns, readFile, type Sheet } from '@/lib/import'
import { decide, saveNote } from '@/lib/notes'
import { cleanPhone } from '@/lib/rules'
import { FORMAT } from '@/lib/sheet-format'
import { addSample, removeSample } from '@/lib/sample'
import { getSettings, KEYS, missingKeys, saveSetting, type Settings } from '@/lib/settings'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'

const ID = /^[0-9a-f-]{36}$/
const id = (f: FormData, k = 'id') => { const v = str(f, k); if (!ID.test(v)) throw new UserError('not_found'); return v }
const emailOk = (e: string) => { if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new UserError('bad_email'); return e.toLowerCase() || null }

// ---------- Signing in ----------
export async function signIn(f: FormData) {
  await run(async () => {
    const email = str(f, 'email').toLowerCase()
    await limit('login:' + sha(email), 8, 15); await limit('login-ip:' + (await ip()), 40, 15)
    const [s] = await q('select id, password_hash, totp_on from staff where email = $1 and active', [email])
    if (!(await checkPassword(str(f, 'password'), s?.password_hash ?? null))) throw new UserError('signin')
    if (s.totp_on) { await setPending(s.id); return { to: '/login/code' } }
    await startSession(s.id); return { to: '/two-step' }
  }, '/login', 'Sign in')
}
export async function signInCode(f: FormData) {
  await run(async () => {
    const sid = await getPending(); if (!sid) return { to: '/login' }
    await limit('code:' + sid, 8, 15)
    const [s] = await q('select id, name, totp_secret, totp_last_step from staff where id = $1 and active and totp_on', [sid])
    const step = s ? checkTotp(unseal(s.totp_secret), str(f, 'code'), s.totp_last_step) : 0
    if (!step || !(await q('update staff set totp_last_step = $2 where id = $1 and totp_last_step < $2 returning id', [s.id, step])).length) throw new UserError('code')
    await startSession(s.id); await audit(s, 'Signed in'); return { to: '/' }
  }, '/login/code', 'Sign-in code')
}
export async function restartDemo() { resetDemo(); redirect('/?ok=restarted') }
export async function signOut() { await endSession(); redirect('/login?ok=signed_out') }
export async function turnOnTwoStep(f: FormData) {
  const me = await currentStaff(); if (!me) redirect('/login')
  await run(async () => {
    if (me.totp_on) return { to: '/' }
    await limit('setup:' + me.id, 10, 15)
    const [s] = await q('select totp_secret from staff where id = $1', [me.id]), step = checkTotp(unseal(s.totp_secret), str(f, 'code'))
    if (!step) throw new UserError('code')
    await q('update staff set totp_on = true, totp_last_step = $2 where id = $1', [me.id, step]); await audit(me, 'Turned on two-step sign-in'); return { to: '/' }
  }, '/two-step', 'Two-step setup')
}
export async function firstAdmin(f: FormData) {
  await run(async () => {
    await limit('welcome:' + (await ip()), 10, 15)
    const key = process.env.SETUP_KEY
    if (process.env.DATABASE_URL && (!key || !same(key, str(f, 'key')))) throw new UserError('setup_key')
    if (str(f, 'password').length < 12) throw new UserError('weak')
    const email = emailOk(str(f, 'email')); if (!email || !str(f, 'name')) throw new UserError('name_needed')
    const hash = await hashPassword(str(f, 'password'))
    const [s] = await tx(async t => { await t('lock table staff in exclusive mode'); return t("insert into staff (name, email, role, password_hash) select $1, $2, 'admin', $3 where not exists (select 1 from staff) returning id, name", [str(f, 'name'), email, hash]) })
    if (!s) return { to: '/login' }
    await audit(s, 'Created the first admin'); await startSession(s.id); return { to: '/two-step' }
  }, '/welcome', 'First admin')
}
export async function acceptInvite(f: FormData) {
  const t = str(f, 'token')
  await run(async () => {
    await limit('invite:' + (await ip()), 20, 15)
    if (str(f, 'password').length < 12) throw new UserError('weak')
    const [s] = await q('update staff set password_hash = $2, invite_hash = null, invite_expires = null where invite_hash = $1 and invite_expires > now() and active returning id, name', [sha(t), await hashPassword(str(f, 'password'))])
    if (!s) throw new UserError('expired')
    await audit(s, 'Set a password'); await startSession(s.id); return { to: '/two-step' }
  }, '/invite/' + encodeURIComponent(t), 'Invitation')
}

// ---------- Today ----------
export const markDone = act('team', 'Mark as done', async (f, me) => { await q('insert into followups (key, staff_id) values ($1,$2) on conflict (key) do update set done_at = now(), staff_id = excluded.staff_id', [str(f, 'key').slice(0, 80), me.id]); return { to: '/?undo=' + encodeURIComponent(str(f, 'key')), ok: 'done' } })
export const undoDone = act('team', 'Undo', async f => { await q('delete from followups where key = $1', [str(f, 'key')]); return { to: '/', ok: 'undone' } })
export const readNotice = act('team', 'Open notice', async (f, me) => { const [n] = await q('update notifications set read_at = now() where id = $1::bigint and staff_id = $2 returning href', [str(f, 'id'), me.id]); return { to: n?.href ?? '/' } })

// ---------- People ----------
export const addPerson = act('team', 'Add a person', async (f, me) => {
  const s = await getSettings(), p = await upsertPerson({ name: str(f, 'name'), phone: str(f, 'phone'), email: emailOk(str(f, 'email')), source: str(f, 'source'), area: str(f, 'area') })
  if (p.created) {
    if (f.has('whatsapp')) await setConsent(p.id, 'whatsapp', true, 'Asked by ' + me.name, s.notice.version, me.id)
    if (f.has('profile')) await setConsent(p.id, 'profile', true, 'Asked by ' + me.name, s.notice.version, me.id)
  }
  await audit(me, p.created ? 'Added a person' : 'Opened an existing person', 'person', p.id); return { to: '/people/' + p.id, ok: p.created ? 'added' : undefined }
})
export const editPerson = act('team', 'Edit a person', async (f, me) => {
  const p = id(f), phone = cleanPhone(str(f, 'phone')), more = ['birth_date', 'work_status', 'family_note', 'interests', 'availability'] as const
  if (!str(f, 'name')) throw new UserError('name_needed')
  if (str(f, 'phone') && !phone) throw new UserError('bad_phone')
  const allowed = await hasConsent(p, 'profile')
  const no = Number(str(f, 'referrer').replace(/\D/g, '').slice(0, 9)), [ref] = no ? await q('select id from people where member_no = $1 and id <> $2 and erased_at is null', [no, p]) : []
  if (str(f, 'referrer') && !ref) throw new UserError('bad_referrer')
  if (!allowed && more.some(k => str(f, k))) throw new UserError('profile_consent')
  try {
    // The phone number is only sent back by the form when the person has chosen to change it.
    await q(`update people set name = $2, phone = case when $3 then $4 else phone end, email = $5, area = $6, language = $7, source = $8, not_interested = $9,
      birth_date = $10::date, work_status = $11, family_note = $12, interests = $13, availability = $14, referrer_id = $15, updated_at = now() where id = $1 and erased_at is null`,
      [p, str(f, 'name'), !!phone, phone, emailOk(str(f, 'email')), str(f, 'area') || null, str(f, 'language') || null, str(f, 'source'), f.has('not_interested'), ...more.map(k => str(f, k).slice(0, 1000) || null), ref?.id ?? null])
  } catch (e: any) { if (e.code === '23505') throw new UserError('phone_taken'); throw e }
  await audit(me, 'Edited a profile', 'person', p); return { to: '/people/' + p, ok: 'saved' }
})
export const merge = act('admin', 'Join two entries', async (f, me) => { await mergePeople(id(f, 'keep'), id(f, 'drop'), me); return { to: '/people/duplicates', ok: 'merged' } })
export const notSame = act('team', 'Keep two entries', async (f, me) => { await q("insert into followups (key, staff_id) values ($1,$2) on conflict do nothing", [`different:${id(f, 'a')}:${id(f, 'b')}`, me.id]); return { to: '/people/duplicates', ok: 'different' } })
export const recordGift = act('team', 'Record a gift', async (f, me) => { if (!str(f, 'what')) throw new UserError('empty'); await q("insert into notes (person_id, kind, body, staff_id) values ($1,'Gift or reward',$2,$3)", [id(f), str(f, 'what').slice(0, 300), me.id]); return 'gift' })
export const recordConsent = act('team', 'Record permission', async (f, me) => {
  const p = id(f), purpose = str(f, 'purpose') === 'profile' ? 'profile' : 'whatsapp', yes = str(f, 'granted') === 'yes'
  await setConsent(p, purpose, yes, 'Asked by ' + me.name, (await getSettings()).notice.version, me.id)
  await audit(me, `${yes ? 'Recorded' : 'Withdrew'} ${purpose} permission`, 'person', p); return 'consent'
})
export const addNote = act('team', 'Add a note', async (f, me) => {
  const p = id(f); if (f.has('agreed')) { await setConsent(p, 'profile', true, 'Asked by ' + me.name, (await getSettings()).notice.version, me.id); await audit(me, 'Recorded profile permission', 'person', p) }
  const r = await saveNote(p, str(f, 'kind'), str(f, 'body'), me.id)
  return { to: `/people/${p}?note=${r.id}#note`, ok: r.aiDown ? 'ai_down' : r.waiting ? 'waiting' : r.filled ? 'filled' : 'plain_note' }
})
export const decideChange = act('team', 'Decide on a detail', async (f, me) => { const a = str(f, 'answer'); if (a !== 'yes' && a !== 'no' && a !== 'undo') throw new UserError('not_found'); await decide(id(f), a, me); return { yes: 'updated', no: 'set_aside', undo: 'undid' }[a] })
export const addFamily = act('team', 'Add family', async f => {
  const p = id(f), phone = cleanPhone(str(f, 'phone')); if (!(await hasConsent(p, 'profile'))) throw new UserError('profile_consent')
  if (!str(f, 'name')) throw new UserError('name_needed'); if (str(f, 'phone') && !phone) throw new UserError('bad_phone')
  await q('insert into family_contacts (person_id, name, relation, phone) values ($1,$2,$3,$4)', [p, str(f, 'name'), str(f, 'relation') || null, phone]); return 'added'
})
export const removeFamily = act('team', 'Remove family', async f => { await q('delete from family_contacts where id = $1', [id(f)]); return 'saved' })
export const showPhone = act('team', 'Show phone', async (f, me) => { await audit(me, 'Viewed a phone number', 'person', id(f)); return { to: '/people/' + id(f) } })
export const sendTemplate = act('team', 'Send a message', async (f, me) => { await send(id(f), str(f, 'template'), me.id); await runOutbox(3); return { to: '/people/' + id(f), ok: 'queued' } })
export const logMessage = act('team', 'Record a message', async (f, me) => { await logByHand(id(f), str(f, 'body'), me.id); return { to: '/people/' + id(f), ok: 'logged' } })
export const erase = act('admin', 'Erase a person', async (f, me) => {
  const [p] = await q('select name from people where id = $1', [id(f)])
  if (p?.name.toLowerCase() !== str(f, 'confirm').toLowerCase()) throw new UserError('confirm_name')
  await erasePerson(id(f), me); return { to: '/people', ok: 'erased' }
})
// ---------- Excel ----------
export const uploadFile = act('admin', 'Read an Excel file', async (f, me) => {
  const file = f.get('file') as File | null; if (!file?.size) throw new UserError('no_rows'); if (file.size > 4e6) throw new UserError('too_big')
  const sheets = await readFile(file.name, Buffer.from(await file.arrayBuffer()))
  const [u] = await q('insert into uploads (staff_id, file_name, sheets) values ($1,$2,$3::jsonb) returning id', [me.id, file.name.slice(0, 200), JSON.stringify(sheets).replace(/\\u0000/g, '')]); return { to: '/data/' + u.id }
})
export const matchUpload = act('admin', 'Match Excel columns', async f => {
  const [u] = await q('select sheets from uploads where id = $1', [id(f)]); if (!u) throw new UserError('not_found')
  const sheets = (u.sheets as Sheet[]).map((s, i) => {
    const k = str(f, 'k' + i), kind = k === 'people' || k === 'history' ? k : 'skip'; if (kind === 'skip') return { ...s, kind: 'skip' as const }
    if (kind !== s.kind) return { ...s, kind, map: matchColumns(kind, s.head) }
    return { ...s, map: Object.fromEntries(FORMAT[kind].columns.flatMap(c => { const v = str(f, `m${i}_${c.key}`); return /^\d{1,3}$/.test(v) && +v < s.head.length ? [[c.key, +v]] : [] })) }
  })
  await q('update uploads set sheets = $2::jsonb where id = $1', [id(f), JSON.stringify(sheets)]); return { to: '/data/' + id(f) }
})
export const confirmUpload = act('admin', 'Bring in an Excel file', async (f, me) => {
  const [u] = await q('delete from uploads where id = $1 returning *', [id(f)]); if (!u) throw new UserError('not_found') // pressing twice cannot bring it in twice
  try { const p = await apply(u.sheets, str(f, 'replace') === '1', await getSettings(), me); return { to: '/data?' + new URLSearchParams({ rows: String(p.rows), people: String(p.people.length), changed: String(p.changed.length), events: String(p.events.length), visits: String(p.bookings.length), skipped: String(p.problems.length) }) } }
  catch (e) { await q('insert into uploads (id, staff_id, file_name, sheets) values ($1,$2,$3,$4::jsonb)', [u.id, u.staff_id, u.file_name, JSON.stringify(u.sheets)]); throw e }
})
export const discardUpload = act('admin', 'Discard an Excel file', async f => { await q('delete from uploads where id = $1', [id(f)]); return { to: '/data' } })

// ---------- Events ----------
const RZP = /(^|\.)(rzp\.io|razorpay\.com|razorpay\.me)$/
export const saveEvent = act('team', 'Save an event', async (f, me) => {
  const eid = str(f, 'id'), at = (d: string, t: string) => { const x = new Date(`${str(f, d)}T${str(f, t)}:00+05:30`); if (isNaN(+x)) throw new UserError('bad_time'); return x }
  const start = at('date', 'from'), end = at('date', 'to'); if (end <= start) throw new UserError('bad_time')
  if (!str(f, 'title')) throw new UserError('name_needed')
  const url = str(f, 'payment_url'), mode = str(f, 'pay_mode') === 'shared' ? 'shared' : 'auto', price = int(f, 'price') * 100, publish = str(f, 'go') === 'publish'
  if (url) { let h = ''; try { const u = new URL(url); if (u.protocol === 'https:') h = u.hostname } catch {} if (!RZP.test(h)) throw new UserError('bad_link') }
  const v = [str(f, 'title'), str(f, 'type'), str(f, 'description') || null, str(f, 'area') || null, str(f, 'venue') || null, start.toISOString(), end.toISOString(), str(f, 'capacity') ? int(f, 'capacity', 1, 5000) : null, price, mode, url || null, ID.test(str(f, 'owner_id')) ? str(f, 'owner_id') : null]
  const s = await getSettings()
  const [old] = eid ? await q('select status from events where id = $1', [id(f)]) : []
  if ((publish || old?.status === 'published') && price && mode === 'shared' && !url) throw new UserError('link_needed')
  let e: any
  if (eid) [e] = await q(`update events set title=$2, type=$3, description=$4, area=$5, venue=$6, starts_at=$7, ends_at=$8, capacity=$9, price=$10, pay_mode=$11, payment_url=$12, owner_id=$13, status = case when $14 then 'published' else status end, updated_at = now() where id = $1 returning id, status`, [eid, ...v, publish])
  else {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', code = 'EV-' + Array.from({ length: 5 }, () => abc[randomInt(abc.length)]).join('')
    ;[e] = await q(`insert into events (title, type, description, area, venue, starts_at, ends_at, capacity, price, pay_mode, payment_url, owner_id, status, code) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id, status`, [...v, publish ? 'published' : 'draft', code])
  }
  if (!e) throw new UserError('not_found')
  if (e.status === 'published') await tellApp(s, 'event.changed', { event_id: e.id }, q)
  await audit(me, eid ? 'Edited an event' : 'Created an event', 'event', e.id); return { to: '/events/' + e.id, ok: publish ? 'published' : 'saved' }
})
export const cancelEvent = act('admin', 'Cancel an event', async (f, me) => { await q("update events set status = 'cancelled', updated_at = now() where id = $1", [id(f)]); await tellApp(await getSettings(), 'event.cancelled', { event_id: id(f) }, q); await audit(me, 'Cancelled an event', 'event', id(f)); return 'cancelled' })
export const bookPerson = act('team', 'Book a place', async f => { const r = await book(id(f, 'event_id'), id(f, 'person_id'), str(f, 'walkin') ? 'walk-in' : 'team', await getSettings()); if (str(f, 'walkin')) await q('update bookings set attended = true, marked_at = now() where id = $1', [r.booking.id]); await runOutbox(3); return r.booking.status === 'waitlist' ? 'waitlist' : 'booked' })
export const walkInNew = act('team', 'Add a walk-in', async (f, me) => { const s = await getSettings(), p = await upsertPerson({ name: str(f, 'name'), phone: str(f, 'phone'), source: 'Added by team' }), r = await book(id(f, 'event_id'), p.id, 'walk-in', s); await q('update bookings set attended = true, marked_at = now() where id = $1', [r.booking.id]); await audit(me, 'Added a walk-in', 'person', p.id); return 'added' })
export const cancelBooking = act('team', 'Cancel a booking', async (f, me) => { await cancel(id(f), await getSettings()); await audit(me, 'Cancelled a booking', 'booking', id(f)); return 'cancelled' })
export const paidOffline = act('team', 'Record a cash payment', async (f, me) => {
  const b = id(f); await tx(async t => {
    const [r] = await t("update bookings set payment_status = 'paid' where id = $1 and payment_status = 'unpaid' and status = 'booked' returning *", [b]); if (!r) throw new UserError('not_found')
    await t("insert into payments (provider_id, amount, method, paid_at, person_id, event_id, booking_id, match) values ($1,$2,'cash or other',now(),$3,$4,$5,'matched')", ['hand_' + b + '_' + Date.now(), r.price, r.person_id, r.event_id, b])
    await audit(me, 'Recorded a payment by hand', 'booking', b, { amount: r.price }, t)
  }); return 'saved'
})
export const attendance = act('team', 'Save attendance', async (f, me) => {
  const marks: Record<string, boolean> = {}; for (const [k, v] of f) if (k.startsWith('m_') && ID.test(k.slice(2))) marks[k.slice(2)] = v === 'yes'
  const fin = str(f, 'go') === 'finish'; await saveAttendance(id(f), marks, fin, me.id); await audit(me, fin ? 'Finished attendance' : 'Saved attendance', 'event', id(f), { marked: Object.keys(marks).length })
  return { to: fin ? '/events/' + id(f) : `/events/${id(f)}/attendance`, ok: fin ? 'closed' : 'attendance' }
})
export const reopenAttendance = act('team', 'Reopen attendance', async (f, me) => { await q('update events set attendance_closed_at = null where id = $1', [id(f)]); await audit(me, 'Reopened attendance', 'event', id(f)); return { to: `/events/${id(f)}/attendance`, ok: 'reopened' } })

// ---------- Payments and memberships ----------
export const matchPayment = act('team', 'Match a payment', async (f, me) => { await linkPayment(id(f), id(f, 'person_id'), id(f, 'event_id'), await getSettings()); await audit(me, 'Matched a payment', 'payment', id(f)); return { to: '/payments', ok: 'linked' } })
export const newPayer = act('team', 'Add the payer', async (f, me) => { const [p] = await q("select * from payments where id = $1 and match = 'review'", [id(f)]); if (!p) throw new UserError('not_found'); const n = await upsertPerson({ name: str(f, 'name') || p.payer_name || '', phone: p.payer_phone, source: 'Paid for an event' }); await linkPayment(p.id, n.id, id(f, 'event_id'), await getSettings()); await audit(me, 'Matched a payment to a new person', 'payment', p.id); return { to: '/payments', ok: 'linked' } })
export const ignorePayment = act('admin', 'Set a payment aside', async (f, me) => { await q("update payments set match = 'ignored' where id = $1 and match = 'review'", [id(f)]); await audit(me, 'Set a payment aside', 'payment', id(f)); return { to: '/payments', ok: 'ignored' } })
export const savePlan = act('admin', 'Save a plan', async (f, me) => {
  if (!str(f, 'name')) throw new UserError('name_needed')
  await q('insert into plans (name, price, months, discount_percent, included_per_month) values ($1,$2,$3,$4,$5)', [str(f, 'name'), int(f, 'price') * 100, int(f, 'months', 1, 60), int(f, 'discount', 0, 100), str(f, 'included') ? int(f, 'included', 1, 100) : null]); await audit(me, 'Added a membership plan'); return 'added'
})
export const togglePlan = act('admin', 'Switch a plan', async f => { await q('update plans set active = not active where id = $1', [id(f)]); return 'saved' })
export const startMembership = act('team', 'Start a membership', async (f, me) => {
  const s = await getSettings(); if (!s.features.memberships) throw new UserError('not_found')
  const paid = str(f, 'paid') === 'yes'
  await tx(async t => {
    const [l] = await t('select * from plans where id = $1 and active', [id(f, 'plan_id')]); if (!l) throw new UserError('not_found')
    // A renewal starts the day after the current membership ends.
    const [m] = await t(`insert into memberships (person_id, plan_id, starts_on, ends_on, status, price) select $1, $2, d, (d + make_interval(months => $3::int) - interval '1 day')::date, $4, $5
      from (select greatest((now() at time zone 'Asia/Kolkata')::date, coalesce(max(ends_on) + 1, '2000-01-01')) d from memberships where person_id = $1 and status = 'active') x returning id`, [id(f), l.id, l.months, paid || !l.price ? 'active' : 'awaiting payment', l.price])
    if (paid && l.price) await t("insert into payments (provider_id, amount, method, paid_at, person_id, membership_id, match) values ($1,$2,'cash or other',now(),$3,$4,'matched')", ['hand_' + m.id, l.price, id(f), m.id])
    else if (l.price && s.features.razorpay) await enqueue('razorpay.link', { membership_id: m.id }, 'link:' + m.id, t)
    await audit(me, 'Started a membership', 'person', id(f), undefined, t)
  }); await runOutbox(3); return 'saved'
})
export const cancelMembership = act('admin', 'Cancel a membership', async (f, me) => { await q("update memberships set status = 'cancelled' where id = $1", [id(f)]); await audit(me, 'Cancelled a membership', 'membership', id(f)); return 'cancelled' })

// ---------- Setup ----------
export const saveRules = act('admin', 'Save rules', async (f, me) => { const quietDays = int(f, 'quietDays', 7, 365), riskDays = int(f, 'riskDays', 8, 730); if (riskDays <= quietDays) throw new UserError('bad_number'); await saveSetting('rules', { retainedAfter: int(f, 'retainedAfter', 2, 50), quietDays, riskDays }); await audit(me, 'Changed the rules'); return 'saved' })
export const saveLists = act('admin', 'Save lists', async (f, me) => { const s = await getSettings(), out: any = {}; for (const k of Object.keys(s.lists)) { out[k] = [...new Set(str(f, k).split('\n').map(x => x.trim()).filter(Boolean))].slice(0, 40); if (!out[k].length) throw new UserError('empty') } await saveSetting('lists', out); await audit(me, 'Changed the lists'); return 'saved' })
export const saveTemplate = act('admin', 'Save a template', async (f, me) => { const s = await getSettings(); if (!str(f, 'body')) throw new UserError('empty'); await saveSetting('templates', s.templates.map(t => t.key === str(f, 'key') ? { ...t, body: str(f, 'body').slice(0, 1000), interakt: str(f, 'interakt').slice(0, 100) } : t)); await audit(me, 'Changed a message template', 'template', str(f, 'key')); return 'saved' })
export const saveNeodove = act('admin', 'Save NeoDove names', async f => { const s = await getSettings(); await saveSetting('neodove', Object.fromEntries(Object.keys(s.neodove).map(k => [k, str(f, k).slice(0, 300)])) as Settings['neodove']); return 'saved' })
export const saveNotice = act('admin', 'Save notice version', async (f, me) => { if (!str(f, 'version')) throw new UserError('empty'); await saveSetting('notice', { version: str(f, 'version').slice(0, 40) }); await audit(me, 'Changed the privacy notice version', 'notice', str(f, 'version')); return 'saved' })
export const saveLinks = act('admin', 'Save the Interakt link', async f => { const u = str(f, 'interakt'); if (!/^https:\/\/[^\s"<>]+$/.test(u)) throw new UserError('bad_https'); await saveSetting('links', { interakt: u.slice(0, 300) }); return 'saved' })
export const toggleFeature = act('admin', 'Switch a feature', async (f, me) => {
  const s = await getSettings(), k = str(f, 'key') as keyof Settings['features']; if (!(k in s.features)) throw new UserError('not_found')
  const on = !s.features[k]; if (on && k in KEYS && missingKeys(k as keyof typeof KEYS).length) throw new UserError('keys_missing')
  await saveSetting('features', { ...s.features, [k]: on }); await audit(me, `Turned ${on ? 'on' : 'off'} ${k}`); return 'saved'
})
export const inviteStaff = act('admin', 'Invite staff', async (f, me) => {
  const email = emailOk(str(f, 'email')), phone = cleanPhone(str(f, 'phone')), t = token(); if (!email || !str(f, 'name')) throw new UserError('name_needed'); if (str(f, 'phone') && !phone) throw new UserError('bad_phone')
  const [s] = await q("insert into staff (name, email, phone, role, invite_hash, invite_expires) values ($1,$2,$3,$4,$5, now() + interval '3 days') on conflict (email) do nothing returning id", [str(f, 'name'), email, phone, str(f, 'role') === 'admin' ? 'admin' : 'team', sha(t)])
  if (!s) throw new UserError('duplicate')
  await showOnce(t); await audit(me, 'Invited a staff member', 'staff', s.id); return { to: '/setup/team', ok: 'invited' }
})
const showOnce = async (t: string) => (await cookies()).set('wa_invite', t, { httpOnly: true, sameSite: 'strict', path: '/setup/team', maxAge: 120, secure: !!process.env.VERCEL })
export const resetStaff = act('admin', 'Reset a staff member', async (f, me) => {
  const t = token(), [s] = await q("update staff set invite_hash = $2, invite_expires = now() + interval '3 days', totp_on = false, totp_secret = null, password_hash = null where id = $1 and active and id <> $3 returning id", [id(f), sha(t), me.id]); if (!s) throw new UserError('not_found')
  await q('delete from sessions where staff_id = $1', [s.id]); await showOnce(t); await audit(me, 'Reset sign-in for a staff member', 'staff', s.id); return { to: '/setup/team', ok: 'invited' }
})
export const updateStaff = act('admin', 'Change a staff member', async (f, me) => {
  const sid = id(f), what = str(f, 'what')
  await tx(async t => {
    await t('lock table staff in exclusive mode')
    if (what === 'off') { await t('update staff set active = false, invite_hash = null where id = $1', [sid]); await t('delete from sessions where staff_id = $1', [sid]) }
    if (what === 'on') await t('update staff set active = true where id = $1', [sid])
    if (what === 'admin' || what === 'team') await t('update staff set role = $2 where id = $1', [sid, what])
    if (!(await t("select 1 from staff where active and role = 'admin' and password_hash is not null limit 1")).length) throw new UserError('last_admin')
    await audit(me, { off: 'Removed access for', on: 'Restored access for', admin: 'Made admin', team: 'Made team member' }[what] + ' a staff member', 'staff', sid, undefined, t)
  }); return 'saved'
})
export const sampleAdd = act('admin', 'Add sample data', async (_, me) => { await addSample(await getSettings()); await audit(me, 'Added sample data'); return { to: '/', ok: 'sample_added' } })
export const sampleRemove = act('admin', 'Remove sample data', async (_, me) => { await removeSample(); await audit(me, 'Removed sample data'); return { to: '/', ok: 'sample_removed' } })

// ---------- Health ----------
export const retryOutbox = act('admin', 'Try again', async f => { await q("update outbox set status = 'pending', attempts = 0, next_at = now() where id = $1::bigint and status = 'failed' and kind <> 'interakt.send'", [str(f, 'id')]); await runOutbox(); return 'retried' })
export const retryInbound = act('admin', 'Try again', async f => { await replay(Number(str(f, 'id'))); return 'retried' })
export const fixError = act('admin', 'Close a problem', async f => { await q('update error_log set fixed_at = now() where ref = $1', [str(f, 'ref')]); return 'saved' })
