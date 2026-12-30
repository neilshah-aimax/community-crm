// Excel downloads. The People and Bookings sheets use the same column names as uploads, so they can be edited and uploaded again.
import { q } from './db.ts'
import { cohorts, monthly, range } from './insights.ts'
import { monthLeads, monthPaid, monthVisits, ranking, SORTS } from './insights-data.ts'
import { loadPeople } from './people.ts'
import { memberNo } from './rules.ts'
import { getSettings } from './settings.ts'
import { FORMAT, TIPS, type Kind } from './sheet-format.ts'

type Col = [name: string, width: number, get: (r: any, i: number) => unknown, format?: 'date' | 'time' | 'money' | 'pct']
const ist = (d: any) => (d ? new Date(+new Date(d) + 5.5 * 36e5) : null), day = (d: any) => { const x = ist(d); return x && new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate())) }
const plainDay = (d: string | null) => (d ? new Date(d + 'T00:00:00Z') : null), clock = (d: any) => { const x = ist(d)!; return `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')}` }, yes = (b: boolean | null) => (b === null ? '' : b ? 'yes' : 'no'), rupees = (n: number | null) => (n === null ? null : n / 100)
const FMT = { date: 'dd/mm/yyyy', money: '#,##0.00', pct: '0%', time: 'hh:mm' }
const head = (t: string) => ({ value: t, fontWeight: 'bold' as const, backgroundColor: '#FF855A' as const })
function sheet(name: string, rows: any[], cols: Col[]) {
  return { sheet: name, stickyRowsCount: 1, columns: cols.map(c => ({ width: c[1] })), data: [cols.map(c => head(c[0])), ...rows.map((r, i) => cols.map(([, , get, f]) => {
    const v = get(r, i); if (v === null || v === undefined || v === '') return null
    return v instanceof Date ? { value: v, type: Date, format: FMT.date } : typeof v === 'number' ? { value: v, type: Number, ...(f && { format: FMT[f] }) } : { value: String(v).slice(0, 30000), type: String } // text is always text, never a formula
  }))] }
}
const BUILD: Record<string, (p: Record<string, string>) => Promise<any[]>> = {
  async people() {
    const l = await loadPeople((await getSettings()).rules), pr = new Map((await q("select distinct on (person_id, purpose) person_id || purpose k, granted from consents order by person_id, purpose, id desc")).map(r => [r.k, r.granted as boolean])), paid = new Map((await q("select person_id, sum(amount - refunded)::int n from payments where match = 'matched' group by 1")).map(r => [r.person_id, r.n]))
    return [sheet('People', l, [['Name', 24, p => p.name], ['Phone', 17, p => p.phone], ['Email', 26, p => p.email], ['Area', 14, p => p.area], ['Language', 12, p => p.language], ['Source', 18, p => p.source], ['Added on', 12, p => day(p.created_at)], ['WhatsApp OK', 13, p => yes(pr.get(p.id + 'whatsapp') ?? null)], ['Profile OK', 11, p => yes(pr.get(p.id + 'profile') ?? null)], ['Birthday', 12, p => plainDay(p.birth_date)], ['Work', 18, p => p.work_status], ['Family', 30, p => p.family_note], ['Interests', 26, p => p.interests], ['Suits them', 22, p => p.availability],
      ['Member number', 15, p => memberNo(p.member_no)], ['Stage', 17, p => p.info.stage], ['Health', 13, p => p.info.health], ['Events attended', 15, p => p.info.visits], ['Last seen', 12, p => day(p.info.last)], ['Enjoys most', 18, p => p.info.type], ['Total paid (Rs)', 15, p => rupees(paid.get(p.id) ?? 0), 'money'], ['Active membership', 18, p => yes(p.member)], ['Referred by', 20, p => p.referrer]])]
  },
  async events() {
    const l = await q(`select e.*, (select count(*)::int from bookings b where b.event_id = e.id and b.status = 'booked') n, (select count(*)::int from bookings b where b.event_id = e.id and b.attended) came, (select count(*)::int from bookings b where b.event_id = e.id and b.attended = false) absent, (select coalesce(sum(y.amount - y.refunded), 0)::int from payments y where y.event_id = e.id and y.match = 'matched') money from events e order by starts_at desc`)
    return [sheet('Events', l, [['Event', 28, e => e.title], ['Date', 12, e => day(e.starts_at)], ['Time', 8, e => clock(e.starts_at)], ['Type', 18, e => e.type], ['Area', 14, e => e.area], ['Venue', 24, e => e.venue], ['Status', 11, e => ({ published: 'Open', draft: 'Draft', cancelled: 'Cancelled' })[e.status as string]], ['Places', 8, e => e.capacity], ['Price (Rs)', 11, e => rupees(e.price), 'money'], ['Booked', 9, e => e.n], ['Came', 8, e => e.came], ['Did not come', 13, e => e.absent], ['Attendance finished', 19, e => yes(!!e.attendance_closed_at)], ['Received (Rs)', 14, e => rupees(e.money), 'money'], ['Event code', 16, e => e.code]])]
  },
  async bookings() {
    const l = await q(`select b.*, p.name, p.phone, p.member_no, e.title, e.type, e.area, e.starts_at, y.provider_id, y.paid_at from bookings b join people p on p.id = b.person_id join events e on e.id = b.event_id left join lateral (select provider_id, paid_at from payments where booking_id = b.id and match = 'matched' order by paid_at limit 1) y on true order by e.starts_at desc, p.name`)
    return [sheet('Bookings', l, [['Name', 24, b => b.name], ['Phone', 17, b => b.phone], ['Event', 28, b => b.title], ['Date', 12, b => day(b.starts_at)], ['Time', 8, b => clock(b.starts_at)], ['Type', 18, b => b.type], ['Area', 14, b => b.area], ['Amount', 10, b => (b.payment_status === 'paid' ? rupees(b.price) : 0), 'money'], ['Attended', 10, b => yes(b.attended)], ['Paid on', 12, b => day(b.paid_at)], ['Payment ID', 24, b => b.provider_id], ['Booking', 12, b => ({ booked: 'Booked', waitlist: 'Waiting list', cancelled: 'Cancelled' })[b.status as string]], ['Payment', 14, b => b.payment_status], ['Price (Rs)', 11, b => rupees(b.price), 'money'], ['Member price', 13, b => yes(b.member_price)], ['Booked through', 15, b => b.source], ['Member number', 15, b => memberNo(b.member_no)]])]
  },
  async payments() {
    const l = await q(`select y.*, p.name, p.phone, p.member_no, e.title, pl.name plan from payments y left join people p on p.id = y.person_id left join events e on e.id = y.event_id left join memberships m on m.id = y.membership_id left join plans pl on pl.id = m.plan_id order by y.paid_at desc`)
    return [sheet('Payments', l, [['Paid on', 12, y => day(y.paid_at)], ['Name', 24, y => y.name], ['Phone', 17, y => y.phone], ['Member number', 15, y => y.member_no && memberNo(y.member_no)], ['For', 28, y => y.title ?? y.plan], ['Kind', 13, y => (y.plan ? 'Membership' : 'Event')], ['Amount (Rs)', 12, y => rupees(y.amount), 'money'], ['Refunded (Rs)', 13, y => rupees(y.refunded), 'money'], ['Kept (Rs)', 12, y => rupees(y.amount - y.refunded), 'money'], ['Method', 14, y => y.method], ['Status', 14, y => ({ matched: 'Matched', review: 'To check', ignored: 'Set aside' })[y.match as string]], ['Paid by', 22, y => y.payer_name], ['Payment ID', 28, y => y.provider_id]])]
  },
  async interactions() {
    const l = await q(`select * from (select n.at, n.person_id, n.kind, 'Note' via, n.body, t.name staff, null status from notes n left join staff t on t.id = n.staff_id union all
      select m.created_at, m.person_id, case when m.direction = 'in' then 'WhatsApp from member' else 'WhatsApp to member' end, 'WhatsApp', m.body, t.name, m.status from messages m left join staff t on t.id = m.sent_by where m.person_id is not null) x join people p on p.id = x.person_id where p.erased_at is null order by x.at desc`)
    return [sheet('Interactions', l, [['Date', 12, x => day(x.at)], ['Time', 8, x => clock(x.at)], ['Name', 24, x => x.name], ['Phone', 17, x => x.phone], ['Member number', 15, x => memberNo(x.member_no)], ['What', 22, x => x.kind], ['What was said', 80, x => x.body], ['By', 18, x => x.staff], ['Message status', 14, x => x.status]])]
  },
  async retention() {
    const now = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 7), v = await monthVisits(), m = monthly(v, await monthLeads(), await monthPaid(), now, 24), first = (x: any) => plainDay(x.month + '-01')
    const grid = (name: string, mode: 'month' | 'still') => sheet(name, cohorts(v, now, mode, 24).filter(c => c.size), [['First event in', 14, first], ['Members', 10, c => c.size], ...Array.from({ length: 24 }, (_, k): Col => [k ? 'Month ' + k : 'Start', 9, c => (k < c.came.length ? c.came[k] / c.size : null), 'pct'])])
    return [sheet('Month by month', m, [['Month', 12, first], ['New leads', 10, x => x.leads], ['New members', 13, x => x.joined], ['Came', 8, x => x.active], ['Stayed', 8, x => x.stayed], ['Returned', 9, x => x.back], ['Missed', 8, (x, i) => (i === 23 ? null : x.missed)], ['Retention', 10, (x, i) => (i === 23 || x.kept === null ? null : x.kept / 100), 'pct'], ['Received (Rs)', 14, x => rupees(x.paid), 'money']]), grid('Came that month', 'month'), grid('Still with us', 'still')]
  },
  async 'top-members'(sp) {
    const r = range(sp.period || sp.from || sp.to ? sp : { period: 'all' }), l = await ranking(r.from, r.to, sp.sort in SORTS ? (sp.sort as keyof typeof SORTS) : 'paid', sp.type || null)
    return [sheet('Top members', l, [['Rank', 7, (_, i) => i + 1], ['Member number', 15, p => memberNo(p.member_no)], ['Name', 24, p => p.name], ['Phone', 17, p => p.phone], ['Area', 14, p => p.area], ['Paid (Rs)', 13, p => rupees(p.paid), 'money'], ['Of which membership (Rs)', 24, p => rupees(p.on_membership), 'money'], ['Events', 8, p => p.events], ['Per event (Rs)', 14, p => rupees(p.average), 'money'], ['Last seen', 12, p => day(p.last)], ['Last gift', 30, p => p.gift && p.gift.slice(0, p.gift.lastIndexOf('|'))]])]
  },
}
export const DOWNLOADS: [key: string, name: string, about: string][] = [['people', 'People', 'Every lead and member with their details, stage and total paid'], ['events', 'Events', 'Every event with bookings, turnout and money received'], ['bookings', 'Attendance and bookings', 'Who booked, who came and what they paid, one row each'], ['payments', 'Payments', 'Every payment and refund, and what it was for'], ['interactions', 'Calls, notes and messages', 'Every interaction with date, time, words and who it was'], ['retention', 'Monthly retention', 'New members, retention and cohorts for 24 months'], ['top-members', 'Top members', 'Everyone ranked by rupees paid. For chosen dates, download from Insights']]

