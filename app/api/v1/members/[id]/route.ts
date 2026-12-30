import { z } from 'zod'
import { api, BOOKING } from '@/lib/api'
import { audit } from '@/lib/audit'
import { q, tx } from '@/lib/db'
import { UserError } from '@/lib/errors'
import { setConsent, upsertPerson } from '@/lib/people'

const Id = z.string().min(3).max(100)
const Body = z.object({
  name: z.string().trim().min(1).max(120), phone: z.string().max(20),
  phone_verified: z.literal(true, { error: 'must be true: verify the phone with a one-time code first' }),
  email: z.email().optional(), area: z.string().max(80).optional(),
  whatsapp_consent: z.boolean().optional(), profile_consent: z.boolean().optional(), notice_version: z.string().max(40).optional(),
}).strict()
/** The app sends its own member id. The CRM links it to the person with the same verified phone. */
export const PUT = api<{ id: string }>(async (req, p, s) => {
  const id = Id.parse(p.id), b = Body.parse(await req.json())
  const person = await tx(async t => {
    const r = await upsertPerson({ name: b.name, phone: b.phone, email: b.email, area: b.area, source: 'Member app' }, t)
    const [x] = await t('select app_user_id from people where id = $1', [r.id])
    if (x.app_user_id && x.app_user_id !== id) throw new UserError('phone_taken')
    if ((await t('select 1 from people where app_user_id = $1 and id <> $2', [id, r.id])).length) throw new UserError('phone_taken')
    await t('update people set app_user_id = $2 where id = $1', [r.id, id])
    for (const [k, v] of [['whatsapp', b.whatsapp_consent], ['profile', b.profile_consent]] as const) if (v !== undefined) await setConsent(r.id, k, v, 'Member app', b.notice_version ?? s.notice.version, null, t)
    if (!x.app_user_id) await audit({ id: null, name: 'Member app' }, 'Linked an app account', 'person', r.id, undefined, t)
    return r
  })
  return Response.json({ member: { id, crm_id: person.id, created: person.created } }, { status: person.created ? 201 : 200 })
})
export const GET = api<{ id: string }>(async (_, p) => {
  const [m] = await q('select id, name, email, area from people where app_user_id = $1 and erased_at is null', [Id.parse(p.id)])
  if (!m) throw new UserError('not_found')
  const [membership] = await q("select l.name, m.starts_on::text, m.ends_on::text from memberships m join plans l on l.id = m.plan_id where m.person_id = $1 and m.status = 'active' and current_date between m.starts_on and m.ends_on limit 1", [m.id])
  return Response.json({ member: { name: m.name, email: m.email, area: m.area, membership: membership ?? null, bookings: await q(BOOKING + ' where b.person_id = $1 order by e.starts_at desc limit 200', [m.id]) } })
})
