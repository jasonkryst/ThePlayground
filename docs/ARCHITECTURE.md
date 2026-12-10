# Architecture

How The Playground is put together, for contributors. To add a game, the step-by-step guide is [`ADDING_A_GAME.md`](ADDING_A_GAME.md); for tests, see [`TESTING.md`](TESTING.md).

## Project layout

```text
src/
├── App.jsx                    # Auto-discovery routing, GA loader, locale sync
├── index.css                  # Design system (CSS custom properties)
├── main.jsx                   # React entry point
│
├── components/                # Shared UI: AppShell (persistent header, route-aware footer + exit guard),
│                              #   ShellContext, Dashboard, GameCard, FeaturedGameCard, CategorySection,
│                              #   GameIntro, GameResults, QuizGameShell, GameChoiceGrid, MemoryBoard, Timer,
│                              #   StreakBadge, BadgeGallery, ScoreHistory, ManifestIcon, ExitConfirmDialog,
│                              #   LocaleSelector, ParentalLockGate, OrientationGate/OrientationGateContext/
│                              #   OrientationOverlay, ReplayButton, ResumePrompt, TagFilterBar
├── admin/
│   └── AdminPage.jsx          # Settings, game tags, badges (tabbed)
├── parent/
│   └── ParentDashboard.jsx    # Score/response-time charts, streak history, play calendar, missed items, raw session history
├── kids/
│   └── KidsProgressPage.jsx   # Kid-facing per-game stats + badges (/my-progress)
│
├── hooks/                     # useGameSession (quiz loop), useMemorySession (memory loop),
│                              #   useSettings, useScores, useBadges, useBestStreak, usePersonalBest,
│                              #   useSoundPlayer, useFocusOnMount, useFeaturedGame, useRecentlyPlayed, useGameTags,
│                              #   useParentalLockSession, useItemStats, useOrientation, useQuestionAudio,
│                              #   useSpeech, useFitTileSize, useHeaderHeightVar, useTagRowOverflow
├── lib/                       # badges.js (quiz badge catalog), confetti.js, soundLibrary.js, parentalLock.js
├── utils/                     # buildQueue, buildDeck, reinsertMissed, idealColumns, kidStats,
│                              #   dashboardUtils, dateRangeUtils, computeBadgeAwards,
│                              #   computeGameBadgeAwards, evaluatePersonalBest, evaluateMemoryPersonalBest,
│                              #   computeItemWeight, weightedShuffle, sessionResume
├── assets/
│   └── sounds/                # Shared sound library (animal mp3s and future effect sounds)
│
├── storage/
│   ├── adapter.js             # Interface definition + DEFAULT_SETTINGS (every stored shape documented here)
│   ├── localStorageAdapter.js # localStorage implementation
│   └── index.js               # Active adapter export (swap here for a backend)
│
├── i18n/
│   ├── en.json                # Core cross-cutting strings (common, dashboard, admin, ...)
│   ├── es.json                # Spanish translation, same structure as en.json
│   ├── pl.json                # Polish translation, same structure as en.json
│   └── index.js               # Merges en.json/es.json/pl.json + every game's i18n/*.json at startup
│
└── games/                     # One folder per game — animal-sounds, color-match, character-match,
    └── animal-memory-match/   #   character-match-bluey, fruit-veggie-id, emotions-match, number-tap,
                                #   animal-memory-match, sound-memory-match; drop a new folder to add one
        ├── manifest.json      # Game metadata (id, nameKey/descriptionKey, tags, version, optional gameType, orientation)
        ├── index.jsx          # Game component (default export accepting onGameEnd)
        ├── badges.js          # Optional per-game badge catalog (auto-discovered)
        ├── data/              # Item catalog (e.g. animals.js, colors.js)
        ├── i18n/en.json       # This game's own strings — auto-merged, no shared file to edit
        ├── i18n/es.json       # Spanish translation of the same strings
        ├── i18n/pl.json       # Polish translation of the same strings
        └── <assets>/          # Images/audio, game-specific
```

## Auto-Discovery

`App.jsx` uses Vite's `import.meta.glob` to scan for games at build time:

```js
const manifestModules = import.meta.glob('./games/*/manifest.json', { eager: true })
const gameModules     = import.meta.glob('./games/*/index.jsx')
```

