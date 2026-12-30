// The to-do list for messages and requests to other tools. Work is saved first and sent after,
// so nothing is lost if another service is down. It retries with longer waits, then shows on the Health page.
import { q, type Q } from './db.ts'
import { getSettings, isOn, type Settings } from './settings.ts'
import { createLink } from './connectors/razorpay.ts'
import { sendMessage } from './connectors/interakt.ts'
import { sendToApp } from './connectors/member-app.ts'

/** Thrown when trying again cannot help, or might send something twice. */
export class DoNotRetry extends Error {}

export const enqueue = (kind: string, payload: object, dedupe: string | null, run: Q = q) =>
  run('insert into outbox (kind, payload, dedupe) values ($1, $2::jsonb, $3) on conflict (dedupe) do nothing', [kind, JSON.stringify(payload), dedupe])

const JOBS: Record<string, { on: (s: Settings) => boolean; run: (p: any, s: Settings) => Promise<void> }> = {
  'razorpay.link': { on: s => isOn(s, 'razorpay'), run: p => createLink(p) },
  'interakt.send': { on: s => isOn(s, 'interakt'), run: (p, s) => sendMessage(p, s) },
  'app.event': { on: s => isOn(s, 'member_app'), run: p => sendToApp(p) },
}
const TRIES = 6
export async function runOutbox(max = 25) {
  const s = await getSettings(), kinds = Object.keys(JOBS).filter(k => JOBS[k].on(s))
  if (!kinds.length) return 0
  const jobs = await q(`update outbox set status = 'running', attempts = attempts + 1, updated_at = now() where id in (
    select id from outbox where kind = any($1::text[]) and ((status = 'pending' and next_at <= now()) or (status = 'running' and updated_at < now() - interval '10 minutes' and kind <> 'interakt.send'))
    order by id limit $2 for update skip locked) returning *`, [kinds, max])
  for (const j of jobs) {
    try {
      await JOBS[j.kind].run(j.payload, s)
      await q("update outbox set status = 'done', last_error = null, updated_at = now() where id = $1", [j.id])
    } catch (e: any) {
      const over = e instanceof DoNotRetry || j.attempts >= TRIES
      await q("update outbox set status = $2, last_error = $3, next_at = now() + make_interval(mins => $4::int), updated_at = now() where id = $1", [j.id, over ? 'failed' : 'pending', String(e.message).slice(0, 500), 2 ** j.attempts])
      if (over && j.kind === 'interakt.send') await q("update messages set status = 'failed', error = $2 where id = $1", [j.payload.message_id, String(e.message).slice(0, 300)])
    }
  }
  return jobs.length
}
