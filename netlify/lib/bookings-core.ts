// The booking rules, kept free of any storage or network code so they can be
// unit-tested (npm test). The API in ../functions/bookings.ts calls these.

export interface Contact {
  name: string
  phone: string
  email: string
  notes: string
}

export type Status =
  | 'pending' // waiting for the club to approve
  | 'awaiting-payment' // slot held while the hirer pays on Stripe
  | 'confirmed'

export interface Booking {
  id: string
  facility: string
  date: string // YYYY-MM-DD, Irish time
  start: string // HH:MM
  end: string
  kind: 'member' | 'hire' | 'club'
  label: string // team or group; only shown publicly for members and club bookings
  status: Status
  createdAt: string
  seriesId?: string
  contact?: Contact
  holdUntil?: string // awaiting-payment only
  stripeSession?: string
  stripePayment?: string
  paidCents?: number
}

export interface Match {
  facility: string
  date: string
  start: string
  end: string
  label: string
}

export interface FacilityRule {
  name: string
  bookable: boolean
  hirePerHour: number | null // null = hire is by request, not paid online
}

export interface PublicSlot {
  id: string
  facility: string
  date: string
  start: string
  end: string
  type: 'booked' | 'pending' | 'match'
  label: string
}

export class BookingError extends Error {
  code: number
  details?: unknown
  constructor(message: string, code = 400, details?: unknown) {
    super(message)
    this.code = code
    this.details = details
  }
}

export const OPEN = '08:00'
export const CLOSE = '22:00'
export const MAX_WEEKS = 16
export const MEMBER_DAYS_AHEAD = 180
export const HIRE_DAYS_AHEAD = 60
export const HOLD_MINUTES = 35 // a little longer than Stripe's 30-minute minimum
const CONTACT_DAYS = 60
const KEEP_DAYS = 400

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// Irish date and time, whatever timezone the server runs in
export function irishNow(now = new Date()): { date: string; time: string } {
  const s = now.toLocaleString('sv-SE', { timeZone: 'Europe/Dublin' })
  return { date: s.slice(0, 10), time: s.slice(11, 16) }
}

export function isDate(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && addDays(v, 0) === v
}

export interface SlotInput {
  facility: string
  date: string
  start: string
  end: string
}

export function checkSlot(
  raw: Record<string, unknown>,
  facilities: FacilityRule[],
  opts: { daysAhead: number; maxHours: number; now?: Date },
): SlotInput & { rule: FacilityRule } {
  const { facility, date, start, end } = raw
  const rule = facilities.find((f) => f.name === facility && f.bookable)
  if (!rule) throw new BookingError('Please choose one of the listed facilities.')
  if (!isDate(date)) throw new BookingError('Please choose a valid date.')
  const time = /^([01]\d|2[0-3]):(00|30)$/
  if (typeof start !== 'string' || typeof end !== 'string' || !time.test(start) || !time.test(end)) {
    throw new BookingError('Times must be on the hour or half hour.')
  }
  if (start < OPEN || end > CLOSE || end <= start) {
    throw new BookingError(`Bookings run between ${OPEN} and ${CLOSE}.`)
  }
  if (toMin(end) - toMin(start) > opts.maxHours * 60) {
    throw new BookingError(`A booking can be up to ${opts.maxHours} hours long.`)
  }
  const now = irishNow(opts.now)
  if (date < now.date || (date === now.date && start <= now.time)) {
    throw new BookingError('That time has already passed.')
  }
  if (date > addDays(now.date, opts.daysAhead)) {
    throw new BookingError(`You can book up to ${opts.daysAhead} days ahead.`)
  }
  return { facility: rule.name, date, start, end, rule }
}

export function checkContact(raw: Record<string, unknown>, needEmail: boolean): Contact {
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '')
  const c = { name: text(raw.name, 80), phone: text(raw.phone, 30), email: text(raw.email, 120), notes: text(raw.notes, 300) }
  if (c.name.length < 2) throw new BookingError('Please enter your name.')
  if (c.phone.replace(/\D/g, '').length < 7) throw new BookingError('Please enter a phone number we can reach you on.')
  if ((needEmail || c.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) {
    throw new BookingError('Please enter a valid email address.')
  }
  return c
}

const overlaps = (a: SlotInput, b: SlotInput) =>
  a.facility === b.facility && a.date === b.date && a.start < b.end && b.start < a.end

