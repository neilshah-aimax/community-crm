// Razorpay: makes a payment link for each booking, and matches every payment to a person and an event.
import { q, tx, type Q } from '../db.ts'
import { hmac, same } from '../crypto.ts'
import { cleanPhone, pickByName } from '../rules.ts'
import { bookWith, tellApp } from '../bookings.ts'
import { onPhone, upsertPerson } from '../people.ts'
import { DoNotRetry } from '../outbox.ts'
import type { Settings } from '../settings.ts'
import { HttpError, postJson } from './http.ts'

const basic = () => 'Basic ' + Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')

export async function createLink(p: { booking_id?: string; membership_id?: string }) {
  const [r] = p.booking_id
    ? await q(`select b.id, b.price, b.payment_url, b.payment_status = 'unpaid' and b.status = 'booked' due, e.title what, p.name, p.phone, p.email, p.is_sample, e.code from bookings b join events e on e.id = b.event_id join people p on p.id = b.person_id where b.id = $1`, [p.booking_id])
    : await q(`select m.id, m.price, m.payment_url, m.status = 'awaiting payment' due, l.name || ' membership' what, p.name, p.phone, p.email, p.is_sample, 'MEMBERSHIP' code from memberships m join plans l on l.id = m.plan_id join people p on p.id = m.person_id where m.id = $1`, [p.membership_id])
  if (!r || !r.due || r.payment_url || !r.price) return
  if (r.is_sample) return // sample people never get real payment links
  let link: any
  try {
    link = await postJson('Razorpay', 'https://api.razorpay.com/v1/payment_links', { authorization: basic() }, {
      amount: r.price, currency: 'INR', reference_id: (p.booking_id ? 'B' : 'M') + r.id, description: `${r.what} (${r.code})`,
      customer: { name: r.name, ...(r.phone && { contact: r.phone }), ...(r.email && { email: r.email }) },
      notify: { sms: false, email: false }, reminder_enable: false, notes: { crm_reference: r.id, event_code: r.code },
    })
  } catch (e) { if (e instanceof HttpError && [400, 401].includes(e.status)) throw new DoNotRetry(e.message); throw e }
  if (!link.short_url) throw new Error('Razorpay did not return a link.')
  await q(`update ${p.booking_id ? 'bookings' : 'memberships'} set payment_link_id = $2, payment_url = $3 where id = $1`, [r.id, link.id, link.short_url])
}

export const validSignature = (body: string, sig: string | null) => !!sig && !!process.env.RAZORPAY_WEBHOOK_SECRET && same(hmac(process.env.RAZORPAY_WEBHOOK_SECRET, body), sig)

export async function receive(body: any, s: Settings): Promise<'processed' | 'ignored'> {
  const pay = body.payload?.payment?.entity, link = body.payload?.payment_link?.entity
  if (body.event === 'refund.processed') {
    const rf = body.payload?.refund?.entity
    // Razorpay gives the running total on the payment. Using it means a repeated notice never counts twice.
    await q(`update payments set refunded = least(amount, greatest(refunded, $2::int)), status = case when $2::int >= amount then 'refunded' else status end where provider_id = $1`, [rf?.payment_id, pay?.amount_refunded ?? rf?.amount ?? 0])
    await q("update bookings set payment_status = 'refunded' where id in (select booking_id from payments where provider_id = $1 and status = 'refunded')", [rf?.payment_id])
    return 'processed'
  }
  if (!pay || !['payment.captured', 'payment_link.paid'].includes(body.event)) return 'ignored'
  const notes = Object.assign({}, link?.notes, Array.isArray(pay.notes) ? {} : pay.notes)
  await recordPayment({
    provider_id: pay.id, amount: pay.amount, method: pay.method, paid_at: new Date((pay.created_at ?? body.created_at) * 1000),
    payer_name: notes.name ?? link?.customer?.name ?? null, payer_phone: cleanPhone(pay.contact), payer_email: pay.email ?? null,
    reference: link?.reference_id ?? null, link_id: link?.id ?? null, notes, description: pay.description ?? '',
  }, s)
  return 'processed'
}

export type Incoming = { provider_id: string; amount: number; method?: string; paid_at: Date; payer_name: string | null; payer_phone: string | null; payer_email: string | null; reference: string | null; link_id: string | null; notes: Record<string, any>; description: string }

