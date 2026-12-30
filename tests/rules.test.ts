import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkPassword, checkTotp, hashPassword, totpAt } from '../lib/crypto.ts'
import { blanks, cleanPhone, dayAndSlot, fill, insight, pickByName, priceFor, readCsv, sameName } from '../lib/rules.ts'

import { cellText, matchColumns, readDate, readMoney, readTime, readYesNo } from '../lib/import.ts'
import { averageRetention, cohorts, ladder, monthly, range, secondVisit } from '../lib/insights.ts'

const R = { retainedAfter: 3, quietDays: 30, riskDays: 60 }, now = new Date('2026-12-24T12:00:00+05:30')
const ago = (...d: number[]) => d.map(n => ({ at: new Date(+now - n * 864e5), type: 'Sports' }))

test('stages follow the number of events', () => {
  assert.equal(insight([], R, false, now).stage, 'New lead')
  assert.equal(insight([], R, true, now).stage, 'New member') // paid for a membership, not been yet
  assert.equal(insight(ago(5, 9), R, false, now).stage, 'New member')
  assert.equal(insight(ago(5, 9, 15), R, false, now).stage, 'Retained member')
})
test('churn risk compares a person with their own habit', () => {
  assert.equal(insight(ago(10, 20, 30), R, false, now).health, 'Active')
  assert.equal(insight(ago(40, 50, 60), R, false, now).health, 'Going quiet')
  assert.equal(insight(ago(70, 80, 90), R, false, now).health, 'At risk')
  assert.equal(insight(ago(70, 110, 150, 190), R, false, now).health, 'Going quiet') // usually every 40 days: 70 is not yet a crisis
})
test('days and times are read in India time', () => {
  assert.deepEqual(dayAndSlot(new Date('2026-12-20T20:00:00Z')), { day: 0, slot: 'Morning' }) // 1.30 am Monday in Mumbai
})
test('member prices', () => {
  assert.deepEqual(priceFor(30000, null), { price: 30000, status: 'unpaid', member: false })
  assert.deepEqual(priceFor(0, null), { price: 0, status: 'free', member: false })
  assert.deepEqual(priceFor(30000, { discount_percent: 100, included_per_month: null, used_this_month: 9 }), { price: 0, status: 'membership', member: true })
  assert.deepEqual(priceFor(30000, { discount_percent: 100, included_per_month: 4, used_this_month: 4 }), { price: 30000, status: 'unpaid', member: false })
  assert.deepEqual(priceFor(30000, { discount_percent: 50, included_per_month: null, used_this_month: 0 }), { price: 15000, status: 'unpaid', member: true })
})
test('phone numbers become one format', () => {
  for (const p of ['9876543210', '09876543210', '+91 98765 43210', '919876543210', '98765-43210']) assert.equal(cleanPhone(p), '+919876543210')
  for (const p of ['', '12345', null, 'abc']) assert.equal(cleanPhone(p), null)
  assert.equal(cleanPhone('+44 7700 900123'), '+447700900123')
})
test('message blanks', () => { assert.deepEqual(blanks('Hi {{a}}, {{b}}'), ['a', 'b']); assert.equal(fill('Hi {{a}}', { a: 'Asha' }), 'Hi Asha') })
test('spreadsheets', () => {
  assert.deepEqual(readCsv('\uFEFFName,Phone\r\n"Rao, Asha",98\r\n"He said ""hi""",1'), [['Name', 'Phone'], ['Rao, Asha', '98'], ['He said "hi"', '1']])
  assert.deepEqual(readCsv('Name;Phone\nAsha;98'), [['Name', 'Phone'], ['Asha', '98']])
})
test('two-step codes match the published standard, and work once', () => {
  const s = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' // RFC 6238 test key
  assert.equal(totpAt(s, 1), '287082'); assert.equal(totpAt(s, 37037036), '081804')
  assert.equal(checkTotp(s, '287082', 0, 59000), 1); assert.equal(checkTotp(s, '287082', 1, 59000), 0)
})
test('passwords', async () => { const h = await hashPassword('correct horse battery'); assert.ok(await checkPassword('correct horse battery', h)); assert.ok(!(await checkPassword('wrong', h))); assert.ok(!(await checkPassword('x', null))) })

