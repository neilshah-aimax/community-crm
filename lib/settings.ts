// Everything the team can change from the Setup screen, with its starting value.
import { q, type Q } from './db.ts'

export const DEFAULTS = {
  rules: { retainedAfter: 3, quietDays: 30, riskDays: 60 },
  lists: {
    types: ['Sports', 'Wellness', 'Cultural walks', 'Workshops', 'Social gatherings', 'Travel'],
    sources: ['Instagram ad', 'Facebook ad', 'Member referral', 'Paid for an event', 'WhatsApp', 'Website', 'Member app', 'Added by team'],
    areas: ['Andheri', 'Bandra', 'Borivali', 'Chembur', 'Dadar', 'Juhu', 'Kandivali', 'Powai'],
    work: ['Retired', 'Working', 'Consulting part time', 'Runs a business', 'Homemaker'],
    languages: ['English', 'Hindi', 'Marathi', 'Gujarati'],
  },
  // Switches. Anything off is hidden or paused, and can be turned on later without a code change.
  features: { memberships: false, razorpay: false, interakt: false, neodove: false, member_app: false, note_ai: false },
  notice: { version: 'draft-1' },
  // Where "Open Interakt" goes. Put {{phone}} in it if Interakt ever offers a link to one person's chat.
  links: { interakt: 'https://app.interakt.ai/inbox' },
  // `interakt` is the template's code name in Interakt. The blanks must be in the same order there.
  templates: [
    { key: 'hello', label: 'Hello to a new lead', interakt: '', body: 'Hello {{first_name}}, this is the community team. Thank you for your interest in our 55+ community. May we suggest an event for you?' },
    { key: 'thanks', label: 'Thank you after an event', interakt: '', body: 'Hello {{first_name}}, it was lovely to see you at {{last_event}}. How did you find it?' },
    { key: 'missed', label: 'We have missed you', interakt: '', body: 'Hello {{first_name}}, we have missed you at our events. Would you like us to suggest an event for you?' },
    { key: 'birthday', label: 'Birthday wishes', interakt: '', body: 'Happy birthday, {{first_name}}! Warm wishes from everyone in the community.' },
    { key: 'renewal', label: 'Membership renewal', interakt: '', body: 'Hello {{first_name}}, your membership ends on {{membership_end}}. Would you like to renew it?' },
    { key: 'payment', label: 'Payment link', interakt: '', body: 'Hello {{first_name}}, here is your payment link for {{next_event}}: {{payment_link}}' },
    { key: 'staff_attendance', label: 'To staff: mark attendance', interakt: '', body: 'Hello {{first_name}}, please mark attendance for {{next_event}}: {{link}}' },
  ],
  // Where to find each detail in what NeoDove sends. Several names can be listed; the first one present is used.
  neodove: { name: 'name, lead_name, customer_name, full_name', phone: 'mobile, phone, mobile_number, phone_number, contact_number', email: 'email, email_id', source: 'source, lead_source, campaign_name, campaign', status: 'disposition, dispose, lead_status, status', note: 'remarks, remark, comment, notes' },
}
export type Settings = typeof DEFAULTS
export type Feature = keyof Settings['features']

export async function getSettings(run: Q = q): Promise<Settings> {
  const out: any = structuredClone(DEFAULTS)
  for (const r of await run('select key, value from settings'))
    if (r.key in out) out[r.key] = Array.isArray(out[r.key]) ? r.value : { ...out[r.key], ...r.value }
  return out
}
export async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K], run: Q = q) {
  await run('insert into settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()', [key, JSON.stringify(value)])
}

/** The private keys each connection needs. They live in the hosting settings, never in the database or the code. */
export const KEYS: Record<Exclude<Feature, 'memberships'>, string[]> = {
  razorpay: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'],
  interakt: ['INTERAKT_API_KEY', 'INTERAKT_WEBHOOK_SECRET'],
  neodove: ['NEODOVE_WEBHOOK_KEY'],
  member_app: ['MEMBER_APP_API_KEY'],
  note_ai: ['NOTE_AI_KEY'],
}
export const missingKeys = (f: keyof typeof KEYS) => KEYS[f].filter(k => !process.env[k])
export const isOn = (s: Settings, f: keyof typeof KEYS) => s.features[f] && !missingKeys(f).length
