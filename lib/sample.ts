// Invented people and events, so the team can explore before real data arrives. Remove them from Setup.
import { createHash } from 'node:crypto'
import { q, tx } from './db.ts'
import { UserError } from './errors.ts'
import { saveNote } from './notes.ts'
import type { Settings } from './settings.ts'

let seed = 11, made = 0
const newId = () => createHash('sha256').update('sample' + made++).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-8$4-$5')
const R = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const ri = (a: number, b: number) => a + Math.floor(R() * (b - a + 1)), pick = <T>(a: T[]) => a[Math.floor(R() * a.length)]
const FIRST = 'Asha Meena Sunita Farida Lata Rekha Nalini Usha Vandana Kamala Shirin Jyoti Pushpa Anita Hema Zarine Malini Sarla Gita Nirmala Ramesh Suresh Arvind Farhad Kishore Dilip Mohan Vijay Prakash Ashok Harish Naresh Cyrus Bharat Anil Jayant Mukund Satish Deepak Vinod'.split(' ')
const LAST = 'Kulkarni Desai Merchant Iyer Fernandes Pillai Joshi Irani Bhatt Nair Sawant Kapadia Rao Sheikh Menon'.split(' ')
const TITLES: Record<string, string[]> = { Sports: ['Pickleball meet-up', 'Table tennis ladder', 'Carrom league'], Wellness: ['Chair yoga', 'Breathwork circle'], 'Cultural walks': ['Fort heritage walk', 'Bandra village walk'], Workshops: ['Phone skills class', 'Money basics talk'], 'Social gatherings': ['Retro singalong', 'Dance evening', 'Chai and chat'], Travel: ['Day trip to Alibaug'] }
const day = (o: number, h: number) => { const d = new Date(Date.now() + 5.5 * 36e5 + o * 864e5).toISOString().slice(0, 10); return new Date(`${d}T${String(h).padStart(2, '0')}:00:00+05:30`) }

