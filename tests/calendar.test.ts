import { expect, test } from 'vitest'
import { monthDays, parseDate, shiftMonth } from '../src/calendar'
import { day } from '../src/model'

test('只接受真实且完整的本地日期', () => {
  expect(day(parseDate('2024-02-29')!)).toBe('2024-02-29')
  for (const value of ['', '2024-1-02', '2025-02-29', '2023-13-01', '2025-04-31'])
    expect(parseDate(value)).toBeUndefined()
})
test('日历从周一开始，跨年时补齐前后日期', () => {
  const cells = monthDays(2024, 11)
  expect(cells[0]).toEqual({ number: 25, value: '2024-11-25', outside: true })
  expect(cells[41].value).toBe('2025-01-05')
  expect(cells.filter((c) => !c.outside)).toHaveLength(31)
})
test('按月或年切换时月末日期不会跳入下个月', () => {
  expect(day(shiftMonth(parseDate('2024-01-31')!, 1))).toBe('2024-02-29')
  expect(day(shiftMonth(parseDate('2024-02-29')!, 12))).toBe('2025-02-28')
})
