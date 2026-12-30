// Fetches what the Insights screens need. Payments are net of refunds. A visit follows the same rule as everywhere else.
import { q } from './db.ts'
import { VISIT } from './people.ts'

const IST = (c: string) => `(${c} at time zone 'Asia/Kolkata')`
export const IN = (c: string) => `${IST(c)}::date between $1::date and $2::date`

export const monthVisits = () => q<{ p: string; m: string; at: Date }>(`select b.person_id p, to_char(${IST('e.starts_at')}, 'YYYY-MM') m, e.starts_at at from bookings b join events e on e.id = b.event_id where ${VISIT} and e.status <> 'cancelled'`)
export const monthLeads = async () => (await q(`select to_char(${IST('created_at')}, 'YYYY-MM') m from people`)).map(r => r.m as string)
export const monthPaid = () => q<{ m: string; amount: number }>(`select to_char(${IST('paid_at')}, 'YYYY-MM') m, sum(amount - refunded)::int amount from payments where match = 'matched' group by 1`)

export const SORTS = { paid: 'paid', events: 'events', average: 'average', last: 'last' } as const
/** Every member with a payment or a visit in the period, best first. */
export function ranking(from: string, to: string, sort: keyof typeof SORTS, type: string | null) {
  // Membership fees belong to no event type, so they drop out when one type is chosen.
  return q(`with pay as (select y.person_id, sum(y.amount - y.refunded)::int paid, coalesce(sum(y.amount - y.refunded) filter (where y.membership_id is null), 0)::int on_events, coalesce(sum(y.amount - y.refunded) filter (where y.membership_id is not null), 0)::int on_membership
      from payments y left join events e on e.id = y.event_id where y.match = 'matched' and y.person_id is not null and ${IN('y.paid_at')} and ($3::text is null or e.type = $3) group by 1),
    seen as (select b.person_id, count(*)::int events from bookings b join events e on e.id = b.event_id where ${VISIT} and e.status <> 'cancelled' and ${IN('e.starts_at')} and ($3::text is null or e.type = $3) group by 1),
    ever as (select b.person_id, max(e.starts_at) last from bookings b join events e on e.id = b.event_id where ${VISIT} and e.status <> 'cancelled' group by 1)
    select p.id, p.name, p.phone, p.member_no, p.area, coalesce(pay.paid, 0) paid, coalesce(pay.on_events, 0) on_events, coalesce(pay.on_membership, 0) on_membership, coalesce(seen.events, 0) events,
      case when seen.events > 0 then (coalesce(pay.on_events, 0) / seen.events)::int end average, ever.last,
      exists (select 1 from memberships m where m.person_id = p.id and m.status = 'active' and current_date between m.starts_on and m.ends_on) member,
      (select n.body || '|' || to_char(${IST('n.at')}, 'YYYY-MM-DD') from notes n where n.person_id = p.id and n.kind = 'Gift or reward' order by n.at desc limit 1) gift
    from people p left join pay on pay.person_id = p.id left join seen on seen.person_id = p.id left join ever on ever.person_id = p.id
    where p.erased_at is null and (pay.paid > 0 or seen.events > 0)
    order by ${SORTS[sort]} desc nulls last, ${sort === 'events' ? 'paid' : 'events'} desc, p.name`, [from, to, type])
}

const GROUPS = { type: 'e.type', area: "coalesce(e.area, 'Not given')", day: `trim(to_char(${IST('e.starts_at')}, 'Day'))`, time: `case when extract(hour from ${IST('e.starts_at')}) < 12 then 'Morning' when extract(hour from ${IST('e.starts_at')}) < 17 then 'Afternoon' else 'Evening' end` } as const
export type Group = keyof typeof GROUPS
export const isGroup = (g?: string): g is Group => !!g && g in GROUPS
/** How past events did, grouped by type, area, day or time of day. */
export const eventResults = (from: string, to: string, by: Group) => q(`with ev as (select e.id, ${GROUPS[by]} g, e.capacity,
      (select count(*) from bookings b where b.event_id = e.id and ${VISIT}) came,
      (select count(*) from bookings b where b.event_id = e.id and b.status = 'booked') booked,
      (select count(*) from bookings b where b.event_id = e.id and b.attended is not null) marked,
      (select count(*) from bookings b where b.event_id = e.id and b.attended = false) absent,
      (select count(*) from bookings b where b.event_id = e.id and ${VISIT} and not exists (select 1 from bookings b2 join events e2 on e2.id = b2.event_id where b2.person_id = b.person_id and e2.starts_at < e.starts_at and e2.status <> 'cancelled' and ${VISIT.replace(/\bb\./g, 'b2.').replace(/\be\./g, 'e2.')})) fresh,
      (select coalesce(sum(y.amount - y.refunded), 0) from payments y where y.event_id = e.id and y.match = 'matched') paid
    from events e where e.status = 'published' and e.ends_at < now() and ${IN('e.starts_at')})
  select g, count(*)::int events, sum(came)::int came, round(avg(came), 1)::float average, sum(absent)::int absent, sum(marked)::int marked, sum(fresh)::int fresh, sum(paid)::int paid,
    sum(booked) filter (where capacity is not null)::int filled, sum(capacity)::int places from ev group by g order by average desc, g`, [from, to])

export const referrers = () => q(`select r.id, r.name, count(*)::int brought, count(*) filter (where exists (select 1 from bookings b join events e on e.id = b.event_id where b.person_id = p.id and ${VISIT} and e.status <> 'cancelled'))::int joined,
    coalesce(sum((select sum(y.amount - y.refunded) from payments y where y.person_id = p.id and y.match = 'matched')), 0)::int paid
  from people p join people r on r.id = p.referrer_id where p.erased_at is null and r.erased_at is null group by r.id order by joined desc, brought desc, r.name limit 10`)
export const sources = () => q(`select p.source, count(*)::int leads, count(*) filter (where v.n > 0)::int joined, count(*) filter (where v.n > 1)::int again, coalesce(sum(m.paid), 0)::int paid
  from people p left join lateral (select count(*) n from bookings b join events e on e.id = b.event_id where b.person_id = p.id and ${VISIT} and e.status <> 'cancelled') v on true
    left join lateral (select sum(y.amount - y.refunded) paid from payments y where y.person_id = p.id and y.match = 'matched') m on true
  where p.erased_at is null group by p.source order by leads desc`)
