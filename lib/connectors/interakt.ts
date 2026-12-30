// Interakt: sends approved WhatsApp templates, and records replies and read receipts on each profile.
import { q } from '../db.ts'
import { hmac, same } from '../crypto.ts'
import { cleanPhone } from '../rules.ts'
import { hasConsent, onPhone, setConsent, upsertPerson } from '../people.ts'
import { DoNotRetry } from '../outbox.ts'
import type { Settings } from '../settings.ts'
import { HttpError, postJson } from './http.ts'

export async function sendMessage({ message_id }: { message_id: string }, s: Settings) {
  const [m] = await q(`select m.*, coalesce(p.phone, t.phone) phone, coalesce(p.is_sample, false) sample from messages m left join people p on p.id = m.person_id left join staff t on t.id = m.staff_id where m.id = $1`, [message_id])
  if (!m || m.status !== 'queued') return
  const tpl = s.templates.find(t => t.key === m.template)
  if (m.sample) throw new DoNotRetry('Sample people never receive real messages.')
  if (Date.now() - +new Date(m.created_at) > 864e5) throw new DoNotRetry('This waited more than a day, so it was not sent.')
  if (!m.phone) throw new DoNotRetry('There is no phone number.')
  if (!tpl?.interakt) throw new DoNotRetry('This template has no Interakt name yet. Add it in Setup.')
  if (m.person_id && !(await hasConsent(m.person_id, 'whatsapp'))) throw new DoNotRetry('This person has not agreed to WhatsApp messages.')
  if (!m.phone.startsWith('+91')) throw new DoNotRetry('Only Indian (+91) numbers are set up for WhatsApp.')
  let r: any
  try {
    r = await postJson('Interakt', 'https://api.interakt.ai/v1/public/message/', { authorization: 'Basic ' + process.env.INTERAKT_API_KEY }, {
      countryCode: '+91', phoneNumber: m.phone.slice(3), type: 'Template', callbackData: m.id,
      template: { name: tpl.interakt, languageCode: 'en', bodyValues: m.params ?? [] },
    })
  } catch (e) {
    // Only retry when Interakt clearly did not accept it. Otherwise a member could get the same message twice.
    if (e instanceof HttpError && e.status !== 429) throw new DoNotRetry(e.message)
    throw e
  }
  await q("update messages set status = 'sent', provider_id = $2 where id = $1 and status = 'queued'", [m.id, r.id ?? null])
}

export const validSignature = (body: string, sig: string | null) => !!sig && !!process.env.INTERAKT_WEBHOOK_SECRET && same('sha256=' + hmac(process.env.INTERAKT_WEBHOOK_SECRET, body), sig)

const RANK: Record<string, number> = { queued: 0, failed: 1, sent: 1, delivered: 2, read: 3 }
export async function receive(body: any, s: Settings): Promise<'processed' | 'ignored'> {
  const type = String(body.type ?? ''), msg = body.data?.message, c = body.data?.customer
  const raw = String(c?.channel_phone_number ?? ''), phone = cleanPhone(raw.startsWith('+') ? raw : '+' + raw)
  if (!msg?.id || !phone) return 'ignored'
  if (type === 'message_received') {
    const all = await onPhone(phone) // a couple may share the phone: the reply goes to whoever we wrote to last
    const id = all[0]?.id ?? (await upsertPerson({ name: c?.traits?.name || 'WhatsApp ' + phone, phone, source: 'WhatsApp' })).id
    const text = typeof msg.message === 'string' && msg.message ? msg.message : 'Sent a photo, voice note or file. Open Interakt to see it.'
    await q("insert into messages (person_id, direction, body, status, provider_id) values ($1,'in',$2,'received',$3) on conflict do nothing", [id, text.slice(0, 4000), msg.id])
    if (/^\s*(stop|unsubscribe|band karo)\s*[.!]?\s*$/i.test(text)) for (const p of all.length ? all : [{ id }]) await setConsent(p.id, 'whatsapp', false, 'Replied STOP on WhatsApp', s.notice.version, null)
    return 'processed'
  }
  const st = type.match(/^message_(api|campaign)_(sent|delivered|read|failed)$/)
  if (!st) return 'ignored'
  const mine = String(msg.meta_data?.source_data?.callback_data ?? '')
  let [m] = await q('select id, status from messages where provider_id = $1 or id::text = $2', [msg.id, mine])
  if (!m) { // a bulk campaign sent from inside Interakt
    const [p] = await onPhone(phone)
    if (!p) return 'ignored'
    ;[m] = await q("insert into messages (person_id, direction, body, status, provider_id) values ($1,'out','Bulk message sent from Interakt',$3,$2) on conflict (provider_id) do update set provider_id = excluded.provider_id returning id, status", [p.id, msg.id, st[2]])
  }
  if (RANK[st[2]] > (RANK[m.status] ?? 9)) await q('update messages set status = $2, provider_id = $3, error = $4 where id = $1', [m.id, st[2], msg.id, msg.channel_failure_reason ?? null])
  return 'processed'
}
