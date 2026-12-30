// Talks to Postgres. With no DATABASE_URL (trying the app on a laptop) it uses a small built-in
// Postgres that saves to the .data folder, so nothing needs installing.
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { DEMO, DEMO_HOURS, seedDemo } from './demo.ts'

export type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>
type Driver = { close?: () => Promise<void>; q: Q; run: (sql: string) => Promise<void>; tx: <T>(fn: (q: Q) => Promise<T>) => Promise<T> }

const g = globalThis as unknown as { __db?: Promise<Driver>; __at?: number }
const filling = new AsyncLocalStorage<Driver>()

async function hosted(url: string): Promise<Driver> {
  const { Pool } = (await import('pg')).default
  const u = new URL(url)
  const local = ['localhost', '127.0.0.1'].includes(u.hostname)
  u.searchParams.delete('sslmode')
  // Always verify the database's identity. Some hosts need their certificate pasted into DATABASE_CA.
  const ca = process.env.DATABASE_CA?.replace(/\\n/g, '\n')
  const pool = new Pool({ connectionString: u.toString(), max: 5, ssl: local ? false : ca ? { ca } : true })
  return {
    q: async (sql, p) => (await pool.query(sql, p as any[])).rows as any,
    run: async sql => { await pool.query(sql) },
    tx: async fn => {
      const c = await pool.connect()
      try {
        await c.query('begin')
        const r = await fn(async (sql, p) => (await c.query(sql, p as any[])).rows as any)
        await c.query('commit')
        return r
      } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
    },
  }
}

async function builtIn(dir?: string): Promise<Driver> {
  const { PGlite } = await import('@electric-sql/pglite')
  if (dir) mkdirSync(dir, { recursive: true })
  const pg = await PGlite.create(dir)
  return {
    close: () => pg.close(),
    q: async (sql, p) => (await pg.query(sql, p as any[])).rows as any,
    run: async sql => { await pg.exec(sql) },
    tx: fn => pg.transaction(t => fn(async (sql, p) => (await t.query(sql, p as any[])).rows as any)) as any,
  }
}

export async function migrate(d: Driver) {
  await d.run('create table if not exists schema_migrations (name text primary key, at timestamptz not null default now()); alter table schema_migrations enable row level security')
  const done = new Set((await d.q('select name from schema_migrations')).map(r => r.name))
  const dir = path.join(process.cwd(), 'db', 'migrations')
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(f)) continue
    const sql = readFileSync(path.join(dir, f), 'utf8')
    await d.run(`begin; ${sql}\n; insert into schema_migrations (name) values ('${f.replace(/'/g, '')}'); commit;`)
      .catch(async e => { await d.run('rollback').catch(() => {}); throw new Error(`Database update ${f} failed: ${e.message}`) })
  }
}

/** The demo lives in memory. Everyone waits until it is filled; after an hour the next visit gets a fresh one. */
async function demo() {
  const d = await builtIn()
  await migrate(d)
  await filling.run(d, seedDemo)
  return d
}
export function resetDemo() {
  if (!DEMO || !g.__db) return
  const old = g.__db; g.__db = undefined
  setTimeout(() => old.then(d => d.close?.()).catch(() => {}), 60_000).unref() // let pages already loading finish
}

export function connect(): Promise<Driver> {
  if (DEMO) {
    const own = filling.getStore()
    if (own) return Promise.resolve(own)
    if (g.__db && Date.now() - g.__at! > DEMO_HOURS * 36e5) resetDemo()
    if (!g.__db) { g.__at = Date.now(); g.__db = demo().catch(e => { g.__db = undefined; throw e }) }
    return g.__db
  }
  return (g.__db ??= (async () => {
    const url = process.env.DATABASE_URL
    if (url) return hosted(url)
    const d = await builtIn(process.env.TEST_DB ? undefined : path.join(process.env.DATA_DIR || path.join(process.cwd(), '.data'), 'db'))
    await migrate(d)
    return d
  })().catch(e => { g.__db = undefined; throw e }))
}

export const q: Q = async (sql, params) => (await connect()).q(sql, params)
export const tx = async <T>(fn: (q: Q) => Promise<T>) => (await connect()).tx(fn)
