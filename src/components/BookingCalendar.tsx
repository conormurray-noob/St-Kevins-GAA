import { addDays, clock, CLOSE_HOUR, iso, lengthsThatFit, minutes, monday, niceDate, OPEN_HOUR, type Slot } from '../bookings'

export interface Choice {
  facility: string
  date: string
  start: string
}

const ROW = 24 // px per half hour
const ROWS = (CLOSE_HOUR - OPEN_HOUR) * 2

const STYLE: Record<Slot['type'], string> = {
  booked: 'bg-coal-800 text-white',
  match: 'bg-club-700 text-white',
  pending: 'bg-amber-100 text-amber-950 border border-dashed border-amber-500',
}

const shortName = (n: string) => n.replace('AstroTurf Pitch', 'Astro').replace(/^The /, '').replace(' Pitch', '')

export default function BookingCalendar({
  facilities,
  slots,
  date,
  facility,
  choice,
  duration,
  onDate,
  onFacility,
  onPick,
}: {
  facilities: string[]
  slots: Slot[]
  date: string
  facility: string | null // null = every space on one day; otherwise one space for the week
  choice: Choice | null
  duration: number // minutes
  onDate: (d: string) => void
  onFacility: (f: string | null) => void
  onPick: (c: Choice) => void
}) {
  const fits = choice ? lengthsThatFit(slots, choice) : []
  const chosenLength = fits.includes(duration) ? duration : (fits.at(-1) ?? 0)
  const now = new Date()
  const today = iso(now)
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday(date), i))
  const columns = facility
    ? week.map((d) => ({ key: d, top: niceDate(d, { weekday: 'short' }), sub: String(Number(d.slice(8))), date: d, facility }))
    : facilities.map((f) => ({ key: f, top: shortName(f), sub: '', date, facility: f }))

  const pill = (on: boolean) =>
    `shrink-0 px-3.5 py-2 rounded-lg text-sm font-bold transition-colors ${
      on ? 'bg-club-700 text-white' : 'bg-coal-50 text-coal-600 hover:bg-coal-100'
    }`

  return (
    <div>
      <div className="flex gap-2 overflow-x-auto pb-3" role="group" aria-label="Choose a space">
        <button className={pill(!facility)} aria-pressed={!facility} onClick={() => onFacility(null)}>All spaces</button>
        {facilities.map((f) => (
          <button key={f} className={pill(facility === f)} aria-pressed={facility === f} onClick={() => onFacility(f)}>
            {shortName(f)}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 mb-3">
        <button
          onClick={() => onDate(addDays(date, -7) < today ? today : addDays(date, -7))}
          disabled={monday(date) <= today}
          className="h-11 w-11 shrink-0 rounded-lg border border-coal-200 font-bold hover:border-club-700 disabled:opacity-30 disabled:hover:border-coal-200"
          aria-label="Previous week"
        >
          ←
        </button>
        <div className="flex-1 text-center font-display uppercase">
          {facility
            ? `${niceDate(week[0], { day: 'numeric', month: 'short' })} – ${niceDate(week[6], { day: 'numeric', month: 'short' })}`
            : niceDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
        <button
          onClick={() => onDate(addDays(date, 7))}
          className="h-11 w-11 shrink-0 rounded-lg border border-coal-200 font-bold hover:border-club-700"
          aria-label="Next week"
        >
          →
        </button>
      </div>

      {!facility && (
        <div className="grid grid-cols-7 gap-1 mb-4">
          {week.map((d) => {
            const past = d < today
            return (
              <button
                key={d}
                disabled={past}
                onClick={() => onDate(d)}
                aria-pressed={d === date}
                aria-label={niceDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}
                className={`py-2 rounded-lg text-center transition-colors ${
                  d === date ? 'bg-coal-950 text-white' : past ? 'text-coal-300' : 'bg-coal-50 hover:bg-coal-100'
                }`}
              >
                <span className="block text-[11px] font-semibold uppercase">{niceDate(d, { weekday: 'short' })}</span>
                <span className="block font-display">{Number(d.slice(8))}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1.5 mb-3 text-xs font-semibold text-coal-600">
        {(
          [
            ['bg-white border border-coal-300', 'Free: tap to book'],
            [STYLE.booked, 'Booked'],
            [STYLE.pending, 'Requested'],
            [STYLE.match, 'Match'],
          ] as const
        ).map(([c, text]) => (
          <span key={text} className="flex items-center gap-1.5">
            <span className={`h-3.5 w-3.5 rounded ${c}`} /> {text}
          </span>
        ))}
      </div>

      <div className="rounded-xl border border-coal-200 overflow-hidden bg-white">
        <div className="flex items-center bg-coal-950 text-white">
          <div className="w-11 shrink-0" />
          {columns.map((c) => (
            <div key={c.key} className="flex-1 min-w-0 text-center py-2 px-0.5 text-[11px] sm:text-xs font-bold uppercase">
              <span className="block leading-tight break-words">{c.top}</span>
              {c.sub && <span className="block">{c.sub}</span>}
            </div>
          ))}
        </div>
        <div className="flex" style={{ height: ROWS * ROW }}>
          <div className="w-11 shrink-0 relative">
            {Array.from({ length: ROWS / 2 }, (_, h) => (
              <span key={h} className="absolute right-1.5 text-[11px] tabular-nums text-coal-500" style={{ top: h * 2 * ROW + 2 }}>
                {clock((OPEN_HOUR + h) * 60)}
              </span>
            ))}
          </div>
          {columns.map((c) => (
            <div key={c.key} className="flex-1 min-w-0 relative border-l border-coal-100">
              {Array.from({ length: ROWS }, (_, i) => {
                const start = OPEN_HOUR * 60 + i * 30
                const past = c.date < today || (c.date === today && start <= nowMinutes)
                return (
                  <button
                    key={i}
                    disabled={past}
                    onClick={() => onPick({ facility: c.facility, date: c.date, start: clock(start) })}
                    aria-label={`Book ${c.facility}, ${niceDate(c.date)} at ${clock(start)}`}
                    className={`absolute inset-x-0 ${i % 2 ? 'border-b border-coal-200' : 'border-b border-coal-50'} ${
                      past ? 'bg-coal-50' : 'hover:bg-club-50'
                    }`}
                    style={{ top: i * ROW, height: ROW }}
                  />
                )
              })}
              {choice && chosenLength > 0 && choice.facility === c.facility && choice.date === c.date && (
                <div
                  className="absolute inset-x-0.5 rounded border-2 border-club-700 bg-club-100/80 px-1 text-[10px] sm:text-xs font-bold text-club-800 leading-tight overflow-hidden pointer-events-none"
                  style={{ top: ((minutes(choice.start) - OPEN_HOUR * 60) / 30) * ROW, height: (chosenLength / 30) * ROW }}
                >
                  {choice.start}–{clock(minutes(choice.start) + chosenLength)}
                </div>
              )}
              {slots
                .filter((s) => s.facility === c.facility && s.date === c.date)
                .map((s) => {
                  const top = ((minutes(s.start) - OPEN_HOUR * 60) / 30) * ROW
                  const height = ((minutes(s.end) - minutes(s.start)) / 30) * ROW
                  return (
                    <div
                      key={s.id}
                      title={`${s.start}–${s.end} ${s.label}`}
                      className={`absolute inset-x-px sm:inset-x-0.5 rounded px-0.5 sm:px-1 py-0.5 overflow-hidden text-[10px] tracking-tight sm:text-xs sm:tracking-normal leading-tight ${STYLE[s.type]}`}
                      style={{ top: top + 1, height: height - 2 }}
                    >
                      <span className="font-bold break-words">{s.label}</span>
                      {height > ROW * 1.5 && <span className="hidden sm:block tabular-nums opacity-80">{s.start}–{s.end}</span>}
                    </div>
                  )
                })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
