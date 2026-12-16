import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { addDays, ApiError, clock, CLOSE_HOUR, euro, iso, minutes, monday, niceDate, OPEN_HOUR, post } from '../bookings'
import { Field, field } from '../components/BookingForm'
import { PageHeader } from '../components/ui'

interface AdminBooking {
  id: string
  facility: string
  date: string
  start: string
  end: string
  kind: 'member' | 'hire' | 'club'
  label: string
  status: 'pending' | 'awaiting-payment' | 'confirmed'
  seriesId?: string
  contact?: { name: string; phone: string; email: string; notes: string }
  paidCents?: number
  stripePayment?: string
}
interface AdminData {
  bookings: AdminBooking[]
  facilities: { name: string; bookable: boolean; hirePerHour: number | null }[]
  payments: boolean
}

const KEY = 'bookings-passcode'
const TIMES = Array.from({ length: (CLOSE_HOUR - OPEN_HOUR) * 2 + 1 }, (_, i) => clock(OPEN_HOUR * 60 + i * 30))
const dark = 'bg-coal-950 hover:bg-coal-800 text-white font-bold px-4 py-2.5 rounded-lg disabled:opacity-50'
const light = 'border border-coal-300 hover:border-coal-600 font-bold px-4 py-2.5 rounded-lg disabled:opacity-50'

function SlotFields({
  facilities,
  value,
  onChange,
}: {
  facilities: string[]
  value: { facility: string; date: string; start: string; end: string }
  onChange: (v: { facility: string; date: string; start: string; end: string }) => void
}) {
  const set = (k: string, v: string) => onChange({ ...value, [k]: v })
  return (
    <>
      <Field label="Space">
        <select value={value.facility} onChange={(e) => set('facility', e.target.value)} className={field}>
          {facilities.map((f) => <option key={f}>{f}</option>)}
        </select>
      </Field>
      <Field label="Date">
        <input required type="date" min={iso(new Date())} value={value.date} onChange={(e) => set('date', e.target.value)} className={field} />
      </Field>
      <Field label="From">
        <select value={value.start} onChange={(e) => set('start', e.target.value)} className={field}>
          {TIMES.slice(0, -1).map((t) => <option key={t}>{t}</option>)}
        </select>
      </Field>
      <Field label="To">
        <select value={value.end} onChange={(e) => set('end', e.target.value)} className={field}>
          {TIMES.filter((t) => t > value.start).map((t) => <option key={t}>{t}</option>)}
        </select>
      </Field>
    </>
  )
}

