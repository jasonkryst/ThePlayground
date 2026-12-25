// Calendar-date helpers. Score records carry a `date` string (YYYY-MM-DD)
// meant to be the *player's* calendar day. Two traps this module exists to
// avoid:
//
// - Cutting `new Date().toISOString()` down to YYYY-MM-DD gives the UTC day, already
//   tomorrow for a US evening session (after 6pm in Chicago), so a game
//   played Tuesday night was recorded, charted and bucketed as Wednesday.
// - `new Date('YYYY-MM-DD')` parses as UTC midnight; formatting that in local
//   time west of UTC shows the *previous* day ("12/22" for 2026-12-23).

const pad = n => String(n).padStart(2, '0')

/** YYYY-MM-DD for the given instant in the user's own timezone. */
export function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const formatters = {}
function shortDateFormatter(locale) {
  if (!formatters[locale]) {
    // timeZone UTC pairs with the `T00:00:00Z` parse below, so the stored
    // calendar day is shown exactly as written, in every timezone.
    formatters[locale] = new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric', timeZone: 'UTC' })
  }
  return formatters[locale]
}

/** Locale-aware short label (e.g. "12/23", "23.12") for a stored YYYY-MM-DD string. */
export function formatCalendarDate(dateStr, locale = 'en') {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return ''
  const d = new Date(`${dateStr}T00:00:00Z`)
  // Reject impossible dates (e.g. 2026-13-45) that Date would roll over.
  const [y, m, day] = dateStr.split('-').map(Number)
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() !== y || d.getUTCMonth() + 1 !== m || d.getUTCDate() !== day) return ''
  return shortDateFormatter(locale).format(d)
}
