import { BrowserRouter, Routes, Route, useParams, useNavigate, useLocation, Link } from 'react-router-dom'
import { Suspense, lazy, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import Dashboard from './components/Dashboard'
import AppShell from './components/AppShell'
import OrientationGate from './components/OrientationGate'
import ParentalLockGate from './components/ParentalLockGate'
import useSettings from './hooks/useSettings'
import { gameIconMap, resolveIcon } from './lib/gameIcons'
import { normalizeGaId, loadGoogleAnalytics, trackPageView } from './lib/analytics'
import i18n from './i18n'
import './components/GameLayout.css'

const manifestModules = import.meta.glob('./games/*/manifest.json', { eager: true })
const gameModules     = import.meta.glob('./games/*/index.jsx')

// Lazy — none of these three are needed to render the dashboard ('/'), so
// keeping them out of the main bundle (rather than a static import) removes
// their dependencies from the dashboard's critical rendering path. In
// particular ParentDashboard pulls in recharts, a large charting library
// only ever used on /parent; before this change it shipped in the same
// chunk the dashboard needed just to paint its own title (confirmed via
// Lighthouse CI: LCP element was the dashboard's <h1>, scoring 0.16/1 at
// 5.7s, well before this fix).
const AdminPage        = lazy(() => import('./admin/AdminPage'))
const ParentDashboard  = lazy(() => import('./parent/ParentDashboard'))
const KidsProgressPage = lazy(() => import('./kids/KidsProgressPage'))

const manifests = Object.values(manifestModules)
  .map(m => m.default ?? m)
  .map(manifest => ({ ...manifest, icon: resolveIcon(manifest, gameIconMap) }))

// A Map, not a plain object: the key comes straight from the URL
// (/game/:gameId), and a plain object would resolve inherited
// Object.prototype members ("constructor", "toString", "__proto__", …) as if
// they were games (SEC-12, issue #287).
const gameComponents = new Map(
  Object.entries(gameModules).map(([path, loader]) => {
    const match = path.match(/\.\/games\/([^/]+)\/index\.jsx/)
    if (!match) throw new Error(`Unexpected game module path: ${path}`)
    const id = match[1]
    return [id, lazy(loader)]
  })
)
const manifestsById = new Map(manifests.map(m => [m.id, m]))

// Opt-in GA4. All validation and privacy defaults live in src/lib/analytics.js
// (SEC-10 / SEC-11): an invalid or non-GA4 stored ID loads nothing at all.
function GoogleAnalytics() {
  const { settings } = useSettings()
  const location     = useLocation()
  const gaId         = normalizeGaId(settings.gaId)

  useEffect(() => {
    if (gaId) loadGoogleAnalytics(gaId)
  }, [gaId])

  useEffect(() => {
    if (gaId) trackPageView(location.pathname)
  }, [location.pathname, gaId])

  return null
}

function LocaleSync() {
  const { settings, loaded } = useSettings()

  useEffect(() => {
    if (!loaded || !settings.locale) return
    if (settings.locale !== i18n.language) {
      i18n.changeLanguage(settings.locale)
    }
  }, [loaded, settings.locale])

  return null
}

const VALID_THEMES = new Set(['light', 'dark', 'high-contrast'])

function ThemeSync() {
  const { settings, loaded } = useSettings()

  useEffect(() => {
    if (!loaded) return
    if (VALID_THEMES.has(settings.theme)) {
      document.documentElement.dataset.theme = settings.theme
    } else {
      delete document.documentElement.dataset.theme
    }
  }, [loaded, settings.theme])

  return null
}

// Shown when a /game/:gameId URL doesn't match any registered game, or when
// a completely unknown URL is visited (the catch-all * route). Both keep the
// AppShell chrome so the user can navigate home via the header (issue #208).
function NotFound() {
  const { t } = useTranslation()
  return (
    <div style={{ padding: 24, textAlign: 'center' }}>
      <h2 style={{ marginBottom: 12 }}>{t('common.notFoundHeading')}</h2>
      <p style={{ marginBottom: 20, color: 'var(--color-text-muted)' }}>{t('common.notFoundBody')}</p>
      <Link to="/" style={{ color: 'var(--color-aqua-dark)', fontWeight: 700 }}>
        {t('common.notFoundHome')}
      </Link>
    </div>
  )
}

function GameRoute() {
  const { gameId } = useParams()
  const navigate   = useNavigate()
  const { t }      = useTranslation()
  const Game       = gameComponents.get(gameId)
  const manifest   = manifestsById.get(gameId)

  if (!Game) return <div style={{ padding: 24 }}>{t('common.gameNotFound')}</div>

  return (
    <OrientationGate orientation={manifest?.orientation}>
      <Suspense fallback={<div style={{ padding: 24 }}>{t('common.loading')}</div>}>
        <Game onGameEnd={() => navigate('/')} />
      </Suspense>
    </OrientationGate>
  )
}

export default function App() {
  const { t } = useTranslation()
  return (
    <BrowserRouter>
      <GoogleAnalytics />
      <LocaleSync />
      <ThemeSync />
      <Routes>
        <Route element={<AppShell manifests={manifests} />}>
          <Route path="/"             element={<Dashboard manifests={manifests} />} />
          <Route path="/admin"        element={<ParentalLockGate><Suspense fallback={<div style={{ padding: 24 }}>{t('common.loading')}</div>}><AdminPage manifests={manifests} /></Suspense></ParentalLockGate>} />
          <Route path="/parent"       element={<ParentalLockGate><Suspense fallback={<div style={{ padding: 24 }}>{t('common.loading')}</div>}><ParentDashboard manifests={manifests} /></Suspense></ParentalLockGate>} />
          <Route path="/my-progress" element={<Suspense fallback={<div style={{ padding: 24 }}>{t('common.loading')}</div>}><KidsProgressPage manifests={manifests} /></Suspense>} />
          <Route path="/game/:gameId" element={<GameRoute />} />
          <Route path="*"             element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
