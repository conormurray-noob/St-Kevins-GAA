// Talks to the booking API (netlify/functions/bookings.ts)
import { useCallback, useEffect, useState } from 'react'

export const API = '/api/bookings'
export const OPEN_HOUR = 8
export const CLOSE_HOUR = 22

export interface Slot {
  id: string
  facility: string
  date: string
  start: string
  end: string
  type: 'booked' | 'pending' | 'match'
  label: string
}

export interface BookableFacility {
  name: string
  hirePerHour: number | null
}

export interface Availability {
  enabled: boolean
  payments: boolean
  facilities: BookableFacility[]
  groups: string[]
  slots: Slot[]
}

export class ApiError extends Error {
  details?: { clashes?: string[]; free?: number }
  constructor(message: string, details?: ApiError['details']) {
    super(message)
    this.details = details
  }
}

export async function post<T>(body: Record<string, unknown>): Promise<T> {
  let r: Response
  try {
    r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new ApiError('No connection. Please check your internet and try again.')
  }
  const data = await r.json().catch(() => ({ error: 'Something went wrong. Please try again.' }))
  if (!r.ok) throw new ApiError(data.error ?? 'Something went wrong. Please try again.', data.details)
  return data as T
}

// "off" covers both "not switched on yet" and "can't be reached": either way the
// page falls back to booking by email.
export function useAvailability(from: string, to: string) {
  const [state, setState] = useState<'loading' | 'on' | 'off'>('loading')
  const [data, setData] = useState<Availability | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    fetch(`${API}?from=${from}&to=${to}`)
      .then((r) => (r.ok ? (r.json() as Promise<Availability>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        if (!live) return
        if (d.enabled) setData(d)
        setState(d.enabled ? 'on' : 'off')
      })
      .catch(() => {
        // keep showing what we have if a later refresh fails
        if (live) setState((s) => (s === 'on' ? s : 'off'))
      })
    return () => {
      live = false
    }
  }, [from, to, version])

  const refresh = useCallback(() => setVersion((v) => v + 1), [])
  return { state, data, refresh }
}

export function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const parse = (date: string) => new Date(`${date}T12:00:00`)
export function addDays(date: string, n: number): string {
  const d = parse(date)
  d.setDate(d.getDate() + n)
  return iso(d)
}
export function monday(date: string): string {
  return addDays(date, -((parse(date).getDay() + 6) % 7))
}
export const niceDate = (date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  parse(date).toLocaleDateString('en-IE', opts)

export const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

// Booking lengths in minutes. The first four are buttons, the rest sit under "Longer".
export const LENGTHS = [30, 60, 90, 120]
export const LONGER = [150, 180, 210, 240]

// The lengths that fit before the next booking or closing time
export function lengthsThatFit(slots: Slot[], at: { facility: string; date: string; start: string }): number[] {
  const from = minutes(at.start)
  const next = slots
    .filter((s) => s.facility === at.facility && s.date === at.date && minutes(s.end) > from)
    .reduce((min, s) => Math.min(min, minutes(s.start)), CLOSE_HOUR * 60)
  return [...LENGTHS, ...LONGER].filter((d) => from + d <= next)
}

export const euro = (n: number) => `€${Number.isInteger(n) ? n : n.toFixed(2)}`

// Emails the club through Netlify Forms, so nobody has to keep checking the admin page
export function notifyClub(fields: Record<string, string>) {
  if (['localhost', '127.0.0.1'].includes(window.location.hostname)) return
  fetch('/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ 'form-name': 'booking-request', ...fields }).toString(),
  }).catch(() => {})
}
