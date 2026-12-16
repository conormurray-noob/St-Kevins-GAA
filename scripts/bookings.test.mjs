// Tests for the booking system, run against the real API code: npm test
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { addDays, irishNow, matchesFromFixtures, tidy } from '../netlify/lib/bookings-core.ts'
import { startBookings } from './dev-bookings.mjs'

const PASS = 'local-test-only'
const ASTRO = 'AstroTurf Pitch'
const day = (n) => addDays(irishNow().date, n)
const person = { name: 'Test Person', phone: '087 000 0000', email: 'test@example.com' }

let dev
let ipCount = 0
before(async () => {
  dev = await startBookings({ port: 0, log: () => {} })
})
after(() => dev.stop())

async function call(body, { ip = `10.0.0.${++ipCount}`, origin } = {}) {
  const r = await dev.handler(
    new Request('http://localhost:5173/api/bookings', {
      method: 'POST',
      headers: origin ? { origin } : {},
      body: JSON.stringify(body),
    }),
    { ip, deploy: { context: 'dev' } },
  )
  return { code: r.status, ...(await r.json()) }
}
async function slots(from, to = from) {
  const url = `http://localhost:5173/api/bookings?from=${from}&to=${to}`
  const r = await dev.handler(new Request(url), { deploy: { context: 'dev' } })
  assert.equal(r.status, 200)
  return (await r.json()).slots
}
const admin = (action, rest = {}) => call({ action, passcode: PASS, ...rest })
const member = (rest) =>
  call({ action: 'member', facility: ASTRO, start: '19:00', end: '20:00', group: 'U14 Boys', isMember: true, code: 'stk ', ...person, ...rest })
const hire = (rest) => call({ action: 'hire', facility: ASTRO, start: '19:00', end: '20:00', ...person, ...rest })

test('member request is free, waits for approval, then shows as booked', async () => {
  const r = await member({ date: day(3) })
  assert.equal(r.status, 'pending')
  let [s] = await slots(day(3))
  assert.deepEqual([s.type, s.label], ['pending', 'Requested'])
  const b = (await admin('admin-list')).bookings.find((x) => x.date === day(3))
  assert.equal(b.contact.phone, person.phone)
  assert.equal((await admin('admin-approve', { id: b.id })).count, 1)
  ;[s] = await slots(day(3))
  assert.deepEqual([s.type, s.label], ['booked', 'U14 Boys'])
})

test('overlaps are refused, back-to-back and other pitches are fine', async () => {
  assert.equal((await member({ date: day(4) })).code, 200)
  assert.equal((await member({ date: day(4), start: '19:30', end: '20:30' })).code, 409)
  assert.equal((await member({ date: day(4), start: '20:00', end: '21:00' })).code, 200)
  assert.equal((await member({ date: day(4), facility: 'The Hall' })).code, 200)
})

test('ten people going for one slot at once: exactly one gets it', async () => {
  const all = await Promise.all(Array.from({ length: 10 }, () => member({ date: day(5) })))
  assert.equal(all.filter((r) => r.code === 200).length, 1)
  assert.equal((await slots(day(5))).length, 1)
})

test('weekly repeats report clashes, and can take just the free weeks', async () => {
  await member({ date: day(20), start: '10:00', end: '11:00' })
  const ask = { date: day(6), start: '10:00', end: '11:00', weeks: 4 }
  const r = await member(ask)
  assert.equal(r.code, 409)
  assert.deepEqual(r.details, { clashes: [day(20)], free: 3 })
  const ok = await member({ ...ask, skipClashes: true })
  assert.deepEqual(ok.dates, [day(6), day(13), day(27)])
  const id = (await admin('admin-list')).bookings.find((b) => b.date === day(6)).id
  assert.equal((await admin('admin-approve', { id, series: true })).count, 3)
})

test('outside hire pays by card, then is confirmed without approval', async () => {
  const r = await hire({ date: day(7), end: '20:30' })
  assert.equal(r.status, 'awaiting-payment')
  const session = [...dev.sessions.values()].at(-1)
  assert.equal(session.amount_total, 6000) // 1.5 hours at €40, worked out by the server
  assert.equal((await member({ date: day(7) })).code, 409) // held while paying
  const id = new URL(session.success).searchParams.get('booking')
  assert.equal((await call({ action: 'payment-status', id })).status, 'open')
  assert.equal((await slots(day(7)))[0].type, 'pending')
  await fetch(`${session.url}/done`, { redirect: 'manual' })
  assert.equal((await call({ action: 'payment-status', id })).status, 'confirmed')
  const [s] = await slots(day(7))
  assert.deepEqual([s.type, s.label], ['booked', 'Private hire'])
  const gone = await admin('admin-remove', { id })
  assert.equal(gone.refundDue, true)
})