export async function addSample(s: Settings) {
  if ((await q('select 1 from people limit 1')).length) throw new UserError('not_empty')
  seed = 11; made = 0
  await tx(async run => {
    const types = Object.keys(TITLES), events: any[] = []
    for (let o = -360; o <= 24; o++) {
      if (o === 0 || (R() > 0.45 && o !== -1 && o !== 3)) continue
      const type = pick(types), h = type === 'Social gatherings' ? 18 : R() < 0.65 ? 8 : 15
      events.push({ id: newId(), o, type, title: pick(TITLES[type]), at: day(o, h), end: day(o, h + 2), area: pick(s.lists.areas), price: type === 'Travel' ? 120000 : pick([20000, 30000, 40000]), slot: h, code: 'EV-S' + String(events.length).padStart(4, '0') })
    }
    const past = events.filter(e => e.o < 0), openIds = new Set(past.slice(-2).map(e => e.id))
    await run(`insert into events (id, code, title, type, starts_at, ends_at, area, venue, capacity, price, status, attendance_closed_at, is_sample, created_at)
      select id, code, title, type, "at", "end", area, 'Sample venue', 24, price, 'published', case when open then null else "end" end, true, "at" - interval '14 days'
      from jsonb_to_recordset($1::jsonb) x(id uuid, code text, title text, type text, "at" timestamptz, "end" timestamptz, area text, price int, open boolean)`, [JSON.stringify(events.map(e => ({ ...e, open: openIds.has(e.id) })))])
    const people: any[] = [], books: any[] = [], msgs: any[] = []
    for (let i = 0; i < 72; i++) {
      const lead = i < 14, fresh = i >= 14 && i < 26, join = lead ? -ri(0, 24) : fresh ? -ri(8, 40) : -ri(90, 355)
      const t1 = pick(types), t2 = pick(types), week = R() < 0.5, morning = R() < 0.7, stop = !lead && !fresh && R() < 0.25 ? -ri(70, 130) : 99, rate = 0.6 + R() * 0.4
      const p = { id: newId(), name: FIRST[(i * 7) % 40] + ' ' + LAST[(i * 4 + Math.floor(i / 15)) % 15], phone: '+910000000' + String(i === 41 ? 40 : i).padStart(3, '0') /* 40 and 41 are a couple on one phone */, birth: `${ri(1949, 1970)}-${String(ri(1, 12)).padStart(2, '0')}-${String(ri(1, 28)).padStart(2, '0')}`, area: pick(s.lists.areas), language: pick(s.lists.languages), work: pick(s.lists.work), family: pick(['Lives with spouse', 'Daughter in Pune, one grandson', 'Lives alone, sister nearby', 'Son and family in Toronto', null]), source: pick(s.lists.sources.slice(0, 4)), created: day(join, 11), ok: R() > 0.1 }
      if (i === 3 || i === 40) { const b = day(ri(1, 5), 9); p.birth = `${ri(1950, 1968)}-${b.toISOString().slice(5, 10)}`.replace('02-29', '02-28') }
      people.push(p)
      if (lead) continue
      let n = 0
      for (const e of events) {
        if (e.o < join || e.o > stop || (fresh && n > 1)) continue
        const wd = new Date(+e.at + 5.5 * 36e5).getUTCDay(), dm = (wd > 0 && wd < 6) === week
        if (!(n === 0 && e.o > join + 12 && e.o < 0) && R() > rate * (e.type === t1 ? 1 : e.type === t2 ? 0.55 : 0.1) * (dm ? 1 : 0.4) * ((e.slot === 8) === morning ? 1 : 0.5)) continue
        const done = e.o < 0 && !openIds.has(e.id)
        books.push({ id: newId(), e: e.id, p: p.id, price: e.price, paid: e.o < 0 || R() < 0.6, came: done ? R() > 0.1 : null, at: day(Math.min(e.o - 2, 0), 10) }); n++
        if (books.length % 3 === 0 && e.o < 0) msgs.push({ p: p.id, body: 'Invitation to ' + e.title, at: day(e.o - 4, 11), st: pick(['read', 'read', 'delivered']) })
      }
    }
    // Make sure the open events have people to mark.
    for (const id of openIds) for (const p of people.slice(30, 38)) if (!books.some(b => b.e === id && b.p === p.id)) books.push({ id: newId(), e: id, p: p.id, price: events.find(e => e.id === id).price, paid: true, came: null, at: day(-6, 10) })
    await run(`insert into people (id, name, phone, birth_date, area, language, work_status, family_note, source, is_sample, created_at) select id, name, phone, birth::date, area, language, work, family, source, true, created from jsonb_to_recordset($1::jsonb) x(id uuid, name text, phone text, birth text, area text, language text, work text, family text, source text, created timestamptz)`, [JSON.stringify(people)])
    await run(`insert into consents (person_id, purpose, granted, source, notice_version, at) select id, purpose, case when purpose = 'whatsapp' then ok else true end, 'Sample data', 'sample', created from jsonb_to_recordset($1::jsonb) x(id uuid, ok boolean, created timestamptz), unnest(array['whatsapp','profile']) purpose`, [JSON.stringify(people)])
    await run(`insert into bookings (id, event_id, person_id, status, source, price, payment_status, attended, marked_at, created_at) select id, e, p, 'booked', 'team', price, case when paid then 'paid' else 'unpaid' end, came, case when came is null then null else "at" end, "at" from jsonb_to_recordset($1::jsonb) x(id uuid, e uuid, p uuid, price int, paid boolean, came boolean, "at" timestamptz)`, [JSON.stringify(books)])
    await run(`insert into payments (provider_id, amount, method, paid_at, person_id, event_id, booking_id, match, is_sample) select 'sample_' || id, price, 'upi', "at", p, e, id, 'matched', true from jsonb_to_recordset($1::jsonb) x(id uuid, e uuid, p uuid, price int, paid boolean, "at" timestamptz) where paid`, [JSON.stringify(books)])
    await run(`insert into messages (person_id, direction, body, status, created_at) select p, 'out', body, st, "at" from jsonb_to_recordset($1::jsonb) x(p uuid, body text, st text, "at" timestamptz)`, [JSON.stringify(msgs)])
    await run("update people set referrer_id = (select id from people r where r.id <> people.id order by md5(r.id::text || people.id::text) limit 1) where source = 'Member referral'")
    const soon = events.filter(e => e.o > 0)
    const odd = (i: number, p: any, e: any, amount: number, name: string | null, phone: string | null, reason: string) => run(`insert into payments (provider_id, amount, method, payer_name, payer_phone, paid_at, person_id, event_id, reason, is_sample, id) values ($1,$2,'upi',$3,$4,$5,$6,$7,$8,true,$9)`, ['sample_review_' + i, amount, name, phone, day(-i, 12).toISOString(), p?.id ?? null, e?.id ?? null, reason, newId()])
    await run("insert into family_contacts (person_id, name, relation, phone) values ($1,'Rohan','Son','+910000000901')", [people[31].id])
    await odd(1, people[31], soon[0], soon[0].price, 'Rohan', '+910000000901', `Paid from the number of Rohan, family of ${people[31].name}.`)
    await odd(2, null, soon[1], soon[1].price, 'A. Merchant', '+910000000902', 'We know the event, but not this phone number. It may be a new person or a relative.')
    await run("insert into plans (name, price, months, discount_percent) values ('Annual membership', 300000, 12, 25), ('Half-year membership', 180000, 6, 15)")
  })
  // A few call notes, so the team can see how a note fills in a profile.
  const known = await q("select p.id from people p where is_sample and exists (select 1 from bookings b where b.person_id = p.id and b.attended) order by name limit 6"), talk = ['Spoke for ten minutes. Loves old Hindi songs and carrom. Prefers weekday mornings. Two sons in the US.', 'Moved to Powai last month. Enjoys photography and heritage walks but not free on Sundays.', 'Wants to join day trips. Good to call after 4 pm. Speaks Gujarati.', 'Lives with her sister in Chembur, retired. Fond of cooking and gardening.', 'Did not pick up. Will try again tomorrow.', 'Still working as a consultant, can only come on weekends. Interested in table tennis.']
  for (const [i, p] of known.entries()) { const n = await saveNote(p.id, 'Phone call', talk[i], null); await q("update notes set at = now() - make_interval(days => $2::int, hours => 3) where id = $1", [n.id, i + 1]) }
}
export async function removeSample() {
  await tx(async run => {
    await run('delete from payments where is_sample')
    await run('delete from people where is_sample')
    await run('delete from events where is_sample')
    await run('delete from followups')
    await run("delete from plans where name in ('Annual membership','Half-year membership') and not exists (select 1 from memberships m where m.plan_id = plans.id)")
    await run("delete from notifications")
  })
}
