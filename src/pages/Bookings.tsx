import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays, iso, monday, niceDate, notifyClub, post, useAvailability } from '../bookings'
import BookingCalendar, { type Choice } from '../components/BookingCalendar'
import BookingForm from '../components/BookingForm'
import BookingRequest from '../components/BookingRequest'
import { PageHeader } from '../components/ui'
import { facilities, facilitiesIntro } from '../content'

interface Payment {
  status: 'checking' | 'confirmed' | 'open' | 'released' | 'error' | 'pending'
  facility?: string
  date?: string
  start?: string
  end?: string
}

// Stripe sends people back to /?booking=<id>#/bookings
function usePaymentReturn(onSettled: (p: Payment) => void): Payment | null {
  const [payment, setPayment] = useState<Payment | null>(() =>
    new URLSearchParams(window.location.search).has('booking') ? { status: 'checking' } : null,
  )
  const started = useRef(false)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const id = q.get('booking')
    if (!id || started.current) return
    started.current = true
    post<Payment>({ action: 'payment-status', id, cancelled: q.has('cancelled') })
      .then((p) => {
        setPayment(p)
        onSettled(p)
        // Keep the booking in the address while it's unfinished, so a refresh checks again
        if (p.status !== 'open') window.history.replaceState(null, '', `${window.location.pathname}#/bookings`)
        if (p.status === 'confirmed') {
          notifyClub({
            name: 'Paid online booking',
            contact: 'See the bookings admin page',
            facility: p.facility ?? '',
            date: p.date ?? '',
            time: `${p.start}–${p.end}`,
            notes: `Paid by card, nothing to approve. Details: ${window.location.origin}/#/bookings-admin`,
          })
        }
      })
      .catch(() => setPayment({ status: 'error' }))
  }, [onSettled])
  return payment
}

function PaymentNotice({ payment }: { payment: Payment }) {
  const slot = payment.date && `${payment.facility}, ${niceDate(payment.date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${payment.start}–${payment.end}`
  const good = payment.status === 'confirmed'
  return (
    <div role="status" className={`mb-8 rounded-2xl p-6 ${good ? 'bg-emerald-50 border border-emerald-300' : 'bg-amber-50 border border-amber-300'}`}>
      <h2 className="font-display text-xl uppercase">
        {
          {
            checking: 'Checking your payment…',
            confirmed: 'You’re booked',
            open: 'Payment not finished',
            pending: 'Request sent',
            released: 'Booking cancelled',
            error: 'We couldn’t check your payment',
          }[payment.status]
        }
      </h2>
      <p className="mt-1 text-coal-700">
        {good && `${slot}. Your payment went through. Take a screenshot of this page for your records.`}
        {payment.status === 'released' && 'No payment was taken and the slot is free again.'}
        {payment.status === 'open' && 'The slot is still held for a short while. If you paid, refresh this page in a minute.'}
        {payment.status === 'error' && 'Please refresh this page. If you were charged, your booking is safe. Contact the club if this keeps happening.'}
      </p>
    </div>
  )
}

function FacilityCards() {
  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {facilities.map((f) => (
        <div key={f.name} className="rounded-xl border border-coal-100 p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-bold">{f.name}</h3>
            <span className="text-sm font-bold text-club-700 text-right">{f.rate}</span>
          </div>
          <p className="text-sm text-coal-600 mt-1">{f.description}</p>
          {f.note && <p className="text-sm text-coal-500 mt-1">{f.note}</p>}
        </div>
      ))}
    </div>
  )
}

export default function Bookings() {
  const [date, setDate] = useState(() => iso(new Date()))
  const [facility, setFacility] = useState<string | null>(null)
  const [choice, setChoice] = useState<Choice | null>(null)
  const [duration, setDuration] = useState(60)
  const from = monday(date)
  const { state, data, refresh } = useAvailability(from, addDays(from, 6))
  const settled = useCallback(
    (p: Payment) => {
      if (p.status === 'confirmed' && p.date) setDate(p.date)
      refresh()
    },
    [refresh],
  )
  const payment = usePaymentReturn(settled)
  const panel = useRef<HTMLDivElement>(null)

  // On a phone the form sits under the calendar, so bring it into view
  useEffect(() => {
    if (choice) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [choice])

  const chosen = choice && data?.facilities.find((f) => f.name === choice.facility)

  return (
    <div>
      <PageHeader title="Facilities & Bookings" subtitle={facilitiesIntro} />
      <div className="mx-auto max-w-7xl px-4 py-10 md:py-14">
        {payment && <PaymentNotice payment={payment} />}

        {state === 'loading' && <p className="text-coal-500 py-20 text-center">Loading the calendar…</p>}

        {state === 'on' && data && (
          <div className="grid gap-8 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_26rem] items-start">
            <BookingCalendar
              facilities={data.facilities.map((f) => f.name)}
              slots={data.slots}
              date={date}
              facility={facility}
              choice={choice}
              duration={duration}
              onDate={setDate}
              onFacility={setFacility}
              onPick={setChoice}
            />
            <div ref={panel} className="lg:sticky lg:top-24 scroll-mt-24 rounded-2xl border border-coal-200 p-5 md:p-6">
              {choice && chosen ? (
                <BookingForm
                  key={`${choice.facility}${choice.date}${choice.start}`}
                  choice={choice}
                  facility={chosen}
                  payments={data.payments}
                  groups={data.groups}
                  slots={data.slots}
                  duration={duration}
                  onDuration={setDuration}
                  onDone={refresh}
                  onClose={() => setChoice(null)}
                />
              ) : (
                <>
                  <h2 className="font-display text-xl uppercase">Book a slot</h2>
                  <p className="mt-2 text-coal-600">Tap a free time on the calendar to start.</p>
                  <dl className="mt-4 space-y-3 text-sm">
                    <div>
                      <dt className="font-bold">Club activities</dt>
                      <dd className="text-coal-600">For St. Kevin’s teams and groups.</dd>
                    </div>
                    <div>
                      <dt className="font-bold">Outside groups</dt>
                      <dd className="text-coal-600">
                        {data.payments
                          ? 'Pay by card for the astro and you’re booked straight away. Other spaces are priced on request.'
                          : 'Send a request and the club will confirm the slot and the price.'}
                      </dd>
                    </div>
                  </dl>
                </>
              )}
            </div>
          </div>
        )}

        {state === 'off' && (
          <>
            <h2 className="font-display text-2xl uppercase mb-5">Request a booking</h2>
            <BookingRequest />
          </>
        )}

        <h2 className="font-display text-2xl uppercase mt-14 mb-5">Our facilities</h2>
        <FacilityCards />
        {state === 'on' && (
          <p className="mt-10 text-sm text-coal-500">
            Looking after bookings for the club? <a href="#/bookings-admin" className="underline font-semibold">Manage bookings</a>
          </p>
        )}
      </div>
    </div>
  )
}
