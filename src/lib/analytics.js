// Opt-in Google Analytics 4 loader (off unless a parent enters a Measurement
// ID on the Admin page). Hardened by the 2026-12-24 security audit:
//
// - SEC-11 (issue #286): the stored ID is *validated* as a GA4 Measurement
//   ID, not merely stripped of unsafe characters. The previous sanitizer let
//   any [A-Za-z0-9_-] token through, so `GTM-…`, `AW-…` or `DC-…` IDs made
//   Google serve a different, third-party-configured tag payload that would
//   run on this origin with full read access to localStorage (child's name,
//   parental-lock PIN, scores).
// - SEC-10 (issue #285): child-directed privacy defaults. Consent mode denies
//   every storage/ads purpose before the first hit (so gtag.js sets no
//   cookies and sends cookieless pings), Google signals and ad
//   personalisation are off, and the automatic page_view is disabled so the
//   router's own page_view isn't double-counted. Page views carry only the
//   route path, never a query string or hash.

/** GA4 Measurement IDs: `G-` followed by 4–16 upper-case letters/digits. */
const GA4_MEASUREMENT_ID = /^G-[A-Z0-9]{4,16}$/

export const GA_SCRIPT_ID = 'ga-script'
const GA_SCRIPT_ORIGIN = 'https://www.googletagmanager.com'

export const GA_CONSENT_DEFAULTS = Object.freeze({
  analytics_storage: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
})

export const GA_CONFIG = Object.freeze({
  send_page_view: false,
  allow_google_signals: false,
  allow_ad_personalization_signals: false,
})

/** Trimmed, upper-cased Measurement ID if it is a valid GA4 ID, else ''. */
export function normalizeGaId(raw) {
  if (typeof raw !== 'string') return ''
  const candidate = raw.trim().toUpperCase()
  return GA4_MEASUREMENT_ID.test(candidate) ? candidate : ''
}

export function isValidGaId(raw) {
  return normalizeGaId(raw) !== ''
}

/** gtag.js URL for a valid ID, or null (never builds a URL from an invalid one). */
export function gaScriptUrl(raw) {
  const id = normalizeGaId(raw)
  return id ? `${GA_SCRIPT_ORIGIN}/gtag/js?id=${id}` : null
}

/**
 * Inject gtag.js once for a valid ID. Returns true if it loaded now, false if
 * the ID is invalid or GA was already loaded. An invalid ID touches nothing
 * (no script element, no window.gtag, no window.dataLayer).
 */
export function loadGoogleAnalytics(raw, doc = document, win = window) {
  const id = normalizeGaId(raw)
  if (!id || doc.getElementById(GA_SCRIPT_ID)) return false

  win.dataLayer = win.dataLayer || []
  // gtag.js only recognises commands pushed as `arguments` objects.
  win.gtag = function gtag() { win.dataLayer.push(arguments) }
  win.gtag('consent', 'default', { ...GA_CONSENT_DEFAULTS })
  win.gtag('js', new Date())
  win.gtag('config', id, { ...GA_CONFIG })

  const script = doc.createElement('script')
  script.id = GA_SCRIPT_ID
  script.async = true
  script.src = gaScriptUrl(id)
  doc.head.appendChild(script)
  return true
}

/** Send a page_view carrying only the route path (query string and hash stripped). */
export function trackPageView(pathname, origin = window.location.origin, win = window) {
  if (typeof win.gtag !== 'function') return
  const path = String(pathname).split(/[?#]/)[0]
  win.gtag('event', 'page_view', { page_path: path, page_location: `${origin}${path}` })
}
