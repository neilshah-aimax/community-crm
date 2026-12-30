// NeoDove: new leads and call outcomes come in. NeoDove does not publish the exact names of the details
// it sends, so the names to look for are listed on the Setup screen and can be changed there.
import { q } from '../db.ts'
import { saveNote } from '../notes.ts'
import { upsertPerson } from '../people.ts'
import type { Settings } from '../settings.ts'

export function pickField(body: any, names: string): string {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const found = new Map<string, string>()
  const walk = (o: any, depth: number) => {
    if (!o || typeof o !== 'object' || depth > 6) return
    for (const [k, v] of Object.entries(o)) typeof v === 'object' ? walk(v, depth + 1) : v !== '' && v != null && !found.has(norm(k)) && found.set(norm(k), String(v))
  }
  walk(body, 0)
  for (const n of names.split(',')) { const v = found.get(norm(n)); if (v) return v }
  return ''
}
export async function receive(body: any, s: Settings): Promise<'processed' | 'ignored'> {
  const get = (k: keyof Settings['neodove']) => pickField(body, s.neodove[k])
  const phone = get('phone')
  if (!phone) throw new Error('No phone number was found. Check the NeoDove names on the Setup screen, then press Try again.')
  if (/delete/i.test(String(body.event ?? body.event_type ?? ''))) return 'ignored' // a lead removed in NeoDove stays here
  const raw = get('source'), source = /insta/i.test(raw) ? 'Instagram ad' : /facebook|meta|\bfb\b/i.test(raw) ? 'Facebook ad' : s.lists.sources.find(x => x.toLowerCase() === raw.toLowerCase()) ?? 'NeoDove'
  const { id } = await upsertPerson({ name: get('name') || 'Name not given', phone, email: get('email') || null, source })
  const outcome = [get('status'), get('note')].filter(Boolean).join('. ')
  if (outcome) await saveNote(id, 'Call in NeoDove', outcome, null) // the caller’s remarks fill in the profile too
  if (/not interested/i.test(get('status'))) await q('update people set not_interested = true where id = $1', [id])
  return 'processed'
}
