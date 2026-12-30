import Link from 'next/link'
import { after } from 'next/server'
import { headers } from 'next/headers'
import { restartDemo, signOut } from '@/app/actions'
import { requireStaff } from '@/lib/auth'
import { logError } from '@/lib/errors'
import { DEMO } from '@/lib/demo'
import { getSettings } from '@/lib/settings'
import { tickIfLate } from '@/lib/tick'
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireStaff(), s = await getSettings(), path = (await headers()).get('x-path') ?? '/'
  after(() => tickIfLate().catch(e => logError('Reminder clock', e)))
  const tabs = [['/', 'Today'], ['/people', 'People'], ['/journey', 'Journey'], ['/events', 'Events'], ['/payments', 'Payments'], ['/insights', 'Insights'], ...(s.features.memberships ? [['/memberships', 'Memberships']] : []), ...(me.role === 'admin' ? [['/data', 'Excel'], ['/setup', 'Setup'], ['/health', 'Health']] : [])]
  return <>{DEMO && <aside className="demo"><div className="wrap"><span>Demo with invented people. Try any button, but do not enter real details. It resets every hour.</span><form action={restartDemo}><button className="plain">Start fresh</button></form></div></aside>}<header className="top"><div className="wrap"><div className="row between" style={{ paddingTop: 12 }}><Link className="brand" href="/">Community <span>CRM</span></Link><form action={signOut} className="row"><span className="dim small">{me.name}{me.role === 'admin' ? ', admin' : ''}</span>{!DEMO && <button className="plain">Sign out</button>}</form></div>
    <nav className="tabs" aria-label="Sections">{tabs.map(([h, t]) => <Link key={h} href={h} prefetch={false} aria-current={(h === '/' ? /^\/(\?|$)/.test(path) : path.startsWith(h)) ? 'page' : undefined}>{t}</Link>)}</nav></div></header>
    <main className="wrap">{children}</main></>
}
