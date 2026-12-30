// Reading an uploaded sheet. Steps: read the file, match its columns, plan every change, show the plan, then apply it.
// The preview and the real thing use the same plan, so what is shown is what happens.
import { randomUUID } from 'node:crypto'
import { audit } from './audit.ts'
import { tx, type Q } from './db.ts'
import { UserError } from './errors.ts'
import { cleanPhone, NO_NAME, pickByName, readCsv } from './rules.ts'
import { FORMAT, type Kind } from './sheet-format.ts'
import type { Settings } from './settings.ts'

export type Sheet = { name: string; kind: Kind | 'skip'; head: string[]; map: Record<string, number>; rows: { n: number; c: string[] }[] }
export const MAX_ROWS = 10000

// ---------- Reading ----------
const pad = (n: number) => String(n).padStart(2, '0')
/** Turns any Excel cell into text. Dates become 2026-10-02 (with a time if there is one), times become 18:30. */
export function cellText(v: unknown): string {
  if (v == null) return ''
  if (!(v instanceof Date)) return typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v).trim().slice(0, 2000)
  const d = new Date(Math.round(+v / 6e4) * 6e4), t = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  if (d.getUTCFullYear() < 1905) return t
  return d.toISOString().slice(0, 10) + (t === '00:00' ? '' : ' ' + t)
}
const norm = (s: string) => s.toLowerCase().replace(/[_\s]+/g, ' ').replace(/[*:]/g, '').trim()
export function matchColumns(kind: Kind, head: string[]) {
  const h = head.map(norm), map: Record<string, number> = {}
  // Exact names first, so "Paid on" is never mistaken for "Paid".
  for (const c of FORMAT[kind].columns) { const i = h.indexOf(norm(c.name)); if (i >= 0) map[c.key] = i }
  for (const c of FORMAT[kind].columns) if (!(c.key in map)) for (const a of [c.key, ...(c.also ?? '').split(',')]) { const i = h.indexOf(norm(a)); if (i >= 0 && !Object.values(map).includes(i)) { map[c.key] = i; break } }
  return map
}
function toSheet(name: string, all: string[][]): Sheet | null {
  const rows = all.map((c, i) => ({ n: i + 1, c })).filter(r => r.c.some(x => x))
  if (rows.length < 2 || /how to fill/i.test(name)) return null
  // The heading row is the one among the first ten that holds the most names we know, so a title above it is fine.
  const score = (r: string[]) => Math.max(Object.keys(matchColumns('people', r)).length, Object.keys(matchColumns('history', r)).length)
  let at = 0; rows.slice(0, 10).forEach((r, i) => { if (score(r.c) > score(rows[at].c)) at = i })
  const head = rows[at].c, h = matchColumns('history', head), kind: Kind = 'event' in h && 'date' in h ? 'history' : 'people'
  return { name, kind, head, map: matchColumns(kind, head), rows: rows.slice(at + 1) }
}
export async function readFile(name: string, buf: Buffer): Promise<Sheet[]> {
  let out: (Sheet | null)[]
  if (buf.subarray(0, 2).toString() === 'PK') {
    // An Excel file is a zip. Refuse one that would unpack to an enormous size.
    let size = 0; for (let i = buf.indexOf('PK\x01\x02'); i >= 0 && i + 28 < buf.length; i = buf.indexOf('PK\x01\x02', i + 4)) size += buf.readUInt32LE(i + 24)
    if (size > 8e7) throw new UserError('too_big')
    const { default: read } = await import('read-excel-file/node')
    let book; try { book = await read(buf) } catch { throw new UserError('not_excel') }
    out = book.map(s => toSheet(s.sheet, s.data.map(r => r.map(cellText))))
  } else if (/\.(csv|txt|tsv)$/i.test(name) && !buf.includes(0)) {
    let text: string; try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { text = new TextDecoder('windows-1252').decode(buf) }
    out = [toSheet(name, readCsv(text).map(r => r.map(c => c.trim().slice(0, 2000))))]
  } else throw new UserError(/\.xls$/i.test(name) ? 'old_excel' : 'not_excel')
  const sheets = out.filter(s => s !== null)
  // Extra sheets, such as totals, are skipped when another sheet holds the names and phones.
  if (sheets.some(s => 'name' in s.map && 'phone' in s.map)) for (const s of sheets) if (!('name' in s.map) && !('phone' in s.map)) s.kind = 'skip'
  if (!sheets.length) throw new UserError('no_rows')
  if (sheets.reduce((n, s) => n + s.rows.length, 0) > MAX_ROWS) throw new UserError('too_big')
  return sheets
}

