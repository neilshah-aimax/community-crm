import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { q } from './db.ts'
import { DEMO, VISITOR } from './demo.ts'
import { hmac, sha, token } from './crypto.ts'
import { UserError } from './errors.ts'

export type Staff = { id: string; name: string; email: string; phone: string | null; role: 'admin' | 'team'; totp_on: boolean }
const COOKIE = 'wa_session', PENDING = 'wa_code', WEEK = 7 * 864e2
const secure = () => !!process.env.VERCEL || !!process.env.APP_URL?.startsWith('https')
const opts = (maxAge: number) => ({ httpOnly: true, secure: secure(), sameSite: 'lax' as const, path: '/', maxAge })

export async function startSession(staffId: string) {
  const t = token(), jar = await cookies()
  await q("insert into sessions (id, staff_id, expires_at) values ($1, $2, now() + interval '7 days')", [sha(t), staffId])
  jar.set(COOKIE, t, opts(WEEK)); jar.delete(PENDING)
}
export async function endSession() {
  const jar = await cookies(), t = jar.get(COOKIE)?.value
  if (t) await q('delete from sessions where id = $1', [sha(t)])
  jar.delete(COOKIE)
}
export async function currentStaff(): Promise<Staff | null> {
  if (DEMO) return VISITOR
  const t = (await cookies()).get(COOKIE)?.value
  if (!t) return null
  return (await q<Staff>(`select s.id, s.name, s.email, s.phone, s.role, s.totp_on from sessions x join staff s on s.id = x.staff_id
    where x.id = $1 and x.expires_at > now() and s.active`, [sha(t)]))[0] ?? null
}
/** Every screen and every button goes through here. Two-step sign-in is compulsory. */
export async function requireStaff(role: 'team' | 'admin' = 'team') {
  const me = await currentStaff()
  if (!me) redirect('/login')
  if (!me.totp_on) redirect('/two-step')
  if (role === 'admin' && me.role !== 'admin') redirect('/?err=admin_only')
  return me
}

// After the password is accepted, a five-minute signed note lets the person enter their code.
const signKey = () => 'pending:' + (process.env.APP_SECRET || 'laptop-trial')
export async function setPending(staffId: string) {
  const body = staffId + '.' + (Date.now() + 3e5)
  ;(await cookies()).set(PENDING, body + '.' + hmac(signKey(), body), opts(300))
}
export async function getPending() {
  const [id, exp, sig] = ((await cookies()).get(PENDING)?.value || '').split('.')
  return sig && hmac(signKey(), id + '.' + exp) === sig && +exp > Date.now() ? id : null
}

/** Allows `max` tries in `minutes`. Used for sign-in and for the member app. */
export async function limit(key: string, max: number, minutes: number) {
  const [{ n }] = await q('select count(*)::int n from rate_hits where key = $1 and at > now() - make_interval(mins => $2::int)', [key, minutes])
  if (n >= max) throw new UserError('too_many')
  await q('insert into rate_hits (key) values ($1)', [key])
}