const toFile = async (sheets: any[]): Promise<Buffer> => (await import('write-excel-file/node')).default(sheets).toBuffer()
export async function exportFile(what: string, sp: Record<string, string>) {
  if (what !== 'everything' && !Object.hasOwn(BUILD, what)) return null
  return toFile(what === 'everything' ? (await Promise.all(Object.keys(BUILD).map(k => BUILD[k]({})))).flat() : await BUILD[what](sp))
}
/** The blank workbook people fill in. Examples sit on their own sheet, so they are never uploaded by mistake. */
export function template() {
  const kinds: Kind[] = ['people', 'history'], w = [22, 14, 62, 24].map(width => ({ width })), t = (value: string, o = {}) => ({ value, type: String, wrap: true, alignVertical: 'top' as const, ...o })
  const guide = [[t('How to fill this workbook', { fontWeight: 'bold', fontSize: 16, wrap: false })], [t('Fill the People sheet, the Past events sheet, or both. Then upload this file on the Excel screen of the CRM.', { wrap: false })], [], ...TIPS.map(x => [t(x, { wrap: false })]), [],
    ...kinds.flatMap(k => [[t(FORMAT[k].sheet + ' sheet. ' + FORMAT[k].about, { fontWeight: 'bold', fontSize: 13, wrap: false })], ['Column', 'Needed?', 'What to write', 'Example'].map(head), ...FORMAT[k].columns.map(c => [t(c.name, { fontWeight: 'bold' }), t(c.must ? 'Yes' : 'If you have it'), t(c.what), t(c.example)]), []])]
  return toFile([{ sheet: 'How to fill', data: guide, columns: w }, ...kinds.map(k => ({ sheet: FORMAT[k].sheet, stickyRowsCount: 1, columns: FORMAT[k].columns.map(c => ({ width: Math.max(14, c.example.length + 4) })), data: [FORMAT[k].columns.map(c => head(c.name + (c.must ? ' *' : '')))] }))])
}
