// Opens every screen of the built app as an admin and checks that each one loads.  Run: npm run test:screens
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
const PORT = '3977', TOKEN = 'screen-test-session'
if (process.argv[2] === 'prepare') {
  const { q } = await import('../lib/db.ts'), { sha } = await import('../lib/crypto.ts'), { addSample } = await import('../lib/sample.ts'), { DEFAULTS, saveSetting } = await import('../lib/settings.ts')
  await saveSetting('features', { ...DEFAULTS.features, memberships: true }); await addSample(DEFAULTS)
  const [s] = await q("insert into staff (name, email, role, password_hash, totp_on) values ('Test','t@x.in','admin','x',true) returning id")
  await q("insert into sessions (id, staff_id, expires_at) values ($1,$2, now() + interval '1 hour')", [sha(TOKEN), s.id])
  const ids = [(await q("select person_id id from bookings where attended limit 1"))[0].id, (await q("select id from people p where not exists (select 1 from bookings b where b.person_id = p.id) limit 1"))[0].id, (await q('select id from events where attendance_closed_at is null and ends_at < now() limit 1'))[0].id, (await q('select id from events where starts_at > now() limit 1'))[0].id]
  process.stdout.write('IDS ' + ids.join(' ') + '\n'); setTimeout(() => process.exit(0), 300)
} else {
  const env = { ...process.env, DATA_DIR: mkdtempSync(path.join(tmpdir(), 'crm-')), DATABASE_URL: '', APP_SECRET: 'x'.repeat(40) } as NodeJS.ProcessEnv
  const prep = spawnSync(process.execPath, [import.meta.filename, 'prepare'], { env, encoding: 'utf8' }), ids = prep.stdout.match(/IDS (.*)/)?.[1].split(' ')
  if (!ids) { console.error(prep.stderr); process.exit(1) }
  const [member, lead, past, next] = ids, srv = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', PORT], { env, stdio: 'inherit' })
  let bad = 0
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${PORT}/api/healthz`)).ok) break } catch {} await new Promise(r => setTimeout(r, 500)) }
    for (const p of ['/', '/?all=lead', '/people', '/people?q=asha&stage=Retained+member&page=2', '/people/new', '/data', '/data/download/template', ...['people', 'events', 'bookings', 'payments', 'interactions', 'retention', 'everything'].map(x => '/data/download/' + x), `/people/${member}`, `/people/${member}?full=1&write=thanks`, `/people/${lead}`, `/people/${member}/edit`, `/people/${member}/export`, '/journey', '/journey?days=90', '/events', '/events?show=past', '/events/new', '/events/plan', '/events/plan?type=Wellness&day=2&slot=Evening', `/events/${past}`, `/events/${past}/attendance?find=a`, `/events/${next}?find=a`, `/events/${next}/edit`, '/payments', '/memberships', '/people/duplicates', '/people?joined=2026-10', '/insights', '/insights?count=still', '/insights/members', '/insights/members?from=2026-01-01&to=2026-06-30&sort=events&type=Sports&all=1', '/data/download/top-members?period=all&sort=average', '/insights/events', '/insights/groups', '/insights/groups?by=interests&area=Juhu', '/insights/groups?by=spend&age=65+to+69&pick=Nothing+yet', '/insights/groups?by=constructor&who=x&area=Nowhere', '/insights/events?period=all&by=day', '/setup', '/setup/lists', '/setup/messages', '/setup/team', '/health']) {
      const r = await fetch(`http://localhost:${PORT}${p}`, { headers: { cookie: 'wa_session=' + TOKEN }, redirect: 'manual' }), t = await r.text(), ok = r.status === 200 && !t.includes('This page did not load')
      if (!ok) bad++
      console.log(ok ? 'ok    ' : 'BROKEN', p, r.status)
    }
  } finally { srv.kill() }
  console.log(bad ? `${bad} screens are broken.` : 'Every screen loads.'); process.exit(bad ? 1 : 0)
}
