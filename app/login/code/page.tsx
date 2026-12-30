import { signInCode } from '@/app/actions'
import { Go, Say, type SP } from '@/components/ui'
export default async ({ searchParams }: { searchParams: SP }) => <div className="door"><form action={signInCode} className="card"><h1>Enter your code</h1><p>Open the authenticator app on your phone and type the 6 digits for Community CRM.</p><Say sp={await searchParams} /><label>Code<input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus /></label><Go>Continue</Go></form></div>
