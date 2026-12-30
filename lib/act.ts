// Wraps every button. It checks who is asking, runs the work, records problems, and shows a clear message.
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { requireStaff, type Staff } from './auth.ts'
import { switchedOff } from './demo.ts'
import { logError, UserError } from './errors.ts'

export type Result = string | { to?: string; ok?: string } | void
export const safePath = (p: unknown, fallback = '/') => { const s = String(p ?? ''); return /^\/(?![/\\])[^\s\\]*$/.test(s) ? s : fallback }
export const withParam = (path: string, k: string, v: string) => { const u = new URL(path, 'http://x'); for (const x of ['ok', 'err', 'ref']) u.searchParams.delete(x); u.searchParams.set(k, v); return u.pathname + u.search + u.hash }

export async function run(work: () => Promise<Result>, back: string, place: string): Promise<never> {
  let to: string
  try {
    if (switchedOff(place)) throw new UserError('demo_off')
    const r = await work(), o = typeof r === 'object' && r ? r : { ok: r as string | undefined }
    to = o.ok ? withParam(o.to ?? back, 'ok', o.ok) : o.to ?? back
  } catch (e: any) {
    if (typeof e?.digest === 'string' && e.digest.startsWith('NEXT_')) throw e
    const code = e instanceof UserError ? e.code : e?.code === '23505' ? 'duplicate' : null
    to = code ? withParam(back, 'err', code) : withParam(back, 'err', 'bug') + '&ref=' + (await logError(place, e))
  }
  redirect(to)
}
export const act = (role: 'team' | 'admin', place: string, fn: (f: FormData, me: Staff) => Promise<Result>) => async (f: FormData) => {
  const me = await requireStaff(role)
  await run(() => fn(f, me), safePath(f.get('_back'), '/'), place)
}
export const ip = async () => (await headers()).get('x-forwarded-for')?.split(',')[0].trim() || 'local'
export const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
export const int = (f: FormData, k: string, min = 0, max = 1e7) => { const n = Number(str(f, k)); if (str(f, k) === '' || !Number.isFinite(n) || n < min || n > max) throw new UserError('bad_number'); return Math.round(n) }
