// @vitest-environment node
//
// Score dates, "today", the Game of the Day and date-range presets are all
// the player's LOCAL calendar day (src/utils/localDate.js). Deriving a
// calendar day from toISOString() silently uses the UTC day instead, which
// is tomorrow for a US evening session. That was the root cause of the Parent
// Dashboard showing "12/22" for 2026-12-23 and of evening sessions being
// recorded under the next day. This guard keeps the pattern from returning.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(__dirname, '..')

// toISOString() followed by a date-only cut: .split('T')[0], .slice(0, 10), .substring(0, 10)
const UTC_CALENDAR_DAY = /toISOString\(\)\s*\.\s*(?:split\(\s*['"]T['"]\s*\)\s*\[\s*0\s*\]|slice\(\s*0\s*,\s*10\s*\)|substring\(\s*0\s*,\s*10\s*\))/

// dateRangeUtils' toDateStr only ever formats Dates it built itself from
// `${dateStr}T00:00:00Z` with UTC setters: pure calendar arithmetic, never "now".
const ALLOWED = new Set([path.join('utils', 'dateRangeUtils.js')])

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full)
    return /\.(jsx?|tsx?)$/.test(entry.name) && !/\.(test|stories)\./.test(entry.name) ? [full] : []
  })
}

describe('UTC_CALENDAR_DAY (validator)', () => {
  it.each([
    "new Date().toISOString().split('T')[0]",
    'new Date().toISOString().split("T")[0]',
    'd.toISOString().slice(0, 10)',
    'x.toISOString().substring(0,10)',
  ])('flags %s', code => expect(UTC_CALENDAR_DAY.test(code)).toBe(true))

  it.each([
    'new Date().toISOString()',
    'localDateString()',
    "str.split('T')[0]",
  ])('negative: does not flag %s', code => expect(UTC_CALENDAR_DAY.test(code)).toBe(false))
})

describe('no UTC-derived calendar days in application code', () => {
  const files = sourceFiles(SRC)

  it('scans a meaningful number of files (the check below is not vacuous)', () => {
    expect(files.length).toBeGreaterThan(50)
  })

  it('no source file derives a calendar day via toISOString() (use src/utils/localDate.js)', () => {
    const offenders = files
      .filter(f => !ALLOWED.has(path.relative(SRC, f)))
      .filter(f => UTC_CALENDAR_DAY.test(fs.readFileSync(f, 'utf8')))
      .map(f => path.relative(SRC, f))
    expect(offenders).toEqual([])
  })

  it('the one allowed exception still only formats internally-built UTC dates', () => {
    const text = fs.readFileSync(path.join(SRC, 'utils', 'dateRangeUtils.js'), 'utf8')
    expect(text).not.toMatch(/toDateStr\(\s*new Date\(\s*\)\s*\)/)
    expect(text).not.toMatch(/toDateStr\(\s*referenceDate\s*\)/)
  })
})
