# Full Security Audit — 2026-12-24

Companion to `SECURITY.md` (the ongoing posture document). Follows
`2026-07-12-security-audit-findings.md` (first full audit),
`2026-07-28-full-audit-findings.md` § Security (first delta), and
`2026-08-31-security-audit-findings.md` (second delta). Finding IDs continue
the existing SEC-n series (SEC-1 to SEC-6 came from the 2026-07-12 audit). Every actionable
finding has a GitHub issue and is listed in `docs/ENHANCEMENTS.md` § Security.
This record is historical and is not edited after the fact.

App version at audit time: `1.2.5` (`main` @ `4fc68bc`).

## Scope and method

The audit covered the OWASP Top 10 (2021) categories as they apply to a static, client-only SPA, plus the classes the requester named explicitly: SQL injection, XSS, CSS injection and session hijacking. It also covered the reference deployment the maintainer described: **Proxmox → Portainer-managed Docker → Nginx Proxy Manager (NPM) → this container**.

What was examined:

- **DOM sinks and inputs.** Grepped `src/` for unsafe DOM sinks and for untrusted inputs: `dangerouslySetInnerHTML`, `innerHTML`, `eval`/`new Function`, `document.write`, `postMessage`, `URLSearchParams`, `JSON.parse`, dynamic `<script>`, and inline `style` built from data.
- **Source files read in full:**
  - `src/App.jsx` (routing, the GA loader, theme/locale sync)
  - `src/storage/localStorageAdapter.js`
  - `src/hooks/useSettings.js`
  - `src/lib/parentalLock.js`
  - `src/hooks/useParentalLockSession.js`
  - `src/components/ParentalLockGate.jsx`
  - CSV export in `src/utils/dashboardUtils.js`
  - `src/utils/sessionResume.js`
  - the Admin page's GA, PIN and child-name inputs
- **Config files:** `nginx.conf`, `nginx/security-headers.conf`, `Dockerfile`, `docker-compose.yml`, `vite.config.js` (PWA) and all three workflows.
- **Build output:** ran `npm run build` and inspected `dist/` (service-worker file names, script tags).
- **Dependencies:** ran `npm audit` (production and full tree), pulled the open Dependabot alerts via the GitHub API, and read open PRs #280/#281.

## Not applicable, verified

| Class | Why it doesn't apply |
|---|---|
| **SQL / NoSQL injection (A03)** | There is no database, backend or query language. All persistence is `localStorage` JSON through the adapter. **Revisit when #101 (SQL/NoSQL storage layer) lands.** Any server adapter must use parameterised queries and authenticate per child or household. |
| **Session hijacking / fixation (A07)** | There are no accounts, server sessions, auth cookies or tokens. The only "session" is the parental-lock flag in `sessionStorage` (`pg-parental-lock-unlocked`). Reading or setting it requires code already running on the origin, and it is documented as a toddler deterrent. GA does set `_ga` cookies when it is enabled, but they are analytics identifiers, not credentials (see SEC-10). |
| **CSRF / SSRF** | There are no state-changing server endpoints and no server-side fetches. |
| **XSS through rendered data (A03)** | Every stored string (child name, scores, settings) is rendered as React text. There is no `dangerouslySetInnerHTML` or `<Trans>`. i18next's `escapeValue: false` is the standard React setup and is safe because React escapes the output. |
| **CSS injection** | Every inline `style` value comes from build-time data (manifest `color`, game data files), never from `localStorage`. React sets styles through CSSOM properties, so a value can't break out into new declarations. `style-src 'unsafe-inline'` remains a documented, accepted gap. |
| **Prototype pollution via storage** | `JSON.parse` + object spread uses `CreateDataProperty`, so a stored `"__proto__"` key becomes an own property and doesn't change any prototype. |
| **Insecure CI triggers** | No `pull_request_target`, `workflow_run`, or untrusted `${{ github.event.* }}` interpolated into `run:`. Least-privilege `permissions:` blocks and SHA pins from #145 are still in place. Secrets are only used on `release: published`. |

Controls re-verified as still holding: SEC-1 to SEC-5 (header include-everywhere coverage, CSP/Permissions-Policy, `server_tokens off`, non-root pinned images, Trivy gates, CSV quoting) and the confetti `useWorker: false` CSP workaround. Not re-checked: anything that needs a live browser or a running container, because the Playwright/DevTools MCP servers were unavailable this session.