export function findClash(slot: SlotInput, bookings: Booking[], matches: Match[], ignoreIds: string[] = []): string | null {
  const b = bookings.find((x) => !ignoreIds.includes(x.id) && overlaps(slot, x))
  if (b) return `${b.start}–${b.end}`
  const m = matches.find((x) => overlaps(slot, x))
  return m ? `match at ${m.start}` : null
}

export function weeklyDates(date: string, weeks: unknown): string[] {
  const n = weeks === undefined ? 1 : Number(weeks)
  if (!Number.isInteger(n) || n < 1 || n > MAX_WEEKS) throw new BookingError(`Repeat for between 1 and ${MAX_WEEKS} weeks.`)
  return Array.from({ length: n }, (_, i) => addDays(date, i * 7))
}

// Adds one booking per date. If some weeks clash, the caller is told which, and
// can ask again with skipClashes to take only the free ones.
export function addBookings(
  bookings: Booking[],
  matches: Match[],
  base: Omit<Booking, 'id' | 'date' | 'seriesId' | 'createdAt'>,
  dates: string[],
  skipClashes: boolean,
  newId: () => string,
  now = new Date(),
): Booking[] {
  const clashes: string[] = []
  const free: string[] = []
  for (const date of dates) {
    const slot = { facility: base.facility, date, start: base.start, end: base.end }
    if (findClash(slot, bookings, matches)) clashes.push(date)
    else free.push(date)
  }
  if (free.length === 0) throw new BookingError('Sorry, that slot has just been taken. Please pick another.', 409)
  if (clashes.length > 0 && !skipClashes) {
    throw new BookingError('Some of those weeks are already taken.', 409, { clashes, free: free.length })
  }
  const seriesId = free.length > 1 ? newId() : undefined
  const added = free.map((date) => ({
    ...base,
    id: newId(),
    date,
    ...(seriesId ? { seriesId } : {}),
    createdAt: now.toISOString(),
  }))
  bookings.push(...added)
  return added
}

export function priceCents(rule: FacilityRule, start: string, end: string): number | null {
  if (!rule.hirePerHour || rule.hirePerHour <= 0) return null
  return Math.round(((toMin(end) - toMin(start)) / 60) * rule.hirePerHour * 100)
}

// What anyone can see. Hirers' names never leave the server, and a pending
// request only shows that the slot is asked for, not who asked.
export function publicSlots(bookings: Booking[], matches: Match[], from: string, to: string): PublicSlot[] {
  const slots: PublicSlot[] = bookings
    .filter((b) => b.date >= from && b.date <= to)
    .map((b) => ({
      id: b.id,
      facility: b.facility,
      date: b.date,
      start: b.start,
      end: b.end,
      type: b.status === 'confirmed' ? 'booked' : 'pending',
      label: b.status !== 'confirmed' ? 'Requested' : b.kind === 'hire' ? 'Private hire' : b.label,
    }))
  for (const m of matches) {
    if (m.date >= from && m.date <= to) {
      slots.push({ id: `match-${m.date}-${m.start}-${m.facility}`, ...m, type: 'match' })
    }
  }
  return slots.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
}

// Personal details are only kept while they're useful (GDPR).
export function tidy(bookings: Booking[], now = new Date()): Booking[] {
  const today = irishNow(now).date
  return bookings
    .filter((b) => b.date >= addDays(today, -KEEP_DAYS))
    .map((b) => {
      if (!b.contact || b.date >= addDays(today, -CONTACT_DAYS)) return b
      const { contact: _removed, ...rest } = b
      return b.kind === 'hire' ? { ...rest, label: 'Private hire' } : rest
    })
}

interface RawFixture {
  home: string
  away: string
  team: string
  iso?: string
  time?: string
  venue: string
}

// Home games from the Kildare GAA feed take up the front pitch, so nobody can
// book over a match. The feed doesn't say which pitch, so Front Pitch is assumed.
export function matchesFromFixtures(fixtures: RawFixture[]): Match[] {
  return fixtures.flatMap((f) => {
    const atHome = /kevin|staplestown/i.test(f.venue)
    const t = f.time?.match(/^(\d{1,2}):(\d{2})/)
    if (!atHome || !isDate(f.iso) || !t) return []
    const start = `${t[1].padStart(2, '0')}:${t[2]}`
    const endMin = Math.min(toMin(start) + 90, toMin(CLOSE))
    const end = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`
    const other = /kevin/i.test(f.home) ? f.away : f.home
    return [{ facility: 'Front Pitch', date: f.iso, start, end, label: `${f.team} v ${other}` }]
  })
}
