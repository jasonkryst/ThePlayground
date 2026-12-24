# Testing

The Playground has **six layers of automated testing**, plus static linting that catches issues at edit time before any of them run — all runnable locally with no external accounts or services.

| Layer | Command | What it uniquely catches |
|---|---|---|
| *(edit time)* Static linting | `npm run lint` / `npm run lint:css` | a11y and CSS3 conformance issues in any code path, before anything runs |
| 1. Unit & component | `npm test` / `npm run coverage` | Logic, hooks, and component behavior in jsdom |
| 2. Accessibility audits | included in `npm test` and `npm run e2e` | WCAG violations in rendered output (jest-axe per component, axe-core per page) |
| 3. End-to-end | `npm run e2e` | Full play-throughs and layout behavior in a real browser |
| 4. Visual regression | included in `npm run e2e` | Unintended pixel-level UI changes, via Storybook story screenshots |
| 5. HTML5 validation | `npm run validate:html` (also in `e2e`) | Spec-invalid markup in the rendered DOM |
| 6. CSS validation (inline styles) | `npm run validate:css` (also in `e2e`) | Invalid CSS in runtime-generated `style={{...}}` objects |

## Static linting (ESLint + Stylelint)

```bash
npm run lint      # ESLint, incl. eslint-plugin-jsx-a11y
npm run lint:css  # Stylelint
```

`eslint-plugin-jsx-a11y`'s recommended rules catch accessibility issues (missing `alt`, invalid `role`, non-focusable interactive elements) statically, in any code path — including ones no test currently exercises. This complements rather than replaces `jest-axe`/`@axe-core/playwright` below, which only catch issues in rendered output a test or story actually reaches.