test('cancelling at the payment page frees the slot and closes the payment', async () => {
  await hire({ date: day(8) })
  const session = [...dev.sessions.values()].at(-1)
  const id = new URL(session.cancel).searchParams.get('booking')
  assert.equal((await call({ action: 'payment-status', id, cancelled: true })).status, 'released')
  assert.equal(session.status, 'expired')
  assert.equal((await slots(day(8))).length, 0)
})

test('a price sent by the browser is ignored', async () => {
  await hire({ date: day(9), hirePerHour: 1, amount: 1 })
  assert.equal([...dev.sessions.values()].at(-1).amount_total, 4000)
})

test('facilities without a price take a request instead of a payment', async () => {
  assert.equal((await hire({ date: day(9), facility: 'The Hall' })).status, 'pending')
})

test('the public view never contains personal details', async () => {
  await hire({ date: day(10), name: 'Secret Surname', facility: 'The Hall' })
  const text = JSON.stringify(await slots(day(1), day(40)))
  for (const bad of ['Secret', person.phone, person.email, 'contact', 'stripe']) assert.ok(!text.includes(bad), bad)
})

test('bad requests are refused', async () => {
  const bad = [
    { date: day(-1) },
    { date: day(400) },
    { date: '2027-02-31' },
    { date: day(11), facility: 'Events & Entertainment' },
    { date: day(11), start: '19:10' },
    { date: day(11), start: '07:00', end: '08:00' },
    { date: day(11), start: '20:00', end: '19:00' },
    { date: day(11), start: '10:00', end: '18:00' },
    { date: day(11), group: 'Made-up team' },
    { date: day(11), isMember: false },
    { date: day(11), code: 'WRONG' },
    { date: day(11), code: '' },
    { date: day(11), phone: '1' },
    { date: day(11), name: '' },
    { date: day(11), weeks: 99 },
  ]
  for (const b of bad) assert.equal((await member(b)).code, 400, JSON.stringify(b))
  assert.equal((await slots(day(11))).length, 0)
  assert.equal((await call({ action: 'member' }, { origin: 'https://evil.example' })).code, 403)
})

test('admin needs the passcode, and guessing gets locked out', async () => {
  assert.equal((await call({ action: 'admin-list' })).code, 401)
  const ip = '10.9.9.9'
  for (let i = 0; i < 10; i++) assert.equal((await call({ action: 'admin-list', passcode: `x${i}` }, { ip })).code, 401)
  assert.equal((await call({ action: 'admin-list', passcode: PASS }, { ip })).code, 429)
})

test('admin can add, move and cancel, but not double-book', async () => {
  await admin('admin-add', { facility: ASTRO, date: day(12), start: '12:00', end: '17:00', label: 'Club fun day' })
  await member({ date: day(12) })
  const list = (await admin('admin-list')).bookings.filter((b) => b.date === day(12))
  const id = list.find((b) => b.kind === 'member').id
  const to = { id, facility: ASTRO, date: day(12) }
  assert.equal((await admin('admin-move', { ...to, start: '16:00', end: '17:00' })).code, 409)
  assert.equal((await admin('admin-move', { ...to, start: '17:00', end: '18:00' })).code, 200)
  assert.equal((await admin('admin-remove', { id })).count, 1)
})

test('without a passcode set, online booking is switched off', async () => {
  process.env.BOOKINGS_ADMIN_PASSCODE = ''
  const r = await dev.handler(new Request('http://localhost:5173/api/bookings?from=x'), {})
  process.env.BOOKINGS_ADMIN_PASSCODE = PASS
  assert.deepEqual(await r.json(), { enabled: false })
})

test('a test copy of the site refuses to use a real Stripe key', async () => {
  process.env.STRIPE_SECRET_KEY = 'sk_' + 'live_example'
  const r = await hire({ date: day(13) })
  process.env.STRIPE_SECRET_KEY = 'local'
  assert.equal(r.status, 'pending')
  assert.equal(r.payUrl, undefined)
})

test('home matches block the front pitch; away games do not', () => {
  const f = { team: 'Junior Men', iso: '2027-03-06', time: '14:30' }
  const m = matchesFromFixtures([
    { ...f, home: "St Kevin's", away: 'Clane', venue: 'Staplestown' },
    { ...f, home: 'Clane', away: "St Kevin's", venue: 'Clane' },
    { ...f, time: 'TBC', home: "St Kevin's", away: 'Clane', venue: 'Staplestown' },
  ])
  assert.deepEqual(m, [{ facility: 'Front Pitch', date: '2027-03-06', start: '14:30', end: '16:00', label: 'Junior Men v Clane' }])
})

test('old personal details are wiped', () => {
  const b = { id: '1', facility: ASTRO, start: '10:00', end: '11:00', kind: 'hire', label: 'Jane', status: 'confirmed', contact: person, createdAt: '' }
  const [kept] = tidy([{ ...b, date: day(-61) }, { ...b, date: day(-401) }])
  assert.equal(kept.contact, undefined)
  assert.equal(kept.label, 'Private hire')
})
