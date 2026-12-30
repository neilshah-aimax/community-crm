import { DEMO } from '@/lib/demo'
import { redirect } from 'next/navigation'
import { firstAdmin } from '@/app/actions'
import { Go, Say, type SP } from '@/components/ui'
import { q } from '@/lib/db'
export default async function Welcome({ searchParams }: { searchParams: SP }) {
  if (DEMO) redirect('/')
  if ((await q('select 1 from staff limit 1')).length) redirect('/login')
  return <div className="door"><form action={firstAdmin} className="card"><span className="brand">Community <span>CRM</span></span><h1>Create the first admin</h1><p>This person can invite the rest of the team.</p><Say sp={await searchParams} />
    {process.env.DATABASE_URL && <label>Setup key<small>The SETUP_KEY from the hosting settings</small><input name="key" type="password" autoComplete="off" required /></label>}
    <label>Your name<input name="name" required /></label><label>Work email<input name="email" type="email" autoComplete="username" required /></label><label>Password<small>At least 12 characters. Three or four random words work well.</small><input name="password" type="password" autoComplete="new-password" minLength={12} required /></label><Go>Create admin</Go></form></div>
}