// ---------- Understanding cells ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** Reads 02/10/2026, 2-10-26, 2 Oct 2026, Oct 2, 2026 and 2026-10-02. Day comes before month, as in India. */
export function readDate(s: string): string | null {
  s = s.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1'); let y = 0, m = 0, d = 0, x
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ t].*)?$/))) [y, m, d] = [+x[1], +x[2], +x[3]]
  else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?: .*)?$/))) [d, m, y] = [+x[1], +x[2], +x[3]]
  else if ((x = s.match(/^(\d{1,2})[-/ ]([a-z]{3,9})\.?[-/, ]+(\d{4}|\d{2})$/))) [d, m, y] = [+x[1], MONTHS.indexOf(x[2].slice(0, 3)) + 1, +x[3]]
  else if ((x = s.match(/^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/))) [m, d, y] = [MONTHS.indexOf(x[1].slice(0, 3)) + 1, +x[2], +x[3]]
  else if (/^[3-6]\d{4}$/.test(s)) return new Date((+s - 25569) * 864e5).toISOString().slice(0, 10) // a date Excel is showing as a number
  if (y < 100) y += y > (new Date().getFullYear() % 100) ? 1900 : 2000
  const t = new Date(Date.UTC(y, m - 1, d)); return m > 0 && y > 1900 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null
}
export function readTime(s: string): string | null {
  const x = s.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})? ?([ap])?\.?(?:m\.?)?$/); if (!x || (!x[2] && !x[3])) return null
  let h = +x[1]; if (x[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (x[3] === 'p' ? 12 : 0) }
  return h < 24 && +(x[2] ?? 0) < 60 ? `${pad(h)}:${x[2] ?? '00'}` : null
}
export function readYesNo(s: string): boolean | null | undefined {
  s = s.trim().toLowerCase(); if (!s) return undefined
  if (['yes', 'y', 'true', '1', 'came', 'attended', 'present', 'p', 'done', '✓', '✔', 'agreed'].includes(s)) return true
  return ['no', 'n', 'false', '0', 'absent', 'a', 'did not come', 'no show', 'no-show', 'not attended', '✗', 'x', 'cancelled'].includes(s) ? false : null
}
export function readMoney(s: string): number | null {
  const t = s.toLowerCase().replace(/₹|rs\.?|inr|\/-|,|\s/g, ''); if (!t || t === 'free' || t === '-') return 0
  return /^\d+(\.\d+)?$/.test(t) && +t < 1e7 ? Math.round(+t * 100) : null
}

// ---------- Planning ----------
type P = { id: string; name: string; phone: string; isNew: boolean; whatsapp: boolean | null; profile: boolean | null; [k: string]: any }
export type Problem = { sheet: string; row: number; why: string }
export type Plan = {
  people: P[]; changed: P[]; consents: { person: string; purpose: string; granted: boolean }[]
  events: { id: string; title: string; type: string; area: string | null; at: string; price: number; code: string }[]
  bookings: { id: string; event: string; person: string; price: number; attended: boolean; at: string }[]
  payments: { id: string; amount: number; at: string; person: string; event: string; booking: string }[]
  marks: { id: string; attended: boolean }[]; since: Record<string, string>
  problems: Problem[]; same: number; rows: number; heldBack: number; saidNo: number
}
const FIELDS = { email: 'email', area: 'area', language: 'language', source: 'source' } as const
const PRIVATE = { birthday: 'birth_date', work: 'work_status', family: 'family_note', interests: 'interests', availability: 'availability' } as const

