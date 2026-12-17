// Booking API for the website: /api/bookings
//
//   GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD   public availability (no personal details)
//   POST { action, ... }                  see the switch at the bottom
//
// Settings (Netlify → Site configuration → Environment variables):
//   BOOKINGS_ADMIN_PASSCODE  12+ characters. Until it's set, online booking is
//                            off and the site shows the old request-by-email page.
//   BOOKINGS_MEMBER_CODE     optional. The code members type to book for free (STK if
//                            not set). Every request still needs approval.
//   STRIPE_SECRET_KEY        optional. Until it's set, outside hire is a request
//                            the club approves, with no online payment.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import facilitiesJson from '../../content/facilities.json' with { type: 'json' }
import teamsJson from '../../content/teams.json' with { type: 'json' }
import {
  addBookings,
  addDays,
  BookingError,
  type Booking,
  checkContact,
  checkSlot,
  findClash,
  type FacilityRule,
  HIRE_DAYS_AHEAD,
  HOLD_MINUTES,
  irishNow,
  isDate,
  matchesFromFixtures,
  type Match,
  MEMBER_DAYS_AHEAD,
  priceCents,
  publicSlots,
  tidy,
  weeklyDates,
} from '../lib/bookings-core.ts'

const FIXTURES_URL = 'https://raw.githubusercontent.com/conormurray-noob/St-Kevins-GAA/main/content/fixtures.json'
const OTHER_GROUP = 'Other club group'
const KEY = 'bookings'

type Body = Record<string, unknown>
interface Ctx {
  ip?: string
  deploy?: { context?: string }
  site?: { url?: string }
}

const facilities: FacilityRule[] = (
  facilitiesJson.facilities as { name: string; onlineBooking?: boolean; hirePerHour?: number | null }[]
).map((f) => ({ name: f.name, bookable: f.onlineBooking === true, hirePerHour: f.hirePerHour ?? null }))

const groups = [...teamsJson.teams.map((t) => t.name), OTHER_GROUP]

const env = (name: string) => process.env[name]?.trim() || ''
const memberCode = () => (env('BOOKINGS_MEMBER_CODE') || 'STK').toUpperCase()
const passcode = () => (env('BOOKINGS_ADMIN_PASSCODE').length >= 12 ? env('BOOKINGS_ADMIN_PASSCODE') : '')

// Test copies of the site (deploy previews) must never take real money
let live = true
const isLive = (ctx: Ctx) => !ctx.deploy?.context || ctx.deploy.context === 'production'
const stripeKey = () => {
  const key = env('STRIPE_SECRET_KEY')
  return !live && key.includes('_live_') ? '' : key
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

// ---------- storage ----------

// Deploy previews get their own store, so testing never touches real bookings.
function store(ctx: Ctx) {
  return getStore({ name: isLive(ctx) ? 'bookings' : 'bookings-test', consistency: 'strong' })
}
type Store = ReturnType<typeof store>

async function read(s: Store): Promise<Booking[]> {
  return ((await s.get(KEY, { type: 'json' })) as Booking[] | null) ?? []
}

// Every change goes through here. The save only succeeds if nobody else has
// saved since we read, otherwise we re-read and re-check. Two people going for
// the same slot at the same moment can't both get it.
async function change<T>(s: Store, fn: (bookings: Booking[]) => T): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await s.getWithMetadata(KEY, { type: 'json' })
    const bookings = tidy((current?.data as Booking[] | undefined) ?? [])
    const result = fn(bookings)
    const { modified } = await s.setJSON(KEY, bookings, current?.etag ? { onlyIfMatch: current.etag } : { onlyIfNew: true })
    if (modified) return result
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120 * (attempt + 1)))
  }
  throw new BookingError('The booking system is busy. Please try again in a moment.', 503)
}

// ---------- abuse limits ----------

async function limit(s: Store, ctx: Ctx, what: string, max: number, minutes: number, add = true) {
  const who = createHash('sha256').update(`${ctx.ip ?? 'unknown'}|${passcode()}`).digest('hex').slice(0, 24)
  const key = `limit/${what}/${who}`
  const since = Date.now() - minutes * 60_000
  const hits = (((await s.get(key, { type: 'json' })) as number[] | null) ?? []).filter((t) => t > since)
  if (hits.length >= max) throw new BookingError('Too many attempts. Please wait a while and try again.', 429)
  if (add) await s.setJSON(key, [...hits, Date.now()])
}

async function requireAdmin(s: Store, ctx: Ctx, given: unknown) {
  await limit(s, ctx, 'admin', 10, 15, false)
  const hash = (v: string) => createHash('sha256').update(v).digest()
  if (typeof given !== 'string' || !timingSafeEqual(hash(given), hash(passcode()))) {
    await limit(s, ctx, 'admin', 10, 15)
    throw new BookingError('That passcode is not right.', 401)
  }
}

