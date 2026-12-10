# The Playground

[![CI](https://github.com/jasonkryst/ThePlayground/actions/workflows/ci.yml/badge.svg)](https://github.com/jasonkryst/ThePlayground/actions/workflows/ci.yml)
[![Copilot](https://github.com/jasonkryst/ThePlayground/actions/workflows/agents/copilot-pull-request-reviewer/badge.svg)](https://github.com/jasonkryst/ThePlayground/actions/workflows/agents/copilot-pull-request-reviewer)
[![Docker Release](https://github.com/jasonkryst/ThePlayground/actions/workflows/docker-image.yml/badge.svg)](https://github.com/jasonkryst/ThePlayground/actions/workflows/docker-image.yml)

A browser-based game dashboard designed for infants and toddlers. Games are displayed as large, tappable cards. Each game is self-contained in its own folder — adding a new game requires no changes to the core application.

## Highlights

- **Nine games, two types** — *quiz games* (pick the picture that matches a sound, word, color, or number) and *memory games* (flip tiles to find pairs, by sight or by ear). [See the full list →](docs/FEATURES.md#games)
- **Built for small hands** — 64×64 px tap targets, a kid-safe exit guard, and a parental lock (math challenge or PIN) on settings and the parent dashboard
- **Progress for kids and parents** — a kid-facing My Progress page with badges and personal bests, plus a `/parent` analytics dashboard with trends, a play calendar, and CSV export
- **Adjustable learning** — retries, hints, timers, spaced repetition, and adaptive item selection, all configurable per household. [Settings reference →](docs/SETTINGS.md)
- **Private and offline-ready** — data stays in the browser's `localStorage`; installs as a PWA and keeps working offline once a game has been visited. Analytics are off unless a parent turns them on ([`SECURITY.md`](SECURITY.md)).
- **Three languages** — English, Español, Polski
- **Drop-in games** — add a folder under `src/games/` and it appears on the dashboard. [Adding a game →](docs/ADDING_A_GAME.md)

## Getting Started

**Prerequisites:** Node.js 24+ (Active LTS; see `package.json`'s `engines` field, issue #193)

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The dashboard appears immediately; tap any game card to play.

To deploy it, either serve the static `dist/` from `npm run build`, or run `docker compose up --build` and open [http://localhost:32800](http://localhost:32800). [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) covers nginx, HTTPS, data persistence, and the PWA build.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start development server with hot reload (port 5173) |
| `npm run build` | Production build → `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit/component tests (Vitest), watch mode |
| `npm run coverage` | Run tests once and generate coverage report |
| `npm run lint` | ESLint (including `eslint-plugin-jsx-a11y`) |
| `npm run lint:css` | Stylelint over every source `.css` file |
| `npm run e2e` | Playwright: end-to-end + accessibility + visual regression + HTML5/CSS validation |
| `npm run validate:html` | HTML5 validation of the rendered DOM only (subset of `e2e`) |
| `npm run validate:css` | CSS validation of dynamic inline styles only (subset of `e2e`) |
| `npm run storybook` | Browse component/game stories at [localhost:6006](http://localhost:6006) |
| `npm run build-storybook` | Production Storybook build check |
| `npm run mutation` | Mutation testing (Stryker) over core hooks/utils |

All six test layers, plus Docker, `npm audit`, Trivy, and Lighthouse checks, run in CI on every push and pull request. See [`docs/TESTING.md`](docs/TESTING.md).

## Documentation

| I want to… | Read |
|---|---|
| See everything the app does | [`docs/FEATURES.md`](docs/FEATURES.md) |
| Understand a setting | [`docs/SETTINGS.md`](docs/SETTINGS.md) |
| Learn how the code is organized | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — layout, auto-discovery, storage adapter, design tokens, versioning |
| Add a new game | [`docs/ADDING_A_GAME.md`](docs/ADDING_A_GAME.md) |
| Run the tests | [`docs/TESTING.md`](docs/TESTING.md) — all six test layers, patterns and gotchas, i18n string conventions |
| Deploy it | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — production builds, Docker, nginx, HTTPS, data persistence, troubleshooting |
| Check privacy and security | [`SECURITY.md`](SECURITY.md) — security posture, children's-privacy analysis, vulnerability reporting |
| Review audit findings | [`docs/audits/SUMMARY.md`](docs/audits/SUMMARY.md) — current audit index; [`docs/accessibility_usability.md`](docs/accessibility_usability.md) is an older point-in-time snapshot |
| See what's planned | [`docs/ENHANCEMENTS.md`](docs/ENHANCEMENTS.md) |
| See what changed | [`CHANGELOG.md`](CHANGELOG.md) |
