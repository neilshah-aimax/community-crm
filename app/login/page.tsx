import { DEMO } from '@/lib/demo'
import { redirect } from 'next/navigation'
import { signIn } from '@/app/actions'
import { Go, Say, type SP } from '@/components/ui'
import { q } from '@/lib/db'
export default async function Login({ searchParams }: { searchParams: SP }) {
  if (DEMO) redirect('/')
  if (!(await q('select 1 from staff limit 1')).length) redirect('/welcome')
  return <div className="door"><form action={signIn} className="card"><span className="brand">Community <span>CRM</span></span><h1>Sign in</h1><Say sp={await searchParams} />
    <label>Work email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label><Go>Sign in</Go>
    <p className="dim small">Forgotten your password? Ask an admin to reset it.</p></form></div>
}