// ---------- fixtures ----------

let matchCache: { at: number; matches: Match[] } | null = null
async function getMatches(): Promise<Match[]> {
  if (matchCache && Date.now() - matchCache.at < 10 * 60_000) return matchCache.matches
  try {
    const r = await fetch(FIXTURES_URL, { signal: AbortSignal.timeout(2500) })
    if (!r.ok) throw new Error(String(r.status))
    const data = (await r.json()) as { fixtures: Parameters<typeof matchesFromFixtures>[0] }
    matchCache = { at: Date.now(), matches: matchesFromFixtures(data.fixtures) }
    return matchCache.matches
  } catch {
    return matchCache?.matches ?? [] // bookings still work if GitHub is down
  }
}

// ---------- Stripe ----------

interface StripeSession {
  id: string
  url: string | null
  status: 'open' | 'complete' | 'expired'
  payment_status: string
  payment_intent: string | null
  amount_total: number
}

// Says what's wrong in plain words, without ever showing any of the key
function stripeHint(status: number, text: string): string {
  const key = stripeKey()
  if (!/^(sk|rk)_test_/.test(key)) return 'the saved key does not start with sk_test_.'
  if (!/^\w+$/.test(key)) return 'the saved key has dots, stars or spaces in it, so it is probably the shortened version.'
  if (status === 401) return `Stripe does not recognise the saved key, which is ${key.length} characters long.`
  let error: { code?: string; param?: string; type?: string } = {}
  try {
    error = JSON.parse(text).error ?? {}
  } catch {
    // not JSON, so just give the status
  }
  return `Stripe said ${[status, error.type, error.code, error.param].filter(Boolean).join(', ')}.`
}