Every `manifest.json` becomes a dashboard card. Every `index.jsx` becomes a lazy-loaded route at `/game/<id>`. No imports, no registries — just files. The same auto-discovery principle covers a game's translations (`src/games/<id>/i18n/en.json`, merged at startup) and its optional badge catalog (`src/games/<id>/badges.js`).

## Wrapper UI (AppShell)

Every route renders inside `AppShell`, a React Router layout route that owns the
page chrome: brand/home link, contextual nav, back links, page titles, footer,
and the kid-safe exit guard on game routes. Games must NOT render their own
`header`/`main`/`footer` — they render a `<div className="game">` (layout in
`src/components/GameLayout.css`) and report live status to the shell with:

```jsx
useShellGameStatus({ streak, sessionActive: introResolved && !showIntro && !done })
```

While `sessionActive` is true, leaving the game (home button, brand link, or
the browser back button) opens a confirm overlay instead of navigating, so a
stray toddler tap can't kill a session. The guard is fail-open: a game that
never reports status can always be exited immediately.

## Storage Adapter

All persistence goes through the paired get/save interface defined in `src/storage/adapter.js` — 15 methods across 7 groups (6 get/save pairs plus a 3-method session-resume group):

```js
getScores()                  // → Promise<Score[]>
addScore(score)              // → Promise<void>
getSettings()                // → Promise<Settings>
saveSettings(settings)       // → Promise<void>
getBestStreaks()             // → Promise<{ [gameId]: number }>
saveBestStreaks(streaksMap)  // → Promise<void>
getPersonalBests()           // → Promise<{ [gameId]: { accuracy?, speedMs?, fewestFlips?, fastestMs? } }>
savePersonalBests(bestsMap)  // → Promise<void>
getBadgeData()               // → Promise<{ awards, lifetimeQuestions, lifetimeCounters }>
saveBadgeData(data)          // → Promise<void>
getItemStats()               // → Promise<{ [gameId]: { [itemId]: { missCount, lastMissedAt } } }>
saveItemStats(data)          // → Promise<void>
getSessionResume()           // → Promise<SessionResumeState | null>
saveSessionResume(state)     // → Promise<void>
clearSessionResume()         // → Promise<void>
```

**Score shape:** every record carries the base `{ gameId, score, total, date, timestamp }`. Quiz sessions add `peakStreak` and a `timings[]` array (`{ questionIndex, itemId, correct, durationMs, attemptNumber, timedOut? }` per question). Memory sessions add `flipAttempts`, `mismatches`, `peakMatchStreak`, and `durationMs`. The JSDoc in `src/storage/adapter.js` is the authoritative contract for every stored shape.

The active adapter is exported from `src/storage/index.js`. To swap `localStorage` for Supabase, Firebase, or any other backend, implement these 15 methods and change that one export — no game code or hook changes needed. Games consume shared state through the `useSettings`/`useScores` hooks (and friends) rather than props drilling.

A new adapter's compliance with this interface is enforced by a shared contract test suite (`src/storage/__tests__/adapterContract.js`) rather than left to convention — see [`TESTING.md`](TESTING.md) § Layer 1.

## Design Tokens

All colors and radii are CSS custom properties defined in `src/index.css`:

```css
--color-aqua:       #80DEEA   /* each hue has a -dark variant for higher-contrast pairings */
--color-teal:       #80CBC4   /* (--color-aqua-dark, --color-teal-dark, etc.) */
--color-lavender:   #B39DDB
--color-lilac:      #CE93D8
--color-error:      #c62828
--color-bg:         #F0FDFF
--color-surface:    #FFFFFF
--color-text:       #37474F
--color-text-muted: #5B6B70
```

Use `var(--color-aqua)` etc. rather than hardcoding hex values, so games stay visually consistent with the dashboard.

## Versioning

The app version is read from `package.json` at build time (via Vite's JSON import) and displayed in the dashboard footer. Each game's version comes from its own `manifest.json` and is shown in the footer on that game's route.

To release a new version, bump `version` in `package.json` and the relevant game `manifest.json` files, add a [`CHANGELOG.md`](../CHANGELOG.md) entry, then rebuild.
