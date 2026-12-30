import { DEMO } from '@/lib/demo'
import { redirect } from 'next/navigation'
import QR from 'qrcode'
import { turnOnTwoStep } from '@/app/actions'
import { Go, Say, type SP } from '@/components/ui'
import { currentStaff } from '@/lib/auth'
import { newTotpSecret, seal, unseal } from '@/lib/crypto'
import { q } from '@/lib/db'
export default async function TwoStep({ searchParams }: { searchParams: SP }) {
  if (DEMO) redirect('/')
  const me = await currentStaff(); if (!me) redirect('/login'); if (me.totp_on) redirect('/')
  await q('update staff set totp_secret = coalesce(totp_secret, $2) where id = $1', [me.id, seal(newTotpSecret())])
  const secret = unseal((await q('select totp_secret from staff where id = $1', [me.id]))[0].totp_secret)
  const img = await QR.toDataURL(`otpauth://totp/${encodeURIComponent('Community CRM:' + me.email)}?secret=${secret}&issuer=${encodeURIComponent('Community CRM')}`, { margin: 1, width: 220 })
  return <div className="door"><form action={turnOnTwoStep} className="card"><h1>Protect your sign-in</h1><Say sp={await searchParams} /><p>Install Google Authenticator or Microsoft Authenticator on your phone. Add an account and scan this picture.</p>
    <img src={img} width={220} height={220} alt="Code to scan with your authenticator app" /><details><summary>Cannot scan it?</summary><div className="body"><p>Type this key into the app: <code>{secret}</code></p></div></details>
    <label>Then type the 6 digits it shows<input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required /></label><Go>Finish</Go></form></div>
}
