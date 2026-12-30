import { same } from '@/lib/crypto'
import { logError } from '@/lib/errors'
import { tick } from '@/lib/tick'
export const maxDuration = 60
export async function GET(req: Request) {
  const s = process.env.CRON_SECRET
  if (!s || !same(req.headers.get('authorization') ?? '', 'Bearer ' + s)) return Response.json({ error: 'Not allowed' }, { status: 401 })
  try { return Response.json(await tick()) } catch (e) { return Response.json({ error: 'Failed', ref: await logError('Reminder clock', e) }, { status: 500 }) }
}
