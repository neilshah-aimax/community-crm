import { q, type Q } from './db.ts'
/** Writes one line to the permanent activity record. Keep personal details out of `detail`. */
export const audit = (who: { id: string | null; name: string }, action: string, entity?: string, id?: string | null, detail?: object, run: Q = q) =>
  run('insert into audit_log (staff_id, staff_name, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5,$6::jsonb)', [who.id, who.name, action, entity ?? null, id ?? null, detail ? JSON.stringify(detail) : null])
export const SYSTEM = { id: null, name: 'System' }
