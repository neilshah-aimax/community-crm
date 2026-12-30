// Emergency use, when every admin is locked out:  npm run reset-access -- someone@company.in
// Prints a one-time link that lets that person set a new password and two-step code.
import { q } from '../lib/db.ts'
import { sha, token } from '../lib/crypto.ts'
import { audit, SYSTEM } from '../lib/audit.ts'
const email = process.argv[2]?.toLowerCase(), t = token()
if (!email) { console.log('Add the email address: npm run reset-access -- someone@company.in'); process.exit(1) }
const [s] = await q("update staff set invite_hash = $2, invite_expires = now() + interval '1 hour', totp_on = false, totp_secret = null, active = true where email = $1 returning id", [email, sha(t)])
if (s) { await q('delete from sessions where staff_id = $1', [s.id]); await audit(SYSTEM, 'Reset access from the command line', 'staff', s.id) }
console.log(s ? `Open within one hour: ${process.env.APP_URL || 'http://localhost:3000'}/invite/${t}` : 'No staff member has that email.')
process.exit(0)