**Stylelint is real CSS3 conformance checking, not just style preferences.** `stylelint-config-standard` (configured in `.stylelintrc.json`) extends `stylelint-config-recommended`, which enables `property-no-unknown`, `declaration-property-value-no-unknown`, `at-rule-no-unknown`, `selector-pseudo-class-no-unknown`, `selector-type-no-unknown`, and `media-query-no-invalid` — these validate every declaration against the actual CSS3 spec (an unknown property, or a value the spec doesn't allow for that property, is a lint error), the same class of check a W3C CSS validator performs. `-standard` layers additional style-preference rules on top (modern color-function notation, cascade ordering via `no-descending-specificity`, deprecated-property warnings) — two of those preference rules are intentionally disabled (`selector-class-pattern`, `declaration-block-single-line-max-declarations`) because they conflict with this codebase's own established conventions (BEM class names, compact single-line rules), not because they're wrong in general.

## Layer 1: Unit & component tests (Vitest + React Testing Library)

```bash
npm test          # watch mode
npm run coverage  # single run with coverage report
```

Tests live in `__tests__/` folders next to the code under test. Patterns used throughout:

- **Fake timers:** tests covering timed feedback (correct/wrong answer delays) use `vi.useFakeTimers()` with `fireEvent`, not `userEvent` — `userEvent` deadlocks with fake timers in this stack.
- **Known-benign act() warnings (issues #147/#165):** `useGameSession` and `useMemorySession` each poll a display-only `currentElapsedMs` via a genuine wall-clock `setInterval(...,100)` (deliberately unconditional — see the comment on each hook's timer effect). In any `userEvent`-driven component test that reaches real gameplay, that tick can land in the real-time gap between two sequential `act()` calls no matter how the test awaits things, since fake timers can't be combined with `userEvent` here (previous point). `src/test-setup.js` filters `console.error` for this one specific, stack-verified case via `src/lib/suppressKnownActWarnings.js` (`isKnownBenignActWarning`) — it only drops a warning whose update genuinely traces back to one of those two hooks' interval callbacks, so any other act() warning (including these same message strings from a different source) still prints and fails a review the same as before. Don't add ad hoc per-test timing waits to chase this warning — it's already handled centrally, and per-test real-timer waits were tried and found unreliable (the exact `act()` boundary the tick lands in varies run to run).
- **Mocking the adapter:** hook tests mock `src/storage/index.js` via `vi.mock()` + `vi.hoisted()` so the mock exists before the hoisted call runs.
- **`data-testid` for game internals:** each game exposes a hidden `data-testid="correct-<thing>-id"` element so tests can assert the correct answer without depending on choice display order — follow this pattern for new games.
- **Mocking `canvas-confetti`:** any test exercising `useGameSession`, `useMemorySession`, or a game component mocks `src/lib/confetti.js` (`vi.mock('.../lib/confetti', () => ({ fireConfetti: vi.fn(), fireFireworks: vi.fn() }))`) rather than the `canvas-confetti` package directly — it's the one module in the codebase that imports the library, keeping the mock seam in one place.
- **Mocking audio:** games play audio through the `useSoundPlayer` hook (`src/hooks/useSoundPlayer.js`) — mock the hook, not the browser `Audio` constructor, for the same one-seam reason as confetti.
- **Mocking speech:** games whose prompt is a spoken word (Fruit & Veggie ID) get their audio from the `useSpeech` hook (`src/hooks/useSpeech.js`) — mock that hook (not `window.speechSynthesis`) in component tests, and toggle its `supported` flag to exercise the no-TTS on-screen-text fallback. `useSpeech`'s own hook test is the one place that stubs the raw `SpeechSynthesis` globals.
- **Memory-game internals:** matched tiles use `aria-disabled` (not `disabled`, which would drop keyboard focus mid-game) — query and assert accordingly. Memory session tests drive `useMemorySession` through real tile clicks on `MemoryBoard` rather than calling hook internals.
- **Choice-rendering games:** new quiz games should render their answer choices via `src/components/GameChoiceGrid.jsx` rather than duplicating the correct/wrong/hint/disabled class logic — see `AnimalSoundsGame`/`ColorMatchGame` for the render-prop pattern (`getChoiceProps`, `renderChoiceContent`).
- **Shared quiz scaffold:** intro/results wiring, timer row, chimes, and the screen-reader live region are covered once in `src/components/__tests__/QuizGameShell.test.jsx`; per-game tests focus on game-specific content and the preserved DOM contract.
- **`AppShell`:** `src/components/__tests__/AppShell.test.jsx` covers route-driven chrome states (home, subpages, game routes), footer visibility, route-entry focus, and the exit-guard dialog end to end (open on a guarded nav/home click, resume, leave, and focus restoring to the trigger element). `ExitConfirmDialog` has its own dedicated a11y test (`jest-axe`, no violations) alongside its interaction tests, including Escape-key dismissal.
- **Native date inputs:** drive `<input type="date">` fields with `fireEvent.change(input, { target: { value: 'YYYY-MM-DD' } })`, not `userEvent.type` — typing a date character-by-character through `userEvent` doesn't reliably produce a valid date-input value across browsers/jsdom. See `src/parent/__tests__/DateRangeFilter.test.jsx` for the pattern.
- **Mocking orientation APIs:** jsdom has neither `window.matchMedia` nor `screen.orientation`. Orientation tests install getter-based mocks (see `src/hooks/__tests__/useOrientation.test.jsx` — `installMatchMedia` / `installScreenOrientation`, with listener sets the test fires manually) and delete them in `afterEach`. Production code fails open to `'landscape'` when the APIs are missing, so unmocked jsdom renders are never blocked.
- **Orientation-gate pause:** hooks that must react to the rotate overlay read `useOrientationGate()` (default `{ blocked: false }`); tests drive it by wrapping `renderHook` in an `OrientationGateContext.Provider` whose value the test flips (see `useMemorySession.pause.test.jsx`).
- **Storage-adapter contract:** `src/storage/__tests__/adapterContract.js` exports `runAdapterContractTests(adapterFactory, { label })`, an adapter-agnostic suite asserting the original five get/save pairs documented in `src/storage/adapter.js` (the newer `getItemStats`/`saveItemStats` and session-resume methods aren't yet covered by this contract suite) (default/empty shapes, round-trips, key isolation). Any adapter's own test file calls it in one line — see `localStorageAdapter.contract.test.js`. It's separate from `localStorageAdapter.*.test.js`, which cover localStorage-specific behavior (corrupt-JSON recovery, migrations) out of the contract's scope.

## Layer 2: Accessibility audits (jest-axe + axe-core/playwright)

Two levels:

- **Component level:** every component/game test file asserts `expect(await axe(container)).toHaveNoViolations()` using `jest-axe`. Runs automatically with `npm test`.
- **Page level:** every E2E spec (below) includes an `@axe-core/playwright` scan of its main screen, catching layout/contrast issues a jsdom-based check can't see.

If either level reports a violation, the failure message names the specific rule and element — fix the underlying component (usually a missing `aria-label`, invalid role, or heading order issue), don't suppress the check.

**CSS-filter contrast checks:** jsdom doesn't compute rendered CSS filter effects (e.g. `grayscale()`/`brightness()`), so `jest-axe` can't catch a filter that visually drops a color combination below WCAG contrast thresholds — it only sees the unfiltered DOM. `src/__tests__/disabledWrongChoiceContrast.test.js` is the pattern for this: it reimplements the relevant CSS Filter Effects math in plain JS and checks the WCAG contrast formula directly against every real color/text pairing in the data (not just one example), so a future palette addition that breaks contrast fails a fast unit test instead of shipping unnoticed. Reuse this pattern for any other CSS-filter-dependent contrast state.

`src/__tests__/themeTokenContrast.test.js` follows the same pattern for the Light/Dark/High-Contrast token layer in `src/index.css` — it duplicates each theme's token hex values (kept in sync manually with `index.css`, same convention) and checks every text/background and border/background pairing against the WCAG formula directly.

**Design-token duplication (not a contrast issue, a maintainability one):** `src/__tests__/designTokenColors.test.js` (issue #146) is a different kind of check from the two above — it doesn't compute contrast, it guards against a hardcoded hex literal creeping back in wherever CLAUDE.md's design-token convention already applies. It reads the relevant `.css` files as plain text (same `fs.readFileSync` pattern as `nginx/__tests__/securityHeaders.test.js`) and asserts both that the shared token (`--color-success`) is referenced via `var(...)`, and that the specific literals it replaced (`#a5d6a7`, the stale `#666` `var()` fallback) are gone.

**`aria-hidden` blind spot:** axe (both levels) excludes `aria-hidden` elements from its contrast scan, since they're not exposed to assistive tech — but a sighted user still sees them. A decorative icon glyph that's a plain-text character (not a color emoji) inherits CSS `color` and can still render invisibly against its own background without axe ever flagging it (issue #152: the header's theme-toggle icon). There's no general automated guard for this class of bug — when adding a decorative `aria-hidden` icon that isn't a color emoji, explicitly verify (or add a targeted `getComputedStyle` check like the ones in `e2e/themes.spec.js`'s "theme toggle icon visibility" block) that its color isn't equal to its background across every theme.

## Layer 3: End-to-end tests (Playwright)

```bash
npm run e2e
```

Playwright starts both `npm run dev` (port 5173) and Storybook (port 6006) automatically via the `webServer` array in `playwright.config.js`. `globalSetup` (`e2e/global-setup.js`) then visits every route once, single-threaded, before the test workers start, so each route's module graph is already compiled by the time real tests begin rather than paying that cost mid-suite (issue #141).

**CI runs the whole `e2e` suite on a single Playwright worker** (`workers: process.env.CI ? 1 : undefined` in `playwright.config.js`; local dev keeps Playwright's own default parallelism). This isn't a throughput choice — `ubuntu-latest`'s ~2 vCPUs couldn't reliably run 2 workers' Chromium instances concurrently against one shared `npm run dev` process: whichever test happened to be rendering when the other worker's browser stole CPU time could stall past even a 60s timeout, and *which* test lost that race was effectively random. It surfaced three separate times in three unrelated tests — `confetti-csp.spec.js` (#141), `admin.spec.js`'s resume-prompt flow (#147/#165), then `dashboard.spec.js` and `css-validity.spec.js` again on the very next CI run after #165's fix landed (#167) — because point-patching the specific test each time never removed the actual contention. `retries: 0` stays as-is (deliberate — see `e2e/global-setup.js`'s comment: a flaky pass-on-retry is treated as worse than a loud failure); single-worker CI removes the need for it here instead of masking it. The specs in `e2e/`:

**Guard every navigation immediately after an action that persists to storage.** `admin.spec.js`'s "replay intro brings back a dismissed game intro" test (issues #147/#165) flaked from a snapshot-persist/navigation race: clicking the resume prompt's "Start Fresh" starts a brand-new session whose resumable snapshot needs two React effect passes (queue-build, then snapshot-save) before it lands in `localStorage` — on a fast/idle machine both passes finish before the test's next `page.goto()` (a real navigation, unlike an in-app client-side route change), but under load they don't always, so the next visit found no snapshot and fell through to the intro instead of the resume prompt. The test now `expect.poll()`s `localStorage`'s `playground_session_resume` key before navigating away, matching the file's two other pre-existing guards for the same class of hazard; `useGameSession.js` was also hardened to persist a freshly built queue's snapshot from refs in the same effect that builds it, rather than waiting for a second render pass. When adding a new navigation right after an action whose effect is only observable via storage, poll for that storage state first — don't assume same-tick persistence.

| Spec | Covers |
|---|---|
| `dashboard.spec.js` | The home dashboard: cards, categories, featured game |
| `admin.spec.js` | Settings persistence through the admin page |
| `parent-dashboard.spec.js` | The `/parent` analytics page |
| `kids-progress.spec.js` | The `/my-progress` page |
| `app-shell.spec.js` | The wrapper UI itself: chrome persisting across routes, and the exit-confirm dialog's guarded navigation via a real browser-level resume/leave pass |
| `animal-sounds.spec.js` | Full play-through: launch → complete session → results → home |
| `color-match.spec.js` | Full play-through |
| `character-match.spec.js` | Full play-through |
| `animal-memory-match.spec.js` | Full flip-to-completion memory flow, plus a computed-style guard on the board layout |
| `sound-memory-match.spec.js` | Same memory flow as Animal Memory Match, plus checks that an unresolved or mismatched flip always renders the same generic speaker glyph (never a picture, since matching happens by ear) while a matched pair reveals the real picture as a reward |
| `orientation-gate.spec.js` | Manifest-driven forced-landscape enforcement: overlay blocks portrait play, clears on rotate, home stays reachable, axe scan of the overlay, and a no-flag game never blocks |
| `intro-results-height.spec.js` | Intro/results screens fit one device screen at phone/tablet/desktop sizes (primary button reachable without scrolling), while legitimately long content still scrolls rather than clips — layout behavior not observable in jsdom |
| `nginx-headers.spec.js` | Live nginx security-header (SEC-1, SEC-2, SEC-3) and non-root-process (SEC-4) coverage: boots `nginx.conf` in the real `nginxinc/nginx-unprivileged:1.31-alpine` container (not the app's dev server) and asserts all security headers (including CSP and Permissions-Policy) on every asset tier plus a 404, that the `Server` header discloses no version, and that the nginx process is non-root. Skips (doesn't fail) when Docker isn't available — see below |
| `confetti-csp.spec.js` | Confetti/fireworks actually draw pixels under the real production CSP (issue #109), plus a negative check that disabling the animations setting still shows no canvas at all. Boots the same live nginx container as `nginx-headers.spec.js`, but serving a real `npm run build` output and driving actual gameplay — see below |
| `pwa.spec.js` | PWA support (issue #96): the manifest is valid and installable, its icons and the apple-touch-icon resolve, the previously-dead `/vite.svg` favicon reference is gone and replaced with a working one, and — the core claim — the service worker registers, activates, and a previously-visited page survives going fully offline; a negative control proves a *fresh* context with no installed service worker does NOT survive offline, so the positive case is actually exercising the cache and not a browser fluke. Runs against a real `npm run build` + `vite preview` (not the dev server, which never gets the manifest/SW injection at all — see below), so it needs no Docker |
| `pwa-csp.spec.js` | The service worker/manifest specifically under this app's real, locked-down CSP (issue #96): registers/activates and survives offline the same as `pwa.spec.js`, plus a negative check that no CSP violations are logged during registration. Boots the same live nginx container as `nginx-headers.spec.js`/`confetti-csp.spec.js`; skips without Docker — see below |
| `tap-target-standard.spec.js` | Real-rendered tap-target sizes (issue #91): dashboard tag pills and the parent date-range tabs meet the app's 64px primary standard, while the dashboard's own secondary controls and the admin tab bar — the one genuine smaller-by-design exception — stay below 64px but above the WCAG 2.5.8 24px minimum |
| `zoom-large-text.spec.js` | 200%-zoom-equivalent viewport overflow checks, OS/browser large-text scaling of quiz/memory/base text (px→rem conversion), the sticky-header-obscures-focused-memory-tile fix (issue #83), and chart-axis/heatmap alignment under large text (issue #130) |
| `session-resume.spec.js` | Session-resume flow (issue #128): a mid-session exit/reload leaves a resumable snapshot, the resume prompt offers to continue or start fresh within the 4-hour window, and the snapshot expires/clears correctly. Also covers issue #153: the resumed question's audio must not autoplay while the resume prompt is still awaiting a decision, and must play once Resume/Start Fresh is chosen — tracked via a real `HTMLMediaElement.play()` count, not a mock |
| `visual.spec.js` | Visual regression (layer 4, below) |
| `html-validity.spec.js` | HTML5 validation (layer 5, below) |
| `css-validity.spec.js` | Inline-style CSS validation (layer 6, below) |
| `parental-lock.spec.js` | Route-gating challenge (issue #127): cold-visit lock screen on `/admin` and `/parent`, wrong math/PIN rejection, correct-PIN unlock with shared-session persistence between the two routes, a fresh-context re-lock, and an axe scan of the challenge screen |
| `themes.spec.js` | Light/Dark/High Contrast: axe-core scans (including `color-contrast`) of Dashboard/Admin/a game's results screen under each theme, `system` resolving correctly under both `prefers-color-scheme` values via `page.emulateMedia`, the header theme-toggle's click-cycle + persistence across reload, and (issue #152) direct `getComputedStyle` checks that the theme-toggle icon's color isn't the same as the header background in every theme, including an invalid persisted theme value |

**`nginx-headers.spec.js`, `confetti-csp.spec.js`, and `pwa-csp.spec.js` are the specs that aren't browser tests against the dev server** — the app's `vite dev` server never applies `nginx.conf` (or its CSP) at all, so the only way to prove the shipped config actually behaves correctly is to run it in real nginx. `nginx-headers.spec.js` boots the same pinned `nginxinc/nginx-unprivileged:1.31-alpine` image the Dockerfile ships (mounting `nginx.conf`, `nginx/security-headers.conf`, and a handful of fixture asset files — not the full `Dockerfile` build, which needs `npm run build` first and is much slower) and drives it with Playwright's `request` fixture. `confetti-csp.spec.js` boots the same image but *does* run `npm run build` first and mounts the real `dist/`, then drives an actual `page` through a memory-match play-through: `canvas-confetti`'s default export tries to build its animation loop from a `blob:` Web Worker, which this app's CSP silently kills (no `worker-src`, and `script-src` doesn't allow `blob:`) — that's exactly what broke confetti/fireworks in every real deployment despite the setting being on, and only a real browser enforcing the real CSP can prove the fix (`src/lib/confetti.js` forcing main-thread rendering via `create(null, { useWorker: false })`) actually renders pixels again. `pwa-csp.spec.js` boots the same image the same way, to prove the service worker registers and the manifest fetches cleanly under the real CSP rather than the no-header dev/preview environment. All three require a running Docker daemon and `test.skip()` with a clear reason when it isn't available, so `npm run e2e` still runs everywhere else. A companion fast check with no Docker dependency, `nginx/__tests__/securityHeaders.test.js` (runs under `npm test`), statically parses `nginx.conf` and fails if any `location` block sets its own `add_header` without including the shared security-headers snippet — this is what actually catches a headers regression on a machine without Docker; `src/lib/__tests__/confetti.test.js` is the equivalent fast, Docker-free guard for the confetti fix, asserting (with a mocked `canvas-confetti`) that `create()` is always called with `useWorker: false`.

**`pwa.spec.js` is the one spec that runs against neither the dev server nor Docker** — `vite-plugin-pwa` only injects the manifest link, icon links, and service-worker registration script into the *built* `index.html` (`devOptions.enabled` is deliberately left off, since a dev-mode service worker is a common source of confusing stale-cache bugs while iterating), so testing against `npm run dev` would prove nothing. It instead runs its own `npm run build` + `vite preview` in `beforeAll`/`afterAll`, the same self-contained pattern as the Docker specs but without needing Docker, since CSP enforcement isn't what it's proving — that's `pwa-csp.spec.js`'s job.

## Layer 4: Visual regression (Storybook + Playwright screenshots)

```bash
npm run storybook         # browse stories locally at localhost:6006
npm run build-storybook   # production build check
```

Key components and every game have stories under `src/**/*.stories.jsx`. `e2e/visual.spec.js` navigates to each story's isolated URL and asserts `toHaveScreenshot()` against a baseline PNG committed in `e2e/visual.spec.js-snapshots/`.

Dashboard, AdminPage, GameChoiceGrid, and GameResults each get an additional Dark and High-Contrast baseline (8 total) via a `parameters: { theme: 'dark' | 'high-contrast' }` story parameter, applied by a global Storybook decorator in `.storybook/preview.js` that sets `document.documentElement.dataset.theme`. The other 38 stories are Light-only — Light's token values never change, so no theme parameter is needed there.

**Question-audio stories are pinned to "audio played".** Chromium may reject un-gestured `audio.play()` or `speechSynthesis.speak()` at an unpredictable moment, which shows ReplayButton's "Tap 🔊 to hear it!" hint, so the Animal Sounds and Fruit & Veggie ID stories use `.storybook/pinAudioPlays.jsx`, and `visual.spec.js` asserts the hint is absent after the old race window. The blocked state is covered by ReplayButton's own Blocked story. Any new game story that plays audio on mount should add the same decorator.

**Updating a baseline after an intentional UI change:**

```bash
npx playwright test visual.spec.js --update-snapshots
```

Review the diff, then commit the updated PNGs alongside the UI change.

No Chromatic account is used — this is fully local. The setup is structured so Chromatic could be added later as an additional check without restructuring the stories.

## Layer 5: HTML5 validation (html-validate)

```bash
npm run validate:html
```

This app is a client-rendered SPA — the served `index.html` is a near-empty shell (`<div id="root">`), so validating that file proves nothing. `e2e/html-validity.spec.js` instead renders each major route (dashboard, admin, parent, kids-progress, and a game's gameplay screen) and validates the resulting DOM with `html-validate`, an offline validator (no dependency on the live W3C Nu Checker, which isn't reachable from every environment this suite runs in). It runs automatically as part of `npm run e2e`.

A handful of `html-validate:recommended` rules are tuned off in the spec's config, each with a comment explaining why (e.g. `no-inline-style` — this app's per-item dynamic colors are legitimately inline-styled; `no-implicit-button-type` — only consequential inside a `<form>`, and this app has none).

## Layer 6: CSS validation of dynamic inline styles

```bash
npm run validate:css
```

**Dynamic inline styles are the one CSS surface Stylelint's file scan can't reach.** `npm run lint:css` only reads `.css` files — it never sees the inline `style={{...}}` objects Color Match/Animal Sounds/GameCard set per item (colors, swatches, tag accents), since those are JS values assembled at runtime. `e2e/css-validity.spec.js` renders each affected route, extracts every element's actual `style` attribute from the live DOM, and runs each one through Stylelint's Node API — scoped to `stylelint-config-recommended` only (pure conformance), not `-standard`'s style-preference layer, since reading an inline style back via `getAttribute('style')` returns the browser's own CSSOM serialization (always legacy `rgb(r, g, b)` comma syntax, regardless of how the source authored the color), which would fail `-standard`'s modernization rules unconditionally and prove nothing. It runs automatically as part of `npm run e2e`.

## Mutation testing (Stryker)

```bash
npm run mutation   # stryker run
```

Mutation testing is a diagnostic developer tool, not a pass/fail CI layer — it isn't part of the six layers above and isn't run automatically. It answers a different question than coverage: coverage shows a line *executed*, mutation testing shows whether a test actually *pins the behavior* of that line. Stryker rewrites the source in small ways (`<` → `<=`, `&&` → `||`, drops a branch) one mutation at a time and reruns the tests; a mutant that still passes ("survived") means no test would catch that regression.

`stryker.config.json` scopes mutation to `buildQueue.js`, `buildDeck.js`, `reinsertMissed.js`, `evaluatePersonalBest.js`, `evaluateMemoryPersonalBest.js`, `computeBadgeAwards.js`, and `computeGameBadgeAwards.js` — the engine's pure-function utils named in issue #89, which have high test counts and no UI to exercise them through. Scoping to these files (rather than all of `src/`) keeps a run to a couple of minutes.

**Handling a surviving mutant:** open `reports/mutation/mutation.html` (or read the `clear-text` output) for the exact mutation and which tests ran against it, then either add/strengthen a unit test that fails against the mutant, or — if the mutant is truly behaviorally unobservable — mark it `// Stryker disable next-line <MutatorName>: <reason>` directly above the line, with the reasoning written out (see `src/utils/buildQueue.js` and `buildDeck.js` for examples: e.g., a Fisher-Yates loop's `i > 0` vs `i >= 0` bound is equivalent because the `i === 0` iteration is always a self-swap no-op). Don't disable a mutant just because writing the killing test is inconvenient — an unexplained disable defeats the point of running this at all.

## Continuous Integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request targeting `main`, as 9 independent parallel jobs (no job waits on another). Every job gets a least-privilege `contents: read` default via a workflow-level `permissions:` block (only `trivy` needs more, and declares its own job-level override); every third-party action in both `ci.yml` and `docker-image.yml` is pinned to a commit SHA rather than a floating version tag, with a version comment alongside each pin and a `.github/dependabot.yml` (github-actions ecosystem) keeping those pins current (issue #145). The same `dependabot.yml` also tracks the `docker` ecosystem (issue #148), opening update PRs when the Dockerfile's base-image tags (`node:26-alpine`, `nginxinc/nginx-unprivileged:1.31-alpine`) ship a new release; npm is deliberately not tracked there, since production dependency risk is already gated by the `npm-audit` job below. Major-version bumps for `node` are excluded from that automation (issue #193) — Node only ever promotes an even-numbered major to Active LTS, and a routine Dependabot merge previously landed the build stage on a non-LTS release without review, so major bumps now require a deliberate manual PR instead.

- **`lint`** / **`lint-css`** — `npm run lint`, `npm run lint:css`.
- **`unit-tests`** — `npm run coverage`; uploads the `coverage/` report as a build artifact on every run.
- **`build`** — `npm run build`, proving the production Vite bundle still compiles.
- **`e2e`** — installs Playwright's Chromium browser via `scripts/ci/ensure-playwright-chromium.sh` (see *Playwright install and the apt fallback* below), then `npm run e2e` (all six local layers that live under `e2e/`, including the live Docker-based nginx header checks, since GitHub-hosted runners ship Docker). Uploads `playwright-report/` and `test-results/` only when something fails.
- **`docker-build`** — `docker build` against the repo's `Dockerfile` (build-only, no push, no registry login — publishing an image on release is `.github/workflows/docker-image.yml`'s job, not CI's).
- **`npm-audit`** — two-tier `npm audit` gate, see below.
- **`trivy`** — Trivy image vulnerability scan, see below.
- **`lighthouse`** — Lighthouse CI budgets, see below.

**`npm audit` gate:** `audit-ci --moderate --skip-dev` fails the job (and so the PR check) on moderate, high or critical findings in the *production* dependency tree, with **no exceptions**. The one former allowlist entry, a react-router RSC-mode advisory, was removed in 1.3.0 (SEC-15, issue #290) once react-router 7.18.7 moved outside its range. If an exception is ever needed again, it must carry a dated `# Allowlist entry added: YYYY-MM-DD` marker (issue #145), and `.github/__tests__/ci.test.js` fails it once it is more than 180 days old. A separate `npm audit --omit=prod` step always runs, even if the gate failed, and never fails the job itself. Its output goes into the workflow run's step summary, so *dev*-tree findings stay visible without blocking a merge.

**Trivy image scan:** the `trivy` job builds the Docker image (independently of the `docker-build` job) and scans it with [Trivy](https://trivy.dev/) (`aquasecurity/trivy-action`). A gate step fails the job on CRITICAL/HIGH findings that have an available fix (`ignore-unfixed: true` — skips upstream Alpine CVEs with no patch yet, so the gate only trips on things a version bump could actually fix). A second step, which runs even if the gate failed, scans again for every severity including unfixed findings and uploads the result as SARIF to the repository's Security tab (Code Scanning), so lower-severity or currently-unfixable findings stay visible for tracking without ever blocking a merge — the same report-without-blocking posture as the `npm-audit` job's dev-tree step. This `ci.yml` scan is a same-commit *proxy* build, not the artifact that actually ships — see below for the release image's own scan.

**Playwright install and the apt fallback (issue #268):** the `e2e` job never runs `npx playwright install --with-deps`, because `--with-deps` runs `apt` on every job and so made CI depend on the Ubuntu package mirror. On 2026-11-11 that mirror was unresolvable for hours, and every Playwright job failed before running a test. Instead, `scripts/ci/ensure-playwright-chromium.sh` (1) downloads only the browser, (2) launches headless Chromium once. `ubuntu-latest` already ships Chromium's shared libraries, so this normally passes and the log reads "skipping apt". (3) Only if that launch fails does it run `npx playwright install-deps chromium` under a 600s `timeout`, retrying once after 15s, then re-checks and fails with a `::error::` annotation instead of hanging. The browser download itself is cached (`actions/cache` on `~/.cache/ms-playwright`), keyed on the exact `playwright` version in `package-lock.json`, so a Playwright upgrade invalidates it automatically. `.github/__tests__/ensure-playwright-chromium.test.js` runs the real script under bash with `npx`/`node`/`timeout`/`sleep` replaced by fakes loaded through `BASH_ENV`, and covers each path: apt skipped, apt fallback, retry, apt down, apt "succeeds" but Chromium still can't launch, and a failed browser download. `.gitattributes` pins `*.sh` to LF so the script still runs from a Windows checkout with `core.autocrlf=true`.

**Lighthouse budgets:** `lighthouserc.json` (repo root) drives `@lhci/cli` against a real production build — `npm run build` then `vite preview` (not the dev server, so scores reflect the minified/bundled app that actually ships). `ubuntu-latest` doesn't guarantee a pre-installed Chrome for `lhci` to launch, so the job installs one explicitly (`browser-actions/setup-chrome`) and points `lhci` at it via the `CHROME_PATH` env var. Four routes are scored: the dashboard (`/`), a representative game (`/game/animal-sounds`), the parent analytics dashboard (`/parent`), and the kid-facing progress page (`/my-progress`). All four Lighthouse categories — performance, accessibility, best-practices, SEO — must score at least 0.8 or the job fails; each run's actual report is uploaded to Lighthouse's temporary public storage (link printed in the job log), so a score drifting down toward 0.8 is visible before it ever crosses the line.

**Release image scan (`docker-image.yml`, issue #145):** the image that `docker-image.yml` actually pushes to Docker Hub/GHCR on a published release is built once locally (`push: false`, `load: true`, tagged `playground:release`), Trivy-scanned with the same CRITICAL/HIGH fixable-findings gate as the `ci.yml` `trivy` job, and only then tagged and pushed via plain `docker tag`/`docker push` — replacing the previous flow, which built and pushed twice via `docker/build-push-action` with no scan of the pushed artifact at all. A scan failure now blocks the release.

Every workflow-adjacent config file has its own static structure tests, following the same pattern as the nginx security-header tests — proving the *configuration's shape*, not the runtime behavior (which is proven every time the workflow actually runs): `.github/__tests__/ci.test.js` parses `ci.yml` and asserts its trigger scope, job set, the `e2e` job's Playwright install (no `--with-deps` in any workflow, version-keyed browser cache), the audit gate's exact flags and allowlist freshness, the `trivy` job's gate/report/upload shape, the workflow-level `permissions:` default, and that every action is SHA-pinned; `.github/__tests__/dockerImage.test.js` asserts `docker-image.yml`'s permissions, SHA-pinning, and the build→scan→tag/push ordering of the release scan gate; `.github/__tests__/dependabot.test.js` asserts the github-actions and docker ecosystems are tracked (and that npm deliberately isn't) and that all `github/codeql-action*` steps share one Dependabot group so they bump in a single PR (CodeQL rejects mixed versions); `.github/__tests__/lighthouserc.test.js` asserts the 4 routes and 4 category thresholds. `.github/__tests__/eslintIgnores.test.js` asks ESLint itself (`isPathIgnored()`) whether each gitignored output directory (`storybook-static`, `playwright-report`, `.stryker-tmp`, and the rest) is skipped, and checks that source files are still linted.

## i18n string convention

All user-facing UI strings live in i18n JSON, organized by feature namespace (`dashboard.*`, `admin.*`, `animalSounds.*`, etc.). When adding a new game:

- Add a namespace for its UI strings (prompt, any game-specific labels).
- Give each data item (animal, color, shape, etc.) a `nameKey` field pointing at `<category>.<id>.name` instead of a literal `name` string.
- Call `useTranslation()` in the game component and resolve display text via `t(...)`, never hardcode literal English strings in JSX.

**File layout:** core cross-cutting strings (`common`, `dashboard`, `admin`, `parent`, `kids`, `scoreHistory`, `badges`) live in `src/i18n/en.json`. Each game's own strings (its `prompt`/`howToPlay` and its item-name catalog) live in `src/games/<id>/i18n/en.json` and are auto-merged at startup via `import.meta.glob`, mirroring the manifest/component auto-discovery pattern — no registry to edit when adding a game's strings. `mergeLocaleResources()` (`src/i18n/index.js`) throws if two files define the same top-level key.

**Cross-locale parity:** `src/i18n/__tests__/i18n.test.js` walks the fully-merged `en`, `es`, and `pl` resource bundles (`i18n.getResourceBundle(locale, 'translation')`) and, after stripping any `_one`/`_few`/`_many`/`_other` plural suffix, asserts all three expose the exact same set of base key paths — core plus every game. It separately asserts that `en`/`es` each define exactly the `one`/`other` plural forms for a pluralizable key while `pl` defines all four CLDR forms (`one`/`few`/`many`/`other`), since Polish grammar needs categories English and Spanish don't. Adding a key to one locale's JSON without the others fails this test immediately, rather than silently falling back to English (or worse, rendering the raw key) at runtime for whichever locale was missed.

Manifest `name`/`description` ARE translated — as of issue #105's follow-up, each `manifest.json` carries `nameKey`/`descriptionKey` (e.g. `"nameKey": "animalSounds.manifestName"`) instead of literal text, pointing into that game's own i18n namespace exactly like the item-`nameKey` pattern above; components resolve them via `t(manifest.nameKey)`. Other manifest fields (`icon`, `color`, `tags`, `version`, `orientation`, `gameType`) remain untranslated metadata.

**Pluralization:** a string that interpolates a `{{count}}` and needs correct singular/plural wording uses i18next's CLDR-based plural key suffixes (e.g. `difficultyOfferHeading_one`/`difficultyOfferHeading_other` in `src/i18n/en.json`) rather than a single key with plural-only wording — `i18n.t(key, { count })` picks the right form automatically via `Intl.PluralRules(lng).select(count)`. Do this for any new interpolated string where the count could plausibly be 1, even if today's call sites never actually pass 1 — English's plural rule already treats "1" specially, and it's a much larger change to retrofit once real content depends on the wrong-shaped key. The exact suffix set is locale-dependent, not a fixed `_one`/`_other` pair: English and Spanish both use CLDR's `one`/`other` categories, but Polish needs all four (`one`/`few`/`many`/`other`) — e.g. `playCount_one`/`playCount_few`/`playCount_many`/`playCount_other` in `src/i18n/pl.json`. When adding a locale, check that locale's CLDR plural rules (or empirically test with `new Intl.PluralRules(locale).select(n)` for a range of `n`) rather than assuming `one`/`other` is universal.
