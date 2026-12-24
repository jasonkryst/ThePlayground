import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  normalizeGaId,
  isValidGaId,
  GA_CONFIG,
  GA_CONSENT_DEFAULTS,
  GA_SCRIPT_ID,
  gaScriptUrl,
  loadGoogleAnalytics,
  trackPageView,
} from '../analytics'

// SEC-10 (issue #285) and SEC-11 (issue #286), 2026-12-24 audit.

describe('normalizeGaId / isValidGaId (SEC-11: validate, do not just sanitize)', () => {
  it.each([
    ['G-ABC1234567', 'G-ABC1234567'],
    ['  G-ABC1234567  ', 'G-ABC1234567'],
    ['g-abc1234567', 'G-ABC1234567'], // pasted lower-case is accepted and upper-cased
    ['G-1234', 'G-1234'],
    ['G-ABCDEFGHIJKLMNOP', 'G-ABCDEFGHIJKLMNOP'], // 16 characters after the prefix
  ])('accepts the GA4 measurement ID %j → %j', (raw, expected) => {
    expect(normalizeGaId(raw)).toBe(expected)
    expect(isValidGaId(raw)).toBe(true)
  })

  it.each([
    ['GTM-ABC1234', 'a Tag Manager container (arbitrary third-party-configured tags)'],
    ['AW-123456789', 'a Google Ads conversion tag'],
    ['DC-1234567', 'a Floodlight / Campaign Manager tag'],
    ['UA-12345-1', 'a retired Universal Analytics property'],
    ['G-ABC', 'too short'],
    ['G-ABCDEFGHIJKLMNOPQ', 'too long (17 characters)'],
    ['G-ABC_123', 'an underscore'],
    ['G-ABC-123', 'an extra dash'],
    ['G-ABC123&l=evil', 'a query-string break-out'],
    ['G-ABC123"><script>', 'markup'],
    ['G-ABC123\nG-DEF456', 'an embedded newline'],
    ['G-ÀBC1234', 'a non-ASCII letter'],
    ['', 'empty'],
    ['   ', 'whitespace only'],
  ])('negative: rejects %j (%s)', raw => {
    expect(normalizeGaId(raw)).toBe('')
    expect(isValidGaId(raw)).toBe(false)
  })

  it.each([null, undefined, 42, {}, ['G-ABC1234']])('negative: rejects the non-string value %j without throwing', raw => {
    expect(normalizeGaId(raw)).toBe('')
    expect(isValidGaId(raw)).toBe(false)
  })
})

describe('gaScriptUrl', () => {
  it('builds the gtag.js URL for a valid ID', () => {
    expect(gaScriptUrl('G-ABC1234567')).toBe('https://www.googletagmanager.com/gtag/js?id=G-ABC1234567')
  })

  it('negative: refuses to build a URL for an invalid ID', () => {
    expect(gaScriptUrl('GTM-ABC1234')).toBeNull()
    expect(gaScriptUrl('')).toBeNull()
  })

  it('always targets the single host the CSP allowlists', () => {
    expect(new URL(gaScriptUrl('G-ABC1234567')).origin).toBe('https://www.googletagmanager.com')
  })
})

describe('GA_CONFIG / GA_CONSENT_DEFAULTS (SEC-10: child-directed privacy defaults)', () => {
  it('disables the automatic page_view (the router sends one per navigation instead; no double count)', () => {
    expect(GA_CONFIG.send_page_view).toBe(false)
  })

  it('disables Google signals and ad personalisation', () => {
    expect(GA_CONFIG.allow_google_signals).toBe(false)
    expect(GA_CONFIG.allow_ad_personalization_signals).toBe(false)
  })

  it('denies every consent-mode storage/ads purpose, so gtag sets no cookies and sends cookieless pings', () => {
    expect(GA_CONSENT_DEFAULTS).toEqual({
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    })
  })

  it('negative: the exported defaults are frozen, so no caller can loosen them at runtime', () => {
    expect(Object.isFrozen(GA_CONFIG)).toBe(true)
    expect(Object.isFrozen(GA_CONSENT_DEFAULTS)).toBe(true)
  })
})

