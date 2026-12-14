import { day } from './model'

export function parseDate(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return
  const [year, month, date] = value.split('-').map(Number)
  const parsed = new Date(year, month - 1, date, 12)
  if (day(parsed) === value) return parsed
}

// Construct each local calendar date independently so DST cannot move a cell to another day.
export function monthDays(year: number, month: number) {
  const start = new Date(year, month, 1, 12)
  const offset = (start.getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(year, month, 1 - offset + i, 12)
    return { value: day(date), number: date.getDate(), outside: date.getMonth() !== month }
  })
}

export function shiftMonth(date: Date, delta: number) {
  const y = date.getFullYear(),
    m = date.getMonth() + delta
  const last = new Date(y, m + 1, 0, 12).getDate()
  return new Date(y, m, Math.min(date.getDate(), last), 12)
}
