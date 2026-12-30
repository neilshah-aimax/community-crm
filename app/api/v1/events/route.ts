import { api, EVENT } from '@/lib/api'
import { q } from '@/lib/db'
/** Upcoming events open for booking. */
export const GET = api(async () => Response.json({ events: await q(EVENT + " where e.status = 'published' and e.starts_at > now() and not e.is_sample order by e.starts_at limit 200") }))
