// Booking a place, paying for it, and marking who came.
import { q, tx, type Q } from './db.ts'
import { UserError } from './errors.ts'
import { priceFor, type Cover } from './rules.ts'
import { enqueue } from './outbox.ts'
import type { Settings } from './settings.ts'

type Source = 'team' | 'app' | 'payment' | 'walk-in' | 'import'
export const tellApp = (s: Settings, type: string, data: object, run: Q) =>
  s.features.member_app && process.env.MEMBER_APP_WEBHOOK_URL ? enqueue('app.event', { type, data }, null, run) : null

async function cover(personId: string, startsAt: Date, run: Q): Promise<Cover> {
  return (await run(`select p.discount_percent, p.included_per_month, (select count(*)::int from bookings b join events e on e.id = b.event_id
      where b.person_id = $1 and b.status = 'booked' and b.member_price and date_trunc('month', e.starts_at at time zone 'Asia/Kolkata') = date_trunc('month', $2::timestamptz at time zone 'Asia/Kolkata')) used_this_month
    from memberships m join plans p on p.id = m.plan_id
    where m.person_id = $1 and m.status = 'active' and ($2::timestamptz at time zone 'Asia/Kolkata')::date between m.starts_on and m.ends_on
    order by p.discount_percent desc limit 1`, [personId, startsAt.toISOString()]))[0] ?? null
}

/** Books a place, or puts the person on the waiting list if the event is full. Safe to call twice. */
export function book(eventId: string, personId: string, source: Source, s: Settings) {
  return tx(run => bookWith(eventId, personId, source, s, run))
}
export async function bookWith(eventId: string, personId: string, source: Source, s: Settings, run: Q) {
  const [e] = await run('select * from events where id = $1 for update', [eventId]) // the lock stops the last place being sold twice
  const [p] = await run('select id from people where id = $1 and erased_at is null', [personId])
  if (!e || !p) throw new UserError('not_found')
  if (e.status !== 'published') throw new UserError('event_not_open')
  if (source === 'app' && new Date(e.starts_at) < new Date()) throw new UserError('event_started')
  const [old] = await run('select * from bookings where event_id = $1 and person_id = $2', [eventId, personId])
  if (old && old.status !== 'cancelled') return { booking: old, created: false }
  const [{ n }] = await run("select count(*)::int n from bookings where event_id = $1 and status = 'booked'", [eventId])
  const full = e.capacity && n >= e.capacity && source !== 'walk-in' && source !== 'payment'
  const cost = priceFor(e.price, s.features.memberships ? await cover(personId, new Date(e.starts_at), run) : null)
  const paid = old && old.payment_status === 'paid' // cancelled after paying, now coming back
  const [b] = await run(`insert into bookings (event_id, person_id, status, source, price, payment_status, member_price) values ($1,$2,$3,$4,$5,$6,$7)
    on conflict (event_id, person_id) do update set status = excluded.status, source = excluded.source, price = excluded.price, payment_status = excluded.payment_status, member_price = excluded.member_price, attended = null returning *`,
    [eventId, personId, full ? 'waitlist' : 'booked', source, paid ? old.price : cost.price, paid ? 'paid' : cost.status, paid ? old.member_price : cost.member])
  if (b.status === 'booked') await wantLink(b, e, s, run)
  return { booking: b, created: true }
}
async function wantLink(b: any, e: any, s: Settings, run: Q) {
  if (b.payment_status === 'unpaid' && e.pay_mode === 'auto' && s.features.razorpay && b.source !== 'payment') await enqueue('razorpay.link', { booking_id: b.id }, 'link:' + b.id, run)
}

export function cancel(bookingId: string, s: Settings, personId?: string) {
  return tx(async run => {
    const [b] = await run('select b.*, e.starts_at, e.pay_mode, e.capacity, e.title, e.owner_id from bookings b join events e on e.id = b.event_id where b.id = $1 for update', [bookingId])
    if (!b || (personId && b.person_id !== personId)) throw new UserError('not_found')
    if (b.status === 'cancelled') return b
    await run("update bookings set status = 'cancelled', attended = null where id = $1", [bookingId])
    if (b.status === 'booked' && new Date(b.starts_at) > new Date()) {
      const [next] = await run("select * from bookings where event_id = $1 and status = 'waitlist' order by created_at limit 1 for update", [b.event_id])
      if (next) {
        await run("update bookings set status = 'booked' where id = $1", [next.id])
        await wantLink(next, b, s, run)
        await notify(b.owner_id, `A place opened up for ${b.title}. The first person on the waiting list now has it.`, `/events/${b.event_id}`, 'wait:' + next.id, run)
        await tellApp(s, 'booking.confirmed_from_waitlist', { booking_id: next.id }, run)
      }
    }
    await tellApp(s, 'booking.cancelled', { booking_id: b.id }, run)
    return b
  })
}

/** Saves attendance for one event. `marks` maps booking id to true (came) or false (did not). */
export function saveAttendance(eventId: string, marks: Record<string, boolean>, finish: boolean, staffId: string) {
  return tx(async run => {
    const [e] = await run('select starts_at from events where id = $1 for update', [eventId])
    if (!e) throw new UserError('not_found')
    if (new Date(e.starts_at) > new Date(Date.now() + 2 * 36e5)) throw new UserError('too_early')
    for (const [id, came] of Object.entries(marks)) await run("update bookings set attended = $3, marked_at = now() where id = $1 and event_id = $2 and status = 'booked'", [id, eventId, came])
    if (finish) {
      const [{ n }] = await run("select count(*)::int n from bookings where event_id = $1 and status = 'booked' and attended is null", [eventId])
      if (n) throw new UserError('marks_missing')
      await run('update events set attendance_closed_at = now(), attendance_closed_by = $2 where id = $1', [eventId, staffId])
      await run('update notifications set read_at = now() where href = $1 and read_at is null', [`/events/${eventId}/attendance`])
    }
  })
}

/** Leaves a notice for one staff member, or for the whole team if nobody is named. Returns only the people newly told. */
export async function notify(staffId: string | null, title: string, href: string, dedupe: string, run: Q = q, admins = false) {
  return run(`insert into notifications (staff_id, title, href, dedupe) select id, $2, $3, $4 from staff
    where active and password_hash is not null and (case when $5::boolean then role = 'admin' when $1::uuid is null then true else id = $1::uuid end) on conflict do nothing returning staff_id`, [staffId, title, href, dedupe, admins])
}
