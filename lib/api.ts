// Shared by every address the member app can call. Checks the key, limits speed and turns problems into clear replies.
import { z } from 'zod'
import { same } from './crypto.ts'
import { limit } from './auth.ts'
import { logError, UserError } from './errors.ts'
import { ERR } from './messages.ts'
import { getSettings, isOn, type Settings } from './settings.ts'

const STATUS: Record<string, number> = { not_found: 404, too_many: 429, event_not_open: 409, event_started: 409, phone_taken: 409 }
export const api = <P>(fn: (req: Request, p: P, s: Settings) => Promise<Response>) => async (req: Request, ctx: { params: Promise<P> }) => {
  const fail = (code: string, status: number, message: string) => Response.json({ error: { code, message } }, { status })
  try {
    const key = process.env.MEMBER_APP_API_KEY
    if (!key || key.length < 24 || !same(req.headers.get('authorization') ?? '', 'Bearer ' + key)) return fail('unauthorized', 401, 'The API key is missing or wrong.')
    const s = await getSettings()
    if (!isOn(s, 'member_app')) return fail('switched_off', 503, 'The member app connection is switched off in the CRM.')
    await limit('api', 600, 1)
    return await fn(req, await ctx.params, s)
  } catch (e) {
    if (e instanceof z.ZodError) return fail('invalid', 422, e.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '))
    if (e instanceof SyntaxError) return fail('invalid', 400, 'The body must be JSON.')
    if (e instanceof UserError) return fail(e.code, STATUS[e.code] ?? 422, ERR[e.code] ?? e.code)
    return fail('server_error', 500, 'Something went wrong. Reference ' + (await logError('Member app API', e)))
  }
}
export const uuid = z.uuid()
export const EVENT = `select e.id, e.code, e.title, e.type, e.description, e.area, e.venue, e.starts_at, e.ends_at, e.price price_in_paise, e.capacity, e.status,
  case when e.capacity is null then null else greatest(0, e.capacity - (select count(*)::int from bookings b where b.event_id = e.id and b.status = 'booked')) end places_left, e.updated_at from events e`
export const BOOKING = `select b.id, b.event_id, e.title event_title, e.starts_at, b.status, b.price price_in_paise, b.member_price, b.payment_status,
  case when b.payment_status = 'unpaid' and b.status = 'booked' then case when e.pay_mode = 'shared' then e.payment_url else b.payment_url end end payment_url, b.attended from bookings b join events e on e.id = b.event_id`
