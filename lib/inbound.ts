// The front door for everything other tools send us. Each item is saved, handled once, and can be replayed from Health.
import { q } from './db.ts'
import { getSettings, isOn } from './settings.ts'
import { sha } from './crypto.ts'
import * as razorpay from './connectors/razorpay.ts'
import * as interakt from './connectors/interakt.ts'
import * as neodove from './connectors/neodove.ts'

const HANDLERS = { razorpay: razorpay.receive, interakt: interakt.receive, neodove: neodove.receive }
export type Source = keyof typeof HANDLERS

export async function handle(source: Source, raw: string, eventId: string | null) {
  const s = await getSettings()
  if (!isOn(s, source)) return Response.json({ error: 'This connection is switched off in the CRM.' }, { status: 503 }) // the sender will try again later
  let body: any
  try { body = JSON.parse(raw) } catch { return Response.json({ error: 'Not JSON' }, { status: 400 }) }
  const [row] = await q(`insert into inbound (source, event_key, kind, payload, status, error) values ($1,$2,$3,$4::jsonb,'failed','Not finished')
    on conflict (source, event_key) do nothing returning id`, [source, eventId || sha(raw), String(body.event ?? body.type ?? 'lead').slice(0, 80), JSON.stringify(body)])
  if (row) await process(row.id)
  return Response.json({ ok: true })
}
export async function process(id: number) {
  const [r] = await q("select * from inbound where id = $1 and status = 'failed'", [id])
  if (!r) return
  try {
    const status = await HANDLERS[r.source as Source](r.payload, await getSettings())
    await q('update inbound set status = $2, error = null where id = $1', [id, status])
  } catch (e: any) { await q('update inbound set error = $2 where id = $1', [id, String(e.code ?? '') === 'bad_phone' ? 'The phone number could not be read.' : String(e.message).slice(0, 500)]) }
}
