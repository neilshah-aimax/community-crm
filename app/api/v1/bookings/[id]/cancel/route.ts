import { z } from 'zod'
import { api, BOOKING, uuid } from '@/lib/api'
import { cancel } from '@/lib/bookings'
import { q } from '@/lib/db'
import { UserError } from '@/lib/errors'
export const POST = api<{ id: string }>(async (req, p, s) => {
  const id = uuid.parse(p.id), { member_id } = z.object({ member_id: z.string().min(3).max(100) }).strict().parse(await req.json())
  const [m] = await q('select id from people where app_user_id = $1', [member_id]); if (!m) throw new UserError('not_found')
  await cancel(id, s, m.id)
  return Response.json({ booking: (await q(BOOKING + ' where b.id = $1', [id]))[0] })
})