/** Saves a payment and works out what it was for. Razorpay may tell us about one payment twice, in any order. */
export function recordPayment(i: Incoming, s: Settings) {
  return tx(async run => {
    const [p] = await run(`insert into payments (provider_id, amount, method, payer_name, payer_phone, payer_email, paid_at) values ($1,$2,$3,$4,$5,$6,$7)
      on conflict (provider_id) do update set payer_name = coalesce(payments.payer_name, excluded.payer_name) returning *`,
      [i.provider_id, i.amount, i.method ?? null, i.payer_name, i.payer_phone, i.payer_email, i.paid_at.toISOString()])
    if (p.match !== 'review' || p.booking_id) return
    const set = (o: { person?: string | null; event?: string | null; reason: string }) => run('update payments set person_id = $2, event_id = $3, reason = $4 where id = $1', [p.id, o.person ?? null, o.event ?? null, o.reason])

    // 1. The link was made for one booking or membership: certain.
    const ref = i.reference?.match(/^([BM])([0-9a-f-]{36})$/), noteRef = String(i.notes.crm_reference ?? '').match(/^[0-9a-f-]{36}$/)?.[0]
    const [b] = await run('select id from bookings where id::text = $1 or payment_link_id = $2', [ref?.[1] === 'B' ? ref[2] : noteRef ?? '', i.link_id])
    if (b) return settle(p, b.id, s, run)
    const [m] = await run('select id from memberships where id::text = $1 or payment_link_id = $2', [ref?.[1] === 'M' ? ref[2] : noteRef ?? '', i.link_id])
    if (m) return settleMembership(p, m.id, run)

    // 2. A shared page: find the event by its code, and the person by the phone they gave.
    const text = [i.description, ...Object.values(i.notes)].join(' ').toUpperCase(), code = text.match(/WA-[A-Z0-9]{5}/)?.[0]
    const [e] = code ? await run("select id, title from events where code = $1 and status = 'published'", [code]) : []
    const given = cleanPhone(i.notes.attendee_phone ?? i.notes.phone), phone = given ?? i.payer_phone
    const attendee = i.notes.attendee_name ? String(i.notes.attendee_name) : null, sharing = phone ? await onPhone(phone, run) : []
    // One phone can belong to a couple, so a name decides between them.
    const who: { id: string } | undefined = given && attendee ? await upsertPerson({ name: attendee, phone: given, source: 'Paid for an event' }, run)
      : attendee || (sharing.length > 1 && i.payer_name) ? pickByName(attendee ?? i.payer_name!, sharing) : sharing.length === 1 ? sharing[0] : undefined
    if (who && e) { const r = await bookWith(e.id, who.id, 'payment', s, run); return settle(p, r.booking.id, s, run) }

    // 3. Not sure: leave a helpful suggestion for a person to confirm.
    if (!who && sharing.length) return set({ person: sharing.length === 1 ? sharing[0].id : null, event: e?.id, reason: sharing.length === 1 ? 'The number is known, but the name is different.' : `This number is shared by ${sharing.map(x => x.name).join(' and ')}. Choose who it was for.` })
    const [fam] = !who && phone ? await run('select f.person_id, f.name, p.name member from family_contacts f join people p on p.id = f.person_id where f.phone = $1 limit 1', [phone]) : []
    if (fam) return set({ person: fam.person_id, event: e?.id, reason: `Paid from the number of ${fam.name}, family of ${fam.member}.` })
    if (who) {
      const open = await run("select b.event_id from bookings b join events e on e.id = b.event_id where b.person_id = $1 and b.payment_status = 'unpaid' and b.status = 'booked' and b.price = $2", [who.id, i.amount])
      return set({ person: who.id, event: open.length === 1 ? open[0].event_id : null, reason: open.length === 1 ? 'The person and the amount match an unpaid booking.' : 'We know the person, but not which event this is for.' })
    }
    await set({ event: e?.id, reason: e ? 'We know the event, but not this phone number. It may be a new person or a relative.' : 'Neither the person nor the event could be recognised.' })
  })
}

export async function settle(p: any, bookingId: string, s: Settings, run: Q) {
  const [b] = await run('select b.*, e.starts_at from bookings b join events e on e.id = b.event_id where b.id = $1 for update of b', [bookingId])
  const say = (reason: string) => run("update payments set match = 'review', person_id = $2, event_id = $3, reason = $4 where id = $1", [p.id, b.person_id, b.event_id, reason])
  if (b.payment_status === 'paid') return say('This booking is already paid. It may be a double payment, or for someone else.')
  if (p.amount < b.price) return say('The amount is less than the price of the booking.')
  if (b.status === 'cancelled') return say('This was paid after the booking was cancelled. Refund it, or book the person again.')
  await run("update bookings set payment_status = 'paid' where id = $1", [b.id])
  await run("update payments set match = 'matched', booking_id = $2, person_id = $3, event_id = $4, reason = null where id = $1", [p.id, b.id, b.person_id, b.event_id])
  await tellApp(s, 'booking.paid', { booking_id: b.id }, run)
}
export async function settleMembership(p: any, id: string, run: Q) {
  const [m] = await run('select * from memberships where id = $1 for update', [id])
  const ok = p.amount >= m.price && m.status === 'awaiting payment'
  if (ok) await run("update memberships set status = 'active' where id = $1", [id])
  await run('update payments set match = $2, membership_id = $3, person_id = $4, reason = $5 where id = $1', [p.id, ok ? 'matched' : 'review', id, m.person_id, ok ? null : 'The membership is already active or cancelled, or the amount is too low.'])
}

/** A staff member confirms who a payment was for. */
export function linkPayment(paymentId: string, personId: string, eventId: string, s: Settings) {
  return tx(async run => {
    const [p] = await run("select * from payments where id = $1 and match = 'review' for update", [paymentId])
    if (!p) return
    const r = await bookWith(eventId, personId, 'payment', s, run)
    await settle(p, r.booking.id, s, run)
  })
}
