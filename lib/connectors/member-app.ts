// Tells the member app when something changes. The other direction (the app asking us) is in app/api/v1.
import { hmac } from '../crypto.ts'
import { postJson } from './http.ts'

export async function sendToApp(p: { type: string; data: object }) {
  const url = process.env.MEMBER_APP_WEBHOOK_URL
  if (!url) return
  if (!url.startsWith('https://')) throw new Error('MEMBER_APP_WEBHOOK_URL must start with https://')
  const at = String(Math.floor(Date.now() / 1000)), body = JSON.stringify(p)
  await postJson('The member app', url, { 'x-crm-timestamp': at, 'x-crm-signature': 'sha256=' + hmac(process.env.MEMBER_APP_API_KEY!, at + '.' + body) }, body)
}