async function stripe(path: string, params?: Record<string, string>, idempotencyKey?: string): Promise<StripeSession> {
  // BOOKINGS_STRIPE_API only exists so local tests can use a stand-in for Stripe
  const r = await fetch(`${env('BOOKINGS_STRIPE_API') || 'https://api.stripe.com'}/v1/${path}`, {
    method: params ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${stripeKey()}`,
      ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: params ? new URLSearchParams(params).toString() : undefined,
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) {
    const text = await r.text()
    console.error('Stripe error', r.status, text.slice(0, 400))
    const hint = live ? '' : ` (Test copy only: ${stripeHint(r.status, text)})`
    throw new BookingError(`Card payment is not available right now. Please try again shortly.${hint}`, 502)
  }
  return (await r.json()) as StripeSession
}

// Asks Stripe what happened and updates the booking to match. Returns its status.
async function settle(s: Store, b: Booking): Promise<'confirmed' | 'open' | 'released'> {
  if (!b.stripeSession) {
    await change(s, (all) => removeWhere(all, (x) => x.id === b.id && x.status === 'awaiting-payment' && !x.stripeSession))
    return 'released'
  }
  const session = await stripe(`checkout/sessions/${encodeURIComponent(b.stripeSession)}`)
  if (session.payment_status === 'paid') {
    await change(s, (all) => {
      const x = all.find((y) => y.id === b.id)
      if (!x || x.status === 'confirmed') return
      x.status = 'confirmed'
      x.paidCents = session.amount_total
      x.stripePayment = session.payment_intent ?? undefined
      delete x.holdUntil
    })
    return 'confirmed'
  }
  if (session.status === 'open') return 'open'
  await change(s, (all) => removeWhere(all, (x) => x.id === b.id && x.status === 'awaiting-payment'))
  return 'released'
}

// Holds that have run out are either paid (the person closed the tab before
// coming back to us) or free again. Stripe decides, never the clock alone.
async function settleExpired(s: Store, bookings: Booking[]): Promise<boolean> {
  const now = new Date().toISOString()
  const due = bookings.filter((b) => b.status === 'awaiting-payment' && (b.holdUntil ?? '') < now)
  for (const b of due.slice(0, 5)) await settle(s, b).catch((e) => console.error('settle failed', b.id, e))
  return due.length > 0
}

function removeWhere(bookings: Booking[], test: (b: Booking) => boolean): number {
  let n = 0
  for (let i = bookings.length - 1; i >= 0; i--) {
    if (test(bookings[i])) {
      bookings.splice(i, 1)
      n++
    }
  }
  return n
}

// ---------- actions ----------

async function memberRequest(s: Store, ctx: Ctx, body: Body) {
  const slot = checkSlot(body, facilities, { daysAhead: MEMBER_DAYS_AHEAD, maxHours: 4 })
  const contact = checkContact(body, false)
  if (body.isMember !== true) throw new BookingError('Please tick the box to say you are a club member.')
  if (!groups.includes(String(body.group))) throw new BookingError('Please choose your team or group.')
  const dates = weeklyDates(slot.date, body.weeks)
  await limit(s, ctx, 'code', 15, 60, false)
  if (String(body.code ?? '').trim().toUpperCase() !== memberCode()) {
    await limit(s, ctx, 'code', 15, 60)
    throw new BookingError('That club code is not right.')
  }
  await limit(s, ctx, 'request', 20, 60)
  const matches = await getMatches()
  const added = await change(s, (all) =>
    addBookings(
      all,
      matches,
      { facility: slot.facility, start: slot.start, end: slot.end, kind: 'member', label: String(body.group), status: 'pending', contact },
      dates,
      body.skipClashes === true,
      randomUUID,
    ),
  )
  return { ok: true, status: 'pending', dates: added.map((b) => b.date) }
}

async function hire(s: Store, ctx: Ctx, body: Body, origin: string) {
  const slot = checkSlot(body, facilities, { daysAhead: HIRE_DAYS_AHEAD, maxHours: 4 })
  const contact = checkContact(body, true)
  const amount = priceCents(slot.rule, slot.start, slot.end)
  const payOnline = amount !== null && stripeKey() !== ''
  await limit(s, ctx, 'hire', 8, 60)
  const matches = await getMatches()
  const holdUntil = new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString()
  const [booking] = await change(s, (all) =>
    addBookings(
      all,
      matches,
      {
        facility: slot.facility,
        start: slot.start,
        end: slot.end,
        kind: 'hire',
        label: contact.name,
        status: payOnline ? 'awaiting-payment' : 'pending',
        contact,
        ...(payOnline ? { holdUntil } : {}),
      },
      [slot.date],
      false,
      randomUUID,
    ),
  )
  if (!payOnline) return { ok: true, status: 'pending', dates: [booking.date] }

  let session: StripeSession | undefined
  try {
    session = await stripe(
      'checkout/sessions',
      {
        mode: 'payment',
        'payment_method_types[0]': 'card', // includes Apple Pay and Google Pay
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'eur',
        'line_items[0][price_data][unit_amount]': String(amount),
        'line_items[0][price_data][product_data][name]': `${slot.facility} hire`,
        'line_items[0][price_data][product_data][description]': `${slot.date}, ${slot.start}–${slot.end}`,
        customer_email: contact.email,
        'metadata[booking]': booking.id,
        'payment_intent_data[metadata][booking]': booking.id,
        'payment_intent_data[description]': `${slot.facility} hire ${slot.date} ${slot.start}–${slot.end}`,
        expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
        success_url: `${origin}/?booking=${booking.id}#/bookings`,
        cancel_url: `${origin}/?booking=${booking.id}&cancelled=1#/bookings`,
      },
      booking.id,
    )
    const { id } = session
    await change(s, (all) => {
      const b = all.find((x) => x.id === booking.id)
      if (b) b.stripeSession = id
    })
    return { ok: true, status: 'awaiting-payment', payUrl: session.url }
  } catch (e) {
    // Never leave a payment page open for a slot we're not holding
    if (session) await stripe(`checkout/sessions/${encodeURIComponent(session.id)}/expire`, {}).catch(() => null)
    await change(s, (all) => removeWhere(all, (b) => b.id === booking.id))
    throw e
  }
}

// The hirer is back from Stripe. The booking id is a random UUID only they have.
async function paymentStatus(s: Store, body: Body) {
  const b = (await read(s)).find((x) => x.id === body.id && x.kind === 'hire')
  if (!b) return { status: 'released' }
  const summary = { facility: b.facility, date: b.date, start: b.start, end: b.end }
  if (b.status === 'confirmed') return { status: 'confirmed', ...summary }
  if (b.status !== 'awaiting-payment') return { status: b.status, ...summary }
  if (body.cancelled === true && b.stripeSession) {
    // Close the payment page first so a released slot can never be paid for
    await stripe(`checkout/sessions/${encodeURIComponent(b.stripeSession)}/expire`, {}).catch(() => null)
  }
  return { status: await settle(s, b), ...summary }
}

async function adminList(s: Store) {
  if (await settleExpired(s, await read(s))) matchCache = null
  const from = addDays(irishNow().date, -60)
  const bookings = (await read(s))
    .filter((b) => b.date >= from)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
  return { bookings, groups, facilities, payments: stripeKey() !== '' }
}