## Findings

| ID | Severity | Area | Issue |
|---|---|---|---|
| SEC-7 | High (unreachable) | Supply chain, prod tree | [#282](https://github.com/jasonkryst/ThePlayground/issues/282) |
| SEC-8 | Critical (dev only) | Supply chain, dev tree | [#283](https://github.com/jasonkryst/ThePlayground/issues/283) |
| SEC-9 | Medium | nginx caching / patch delivery | [#284](https://github.com/jasonkryst/ThePlayground/issues/284) |
| SEC-10 | Medium | Privacy (GA4, children) | [#285](https://github.com/jasonkryst/ThePlayground/issues/285) |
| SEC-16 | Medium | Deployment (compose + NPM) | [#291](https://github.com/jasonkryst/ThePlayground/issues/291) |
| SEC-11 | Low | CSP / GA ID validation | [#286](https://github.com/jasonkryst/ThePlayground/issues/286) |
| SEC-12 | Low | Input validation (routing) | [#287](https://github.com/jasonkryst/ThePlayground/issues/287) |
| SEC-13 | Low | CSV injection | [#288](https://github.com/jasonkryst/ThePlayground/issues/288) |
| SEC-14 | Low | HTTP headers | [#289](https://github.com/jasonkryst/ThePlayground/issues/289) |
| SEC-15 | Low (time-sensitive) | CI hygiene | [#290](https://github.com/jasonkryst/ThePlayground/issues/290) |

### SEC-7: es-toolkit GHSA-mc5p-3gj7-h877 in the production tree (#282)

- **What:** `es-toolkit@1.49.0` arrives transitively through `recharts@3.9.0`. It is affected by GHSA-mc5p-3gj7-h877 (`compat.template` compiles attacker options into source; affected range `<1.53.1`), and Dependabot alert #106 is open.
- **Reachability:** none in practice. recharts' `lib/` and `es6/` never import `compat/template`.
- **Why it matters anyway:** the `audit-ci --moderate --skip-dev` gate will fail on the next push to `main`, and open PR #281 doesn't include this bump.
- **Fix:** bump to `>=1.53.1`.

### SEC-8: dev-tree advisories, including critical Vite dev-server RCE (#283)

- **What:** `vite@6.4.5` is affected by GHSA-p4f5-76q4-ffq7 (critical, network-exposed dev server RCE). The dev tree also has `ws@8.22.2` (DoS), `parse5@7.3.0` (DoS), and moderate advisories in `minimatch`, `glob`, `terser`, `semver` and `postcss-selector-parser`.
- **Exposure:** `npm run dev` binds to localhost. `npm run storybook` passes no `--host`, and Storybook only binds to a fixed host when given one, so it likely listens on every interface. That makes the Vite issue reachable from the LAN while Storybook is running.
- **Fix:** bump Vite to `>=6.4.6`, bind Storybook to `127.0.0.1`, and re-triage the minimatch dismissal.

### SEC-9: `sw.js` cached as `public, immutable` for a year (#284)

- **What:** the `\.(js|…)$` long-cache location also matches the un-hashed `/sw.js`. `index.html` has no explicit `Cache-Control`.
- **Impact:** browsers bypass their HTTP cache for SW updates, but shared caches don't. In the reference deployment, NPM's per-host **Cache Assets** option enables proxy caching for `.js`, so a stale `sw.js` could pin clients to an old build and block security fixes from rolling out.
- **Fix:** add `no-cache` locations for `/sw.js` and `/index.html`.

### SEC-10: GA4 configuration for a child-directed app (#285)

- **What:** the loader calls `gtag('config', id)` with defaults. That leaves Google signals and ad personalisation on, sets `_ga` cookies (which contradicts SECURITY.md's "no cookies"), and sends an automatic `page_view` with the full `page_location` on top of the manual `page_path` one, so the first view is counted twice.
- **Fix:** pass `send_page_view: false`, `allow_google_signals: false` and `allow_ad_personalization_signals: false`, and correct SECURITY.md.

### SEC-16: compose port bypasses the reverse proxy; no runtime hardening (#291)

- **Port:** `"32800:8080"` binds `0.0.0.0`. Docker's iptables rules sit ahead of host firewalls, so the app is reachable over plain HTTP on the LAN without anything NPM provides (TLS, HSTS, access lists).
- **Hardening:** the compose service sets none of `read_only`, `cap_drop`, `no-new-privileges` or resource limits.
- **Fix:** put NPM and the app on a shared Docker network with no published port (or bind to loopback or a specific interface), add the hardening flags, and add NPM guidance to `docs/DEPLOYMENT.md`. The guidance should say not to duplicate the CSP in NPM's Advanced tab: browsers enforce every CSP header they receive, so a second one intersects with the first and would break GA. It should also say to keep the Portainer and Proxmox UIs off WAN.

### SEC-11: GA ID sanitized but not validated; Google tag host always in CSP (#286)

- **What:** `sanitizeGaId` accepts any `[A-Za-z0-9_-]` token, including `GTM-`, `AW-` and `DC-` IDs, which make Google serve a different third-party-configured payload. That payload runs on the origin with access to `localStorage` (child name, PIN). The CSP allowlists `www.googletagmanager.com` even when GA is never enabled, so the "independent backstop" is weaker than SECURITY.md says.
- **Fix:** validate against `^G-[A-Z0-9]{4,16}$`, and make the GA CSP hosts opt-in (related to #192).

### SEC-12: `/game/:gameId` resolves `Object.prototype` keys (#287)

- **What:** `gameComponents[gameId]` is a lookup on a plain object, so `/game/constructor` resolves to `Object` and lands on the ErrorBoundary. Keys such as `toString` and `__proto__` misbehave in the same way. Confirmed in Node.
- **Impact:** no code execution.
- **Fix:** use `Object.hasOwn`, a `Map`, or an object created with `Object.create(null)`.

### SEC-13: CSV defusal misses TAB and CR (#288)

- **What:** `escapeCsvField` handles leading `= + - @`, but OWASP's list also includes `\t` and `\r`.

### SEC-14: missing `form-action`, COOP and CORP (#289)

- **What:** CSP `form-action` doesn't fall back to `default-src`, so form targets are currently unrestricted. `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy` are absent.

### SEC-15: stale `audit-ci` allowlist and its 180-day age gate (#290)

- **What:** react-router 7.18.7 no longer triggers GHSA-qwww-vcr4-c8h2 (`npm audit --omit=dev` reports only es-toolkit). The allowlist entry dated 2026-07-28 hits its 180-day test gate on **2027-01-24** and will turn CI red for no reason.
- **Fix:** remove the entry and the test that guards it.

## Remediation (same day, v1.3.0)

Every finding above was fixed on branch `security/2026-12-24-audit-fixes` and released as **1.3.0**; see `CHANGELOG.md` § 1.3.0 for the per-finding detail. Each fix was written test-first, and each new guard was seen failing before the fix went in. For the live container checks, that meant running `e2e/nginx-headers.spec.js` against the pre-fix nginx config.

**SEC-11's "make the CSP Google tag host opt-in"**: first deferred, then resolved the same day as a *build-time* choice. A runtime-rendered config would need nginx to write a file at container start, which SEC-16's read-only root filesystem forbids, but a build-time choice has no such problem. `PLAYGROUND_ANALYTICS=off` (default) or `ga4` selects `nginx/csp-off.conf` (no third-party origin) or `nginx/csp-ga4.conf`. The release workflow publishes a separately scanned `-ga4` image for prebuilt-image users.

**Also fixed while verifying the remediation:** two e2e failures that also failed identically on untouched `main`:
- A UTC/local date bug that made the Parent Dashboard label every date one day early west of UTC, and recorded evening sessions under the next day.
- A visual-baseline race on the audio-game stories.

Neither was a security issue; see `CHANGELOG.md` § 1.3.0 Fixed.

## Accepted / no action (unchanged)

- **Parental-lock PIN:** stored in plaintext, with no rate limit and no recovery. This is documented as a deterrent, not a boundary, in SECURITY.md § Parental lock.
- **`style-src 'unsafe-inline'`:** an existing documented gap.
- **No TLS or HSTS in the container:** by design, terminated at NPM (see SEC-16 for making the proxy the *only* path in).
- **Existing pipeline-baseline issue:** #258 ("Pipeline Security") is already open to align CI controls with a sibling repo. It was not duplicated here.
