# Security

This document is both the security **posture** description for The Playground (what the app does and doesn't do with data, what its attack surface is, what protections are in place) and its vulnerability **reporting policy** (bottom of this document).

**Last full audit:** 2026-07-12 — findings and verified-safe observations recorded in [`docs/superpowers/specs/2026-07-12-security-audit-findings.md`](docs/superpowers/specs/2026-07-12-security-audit-findings.md) (no HIGH-severity findings; one MEDIUM nginx misconfiguration — SEC-1, fixed 2026-07-17, issue #84). Of the five hardening/preventive items: SEC-4 fixed 2026-07-18 (issue #85); SEC-2, SEC-3, and SEC-5 fixed 2026-07-18 (issue #86); SEC-6 is informational (dev-only dependency advisories, no action needed). All tracked in [`docs/ENHANCEMENTS.md`](docs/ENHANCEMENTS.md#security).

**Delta re-audit:** 2026-07-28 (issue #133, [`docs/superpowers/specs/2026-07-28-full-audit-findings.md`](docs/superpowers/specs/2026-07-28-full-audit-findings.md)) re-verified every item above with no regressions, and found one Medium and two Low CI/CD hardening gaps plus one Info-level gap, all fixed 2026-08-03 (issue #145): CI job `permissions:` least-privilege blocks, commit-SHA pinning for every third-party GitHub Action (+ Dependabot to keep pins current), a dated re-review gate on the react-router CVE allowlist, and a Trivy scan of the actual image `docker-image.yml` pushes on release (previously only a same-commit proxy build was scanned). Details below.

**Second delta re-audit:** 2026-08-31 ([`docs/superpowers/specs/2026-08-31-security-audit-findings.md`](docs/superpowers/specs/2026-08-31-security-audit-findings.md)) re-verified every item above with **no regressions and no new findings** — headers, CSP, Docker pins, CSV escaping, the confetti CSP workaround, parental lock, and every CI/CD control from issue #145 all match this document byte-for-byte. Also reviewed every surface shipped since 2026-07-28 (PWA/service worker precache, session-resume, item-stats, three new games, `docker-image.yml`'s `APP_VERSION` build-arg) with no new risk identified. The `GHSA-qwww-vcr4-c8h2` allowlist marker (dated 2026-07-28) had 146 days left on its 180-day re-review trigger as of this audit. Subsequent to this audit, CodeQL SAST and a Trivy filesystem scan were added in `.github/workflows/security.yml` (1.1.7) — no new risks introduced; these are additive scanning controls with no app-code changes.

**Third full audit:** 2026-12-24 ([`docs/superpowers/specs/2026-12-24-security-audit-findings.md`](docs/superpowers/specs/2026-12-24-security-audit-findings.md)). It covered the OWASP Top 10, SQL/NoSQL injection, XSS, CSS injection, session hijacking, and the reference deployment (Proxmox → Portainer → Nginx Proxy Manager → container). SEC-1 to SEC-5 still hold. It found ten new items, **all fixed in 1.3.0**:

- **SEC-7** (#282): es-toolkit HIGH advisory in the production tree (not reachable). Bumped.
- **SEC-8** (#283): dev-tree advisories, including the critical Vite dev-server RCE. Patched, and Storybook is now bound to loopback.
- **SEC-9** (#284): `sw.js` was cached as `immutable`. `/sw.js`, `/index.html` and the manifest are now `no-cache`.
- **SEC-10** (#285): GA4 privacy defaults. Consent is denied (no cookies), signals and ad personalisation are off, and there are no duplicate page views.
- **SEC-11** (#286): the GA ID is now strictly validated as a GA4 Measurement ID, and the CSP's Google tag host is opt-in at build time (`PLAYGROUND_ANALYTICS=ga4` or the `-ga4` image; the default allows no third-party origin).
- **SEC-12** (#287): the prototype-key route lookup now uses a `Map`.
- **SEC-13** (#288): CSV defusal now also covers TAB, CR, LF, full-width forms and whitespace-then-formula.
- **SEC-14** (#289): added CSP `form-action`, COOP and CORP.
- **SEC-15** (#290): removed the stale `audit-ci` allowlist.
- **SEC-16** (#291): the compose port defaults to loopback, and the service runs read-only with all capabilities dropped and `no-new-privileges`.

## Scope

The Playground is a self-hosted, browser-based game dashboard for infants and toddlers, typically run by one family on a home network or private server. It is not a hosted service and has no central operator. This document describes the app as shipped; anyone self-hosting it is responsible for the environment around it (TLS, network exposure — see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)).

## Architecture from a security standpoint

The Playground is a **fully static single-page application**:

- No backend, no API, no database server
- No user accounts, no authentication, no sessions, no cookies
- No server-side data of any kind — the Docker container is a static file server (nginx) and static files, nothing else
- No environment variables or secrets at build or run time

That reduces the attack surface to three areas, each addressed below: the **browser runtime** (XSS), the **static file server** (HTTP headers, hosting), and the **supply chain** (npm dependencies, Docker base images).

## Data inventory

Everything the app persists lives in the browser's `localStorage`, on the device that played the games:

| Data | Contents | Leaves the device? |
|---|---|---|
| Scores | Per-session results: game id, score, per-question timings, streaks; memory games add flip/mismatch counts and duration | No |
| Settings | All admin-page options, including the child's **first name** (optional, parent-entered) and the **GA4 Measurement ID** (optional) | No |
| Best streaks | Highest answer streak per game | No |
| Personal bests | Best accuracy/speed (quiz), fewest flips / fastest time per board size (memory) | No |
| Badge data | Earned badges and lifetime counters per game | No |
| Parental lock PIN | Optional 4-digit PIN a parent sets to gate `/admin`/`/parent`; stored in plaintext alongside other settings (see below) | No |

The only PII in the system is an optional first name, entered by the parent, displayed in the dashboard title, and stored locally. Nothing is transmitted anywhere — with one deliberate, opt-in exception: Google Analytics, below.

Practical corollaries: clearing browser site data erases everything (backup path: the Parent Dashboard's CSV export, which RFC 4180-quotes every field and defuses spreadsheet formula injection — see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#data-persistence--backup)), and physical access to the device/browser profile is access to the data. There is no server to breach.

## Analytics and children's privacy

Google Analytics 4 is **off by default**. It stays off unless a parent deliberately enters a GA4 Measurement ID on the admin page. Clearing the field disables tracking entirely.

When GA is enabled, `src/lib/analytics.js` applies child-directed privacy defaults (SEC-10, issue #285):

- **No cookies.** Consent mode is set to `denied` for `analytics_storage`, `ad_storage`, `ad_user_data` and `ad_personalization` *before* the first `config` call. gtag.js therefore sets no `_ga` cookies and sends cookieless pings only. The trade-off is that GA can't recognise returning visitors, which this app has no use for anyway.
- **No signals or ad personalisation.** `allow_google_signals` and `allow_ad_personalization_signals` are both `false`.
- **Exactly one page view per navigation, with only the path.** The automatic page view is disabled (`send_page_view: false`). The router sends one `page_view` per navigation carrying `page_path` plus a `page_location` with the query string and hash stripped. Names, scores and settings are never sent.
- **Only real GA4 IDs load** (SEC-11, issue #286). The stored value must match `^G-[A-Z0-9]{4,16}$`. Tag Manager (`GTM-…`), Ads (`AW-…`), Floodlight (`DC-…`) and Universal Analytics (`UA-…`) IDs are refused outright, and the Admin page flags them. Each of those makes Google serve a different, third-party-configured tag payload that would run on this origin with access to `localStorage`.

Children's-privacy assessment (also recorded in [`docs/ENHANCEMENTS.md`](docs/ENHANCEMENTS.md)): this is a self-hosted app, analytics are off by default, and they are enabled only by the child's own parent for their own household. In that intended use the app has no COPPA exposure. Revisit this analysis if the app is ever distributed to other families with GA enabled by default, or if any analytics beyond page views are added.

## Parental lock

`/admin` and `/parent` are gated behind an unlock challenge (issue #127), on by default: a generated math problem (e.g. "What's 7 + 8?"), or a parent-set 4-digit PIN if one has been configured in Settings. This is a **toddler deterrent, not an access-control boundary** — consistent with this app's overall threat model (no accounts, no server, physical access to the device is already access to the data):

- The PIN is stored in plaintext in the same `localStorage` settings object as everything else — hashing a client-side secret that's checked by client-side JavaScript against client-side storage provides no real protection, since the comparison code and the stored value are both fully visible to anyone with the access a hash would be defending against.
- There is no rate-limiting or lockout on wrong attempts — this app has no attacker model to defend against beyond a curious child, and a lockout would only risk locking out the parent.
- **There is no PIN recovery.** A forgotten PIN has no reset flow beyond the same "clear browser site data" wipe this document already describes for score/settings data loss (see Data inventory, above) — clearing site data also removes the PIN, reverting to the default math challenge.
- Unlocking is scoped to the browser session (`sessionStorage`), not persisted (`localStorage`): navigating between `/admin` and `/parent` within the same visit doesn't re-prompt, but closing the tab or browser re-locks it.

## XSS surfaces and mitigations

A no-backend SPA's main runtime risk is cross-site scripting. The surfaces and their mitigations:

- **Rendered strings** — every user-influenced string (the child's name, score history, any stored value) is rendered through React, which escapes by construction. The codebase contains **no** `dangerouslySetInnerHTML` (grep-verified as part of this document's last review).
- **The GA script loader** is the one place the app builds a script URL from stored data. `normalizeGaId` (`src/lib/analytics.js`) **validates** the stored ID as a GA4 Measurement ID (`^G-[A-Z0-9]{4,16}$`, SEC-11) rather than merely stripping characters. Anything else, including a corrupted or maliciously seeded `localStorage` value, loads nothing at all: no script element, no `window.gtag`, no `dataLayer`.
  - **The CSP is the second backstop, and the Google tag host is opt-in.** The default `off` profile (`nginx/csp-off.conf`) allows no third-party origin at all: `script-src 'self'`, `connect-src 'self'`. Only a deployment built with `PLAYGROUND_ANALYTICS=ga4` (or running the `-ga4` image) gets `nginx/csp-ga4.conf`, which adds `https://www.googletagmanager.com` and the GA4 collection hosts.
  - The `ga4` allowlist is a *host* allowlist. Anyone can publish a tag container on that host, so in those deployments it would not stop a hypothetical HTML-injection bug from loading a script from there. The ID validation is the primary control; the opt-in profile keeps that exposure only where analytics is actually used.
  - The profile is chosen at build time because SEC-16's read-only root filesystem leaves nginx nowhere to write a config rendered at container start.
  - Subresource integrity was considered and rejected for this loader: the gtag URL serves Google-rotated content, so a script-hash pin would break on rotation.
- **`localStorage` values generally** — treated strictly as data: parsed as JSON, rendered through React, never `eval`'d or written into HTML. Note that `localStorage` is *within* the browser's same-origin protection; seeding it maliciously already requires code running on the origin.

## HTTP security headers

Declared in the Docker image's [`nginx.conf`](nginx.conf) (mechanics annotated in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#nginx-configuration-annotated)):

| Header | Value | Protects against |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | MIME-type sniffing — browsers executing a mislabeled file as a script |
| `X-Frame-Options` | `SAMEORIGIN` | Clickjacking — third-party sites framing the app to hijack taps |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Leaking full URLs to external destinations (relevant only to the GA request and the freesound.org link) |
| `Content-Security-Policy` | Default `off` profile: `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'` | The strongest structural XSS defense. The opt-in `ga4` profile (`PLAYGROUND_ANALYTICS=ga4` / `-ga4` image) instead sets `script-src 'self' https://www.googletagmanager.com; connect-src 'self' https://*.google-analytics.com https://*.googletagmanager.com` and is otherwise identical (a test enforces this) — restricts script/style/connect/image/media sources to first-party plus the opt-in GA hosts; blocks plugin content and framing outright. `form-action 'self'` (SEC-14) is listed explicitly because `form-action` doesn't fall back to `default-src` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` | A future third-party script (i.e. if GA's payload ever changed) trying to use device APIs the app has no legitimate use for |
| `Cross-Origin-Opener-Policy` | `same-origin` | Cross-origin pages keeping a `window.opener` handle (tab-nabbing, XS-Leaks); SEC-14 |
| `Cross-Origin-Resource-Policy` | `same-origin` | Other origins embedding this app's scripts, images or audio; SEC-14. Doesn't affect the opt-in GA script, which Google serves. `Cross-Origin-Embedder-Policy` is deliberately not set: `require-corp` would block that script |

**Fixed (audit finding SEC-1, issue #84):** the two asset `location` blocks declare their own `add_header Cache-Control`, which per nginx's documented inheritance rule cancels inheritance of any `add_header` from the enclosing `server` block. All three headers now come from a shared [`nginx/security-headers.conf`](nginx/security-headers.conf) snippet, `include`d in the `server` block *and* in both asset `location` blocks — so a location that declares its own `add_header` still gets them. Each header also carries `always`, so it's sent on error responses (e.g. a 404 for a missing asset) too, not just 2xx/3xx. Two guards keep this from regressing: a static check (`nginx/__tests__/securityHeaders.test.js`) that fails if a future `location` block sets `add_header` without including the snippet, and a live e2e check (`e2e/nginx-headers.spec.js`) that boots the real config in nginx and asserts the headers on every asset type plus a 404.

**Fixed (audit findings SEC-2/SEC-3, issue #86):** `Content-Security-Policy` and `Permissions-Policy` now live in the same shared `nginx/security-headers.conf` snippet as the original three headers, so they get identical `include`-everywhere coverage — no new inheritance risk to guard. `server_tokens off;` (nginx version disclosure) is set directly in `nginx.conf`'s `server` block; it isn't an `add_header`, so SEC-1's inheritance rule doesn't apply to it. `style-src` still needs `'unsafe-inline'` for the app's legitimate per-item inline `style` attributes — tightening that further (nonces or a refactor to CSS custom properties) is a deliberately separate follow-up, not part of this fix. Full design rationale: [`docs/superpowers/specs/2026-07-18-security-hardening-design.md`](docs/superpowers/specs/2026-07-18-security-hardening-design.md). Guarded the same way as SEC-1: a static test (directive-level assertions on the CSP, exact-value assertion on `Permissions-Policy`, and a `server_tokens off;` presence check) and a live e2e check (asserts both headers plus a `Server` header with no version on a real container).

**Cache policy for un-hashed entry points (SEC-9, issue #284):** `/sw.js`, `/index.html` (which every SPA route reaches through the `try_files` fallback) and `/manifest.webmanifest` are served with `Cache-Control: no-cache`.
- Before this fix, `/sw.js` matched the one-year `public, immutable` rule meant for content-hashed assets. A shared cache in front of the container, such as Nginx Proxy Manager's *Cache Assets* option or a CDN, could then pin clients to an old build, security fixes included.
- `no-cache` still revalidates with ETag, so an unchanged file costs a `304`.
- Hashed `/assets/*` and `workbox-<hash>.js` keep the immutable year.
- Guarded by a static location-resolution test in `nginx/__tests__/securityHeaders.test.js` and live assertions in `e2e/nginx-headers.spec.js`.

### Known gaps

Stated plainly rather than papered over (each is tracked in [`docs/ENHANCEMENTS.md`](docs/ENHANCEMENTS.md#security)):

- **No HSTS / TLS in the container.** Deliberate: the image serves plain HTTP, and TLS termination (with HSTS) belongs at the reverse proxy in front of it — see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#https--running-behind-a-reverse-proxy). A home-LAN deployment without TLS is accepting that traffic is readable on the local network.

## Docker posture

- **Official base images, pinned:** `node:26-alpine` (build), `nginxinc/nginx-unprivileged:1.31-alpine` (runtime) — both pinned to a major.minor version rather than a floating tag, for reproducible builds (issue #85). `.github/dependabot.yml` (`docker` ecosystem, weekly, issue #148) opens update PRs when either tag ships a new release, so the pins don't go stale — except node major-version bumps, which are deliberately excluded (issue #193): Node only ever promotes an even-numbered major to Active LTS, so a routine Dependabot merge previously landed the build stage on a non-LTS release (`node:24-alpine` → `node:26-alpine`, 1.1.9) without anyone deciding that was the right time. Node major bumps now require a deliberate manual PR, opened once the target major has actually reached LTS; a static test (`nginx/__tests__/securityHeaders.test.js`) guards that the pinned major stays even in the meantime.
- **Non-root runtime:** nginx runs as its image's built-in non-root `nginx` user (uid 101), not root — a container-escape or nginx RCE chain starts with less privilege (issue #85).
- **Multi-stage build:** node, npm, `node_modules`, and the source tree never enter the runtime image — a compromise of the running container yields a static file server and public assets, not a toolchain.
- **Stateless runtime:** no volumes, no secrets, no env vars in the image; nothing sensitive to exfiltrate server-side.
- **Compose runtime hardening and proxy-only exposure (SEC-16, issue #291):**
  - **Port binding.** `docker-compose.yml` publishes the container on `${PLAYGROUND_BIND_ADDR:-127.0.0.1}:32800`, not Docker's all-interfaces default. Docker's published-port rules sit ahead of host firewall rules, so `0.0.0.0` made the app reachable over plain HTTP from the whole LAN, bypassing the TLS-terminating reverse proxy and everything it adds (HSTS, access lists). Set `PLAYGROUND_BIND_ADDR` only when the proxy runs on another machine; the better option is a shared Docker network with no published port (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#nginx-proxy-manager-npm)).
  - **Runtime flags.** The service also runs with `read_only: true` (plus a `/tmp` tmpfs for nginx's pid and temp files), `cap_drop: [ALL]`, `no-new-privileges:true`, `mem_limit: 128m` and `pids_limit: 100`.
  - **Tests.** `.github/__tests__/dockerCompose.test.js` guards the file. `e2e/nginx-headers.spec.js` boots nginx under the same flags and asserts that the root filesystem is read-only and the process has zero effective capabilities, which proves the hardening doesn't stop it serving.
- **Automated image vulnerability scanning (SEC-4 remainder, issue #132):** the `trivy` job in `.github/workflows/ci.yml` scans the built image with Trivy on every push/PR. A gate step fails the job on CRITICAL/HIGH findings with an available fix (`ignore-unfixed: true` skips upstream OS-package CVEs with no patch yet, so the gate only trips on actionable findings). A second step, which runs even if the gate failed, scans every severity including unfixed findings and uploads the result as SARIF to this repository's Security tab, so lower-severity or currently-unfixable findings stay visible for tracking without ever blocking a merge — the same posture `npm audit`'s dev-tree report already uses below. **The pushed release image is scanned too (issue #145):** `.github/workflows/docker-image.yml` used to build the image twice more and push straight from each build, so the artifact actually published to Docker Hub/GHCR was never itself scanned — only a same-commit proxy build in `ci.yml` was. It now builds the release image once locally, runs the same CRITICAL/HIGH fixable-findings Trivy gate against it, and only then tags and pushes that exact scanned image; a scan failure blocks the release.
- **Source-level scanning (`.github/workflows/security.yml`):** two additional jobs run on every push/PR to main and on a weekly schedule to catch newly-disclosed CVEs between commits. (1) **CodeQL** (`codeql` job) — GitHub's static application security testing (SAST) tool analyses the JavaScript source for common vulnerability classes (injection, prototype pollution, DOM XSS, etc.) and uploads results as SARIF to the Security → Code scanning tab. This is complementary to the container scan: it operates on source code before a Docker image is ever built. (2) **Trivy filesystem scan** (`trivy-fs` job) — Trivy in `fs` mode scans the project directory (including `node_modules` via the lockfile) for known-vulnerable npm packages. This is a second independent path alongside `npm audit`: both gate on CRITICAL/HIGH fixable findings; both report all-severity findings as SARIF to the Security tab (with `category: trivy-fs` to distinguish from the container scan's SARIF upload). A dedicated test file (`.github/__tests__/security.test.js`) verifies trigger events, permissions, scan modes, gate configuration, and SHA-pinning for both jobs.
- **CI/CD supply chain (issue #145):** every job in `.github/workflows/ci.yml` and `.github/workflows/security.yml` gets a least-privilege `contents: read` default via a workflow-level `permissions:` block (jobs that upload SARIF override with the extra `security-events: write` they need); every third-party GitHub Action referenced in `ci.yml`, `docker-image.yml`, and `security.yml` is pinned to a commit SHA rather than a floating version tag (a tag can be repointed by the action's maintainer, or an attacker who compromises their account, without this repo's consent), with a version comment alongside each pin and a `.github/dependabot.yml` (github-actions ecosystem, weekly) opening update PRs when a pinned action ships a new release.

## Dependency policy

- Installs are pinned by the committed `package-lock.json` and built with `npm ci`, so the artifact is reproducible and not subject to install-time version drift.
- **`npm audit` runs in CI on every push/PR (issue #87), gated via `audit-ci` (issue #141):**
  - **The gate.** `.github/workflows/ci.yml`'s `npm-audit` job fails on moderate+ severity findings in the production dependency tree (`audit-ci --moderate --skip-dev`), **with no exceptions**.
  - **Dev tree.** Findings in the dev-only tree are reported to the run's step summary but never block a merge.
  - **The removed exception.** The gate previously allowlisted one react-router RSC-mode advisory (issue #145). It was removed in 1.3.0 (SEC-15, issue #290) because react-router 7.18.7 is outside that advisory's range, and the dated entry would otherwise have tripped its own 180-day re-review test on 2027-01-24.
  - **Future exceptions.** The re-review rule still applies: `.github/__tests__/ci.test.js` requires any future allowlist entry to carry a dated `# Allowlist entry added: YYYY-MM-DD` marker, and fails it after 180 days.
- **2026-12-24 audit advisories (SEC-7, SEC-8):**
  - **Production tree.** `es-toolkit` (GHSA-mc5p-3gj7-h877, `compat.template` code injection, reached through recharts, not actually called) is now ≥ 1.53.1.
  - **Dev tree.** `vite` (GHSA-p4f5-76q4-ffq7, critical network-exposed dev-server RCE) is ≥ 6.4.6. `ws` is ≥ 8.23.0. `parse5` is ≥ 8.1.1, via jsdom 31. The scoped `glob` overrides were raised to `^14.0.6`, and a `terser` override to `^5.51.3` was added (all consumers are on major 5).
  - **Storybook.** `npm run storybook` now binds to `127.0.0.1`, so the dev server is never reachable from the LAN.
  - **Still dismissed, Stryker only.** `semver` (GHSA-rfgr-cjwv-66j6, ReDoS) and the newer `minimatch` advisories remain only in `@stryker-mutator/*`, which pins them and has no fixed release. Stryker is a manual developer tool whose ranges and patterns come only from this repo's own config, so these join the existing minimatch dismissal below.
  - **Tests.** `.github/__tests__/dependencyAdvisories.test.js` fails if any of these packages drops back into a vulnerable range, or if a vulnerable `semver` or `minimatch` appears outside Stryker or in the production tree.
- **Dev-tree advisories, triaged 2026-11-11 (v1.2.2).** At that point the five open Dependabot alerts, plus three more found only by `npm audit`, were all in development-only, transitive dependencies:
  - **Fixed with `overrides` in `package.json`, each scoped to the consumer that needed it:**
    - **`qs`** (GHSA-q8mj-m7cp-5q26, GHSA-6pq8-jhm2-2vcw) is forced to `^6.16.2`. Stryker's `typed-rest-client` pinned 6.15.1.
    - **`uuid`** (GHSA-w5hq-g745-h8pq) is forced to `^11.1.1` for `@storybook/addon-actions`, which only calls `v4()`.
    - **`glob`** (GHSA-3g3m-2fjr-6pw4) is forced to `^14.0.2` for `workbox-build` and `@joshwooding/vite-plugin-react-docgen-typescript`. glob 14 also moves those paths onto minimatch 11. This was checked by building before and after the change: the PWA precache manifest (122 entries) and Storybook's output file set came out identical.
    - **`basic-ftp`** (GHSA-c475-qrg2-pj4r) is forced to `^6.2.1` for `get-uri`, which `@lhci/cli` pulls in through `proxy-agent`. The only breaking change in 6.0 refuses separate FTP transfer hosts.
    - **`colord`** (GHSA-2wm5-q62r-hmrv) was simply updated within stylelint's own range.
  - Drop each override once its consumer ships a patched dependency (Storybook 9, a Stryker or workbox release, `get-uri` moving to basic-ftp 6).
  - **Dismissed as tolerable risk, with no usable patched version:**
    - **`minimatch` (GHSA-g3hv-75wg-m249, a pattern-amplification DoS), Stryker's copy only.** The only patched line is 11.x, a breaking rewrite that removes `makeRe()` and changes `Minimatch.set`. `@stryker-mutator/core` pins `~10.2.4`. Stryker is a manual developer tool (`npm run mutation`) whose patterns come from this repo's own config, never from an attacker.
    - **`deepmerge` (GHSA-gcqx-w48m-w2h4, prototype poisoning).** No fixed release exists. It's used at build time by `@rollup/plugin-node-resolve` (via workbox) to merge plugin options from this repo's own config, never request or user data.
  - **Re-check** when Stryker moves to minimatch 11 or deepmerge ships a fix. `.github/__tests__/dependencyAdvisories.test.js` guards all of this against the lockfile. It fails if any fixed package returns to a vulnerable version, if any vulnerable minimatch appears outside Stryker, or if minimatch or deepmerge ever lands in the production tree (which would void the dismissal reasoning).
- Runtime dependency surface is deliberately small (React, React Router, i18next, Recharts, canvas-confetti); the larger dev-dependency tree never ships to users.
- **`canvas-confetti` is deliberately kept off its own default Worker path.** Its bare default export lazily builds a shared cannon with `useWorker: true`, which loads its animation loop from a `blob:` Web Worker — this app's CSP has no `worker-src`, so per spec that falls back to `script-src`, which doesn't allow `blob:`, silently killing the worker and the celebration animation with it (issue #109). `src/lib/confetti.js` builds its own cannon via `create(null, { useWorker: false })` instead, forcing main-thread rendering. Don't add `worker-src blob:` to the CSP to "fix" this a different way without removing that `useWorker: false` — the two are redundant, and loosening the CSP is the wider-attack-surface option of the two (see the issue #109 fix notes in `CHANGELOG.md`).

## Supported versions

| Version | Supported |
|---|---|
| Latest minor (1.3.x) | ✅ |
| Older | ❌ — it's a static site; the upgrade path is `git pull` and redeploy ([`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#updating-a-running-deployment)) |

## Reporting a vulnerability

If you find a security issue:

1. **Preferred:** use GitHub's private vulnerability reporting on this repository (**Security tab → Report a vulnerability**), so details stay private until a fix exists.
2. For clearly non-sensitive issues (e.g. a hardening suggestion), a regular GitHub issue is fine.

Please include reproduction steps, the affected area (browser runtime / server config / dependency), and your assessment of impact. This is a family-run open-source project, not a company with a security team — reports are genuinely appreciated and will be handled on a best-effort basis, typically within days.
