// The public demo. It runs only where no database is attached, so it can never open up real records.
// Everyone who visits is signed in as the same pretend admin, over invented people, and it all resets every hour.
import type { Staff } from './auth.ts'
export const DEMO = !process.env.DATABASE_URL && (process.env.DEMO_MODE === '1' || !!process.env.VERCEL)
export const DEMO_HOURS = 1
export const VISITOR: Staff = { id: '00000000-0000-4000-8000-000000000001', name: 'Demo visitor', email: 'demo@example.com', phone: null, role: 'admin', totp_on: true }
// Buttons that would take in real data, change who can sign in, or send visitors to another site.
const OFF = new Set(['Sign in', 'Sign-in code', 'Two-step setup', 'First admin', 'Invitation', 'Invite staff', 'Reset a staff member', 'Change a staff member', 'Read an Excel file', 'Bring in an Excel file', 'Save the Interakt link', 'Remove sample data'])
export const switchedOff = (button: string) => DEMO && OFF.has(button)

/** Fills the empty demo database. Ids are the same every time, so links keep working after a reset. */
export async function seedDemo() {
  const { q } = await import('./db.ts'), { addSample } = await import('./sample.ts'), { DEFAULTS, saveSetting } = await import('./settings.ts')
  await q('insert into staff (id, name, email, role, totp_on) values ($1,$2,$3,$4,true)', [VISITOR.id, VISITOR.name, VISITOR.email, VISITOR.role])
  await saveSetting('features', { ...DEFAULTS.features, memberships: true })
  await addSample(DEFAULTS)
  // A few memberships at different points, one of them about to end.
  await q(`insert into memberships (person_id, plan_id, starts_on, ends_on, status, price)
    select p.id, l.id, current_date - p.ago, (current_date - p.ago + make_interval(months => l.months) - interval '1 day')::date, 'active', l.price
    from (select id, (array[352, 200, 90, 30, 12, 340])[row_number() over (order by name)] ago from people where is_sample and exists (select 1 from bookings b where b.person_id = people.id and b.attended) order by name limit 6) p, plans l where l.name = 'Annual membership'`)
}
