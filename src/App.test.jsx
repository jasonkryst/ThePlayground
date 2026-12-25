import { render, waitFor, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import i18n from './i18n'
import App from './App'
import storage from './storage/index'

vi.mock('./storage/index', () => ({
  default: {
    getSettings: vi.fn().mockResolvedValue({ locale: 'en' }),
    saveSettings: vi.fn().mockResolvedValue(undefined),
    getScores: vi.fn().mockResolvedValue([]),
    addScore: vi.fn().mockResolvedValue(undefined),
    getBestStreaks: vi.fn().mockResolvedValue({}),
    saveBestStreaks: vi.fn().mockResolvedValue(undefined),
    getPersonalBests: vi.fn().mockResolvedValue({}),
    savePersonalBests: vi.fn().mockResolvedValue(undefined),
    getBadgeData: vi.fn().mockResolvedValue({ awards: {}, lifetimeQuestions: {} }),
    saveBadgeData: vi.fn().mockResolvedValue(undefined),
  },
  DEFAULT_SETTINGS: { locale: 'en' },
}))

describe('App — locale sync', () => {
  // Reset to a language distinct from the mocked settings locale ('en') so the
  // assertion below exercises a real (non-redundant) sync rather than being a
  // same-language no-op that LocaleSync's redundant-call guard would suppress.
  beforeEach(async () => { await i18n.changeLanguage('xx') })

  it('calls i18n.changeLanguage with the loaded settings locale', async () => {
    const spy = vi.spyOn(i18n, 'changeLanguage')
    render(<App />)
    await waitFor(() => expect(spy).toHaveBeenCalledWith('en'))
  })

  it('drives a Spanish locale end-to-end: changeLanguage + document.documentElement.lang', async () => {
    // App mounts several independent useSettings() consumers (GoogleAnalytics,
    // LocaleSync, and more via AppShell/Dashboard), each issuing its own
    // adapter.getSettings() call — mockResolvedValueOnce would only patch
    // whichever one happens to call first, not necessarily LocaleSync.
    storage.getSettings.mockResolvedValue({ locale: 'es' })
    const spy = vi.spyOn(i18n, 'changeLanguage')
    render(<App />)
    await waitFor(() => expect(spy).toHaveBeenCalledWith('es'))
    await waitFor(() => expect(document.documentElement.lang).toBe('es'))
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })

  it('drives a Polish locale end-to-end: changeLanguage + document.documentElement.lang', async () => {
    storage.getSettings.mockResolvedValue({ locale: 'pl' })
    const spy = vi.spyOn(i18n, 'changeLanguage')
    render(<App />)
    await waitFor(() => expect(spy).toHaveBeenCalledWith('pl'))
    await waitFor(() => expect(document.documentElement.lang).toBe('pl'))
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })

  it('syncs the whole app to a new locale after changing it in Admin, without a remount (issue #117)', async () => {
    const spy = vi.spyOn(i18n, 'changeLanguage')
    render(<App />)
    await waitFor(() => expect(spy).toHaveBeenCalledWith('en'))

    fireEvent.click(await screen.findByRole('link', { name: /settings/i }))
    fireEvent.change(await screen.findByLabelText(/language/i), { target: { value: 'es' } })

    await waitFor(() => expect(spy).toHaveBeenCalledWith('es'))
    await waitFor(() => expect(document.documentElement.lang).toBe('es'))
  })

  it('does not re-invoke changeLanguage when the selector is set to the locale already active', async () => {
    const spy = vi.spyOn(i18n, 'changeLanguage')
    render(<App />)
    await waitFor(() => expect(spy).toHaveBeenCalledWith('en'))
    spy.mockClear()

    fireEvent.click(await screen.findByRole('link', { name: /settings/i }))
    fireEvent.change(await screen.findByLabelText(/language/i), { target: { value: 'en' } })

    expect(spy).not.toHaveBeenCalled()
  })
})

describe('App — shell chrome', () => {
  it('renders the shared shell header and footer around the home page', async () => {
    render(<App />)
    expect(await screen.findByRole('link', { name: /the playground/i })).toBeInTheDocument()
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
  })
})

describe('App — theme sync', () => {
  it('sets data-theme to the persisted explicit theme', async () => {
    storage.getSettings.mockResolvedValue({ theme: 'dark' })
    render(<App />)
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'))
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })

  it('sets data-theme to high-contrast', async () => {
    storage.getSettings.mockResolvedValue({ theme: 'high-contrast' })
    render(<App />)
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('high-contrast'))
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })

  it('removes the data-theme attribute for the system setting (lets the CSS media query resolve it)', async () => {
    document.documentElement.dataset.theme = 'dark' // simulate a leftover from a previous explicit choice
    storage.getSettings.mockResolvedValue({ theme: 'system' })
    render(<App />)
    await waitFor(() => expect(document.documentElement.dataset.theme).toBeUndefined())
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })

  it('falls back to system (no attribute) for an unrecognized persisted value, without throwing', async () => {
    document.documentElement.dataset.theme = 'dark'
    storage.getSettings.mockResolvedValue({ theme: 'blorp' })
    expect(() => render(<App />)).not.toThrow()
    await waitFor(() => expect(document.documentElement.dataset.theme).toBeUndefined())
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })
})

