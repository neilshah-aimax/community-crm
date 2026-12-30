// What the built-in note reader should and should not pick up. When it gets a real note wrong, add the note here first.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { strip } from '../lib/connectors/note-ai.ts'
import { readNote } from '../lib/note-reader.ts'
import { DEFAULTS } from '../lib/settings.ts'
const read = (n: string) => { const o: Record<string, string> = {}; for (const f of readNote(n, DEFAULTS)) o[f.field] = o[f.field] ? o[f.field] + ' + ' + f.value : f.value; return o }

const CASES: [string, Record<string, string>][] = [
  ['Lives in Juhu, retired. Loves carrom and old songs. Prefers weekday mornings. Daughter is in Pune.', { area: 'Juhu', work_status: 'Retired', interests: 'Carrom + Old songs', availability: 'Weekday mornings', family_note: 'Daughter is in Pune' }],
  ['She moved from Dadar to Bandra West last year', { area: 'Bandra West' }],
  ['Has shifted to Kandivali and speaks Gujarati', { area: 'Kandivali', language: 'Gujarati' }],
  ['She lives with her son in Powai', { area: 'Powai', family_note: 'She lives with her son in Powai' }],
  ['Staying near Vile Parle East station', { area: 'Vile Parle East' }],
  ['Interested in photography, heritage walks and book clubs but not free on Sundays', { interests: 'Photography + Heritage walks + Book clubs', availability: 'Not sundays' }],
  ['Would like to try pickleball. Can only come after 5 pm on weekends', { interests: 'Pickleball', availability: 'After 5 pm on weekends' }],
  ['Still working as a CA, available Mon to Wed evenings', { work_status: 'Working', availability: 'Mon to Wed evenings' }],
  ['Runs her own business. Prefers to speak in Hindi', { work_status: 'Runs a business', language: 'Hindi' }],
  ['Area: Thane\nInterests: yoga, singing\nWork: homemaker\nDOB: 30/04/1962', { area: 'Thane', interests: 'yoga + singing', work_status: 'Homemaker', birth_date: '1962-04-30' }],
  ['Email is asha.rao@example.in, lives in Colaba', { email: 'asha.rao@example.in', area: 'Colaba' }],
  // Not about the member, not true now, or not certain
  ['Her daughter lives in Bandra and loves dancing', { family_note: 'Her daughter lives in Bandra and loves dancing' }],
  ['Husband is retired and likes cricket', { family_note: 'Husband is retired and likes cricket' }],
  ['Lives with husband and loves carrom', { family_note: 'Lives with husband', interests: 'Carrom' }],
  ['Retired, two sons in the US, enjoys cooking and reading', { work_status: 'Retired', family_note: 'Two sons in the US', interests: 'Cooking + Reading' }],
  ['Moved to Bandra, loves chess, prefers weekday mornings', { area: 'Bandra', interests: 'Chess', availability: 'Weekday mornings' }],
  ['Widow, lives alone in Chembur', { area: 'Chembur' }],
  ['Her friend stays in Worli', {}],
  ['Does not like dancing. Not interested in yoga', {}],
  ['Used to live in Dadar. Planning to move to Goa', {}],
  ['Came to the Bandra walk and will come to Juhu next', {}],
  ['Would like a call back on Monday morning', {}],
  ['Asked about the price, wants a refund', {}],
  ['She is recovering from knee surgery, lives with diabetes', {}],
  ['Birthday is 14 March', {}],
  ['', {}],
]
for (const [note, want] of CASES) test('note: ' + (note.slice(0, 60) || '(empty)'), () => assert.deepEqual(read(note), want))
test('names, numbers and emails never leave with a note', () => assert.equal(strip('Asha Rao (98765 43210, asha@x.in) lives in Juhu. Call Asha', 'Asha Rao'), 'the member the member ([number], [email]) lives in Juhu. Call the member'))