describe('loadGoogleAnalytics', () => {
  beforeEach(() => {
    document.getElementById(GA_SCRIPT_ID)?.remove()
    delete window.dataLayer
    delete window.gtag
  })

  it('injects exactly one async gtag.js script for a valid ID', () => {
    expect(loadGoogleAnalytics('G-ABC1234567')).toBe(true)
    const scripts = document.querySelectorAll(`script#${GA_SCRIPT_ID}`)
    expect(scripts).toHaveLength(1)
    expect(scripts[0].src).toBe('https://www.googletagmanager.com/gtag/js?id=G-ABC1234567')
    expect(scripts[0].async).toBe(true)
  })

  it('sets consent defaults BEFORE config, so the very first hit is already cookieless', () => {
    loadGoogleAnalytics('G-ABC1234567')
    const calls = window.dataLayer.map(args => [...args])
    const consentIndex = calls.findIndex(([cmd, action]) => cmd === 'consent' && action === 'default')
    const configIndex = calls.findIndex(([cmd]) => cmd === 'config')
    expect(consentIndex).toBeGreaterThanOrEqual(0)
    expect(configIndex).toBeGreaterThan(consentIndex)
    expect(calls[consentIndex][2]).toEqual(GA_CONSENT_DEFAULTS)
  })

  it('configures the property with the privacy-safe GA_CONFIG', () => {
    loadGoogleAnalytics('G-ABC1234567')
    const config = window.dataLayer.map(args => [...args]).find(([cmd]) => cmd === 'config')
    expect(config).toEqual(['config', 'G-ABC1234567', { ...GA_CONFIG }])
  })

  it('normalises the ID before use (whitespace / lower-case)', () => {
    loadGoogleAnalytics('  g-abc1234567 ')
    expect(document.getElementById(GA_SCRIPT_ID).src).toContain('id=G-ABC1234567')
  })

  it('is idempotent: a second call injects no second script and re-runs no config', () => {
    loadGoogleAnalytics('G-ABC1234567')
    const before = window.dataLayer.length
    expect(loadGoogleAnalytics('G-ABC1234567')).toBe(false)
    expect(document.querySelectorAll(`script#${GA_SCRIPT_ID}`)).toHaveLength(1)
    expect(window.dataLayer.length).toBe(before)
  })

  it.each(['GTM-ABC1234', 'AW-123456789', '', 'G-ABC123&l=evil', null])(
    'negative: loads nothing at all for the invalid ID %j (no script, no gtag, no dataLayer)',
    raw => {
      expect(loadGoogleAnalytics(raw)).toBe(false)
      expect(document.getElementById(GA_SCRIPT_ID)).toBeNull()
      expect(window.gtag).toBeUndefined()
      expect(window.dataLayer).toBeUndefined()
    }
  )
})

describe('trackPageView', () => {
  beforeEach(() => {
    window.gtag = vi.fn()
  })

  it('sends a page_view carrying only the route path and a query/hash-free location', () => {
    trackPageView('/game/animal-sounds', 'https://play.example.com')
    expect(window.gtag).toHaveBeenCalledWith('event', 'page_view', {
      page_path: '/game/animal-sounds',
      page_location: 'https://play.example.com/game/animal-sounds',
    })
  })

  it('negative: never forwards a query string or hash, even if one is passed in the path', () => {
    trackPageView('/parent?child=Ava#scores', 'https://play.example.com')
    const [, , params] = window.gtag.mock.calls[0]
    expect(params.page_path).toBe('/parent')
    expect(params.page_location).toBe('https://play.example.com/parent')
    expect(JSON.stringify(params)).not.toMatch(/Ava|scores/)
  })

  it('negative: is a no-op (does not throw) when gtag has not been loaded', () => {
    delete window.gtag
    expect(() => trackPageView('/', 'https://play.example.com')).not.toThrow()
  })
})