test('names on one phone', () => {
  for (const [a, b] of [['Asha Rao', 'asha  rao'], ['Asha', 'Asha Rao'], ['Mrs. Asha Rao', 'Asha Rao'], ['A. Rao', 'Asha Rao'], ['Rao Asha', 'Asha Rao']]) assert.ok(sameName(a, b), a + ' / ' + b)
  for (const [a, b] of [['Asha Rao', 'Anil Rao'], ['Asha Rao', 'Asha Iyer'], ['', 'Asha']]) assert.ok(!sameName(a, b), a + ' / ' + b)
  const two = [{ name: 'Asha Rao' }, { name: 'Anil Rao' }]
  assert.equal(pickByName('Anil', two), two[1]); assert.equal(pickByName('A Rao', two), undefined) // could be either
})
// Asha: Oct, Nov, Dec. Bina: Oct, Dec. Chand: Nov. Dev: Dec.
const V = [['a', '2026-10'], ['a', '2026-10'], ['a', '2026-11'], ['a', '2026-12'], ['b', '2026-10'], ['b', '2026-12'], ['c', '2026-11'], ['d', '2026-12']].map(([p, m]) => ({ p, m }))
test('cohorts', () => {
  assert.deepEqual(cohorts(V, '2026-12', 'month', 3), [{ month: '2026-10', size: 2, came: [2, 1, 2] }, { month: '2026-11', size: 1, came: [1, 0] }, { month: '2026-12', size: 1, came: [1] }])
  assert.deepEqual(cohorts(V, '2026-12', 'still', 3)[0].came, [2, 2, 2])
  assert.deepEqual(averageRetention(cohorts(V, '2026-12', 'month', 3)), [100, 50, null]) // December is not over, so it is left out
  assert.equal(cohorts([{ p: 'x', m: '2025-12' }], '2026-01', 'month', 2)[0].size, 1) // across a new year
})
test('month by month', () => {
  const [, nov, dec] = monthly(V, ['2026-11', '2026-12'], [{ m: '2026-12', amount: 500 }], '2026-12', 3)
  assert.deepEqual(nov, { month: '2026-11', leads: 1, joined: 1, active: 2, stayed: 1, back: 0, missed: 1, kept: 50, paid: 0 })
  assert.deepEqual(dec, { month: '2026-12', leads: 1, joined: 1, active: 3, stayed: 1, back: 1, missed: 1, kept: 50, paid: 500 })
})
test('steps and second visits', () => {
  assert.deepEqual(ladder([1, 1, 3, 12]).map(x => x.people), [4, 2, 2, 1, 1]); const d = (n: number) => new Date(+now - n * 864e5)
  assert.deepEqual(secondVisit([[d(100), d(90)], [d(100)], [d(100), d(5)], [d(10)]], 60, now), { of: 3, share: 33 })
})
test('chosen dates', () => {
  assert.deepEqual(range({ period: 'last-month' }, now), { period: 'last-month', from: '2026-11-01', to: '2026-11-30' })
  assert.deepEqual(range({ from: '2026-12-05', to: '2026-12-01' }, now), { period: 'custom', from: '2026-12-01', to: '2026-12-05' }) // swapped
  assert.equal(range({ from: "1' or 1=1", to: '2026-02-31' }, now).period, '90-days'); assert.equal(range({ period: 'month' }, new Date('2026-12-31T19:00:00Z')).from, '2027-01-01') // already January in Mumbai
})
test('dates the way people write them, day before month', () => {
  for (const d of ['02/10/2026', '2-10-26', '2.10.2026', '2026-10-02', '2026-10-02 18:30', '2 Oct 2026', '2nd October 2026', '02-Oct-26', 'Oct 2, 2026', '46297']) assert.equal(readDate(d), '2026-10-02', d)
  assert.equal(readDate('30/04/62'), '1962-04-30'); for (const d of ['31/02/2026', '10/13/2026', 'soon', '2026', '']) assert.equal(readDate(d), null, d)
})
test('times, money, yes and no', () => {
  assert.deepEqual(['6:30 PM', '6 pm', '18:30', '12:05 am', '6.30pm', '18:30:00'].map(readTime), ['18:30', '18:00', '18:30', '00:05', '18:30', '18:30']); for (const t of ['25:00', '6', 'eve']) assert.equal(readTime(t), null)
  assert.deepEqual(['₹1,200', 'Rs. 300/-', '300.50', '', 'free', 'abc', '-5'].map(readMoney), [120000, 30000, 30050, 0, 0, null, null])
  assert.deepEqual(['Yes', ' came ', 'N', 'no show', '', 'maybe'].map(readYesNo), [true, true, false, false, undefined, null])
  assert.equal(cellText(new Date('1899-12-31T18:29:59.999Z')), '18:30'); assert.equal(cellText(new Date('2026-10-02T00:00:00Z')), '2026-10-02'); assert.equal(cellText(9876543210), '9876543210')
})
test('columns are recognised under other names', () => {
  assert.deepEqual(matchColumns('history', ['Paid on', 'MOBILE NUMBER', 'Attendee_Name', 'Activity', 'Event Date', 'Paid', 'Remarks']), { paid_on: 0, name: 2, phone: 1, event: 3, date: 4, amount: 5 })
})
test('member trends', async () => {
  const { ageBand, inWho, mainArea, matches, split } = await import('../lib/trends.ts')
  assert.deepEqual(['1971-12-25', '1971-12-24', '1951-01-01', null].map(b => ageBand(b, now)), ['Under 55', '55 to 59', '75 and over', null])
  assert.deepEqual(['Bandra West', 'juhu', 'Vashi', null].map(a => mainArea(a, ['Bandra', 'Juhu'])), ['Bandra', 'Juhu', 'Vashi', null])
  const p = (zone: string, type: string | null, interests = '') => ({ zone, interests, tried: type ? [type] : [], info: { type, stage: type ? 'New member' : 'New lead', day: null, slot: null, visits: 1 } }), all = [...Array(8)].map(() => p('Juhu', 'Sports', 'carrom, Yoga')).concat([p('Juhu', 'Food', 'yoga'), p('Juhu', 'Travel'), p('Juhu', null), p('Powai', 'Food'), p('Powai', 'Food')])
  const juhu = all.filter(x => matches(x, { area: 'Juhu' })), r = split(juhu, all, 'enjoys'); assert.equal(r.unknown, 1)
  assert.deepEqual(r.rows, [{ value: 'Sports', n: 8, share: 0.8, all: 8 / 12 }, { value: 'Food', n: 1, share: 0.1, all: 3 / 12 }, { value: 'Travel', n: 1, share: 0.1, all: 1 / 12 }])
  assert.deepEqual(split(juhu, all, 'interests').rows.map(x => [x.value, x.n]), [['Yoga', 9], ['Carrom', 8]]); assert.equal(all.filter(x => inWho(x, 'Members')).length, 12)
})
