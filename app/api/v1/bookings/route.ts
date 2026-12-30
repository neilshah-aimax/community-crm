import { z } from 'zod'
import { api, BOOKING, uuid } from '@/lib/api'
import { book } from '@/lib/bookings'
import { q } from '@/lib/db'
import { UserError } from '@/lib/errors'
import { runOutbox } from '@/lib/outbox'
const Body = z.object({ member_id: z.string().min(3).max(100), event_id: uuid }).strict()
/** Books a place. Calling it twice returns the same booking. */
export const POST = api(async (req, _p, s) => {
  const b = Body.parse(await req.json()), [p] = await q('select id from people where app_user_id = $1 and erased_at is null', [b.member_id])
  if (!p) throw new UserError('not_found')
  const r = await book(b.event_id, p.id, 'app', s)
  await runOutbox(3) // makes the payment link now, if Razorpay is connected
  return Response.json({ booking: (await q(BOOKING + ' where b.id = $1', [r.booking.id]))[0] }, { status: r.created ? 201 : 200 })
})
