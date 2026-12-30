// Saves a note, then uses it to fill in the profile. Blanks and new interests are filled in by themselves.
// Anything that would replace an existing detail waits for a person to say yes. Every change can be undone.
import { q, tx, type Q } from './db.ts'
import { audit } from './audit.ts'
import { UserError } from './errors.ts'
import { ADDS, type Field, type Found, PRIVATE_FIELDS, readNote } from './note-reader.ts'
import { readWithAi } from './connectors/note-ai.ts'
import { hasConsent } from './people.ts'
import { getSettings, isOn } from './settings.ts'

const has = (all: string | null, item: string) => (all ?? '').toLowerCase().split(/[,;]\s*/).some(x => x.trim() === item.toLowerCase())
const join = (f: Field, all: string | null, item: string) => (all ? all + (f === 'interests' ? ', ' : '; ') + item : item)
/** The column name is safe to place in SQL because it can only be one of the names listed in note_changes. */
const COLUMNS: Record<Field, string> = { area: 'area', language: 'language', email: 'email', work_status: 'work_status', interests: 'interests', family_note: 'family_note', availability: 'availability', birth_date: 'birth_date' }
const put = (run: Q, person: string, f: Field, v: string | null) => run(`update people set ${COLUMNS[f]} = $2${f === 'birth_date' ? '::date' : ''}, updated_at = now() where id = $1 and erased_at is null`, [person, v])
const CURRENT = 'area, language, email, work_status, interests, family_note, availability, birth_date::text birth_date'

export async function saveNote(person: string, kind: string, body: string, staffId: string | null) {
  body = body.trim().slice(0, 4000); if (!body) throw new UserError('empty')
  const [n] = await q('insert into notes (person_id, kind, body, staff_id) select id, $2, $3, $4 from people where id = $1 and erased_at is null returning id', [person, kind.slice(0, 40), body, staffId])
  if (!n) throw new UserError('not_found')
  return { id: n.id as string, ...(await fillFrom(n.id, person, body, staffId)) }
}
async function find(person: string, body: string): Promise<{ found: Found[]; aiDown: boolean }> {
  const s = await getSettings(), plain = readNote(body, s)
  if (!isOn(s, 'note_ai')) return { found: plain, aiDown: false }
  const [p] = await q('select name, is_sample from people where id = $1', [person]); if (!p || p.is_sample) return { found: plain, aiDown: false }
  try { return { found: [...plain.filter(f => f.field === 'email'), ...(await readWithAi(body, p.name, s))], aiDown: false } }
  catch { return { found: plain, aiDown: true } } // the note is already safe, and the plain rules still work
}
export async function fillFrom(noteId: string, person: string, body: string, staffId: string | null) {
  const { found, aiDown } = await find(person, body)
  return tx(async run => {
    const [p] = await run(`select ${CURRENT} from people where id = $1 and erased_at is null for update`, [person]); if (!p) return { filled: 0, waiting: 0, aiDown }
    const allowed = await hasConsent(person, 'profile', run); let filled = 0, waiting = 0
    for (const { field: f, value: v } of found) {
      const now: string | null = p[f]
      if (ADDS.includes(f) ? has(now, v) : now?.toLowerCase() === v.toLowerCase()) continue
      const next = ADDS.includes(f) ? join(f, now, v) : v, auto = (ADDS.includes(f) || !now) && (allowed || !PRIVATE_FIELDS.includes(f)) && next.length <= 1000
      if (auto) { await put(run, person, f, next); p[f] = next; filled++ } else waiting++
      await run('insert into note_changes (note_id, field, old_value, new_value, status, staff_id) values ($1,$2,$3,$4,$5,$6)', [noteId, f, now, v, auto ? 'filled' : 'suggested', staffId])
    }
    return { filled, waiting, aiDown }
  })
}
/** 'yes' accepts a suggestion, 'no' sets it aside, 'undo' reverses something that was filled in. */
export function decide(changeId: string, answer: 'yes' | 'no' | 'undo', who: { id: string; name: string }) {
  return tx(async run => {
    const [c] = await run('select c.*, n.person_id from note_changes c join notes n on n.id = c.note_id where c.id = $1 for update of c', [changeId]); if (!c) throw new UserError('not_found')
    const f = c.field as Field, [p] = await run(`select ${CURRENT} from people where id = $1 and erased_at is null for update`, [c.person_id]); if (!p) throw new UserError('not_found')
    const now: string | null = p[f], set = (status: string, old = c.old_value) => run('update note_changes set status = $2, old_value = $3, staff_id = $4, at = now() where id = $1', [c.id, status, old, who.id])
    if (answer === 'no' && c.status === 'suggested') await set('dismissed')
    else if (answer === 'yes' && c.status === 'suggested') {
      if (PRIVATE_FIELDS.includes(f) && !(await hasConsent(c.person_id, 'profile', run))) throw new UserError('profile_consent')
      await put(run, c.person_id, f, ADDS.includes(f) ? (has(now, c.new_value) ? now : join(f, now, c.new_value)) : c.new_value); await set('filled', now)
    } else if (answer === 'undo' && c.status === 'filled') {
      // Adding "Carrom" is undone by taking out "Carrom", so later additions stay.
      const back = ADDS.includes(f) ? (now ?? '').split(f === 'interests' ? /,\s*/ : /;\s*/).filter(x => x.trim() && x.trim().toLowerCase() !== c.new_value.toLowerCase()).join(f === 'interests' ? ', ' : '; ') || null : c.old_value
      if (!ADDS.includes(f) && now?.toLowerCase() !== c.new_value.toLowerCase()) throw new UserError('changed_since')
      await put(run, c.person_id, f, back); await set('undone')
    }
    await audit(who, { yes: 'Accepted a detail from a note', no: 'Set aside a detail from a note', undo: 'Undid a detail from a note' }[answer], 'person', c.person_id, { field: f }, run)
    return c.person_id as string
  })
}
