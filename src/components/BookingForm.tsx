import { useState, type FormEvent, type ReactNode } from 'react'
import {
  ApiError,
  clock,
  euro,
  LENGTHS,
  lengthsThatFit,
  LONGER,
  minutes,
  niceDate,
  notifyClub,
  post,
  type BookableFacility,
  type Slot,
} from '../bookings'
import type { Choice } from './BookingCalendar'

export const field =
  'mt-1 w-full rounded-lg border border-coal-300 px-3 py-2.5 bg-white text-base focus:outline-none focus:border-club-700 focus:ring-1 focus:ring-club-700'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-coal-700">{label}</span>
      {children}
    </label>
  )
}

const durationText = (m: number) => (m <= 120 ? `${m} min` : `${Math.floor(m / 60)}${m % 60 ? '½' : ''} hours`)

interface Result {
  ok: boolean
  status: string
  dates?: string[]
  payUrl?: string
}

export default function BookingForm({
  choice,
  facility,
  payments,
  groups,
  slots,
  duration,
  onDuration,
  onDone,
  onClose,
}: {
  choice: Choice
  facility: BookableFacility
  payments: boolean
  groups: string[]
  slots: Slot[]
  duration: number
  onDuration: (minutes: number) => void
  onDone: () => void
  onClose: () => void
}) {
  const [who, setWho] = useState<'member' | 'hire' | null>(null)
  const [group, setGroup] = useState('')
  const [weeks, setWeeks] = useState(1)
  const [isMember, setIsMember] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [notes, setNotes] = useState('')
  const [website, setWebsite] = useState('') // bots only
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [clash, setClash] = useState<{ clashes: string[]; free: number } | null>(null)
  const [done, setDone] = useState<Result | null>(null)

  const from = minutes(choice.start)
  const lengths = lengthsThatFit(slots, choice)
  const longer = LONGER.filter((d) => lengths.includes(d))
  const length = lengths.includes(duration) ? duration : (lengths.at(-1) ?? 0)
  const end = clock(from + length)
  const price = facility.hirePerHour ? (facility.hirePerHour * length) / 60 : null
  const paying = who === 'hire' && payments && price !== null
  const when = `${niceDate(choice.date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${choice.start}–${end}`

  async function send(skipClashes: boolean) {
    setBusy(true)
    setError('')
    setClash(null)
    try {
      const r = await post<Result>({
        action: who,
        facility: choice.facility,
        date: choice.date,
        start: choice.start,
        end,
        name,
        phone,
        email,
        notes,
        website,
        ...(who === 'member' ? { group, weeks, skipClashes, isMember, code } : {}),
      })
      if (r.payUrl) {
        window.location.href = r.payUrl
        return
      }
      notifyClub({
        // No personal details here: these emails are kept, bookings are wiped after 60 days
        name: who === 'member' ? group : 'Outside hire',
        contact: 'See the bookings admin page',
        facility: choice.facility,
        date: (r.dates ?? [choice.date]).join(', '),
        time: `${choice.start}–${end}`,
        notes: `Approve or decline: ${window.location.origin}/#/bookings-admin`,
      })
      setDone(r)
      onDone()
    } catch (e) {
      const d = e instanceof ApiError ? e.details : undefined
      if (d?.clashes && d.free) setClash({ clashes: d.clashes, free: d.free })
      else {
        setError((e as Error).message)
        onDone() // the calendar may be out of date, so refresh it
      }
    } finally {
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void send(false)
  }

  if (done) {
    return (
      <div role="status">
        <h2 className="font-display text-xl uppercase">Request sent</h2>
        <p className="mt-2 text-coal-600">
          {choice.facility}, {when}
          {done.dates && done.dates.length > 1 && `, for ${done.dates.length} weeks`}.
        </p>
        <p className="mt-2 text-coal-600">
          The slot is held for you. The club will contact you on {phone} to confirm it.
        </p>
        <button onClick={onClose} className="mt-5 bg-coal-950 hover:bg-coal-800 text-white font-bold px-5 py-3 rounded-lg">
          Back to the calendar
        </button>
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-xl uppercase">{choice.facility}</h2>
          <p className="text-coal-600 mt-0.5">{when}</p>
        </div>
        <button onClick={onClose} className="text-sm font-bold text-coal-500 hover:text-club-700 py-1">Close</button>
      </div>

      {length === 0 ? (
        <p className="mt-4 text-coal-600">That slot is taken. Please pick another.</p>
      ) : (
        <>
          <div className="mt-4" role="group" aria-label="How long?">
            <p className="text-sm font-semibold text-coal-700">How long?</p>
            <div className="mt-1 grid grid-cols-4 gap-2">
              {LENGTHS.map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={!lengths.includes(d)}
                  aria-pressed={length === d}
                  onClick={() => onDuration(d)}
                  className={`rounded-lg border-2 px-1 py-2.5 text-sm font-bold transition-colors disabled:opacity-35 disabled:line-through ${
                    length === d ? 'border-club-700 bg-club-700 text-white' : 'border-coal-200 enabled:hover:border-coal-400'
                  }`}
                >
                  {durationText(d)}
                </button>
              ))}
            </div>
            {longer.length > 0 && (
              <select
                aria-label="Longer booking"
                value={longer.includes(length) ? length : ''}
                onChange={(e) => onDuration(Number(e.target.value))}
                className={field}
              >
                <option value="" disabled>Need longer?</option>
                {longer.map((d) => <option key={d} value={d}>{durationText(d)} (until {clock(from + d)})</option>)}
              </select>
            )}
            {lengths.length < LENGTHS.length && (
              <p className="mt-1 text-xs text-coal-500">Only free until {clock(from + (lengths.at(-1) ?? 0))}.</p>
            )}
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {(
              [
                ['member', 'Club activity'],
                ['hire', 'Outside group'],
              ] as const
            ).map(([key, title]) => (
              <button
                key={key}
                type="button"
                aria-pressed={who === key}
                onClick={() => {
                  setWho(key)
                  setError('')
                  setClash(null)
                }}
                className={`text-left rounded-xl border-2 p-4 transition-colors ${
                  who === key ? 'border-club-700 bg-club-50' : 'border-coal-200 hover:border-coal-400'
                }`}
              >
                <span className="block font-bold">{title}</span>
              </button>
            ))}
          </div>

          {who && (
            <form onSubmit={submit} className="mt-5 space-y-4">
              {who === 'hire' && (
                <p className="text-sm text-coal-600">
                  {facility.hirePerHour
                    ? `${euro(facility.hirePerHour)} an hour${payments ? ', paid by card when you book.' : '. The club will confirm your booking.'}`
                    : 'Price on request. The club will confirm your booking.'}
                </p>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                {who === 'member' && (
                  <>
                    <Field label="Club code">
                      <input
                        required
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        autoComplete="off"
                        autoCapitalize="characters"
                        className={field}
                      />
                    </Field>
                    <Field label="Team or group">
                      <select required value={group} onChange={(e) => setGroup(e.target.value)} className={field}>
                        <option value="">Choose…</option>
                        {groups.map((g) => <option key={g}>{g}</option>)}
                      </select>
                    </Field>
                    <Field label="Repeat">
                      <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={field}>
                        <option value={1}>Just this once</option>
                        {[2, 4, 6, 8, 10, 12, 16].map((w) => <option key={w} value={w}>Every week for {w} weeks</option>)}
                      </select>
                    </Field>
                  </>
                )}
                <Field label={who === 'member' ? 'Your name' : 'Name or group'}>
                  <input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className={field} />
                </Field>
                <Field label="Phone">
                  <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" className={field} />
                </Field>
                <Field label={who === 'member' ? 'Email (optional)' : 'Email'}>
                  <input
                    required={who === 'hire'}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className={field}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Anything we should know? (optional)">
                    <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} className={field} />
                  </Field>
                </div>
              </div>
              {who === 'member' && (
                <label className="flex items-start gap-3 rounded-lg bg-coal-50 p-3 text-sm font-semibold cursor-pointer">
                  <input
                    required
                    type="checkbox"
                    checked={isMember}
                    onChange={(e) => setIsMember(e.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-club-700"
                  />
                  I’m a member of St. Kevin’s and this booking is for a club team or activity.
                </label>
              )}
              <input
                tabIndex={-1}
                aria-hidden="true"
                autoComplete="off"
                name="website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="hidden"
              />

              {clash && (
                <div role="alert" className="rounded-lg bg-amber-50 border border-amber-300 p-4 text-sm">
                  <p className="font-semibold">
                    Already taken on {clash.clashes.map((d) => niceDate(d)).join(', ')}.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void send(true)}
                    className="mt-3 bg-coal-950 hover:bg-coal-800 text-white font-bold px-4 py-2.5 rounded-lg"
                  >
                    Request the other {clash.free} {clash.free === 1 ? 'week' : 'weeks'}
                  </button>
                </div>
              )}
              {error && <p role="alert" className="rounded-lg bg-club-50 text-club-800 font-semibold p-3 text-sm">{error}</p>}

              {!clash && (
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full bg-club-700 hover:bg-club-600 disabled:opacity-60 text-white font-bold py-3.5 rounded-lg transition-colors"
                >
                  {busy ? 'One moment…' : paying ? `Pay ${euro(price!)} and book` : 'Send booking request'}
                </button>
              )}
              <p className="text-xs text-coal-500">
                {paying && 'You pay on Stripe’s secure page. We hold the slot for 30 minutes while you do. '}
                Your name and contact details are only seen by the club, and are deleted 60 days after the booking.
              </p>
            </form>
          )}
        </>
      )}
    </div>
  )
}
