import { useState, type FormEvent, type ReactNode } from 'react'
import {
  ApiError,
  clock,
  CLOSE_HOUR,
  euro,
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

const DURATIONS = [30, 60, 90, 120, 150, 180, 210, 240]
const durationText = (m: number) => (m === 30 ? '30 minutes' : m === 60 ? '1 hour' : `${m / 60} hours`)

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
  onDone,
  onClose,
}: {
  choice: Choice
  facility: BookableFacility
  payments: boolean
  groups: string[]
  slots: Slot[]
  onDone: () => void
  onClose: () => void
}) {
  const [who, setWho] = useState<'member' | 'hire' | null>(null)
  const [duration, setDuration] = useState(60)
  const [group, setGroup] = useState('')
  const [weeks, setWeeks] = useState(1)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [notes, setNotes] = useState('')
  const [website, setWebsite] = useState('') // bots only
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [clash, setClash] = useState<{ clashes: string[]; free: number } | null>(null)
  const [done, setDone] = useState<Result | null>(null)

  // Only offer lengths that fit before the next booking or closing time
  const from = minutes(choice.start)
  const next = slots
    .filter((s) => s.facility === choice.facility && s.date === choice.date && minutes(s.end) > from)
    .reduce((min, s) => Math.min(min, minutes(s.start)), CLOSE_HOUR * 60)
  const lengths = DURATIONS.filter((d) => from + d <= next)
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
        ...(who === 'member' ? { group, weeks, skipClashes } : {}),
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
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {(
              [
                ['member', 'Club member', 'Free. The club approves it.'],
                [
                  'hire',
                  'Outside group',
                  facility.hirePerHour
                    ? `${euro(facility.hirePerHour)} an hour${payments ? ', paid by card now' : '. The club will confirm.'}`
                    : 'Price on request. The club will confirm.',
                ],
              ] as const
            ).map(([key, title, text]) => (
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
                <span className="block text-sm text-coal-600">{text}</span>
              </button>
            ))}
          </div>

          {who && (
            <form onSubmit={submit} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="How long?">
                  <select value={length} onChange={(e) => setDuration(Number(e.target.value))} className={field}>
                    {lengths.map((d) => (
                      <option key={d} value={d}>{durationText(d)} (until {clock(from + d)})</option>
                    ))}
                  </select>
                </Field>
                {who === 'member' && (
                  <>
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
