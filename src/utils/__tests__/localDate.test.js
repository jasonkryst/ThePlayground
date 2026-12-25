// Pin a timezone west of UTC before any Date is created, so these tests
// reproduce the bug class deterministically on any machine/CI runner:
// `toISOString()` dates and `new Date('YYYY-MM-DD')` (parsed as UTC
// midnight) are both off by one day for local evenings / local display.
process.env.TZ = 'America/Chicago'

import { describe, it, expect, afterEach } from 'vitest'
import { localDateString, formatCalendarDate } from '../localDate'

afterEach(() => { process.env.TZ = 'America/Chicago' })

describe('localDateString', () => {
  it('returns the local calendar day, not the UTC one (9pm Chicago on Dec 23 is already Dec 24 UTC)', () => {
    const evening = new Date('2026-12-24T03:00:00Z') // 21:00 CST, Dec 23
    expect(evening.toISOString().slice(0, 10)).toBe('2026-12-24') // the old, wrong behaviour
    expect(localDateString(evening)).toBe('2026-12-23')
  })

  it('returns the local day east of UTC too (Tokyo morning is still the previous UTC day)', () => {
    process.env.TZ = 'Asia/Tokyo'
    const morning = new Date('2026-12-23T22:00:00Z') // 07:00 JST, Dec 24
    expect(localDateString(morning)).toBe('2026-12-24')
  })

  it('zero-pads month and day', () => {
    expect(localDateString(new Date(2026, 0, 5, 12))).toBe('2026-01-05')
  })

  it('defaults to now', () => {
    const d = new Date()
    const expected = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    expect(localDateString()).toBe(expected)
  })

  it('handles the local midnight boundary exactly', () => {
    expect(localDateString(new Date(2026, 11, 23, 23, 59, 59, 999))).toBe('2026-12-23')
    expect(localDateString(new Date(2026, 11, 24, 0, 0, 0, 0))).toBe('2026-12-24')
  })
})

describe('formatCalendarDate', () => {
  it('shows the stored calendar day unchanged west of UTC (was "12/22" in Chicago)', () => {
    expect(formatCalendarDate('2026-12-23', 'en')).toBe('12/23')
  })

  it('shows the stored calendar day unchanged east of UTC', () => {
    process.env.TZ = 'Asia/Tokyo'
    expect(formatCalendarDate('2026-12-23', 'en')).toBe('12/23')
  })

  it.each([
    ['en', '12/23'],
    ['es', '23/12'],
    ['pl', '23.12'],
  ])('is locale-aware (%s → %s)', (locale, expected) => {
    expect(formatCalendarDate('2026-12-23', locale)).toBe(expected)
  })

  it('handles month/year boundaries without drifting', () => {
    expect(formatCalendarDate('2027-01-01', 'en')).toBe('1/1')
    expect(formatCalendarDate('2026-03-01', 'en')).toBe('3/1')
  })

  it('negative: returns an empty string for a missing or malformed date instead of "Invalid Date" or throwing', () => {
    for (const bad of [undefined, null, '', 'not-a-date', '2026-13-45']) {
      expect(formatCalendarDate(bad, 'en')).toBe('')
    }
  })
})