export async function loadExisting(run: Q) {
  const people = await run(`select id, name, phone, email, area, language, source, work_status, family_note, interests, availability, birth_date::text birth_date, created_at,
      (select granted from consents c where c.person_id = p.id and purpose = 'whatsapp' order by c.id desc limit 1) whatsapp, (select granted from consents c where c.person_id = p.id and purpose = 'profile' order by c.id desc limit 1) profile
    from people p where erased_at is null and phone is not null`)
  const events = await run(`select id, title, to_char(starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') d, to_char(starts_at at time zone 'Asia/Kolkata', 'HH24:MI') t from events where status <> 'cancelled' and starts_at < now()`)
  return { people, events, bookings: await run('select id, event_id e, person_id p, attended from bookings'), payIds: (await run('select provider_id from payments')).map(r => r.provider_id as string) }
}
export type Existing = Awaited<ReturnType<typeof loadExisting>>

/** Works out every change without making any. `replace` lets the sheet overwrite details that are already filled in. */
export function plan(sheets: Sheet[], have: Existing, replace: boolean, s: Settings, now = new Date()): Plan {
  const out: Plan = { people: [], changed: [], consents: [], events: [], bookings: [], payments: [], marks: [], since: {}, problems: [], same: 0, rows: 0, heldBack: 0, saidNo: 0 }
  const today = new Date(+now + 5.5 * 36e5).toISOString().slice(0, 10), byPhone = new Map<string, P[]>(), changed = new Set<P>()
  for (const p of have.people) (byPhone.get(p.phone) ?? byPhone.set(p.phone, []).get(p.phone)!).push({ ...p, isNew: false })
  const evs = have.events.map(e => ({ id: e.id as string, key: norm(e.title) + '|' + e.d, t: e.t as string, mine: null as null | Plan['events'][0] })), evBy = new Map<string, typeof evs>()
  for (const e of evs) evBy.set(e.key, [...(evBy.get(e.key) ?? []), e])
  const booked = new Map<string, { id: string; attended: boolean | null; mine: boolean }>(have.bookings.map(b => [b.e + '|' + b.p, { id: b.id, attended: b.attended, mine: false }])), payIds = new Set(have.payIds)
  const list = (names: string[], v: string) => names.find(n => norm(n) === norm(v)) ?? v // "sports" becomes "Sports"

  const person = (name: string, phone: string): P => {
    const here = byPhone.get(phone) ?? byPhone.set(phone, []).get(phone)!, p = pickByName(name, here.filter(x => !NO_NAME.test(x.name))) ?? here.find(x => NO_NAME.test(x.name))
    if (p) { if (NO_NAME.test(p.name)) { p.name = name; if (!p.isNew) changed.add(p) } return p }
    const n: P = { id: randomUUID(), name, phone, isNew: true, whatsapp: null, profile: null, source: 'Imported' }
    here.push(n); out.people.push(n); return n
  }
  const consent = (p: P, purpose: 'whatsapp' | 'profile', v: boolean | undefined) => {
    if (v === undefined || p[purpose] === v) return
    if (v && p[purpose] === false) { out.saidNo++; return } // an old sheet never undoes a "no"
    p[purpose] = v; out.consents.push({ person: p.id, purpose, granted: v })
    if (purpose === 'profile' && !v) { for (const f of Object.values(PRIVATE)) p[f] = null; if (!p.isNew) changed.add(p) }
  }
  for (const sh of [...sheets].sort((a, b) => +(a.kind === 'history') - +(b.kind === 'history'))) { // people first
    if (sh.kind === 'skip') continue
    const kind = sh.kind
    for (const r of sh.rows) {
      out.rows++
      const get = (k: string) => (sh.map[k] === undefined ? '' : r.c[sh.map[k]] ?? ''), bad = (why: string) => { out.problems.push({ sheet: sh.name, row: r.n, why }) }
      const name = get('name').replace(/\s+/g, ' ').slice(0, 120), raw = get('phone').replace(/\.0$/, ''), phone = cleanPhone(raw.startsWith('00') ? raw : raw.replace(/^'/, ''))
      if (!name) { bad('There is no name.'); continue }
      if (!phone) { bad(!raw ? 'There is no phone number.' : /e\+/i.test(raw) ? `Excel shortened the phone to ${raw}. Format that column as Text and type the number again.` : `The phone “${raw.slice(0, 30)}” does not have 10 digits.`); continue }
      const date = (k: string, label: string) => { const v = get(k); if (!v) return ''; const d = readDate(v); if (!d) throw `The ${label} “${v.slice(0, 30)}” is not a date we can read. Write it like 02/10/2026.`; return d }
      try {
        if (kind === 'people') {
          const added = date('added', 'Added on date'), birthday = date('birthday', 'birthday'), wa = readYesNo(get('whatsapp_ok')), pr = readYesNo(get('profile_ok')), email = get('email').toLowerCase()
          if (wa === null || pr === null) throw 'WhatsApp OK and Profile OK must say yes or no, or be blank.'
          if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw `The email “${email.slice(0, 60)}” does not look right.`
          if (birthday > today || added > today) throw 'A date is in the future.'
          const p = person(name, phone), before = out.consents.length; consent(p, 'whatsapp', wa); consent(p, 'profile', pr)
          const val: Record<string, string> = { email, area: list(s.lists.areas, get('area')), language: list(s.lists.languages, get('language')), source: list(s.lists.sources, get('source')), birthday, work: list(s.lists.work, get('work')), family: get('family'), interests: get('interests'), availability: get('availability') }
          let hit = out.consents.length > before
          const put = (k: string, f: string) => { if (val[k] && p[f] !== val[k] && (!p[f] || replace || (p.isNew && f === 'source' && p[f] === 'Imported'))) { p[f] = val[k].slice(0, 1000); hit = true; if (!p.isNew) changed.add(p) } }
          for (const [k, f] of Object.entries(FIELDS)) put(k, f)
          if (p.profile) for (const [k, f] of Object.entries(PRIVATE)) put(k, f)
          else if (Object.keys(PRIVATE).some(k => val[k])) out.heldBack++
          if (added && (!out.since[p.id] || added < out.since[p.id])) out.since[p.id] = added
          if (!p.isNew && !hit && !changed.has(p)) out.same++
        } else {
          const title = get('event').replace(/\s+/g, ' ').slice(0, 120), d = date('date', 'event date'), when = get('time') || get('date').split(' ')[1] || '', t = when ? readTime(when) : '', amount = readMoney(get('amount')), came = readYesNo(get('attended')), paidOn = date('paid_on', 'Paid on date')
          if (!title) throw 'There is no event name.'
          if (!d) throw 'There is no event date.'
          if (d > today) throw 'The event is in the future. Create it on the Events screen instead.'
          if (t === null) throw `The time “${when.slice(0, 20)}” could not be read. Write it like 6:30 PM.`
          if (amount === null) throw `The amount “${get('amount').slice(0, 20)}” is not a number.`
          if (came === null) throw `Attended says “${get('attended').slice(0, 20)}”. Write yes or no.`
          const p = person(name, phone), key = norm(title) + '|' + d, on = evBy.get(key) ?? []
          let e = t ? on.find(x => x.t === t) ?? on.find(x => x.mine && !x.t) : on[0]
          if (!e) {
            const id = randomUUID(), mine = { id, title, type: list(s.lists.types, get('type')) || 'Other', area: list(s.lists.areas, get('area')) || null, at: `${d}T${t || '10:00'}:00+05:30`, price: 0, code: 'WA-H' + id.replace(/-/g, '').slice(0, 10).toUpperCase() }
            e = { id, key, t: t || '', mine }; on.push(e); evBy.set(key, on); out.events.push(mine)
          } else if (e.mine) { if (t && !e.t) { e.t = t; e.mine.at = `${d}T${t}:00+05:30` } if (e.mine.type === 'Other' && get('type')) e.mine.type = list(s.lists.types, get('type')); e.mine.area ??= list(s.lists.areas, get('area')) || null }
          if (e.mine) e.mine.price = Math.max(e.mine.price, amount)
          const bk = e.id + '|' + p.id, old = booked.get(bk)
          if (!out.since[p.id] || d < out.since[p.id]) out.since[p.id] = d
          if (old) { if (!old.mine && came !== undefined && old.attended !== came && (replace || old.attended === null)) { old.attended = came; out.marks.push({ id: old.id, attended: came }) } else out.same++; continue }
          const id = randomUUID(), at = `${paidOn || d}T09:00:00+05:30`; booked.set(bk, { id, attended: came ?? true, mine: true })
          out.bookings.push({ id, event: e.id, person: p.id, price: amount, attended: came ?? true, at })
          if (amount) { const given = get('payment_id').replace(/\s/g, '').slice(0, 60), pid = given && !payIds.has(given) ? given : (given || 'sheet') + ':' + id; payIds.add(pid); out.payments.push({ id: pid, amount, at, person: p.id, event: e.id, booking: id }) }
        }
      } catch (why) { if (typeof why !== 'string') throw why; bad(why) }
    }
  }
  out.changed = [...changed]
  return out
}

/** Makes the changes, all or nothing. */
export function apply(sheets: Sheet[], replace: boolean, s: Settings, who: { id: string | null; name: string }) {
  return tx(async run => {
    await run('lock table people, events, bookings, payments in share row exclusive mode') // nobody else adds the same people meanwhile
    const p = plan(sheets, await loadExisting(run), replace, s), J = JSON.stringify
    const cols = 'id uuid, name text, phone text, email text, area text, language text, source text, birth_date date, work_status text, family_note text, interests text, availability text'
    if (p.people.length) await run(`insert into people (id, name, phone, email, area, language, source, birth_date, work_status, family_note, interests, availability) select * from jsonb_to_recordset($1::jsonb) x(${cols})`, [J(p.people)])
    if (p.changed.length) await run(`update people p set name = x.name, email = x.email, area = x.area, language = x.language, source = x.source, birth_date = x.birth_date, work_status = x.work_status, family_note = x.family_note, interests = x.interests, availability = x.availability, updated_at = now() from jsonb_to_recordset($1::jsonb) x(${cols}) where p.id = x.id`, [J(p.changed)])
    if (p.consents.length) await run(`insert into consents (person_id, purpose, granted, source, notice_version, staff_id) select person, purpose, granted, 'Uploaded from Excel', $2, $3 from jsonb_to_recordset($1::jsonb) x(person uuid, purpose text, granted boolean)`, [J(p.consents), s.notice.version, who.id])
    const gone = p.consents.filter(c => c.purpose === 'profile' && !c.granted).map(c => c.person); if (gone.length) { await run('delete from family_contacts where person_id = any($1::uuid[])', [gone]); await run("delete from note_changes where field not in ('area','language','email') and note_id in (select id from notes where person_id = any($1::uuid[]))", [gone]) }
    if (p.events.length) await run(`insert into events (id, code, title, type, area, starts_at, ends_at, price, status, attendance_closed_at) select id, code, title, type, area, at, at + interval '2 hours', price, 'published', least(at + interval '2 hours', now()) from jsonb_to_recordset($1::jsonb) x(id uuid, code text, title text, type text, area text, at timestamptz, price int)`, [J(p.events)])
    if (p.bookings.length) await run(`insert into bookings (id, event_id, person_id, source, price, payment_status, attended, marked_at, created_at) select id, event, person, 'import', price, case when price > 0 then 'paid' else 'free' end, attended, now(), at from jsonb_to_recordset($1::jsonb) x(id uuid, event uuid, person uuid, price int, attended boolean, at timestamptz)`, [J(p.bookings)])
    if (p.payments.length) await run(`insert into payments (provider_id, amount, method, paid_at, person_id, event_id, booking_id, match) select id, amount, 'from Excel', at, person, event, booking, 'matched' from jsonb_to_recordset($1::jsonb) x(id text, amount int, at timestamptz, person uuid, event uuid, booking uuid)`, [J(p.payments)])
    if (p.marks.length) await run(`update bookings b set attended = x.attended, marked_at = now() from jsonb_to_recordset($1::jsonb) x(id uuid, attended boolean) where b.id = x.id`, [J(p.marks)])
    // Someone who came in March was known by March, so monthly numbers stay true.
    const since = Object.entries(p.since).map(([id, d]) => ({ id, d: d + 'T09:00:00+05:30' })); if (since.length) await run(`update people p set created_at = least(p.created_at, x.d) from jsonb_to_recordset($1::jsonb) x(id uuid, d timestamptz) where p.id = x.id`, [J(since)])
    await audit(who, 'Uploaded an Excel file', 'import', null, { rows: p.rows, new_people: p.people.length, bookings: p.bookings.length, skipped: p.problems.length }, run)
    return p
  })
}
