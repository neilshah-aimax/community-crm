import { randomBytes } from 'node:crypto'
import { q } from './db.ts'

/** A problem the person can fix. Its code is looked up in lib/messages.ts. */
export class UserError extends Error { code: string; constructor(code: string) { super(code); this.code = code } }

const scrub = (s: string) => s.replace(/\+?\d[\d ]{8,14}\d/g, '[number]').replace(/[^\s@"']+@[^\s@"']+/g, '[email]').replace(/(key|token|secret|password)=\S+/gi, '$1=[hidden]')

/** Records an unexpected problem and returns the short reference shown to the person. */
export async function logError(place: string, e: unknown) {
  const ref = randomBytes(3).toString('hex').toUpperCase(), err = e instanceof Error ? e : new Error(String(e))
  console.error(`[${ref}] ${place}`, scrub(err.stack || err.message))
  await q('insert into error_log (ref, place, message, detail) values ($1,$2,$3,$4)', [ref, place, scrub(err.message).slice(0, 500), scrub(err.stack || '').slice(0, 4000)]).catch(() => {})
  return ref
}