// Approve, decline, cancel and move work on one booking or its whole weekly series
function pick(all: Booking[], body: Body): Booking[] {
  const b = all.find((x) => x.id === body.id)
  if (!b) throw new BookingError('That booking is no longer there. Refresh the page.', 404)
  return body.series === true && b.seriesId ? all.filter((x) => x.seriesId === b.seriesId && x.date >= b.date) : [b]
}

async function adminApprove(s: Store, body: Body) {
  return change(s, (all) => {
    const list = pick(all, body).filter((b) => b.status === 'pending')
    for (const b of list) b.status = 'confirmed'
    return { ok: true, count: list.length }
  })
}

async function adminRemove(s: Store, body: Body) {
  return change(s, (all) => {
    const list = pick(all, body)
    if (list.some((b) => b.status === 'awaiting-payment')) {
      throw new BookingError('Someone is paying for this slot right now. Try again in half an hour.', 409)
    }
    const ids = new Set(list.map((b) => b.id))
    return { ok: true, count: removeWhere(all, (b) => ids.has(b.id)), refundDue: list.some((b) => (b.paidCents ?? 0) > 0) }
  })
}

async function adminMove(s: Store, body: Body) {
  const slot = checkSlot(body, facilities, { daysAhead: 400, maxHours: 14 })
  const matches = await getMatches()
  return change(s, (all) => {
    const [b] = pick(all, { id: body.id })
    if (b.status === 'awaiting-payment') throw new BookingError('Someone is paying for this slot right now.', 409)
    const clash = findClash(slot, all, matches, [b.id])
    if (clash) throw new BookingError(`That clashes with another booking (${clash}).`, 409)
    Object.assign(b, { facility: slot.facility, date: slot.date, start: slot.start, end: slot.end })
    return { ok: true }
  })
}

async function adminAdd(s: Store, body: Body) {
  const slot = checkSlot(body, facilities, { daysAhead: 400, maxHours: 14 })
  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 60) : ''
  if (!label) throw new BookingError('Please say what the booking is for.')
  const dates = weeklyDates(slot.date, body.weeks)
  const matches = await getMatches()
  const added = await change(s, (all) =>
    addBookings(
      all,
      matches,
      { facility: slot.facility, start: slot.start, end: slot.end, kind: 'club', label, status: 'confirmed' },
      dates,
      body.skipClashes === true,
      randomUUID,
    ),
  )
  return { ok: true, status: 'confirmed', dates: added.map((b) => b.date) }
}

// ---------- entry point ----------

export default async function handler(req: Request, ctx: Ctx = {}): Promise<Response> {
  try {
    const url = new URL(req.url)
    if (!passcode()) return json({ enabled: false })
    live = isLive(ctx)
    const s = store(ctx)

    if (req.method === 'GET') {
      const from = url.searchParams.get('from')
      const to = url.searchParams.get('to')
      if (!isDate(from) || !isDate(to) || to < from || to > addDays(from, 45)) throw new BookingError('Bad dates.')
      let bookings = await read(s)
      if (await settleExpired(s, bookings)) bookings = await read(s)
      return json({
        enabled: true,
        payments: stripeKey() !== '',
        facilities: facilities.filter((f) => f.bookable),
        groups,
        slots: publicSlots(bookings, await getMatches(), from, to),
      })
    }

    if (req.method !== 'POST') return json({ error: 'Not allowed' }, 405)
    // Only our own pages may post here
    const origin = req.headers.get('origin')
    if (origin && new URL(origin).host !== url.host) throw new BookingError('Not allowed', 403)
    const body = (await req.json().catch(() => null)) as Body | null
    if (!body || typeof body !== 'object') throw new BookingError('Bad request.')
    if (body.website) return json({ ok: true, status: 'pending', dates: [] }) // hidden field only bots fill in

    switch (body.action) {
      case 'member':
        return json(await memberRequest(s, ctx, body))
      case 'hire':
        return json(await hire(s, ctx, body, url.origin))
      case 'payment-status':
        return json(await paymentStatus(s, body))
    }

    await requireAdmin(s, ctx, body.passcode)
    switch (body.action) {
      case 'admin-list':
        return json(await adminList(s))
      case 'admin-approve':
        return json(await adminApprove(s, body))
      case 'admin-remove':
        return json(await adminRemove(s, body))
      case 'admin-move':
        return json(await adminMove(s, body))
      case 'admin-add':
        return json(await adminAdd(s, body))
    }
    throw new BookingError('Unknown action.')
  } catch (e) {
    if (e instanceof BookingError) return json({ error: e.message, details: e.details }, e.code)
    console.error('bookings failed', e)
    return json({ error: 'Something went wrong. Please try again.' }, 500)
  }
}

export const config = { path: '/api/bookings' }