export default function BookingsAdmin() {
  const [passcode, setPasscode] = useState(() => sessionStorage.getItem(KEY) ?? '')
  const [typed, setTyped] = useState('')
  const [data, setData] = useState<AdminData | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ good: boolean; text: string; links?: { label: string; href: string }[] } | null>(null)
  const [moving, setMoving] = useState<AdminBooking | null>(null)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async (code: string) => {
    try {
      setData(await post<AdminData>({ action: 'admin-list', passcode: code }))
      sessionStorage.setItem(KEY, code)
      setPasscode(code)
      return true
    } catch (e) {
      setMessage({ good: false, text: (e as Error).message })
      sessionStorage.removeItem(KEY)
      setPasscode('')
      setData(null)
      return false
    }
  }, [])

  useEffect(() => {
    const saved = sessionStorage.getItem(KEY)
    if (saved) void load(saved)
  }, [load])

  async function act(body: Record<string, unknown>, success: (r: { refundDue?: boolean }) => string): Promise<boolean> {
    setBusy(true)
    setMessage(null)
    try {
      const r = await post<{ refundDue?: boolean }>({ ...body, passcode })
      setMessage({ good: true, text: success(r) })
      await load(passcode)
      return true
    } catch (e) {
      const d = e instanceof ApiError ? e.details : undefined
      const taken = d?.clashes ? ` Taken: ${d.clashes.map((x) => niceDate(x)).join(', ')}.` : ''
      setMessage({ good: false, text: (e as Error).message + taken })
      return false
    } finally {
      setBusy(false)
    }
  }

  // Bookings each team already has per week, to help share slots out fairly
  const perWeek = useMemo(() => {
    const m = new Map<string, number>()
    for (const b of data?.bookings ?? []) {
      if (b.kind === 'member' && b.status === 'confirmed') {
        const k = `${b.label}|${monday(b.date)}`
        m.set(k, (m.get(k) ?? 0) + 1)
      }
    }
    return m
  }, [data])

  if (!passcode || !data) {
    return (
      <div>
        <PageHeader title="Manage bookings" subtitle="For whoever looks after pitch bookings at the club." />
        <form
          className="mx-auto max-w-md px-4 py-14 space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            setMessage(null)
            setBusy(true)
            void load(typed).finally(() => setBusy(false))
          }}
        >
          <Field label="Club passcode">
            <input required type="password" autoComplete="current-password" value={typed} onChange={(e) => setTyped(e.target.value)} className={field} />
          </Field>
          {message && <p role="alert" className="text-club-800 font-semibold text-sm">{message.text}</p>}
          <button disabled={busy} className={`${dark} w-full`}>{busy ? 'Checking…' : 'Open bookings'}</button>
        </form>
      </div>
    )
  }

  const today = iso(new Date())
  const upcoming = data.bookings.filter((b) => b.date >= today)
  const pending = upcoming.filter((b) => b.status === 'pending')
  // A weekly request is one decision, not twelve
  const requests = pending.filter((b, i) => !b.seriesId || pending.findIndex((x) => x.seriesId === b.seriesId) === i)
  const rest = upcoming.filter((b) => b.status !== 'pending')
  const spaces = data.facilities.filter((f) => f.bookable).map((f) => f.name)
  const name = (b: AdminBooking) => (b.kind === 'member' ? `${b.label} (${b.contact?.name ?? 'member'})` : b.label)

  function remove(b: AdminBooking, series: boolean, verb: 'Decline' | 'Cancel') {
    const what = series ? `${name(b)} and the weeks after it` : `${name(b)}, ${niceDate(b.date)} ${b.start}`
    const refund = b.paidCents ? ` They paid ${euro(b.paidCents / 100)}. You will need to refund that in Stripe yourself.` : ''
    if (!window.confirm(`${verb} ${what}? This can't be undone.${refund}`)) return
    void act({ action: 'admin-remove', id: b.id, series }, (r) =>
      r.refundDue
        ? 'Cancelled. Now refund the payment in the Stripe dashboard.'
        : `${verb === 'Decline' ? 'Declined' : 'Cancelled'}.${tell(b)}`,
    )
  }

  const tell = (b: AdminBooking) => (b.contact ? ` Please let ${b.contact.name} know.` : '')

  function notAMember(b: AdminBooking, series: boolean) {
    if (!window.confirm(`Free up this slot and ask ${b.contact?.name ?? 'them'} to book as an outside group? This can't be undone.`)) return
    void act({ action: 'admin-remove', id: b.id, series }, () => '').then((ok) => {
      if (!ok) return
      const text = `Hi ${b.contact?.name ?? ''}, thanks for your request for ${b.facility} on ${niceDate(b.date)} at ${b.start}. We can't confirm it as a club activity, but you're welcome to book it as an outside group here: ${window.location.origin}/#/bookings`
      const links = []
      if (b.contact?.phone) links.push({ label: 'Open the text', href: `sms:${b.contact.phone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(text)}` })
      if (b.contact?.email) {
        links.push({
          label: 'Open the email',
          href: `mailto:${b.contact.email}?subject=${encodeURIComponent("Your St. Kevin's booking request")}&body=${encodeURIComponent(text)}`,
        })
      }
      setMessage({ good: true, text: `The slot is free again. Now let ${b.contact?.name ?? 'them'} know. The message is ready to send:`, links })
    })
  }

  const contactLine = (b: AdminBooking) =>
    b.contact && (
      <p className="text-sm text-coal-600 mt-1">
        {b.contact.name} · <a className="underline" href={`tel:${b.contact.phone}`}>{b.contact.phone}</a>
        {b.contact.email && <> · <a className="underline break-all" href={`mailto:${b.contact.email}`}>{b.contact.email}</a></>}
        {b.contact.notes && <span className="block mt-1">“{b.contact.notes}”</span>}
      </p>
    )

  return (
    <div>
      <PageHeader title="Manage bookings" />
      <div className="mx-auto max-w-4xl px-4 py-10">
        <div className="flex flex-wrap gap-3 mb-6">
          <button className={dark} onClick={() => { setAdding(!adding); setMoving(null) }}>{adding ? 'Close' : 'Add a club booking'}</button>
          <button className={light} disabled={busy} onClick={() => void load(passcode)}>Refresh</button>
          <a className={light} href="#/bookings">Public calendar</a>
          <button
            className={`${light} ml-auto`}
            onClick={() => {
              sessionStorage.removeItem(KEY)
              setPasscode('')
              setTyped('')
              setData(null)
            }}
          >
            Sign out
          </button>
        </div>

        {message && (
          <p role="status" className={`mb-6 rounded-lg p-4 font-semibold ${message.good ? 'bg-emerald-50 text-emerald-900' : 'bg-club-50 text-club-800'}`}>
            {message.text}
            {message.links && (
              <span className="mt-3 flex flex-wrap gap-2">
                {message.links.map((l) => <a key={l.label} href={l.href} className={dark}>{l.label}</a>)}
              </span>
            )}
          </p>
        )}
        {!data.payments && (
          <p className="mb-6 rounded-lg p-4 bg-coal-50 text-sm text-coal-700">
            Card payments aren’t set up yet, so outside hire arrives here as a request. Arrange payment before you approve it.
          </p>
        )}

        {adding && <AddForm spaces={spaces} busy={busy} onSave={(v) => act({ action: 'admin-add', ...v }, () => 'Added to the calendar.').then((ok) => ok && setAdding(false))} />}

        <h2 className="font-display text-xl uppercase mb-3">Waiting for approval ({requests.length})</h2>
        {requests.length === 0 && <p className="text-coal-500">Nothing to approve.</p>}
        <ul className="space-y-3">
          {requests.map((b) => {
            const series = b.seriesId ? pending.filter((x) => x.seriesId === b.seriesId) : [b]
            const already = b.kind === 'member' ? (perWeek.get(`${b.label}|${monday(b.date)}`) ?? 0) : 0
            return (
              <li key={b.id} className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                <p className="font-bold">{b.kind === 'member' ? b.label : `Outside hire: ${b.label}`}</p>
                <p>
                  {b.facility}, {niceDate(b.date)}, {b.start}–{b.end}
                  {series.length > 1 && <strong> · weekly, {series.length} dates until {niceDate(series.at(-1)!.date)}</strong>}
                </p>
                {contactLine(b)}
                {already > 0 && (
                  <p className="text-sm font-semibold text-amber-900 mt-1">
                    {b.label} already {already === 1 ? 'has 1 slot' : `have ${already} slots`} that week.
                  </p>
                )}
                <div className="flex flex-wrap gap-2 mt-3">
                  <button
                    disabled={busy}
                    className={dark}
                    onClick={() => void act({ action: 'admin-approve', id: b.id, series: series.length > 1 }, () => `Approved.${tell(b)}`)}
                  >
                    Approve{series.length > 1 && ` all ${series.length}`}
                  </button>
                  <button disabled={busy} className={light} onClick={() => remove(b, series.length > 1, 'Decline')}>Decline</button>
                  {b.kind === 'member' && (
                    <button disabled={busy} className={light} onClick={() => notAMember(b, series.length > 1)}>Not a member</button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>

        <h2 className="font-display text-xl uppercase mt-12 mb-3">Coming up</h2>
        {rest.length === 0 && <p className="text-coal-500">No bookings yet.</p>}
        <ul className="divide-y divide-coal-100">
          {rest.map((b) => (
            <li key={b.id} className="py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold">
                    {niceDate(b.date)}, {b.start}–{b.end} · {b.facility}
                  </p>
                  <p>
                    {b.kind === 'hire' ? `Outside hire: ${b.label}` : b.label}
                    {b.paidCents ? <strong className="text-emerald-800"> · Paid {euro(b.paidCents / 100)}</strong> : null}
                    {b.status === 'awaiting-payment' && <strong className="text-amber-800"> · Paying now</strong>}
                  </p>
                  {contactLine(b)}
                </div>
                {b.status === 'confirmed' && (
                  <div className="flex flex-wrap gap-2">
                    <button disabled={busy} className={light} onClick={() => { setMoving(moving?.id === b.id ? null : b); setAdding(false) }}>Move</button>
                    <button disabled={busy} className={light} onClick={() => remove(b, false, 'Cancel')}>Cancel</button>
                    {b.seriesId && rest.some((x) => x.seriesId === b.seriesId && x.date > b.date) && (
                      <button disabled={busy} className={light} onClick={() => remove(b, true, 'Cancel')}>Cancel this and later weeks</button>
                    )}
                  </div>
                )}
              </div>
              {moving?.id === b.id && (
                <form
                  className="mt-4 grid gap-4 sm:grid-cols-4 items-end"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const { id, facility, date, start, end } = moving
                    void act({ action: 'admin-move', id, facility, date, start, end }, () => `Moved.${tell(b)}`).then((ok) => ok && setMoving(null))
                  }}
                >
                  <SlotFields
                    facilities={spaces}
                    value={moving}
                    onChange={(v) => setMoving({ ...moving, ...v, end: v.end > v.start ? v.end : clock(minutes(v.start) + 30) })}
                  />
                  <button disabled={busy} className={`${dark} sm:col-span-4 sm:justify-self-start`}>Save new time</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function AddForm({ spaces, busy, onSave }: { spaces: string[]; busy: boolean; onSave: (v: Record<string, unknown>) => void }) {
  const [slot, setSlot] = useState({ facility: spaces[0], date: addDays(iso(new Date()), 1), start: '19:00', end: '20:00' })
  const [label, setLabel] = useState('')
  const [weeks, setWeeks] = useState(1)
  const [skipClashes, setSkip] = useState(false)
  return (
    <form
      className="mb-10 rounded-xl border border-coal-200 p-5 grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ ...slot, label, weeks, skipClashes })
      }}
    >
      <div className="sm:col-span-2">
        <Field label="What is it? (everyone will see this)">
          <input required maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. U12 Boys training, or Pitch closed" className={field} />
        </Field>
      </div>
      <SlotFields facilities={spaces} value={slot} onChange={(v) => setSlot({ ...v, end: v.end > v.start ? v.end : clock(minutes(v.start) + 30) })} />
      <Field label="Repeat">
        <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={field}>
          <option value={1}>Just this once</option>
          {Array.from({ length: 15 }, (_, i) => i + 2).map((w) => <option key={w} value={w}>Every week for {w} weeks</option>)}
        </select>
      </Field>
      {weeks > 1 && (
        <label className="flex items-center gap-2 text-sm font-semibold sm:self-end sm:pb-3">
          <input type="checkbox" checked={skipClashes} onChange={(e) => setSkip(e.target.checked)} className="h-5 w-5 accent-club-700" />
          Skip weeks that are already taken
        </label>
      )}
      <button disabled={busy} className={`${dark} sm:col-span-2 sm:justify-self-start`}>Add booking</button>
    </form>
  )
}