// SEC-12 (issue #287, 2026-12-24 audit): `/game/:gameId` used to index a plain
// object, so inherited Object.prototype members ("constructor", "toString",
// "__proto__", …) passed the "is there a game?" check and were rendered as if
// they were game components (ErrorBoundary crash or "[object Object]").
describe('App — game route only resolves real games (SEC-12)', () => {
  beforeEach(() => { window.history.pushState({}, '', '/') })

  it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', '__defineGetter__', 'isPrototypeOf'])(
    'negative: /game/%s renders the "Game not found" view, not an inherited prototype member',
    async key => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
      window.history.pushState({}, '', `/game/${key}`)
      render(<App />)
      expect(await screen.findByText(i18n.t('common.gameNotFound'))).toBeInTheDocument()
      expect(screen.queryByText('[object Object]')).not.toBeInTheDocument()
      expect(errors).not.toHaveBeenCalled()
      errors.mockRestore()
    }
  )

  it('negative: an unknown but ordinary id also renders "Game not found"', async () => {
    window.history.pushState({}, '', '/game/no-such-game')
    render(<App />)
    expect(await screen.findByText(i18n.t('common.gameNotFound'))).toBeInTheDocument()
  })

  it('a real game id still resolves (the own-property check did not break routing)', async () => {
    window.history.pushState({}, '', '/game/animal-sounds')
    render(<App />)
    await waitFor(() => expect(screen.queryByText(i18n.t('common.gameNotFound'))).not.toBeInTheDocument())
  })
})

// SEC-10 / SEC-11 (issues #285 / #286): App wires the hardened loader in
// src/lib/analytics.js — no GA unless a *valid* GA4 ID is stored, consent
// denied before config, and exactly one page_view per navigation.
describe('App — Google Analytics wiring (SEC-10 / SEC-11)', () => {
  beforeEach(() => {
    document.getElementById('ga-script')?.remove()
    delete window.dataLayer
    delete window.gtag
    window.history.pushState({}, '', '/')
  })

  function dataLayerCalls() {
    return (window.dataLayer ?? []).map(args => [...args])
  }

  it('loads gtag.js for a valid GA4 ID with consent denied before config', async () => {
    storage.getSettings.mockResolvedValue({ locale: 'en', gaId: 'G-ABC1234567' })
    render(<App />)
    await waitFor(() => expect(document.getElementById('ga-script')).not.toBeNull())
    expect(document.getElementById('ga-script').src).toBe('https://www.googletagmanager.com/gtag/js?id=G-ABC1234567')
    const calls = dataLayerCalls()
    expect(calls.findIndex(([c]) => c === 'consent')).toBeLessThan(calls.findIndex(([c]) => c === 'config'))
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })

  it('sends exactly one page_view for the initial route (no automatic + manual double count)', async () => {
    storage.getSettings.mockResolvedValue({ locale: 'en', gaId: 'G-ABC1234567' })
    render(<App />)
    await waitFor(() => expect(dataLayerCalls().some(([c, e]) => c === 'event' && e === 'page_view')).toBe(true))
    const pageViews = dataLayerCalls().filter(([c, e]) => c === 'event' && e === 'page_view')
    expect(pageViews).toHaveLength(1)
    expect(pageViews[0][2].page_path).toBe('/')
    expect(dataLayerCalls().find(([c]) => c === 'config')[2].send_page_view).toBe(false)
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })

  it('sends one page_view per client-side navigation, path only', async () => {
    storage.getSettings.mockResolvedValue({ locale: 'en', gaId: 'G-ABC1234567' })
    render(<App />)
    fireEvent.click(await screen.findByRole('link', { name: /my progress/i }))
    await waitFor(() => {
      const paths = dataLayerCalls().filter(([c, e]) => c === 'event' && e === 'page_view').map(([, , p]) => p.page_path)
      expect(paths).toEqual(['/', '/my-progress'])
    })
    storage.getSettings.mockResolvedValue({ locale: 'en' })
  })

  it.each(['GTM-ABC1234', 'AW-123456789', 'UA-12345-1', 'G-ABC123&l=evil', '   '])(
    'negative: a stored non-GA4 ID %j loads no script and defines no gtag',
    async gaId => {
      storage.getSettings.mockResolvedValue({ locale: 'en', gaId })
      render(<App />)
      expect(await screen.findByRole('banner')).toBeInTheDocument()
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(document.getElementById('ga-script')).toBeNull()
      expect(window.gtag).toBeUndefined()
      storage.getSettings.mockResolvedValue({ locale: 'en' })
    }
  )

  it('negative: with no GA ID at all, nothing Google-related is touched', async () => {
    render(<App />)
    expect(await screen.findByRole('banner')).toBeInTheDocument()
    expect(document.getElementById('ga-script')).toBeNull()
    expect(window.dataLayer).toBeUndefined()
  })
})
