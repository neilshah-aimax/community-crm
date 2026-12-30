// The clock. Runs every 15 minutes: reminds the team about attendance, sends waiting work and tidies old records.
import { q } from './db.ts'
import { notify } from './bookings.ts'
import { queueStaffReminder } from './messages-out.ts'
import { runOutbox } from './outbox.ts'
import { getSettings, isOn } from './settings.ts'

export async function tick() {
  const s = await getSettings()
  const due = await q(`select id, title, owner_id, extract(epoch from now() - ends_at)::int / 3600 hours from events e
    where status = 'published' and attendance_closed_at is null and ends_at < now() and ends_at > now() - interval '14 days'
      and exists (select 1 from bookings b where b.event_id = e.id and b.status = 'booked')`)
  for (const e of due) {
    const href = `/events/${e.id}/attendance`
    // First when the event ends, again the next day, then to every admin after two days.
    const level = e.hours >= 48 ? 3 : e.hours >= 18 ? 2 : 1
    const told = await notify(level === 3 ? null : e.owner_id, level === 1 ? `Please mark who came to ${e.title}.` : `Attendance for ${e.title} is still open.`, href, `attendance:${e.id}:${level}`, q, level === 3)
    if (isOn(s, 'interakt')) for (const t of told) await queueStaffReminder(t.staff_id, e.title, href, s)
  }
  const sent = await runOutbox()
  await q("delete from sessions where expires_at < now()")
  await q("delete from rate_hits where at < now() - interval '1 day'")
  await q("delete from inbound where at < now() - interval '90 days'")
  await q("delete from outbox where status in ('done','failed') and created_at < now() - interval '90 days'")
  await q("delete from error_log where at < now() - interval '180 days'")
  await q("delete from uploads where at < now() - interval '1 day'")
  await q("delete from notifications where created_at < now() - interval '90 days'")
  await q("insert into settings (key, value) values ('last_tick', to_jsonb(now())) on conflict (key) do update set value = excluded.value")
  return { reminders: due.length, sent }
}
/** Runs the clock if it has not run for a while, so the app still works before the timer is set up. */
export async function tickIfLate() {
  const [r] = await q("insert into settings (key, value) values ('tick_claim', to_jsonb(now())) on conflict (key) do update set value = excluded.value, updated_at = now() where settings.updated_at < now() - interval '10 minutes' returning key")
  if (r) await tick()
}
