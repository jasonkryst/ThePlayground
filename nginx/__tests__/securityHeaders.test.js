import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..')
const NGINX_CONF_PATH = path.join(REPO_ROOT, 'nginx.conf')
const SECURITY_HEADERS_CONF_PATH = path.join(REPO_ROOT, 'nginx', 'security-headers.conf')
const DOCKERFILE_PATH = path.join(REPO_ROOT, 'Dockerfile')

const SECURITY_HEADERS_INCLUDE_MARKER = 'security-headers.conf'
const REQUIRED_HEADERS = [
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'SAMEORIGIN'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()'],
]

// Permissions-Policy's value contains regex metacharacters ( ) , that the
// original three header values didn't — escape before building a pattern.
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * nginx does not merge `add_header` directives across nesting levels (see
 * SEC-1, docs/superpowers/specs/2026-07-12-security-audit-findings.md): a
 * `location` block that declares its own `add_header` silently loses every
 * add_header inherited from its enclosing `server` block. This scans each
 * top-level `location` block and flags any that sets its own add_header
 * without also `include`-ing the shared security-headers snippet.
 *
 * Deliberately simple (no nested-brace handling) - this file's location
 * blocks never nest braces in their bodies.
 */
function findLocationsMissingSecurityHeaders(confText) {
  const locationBlocks = [...confText.matchAll(/location\s+([^{]*)\{([^{}]*)\}/g)]
  return locationBlocks
    .filter(([, , body]) => /add_header/i.test(body))
    .filter(([, , body]) => !body.includes(SECURITY_HEADERS_INCLUDE_MARKER))
    .map(([, selector]) => selector.trim())
}

describe('findLocationsMissingSecurityHeaders (validator)', () => {
  it('flags a location block that sets add_header without including the security-headers snippet', () => {
    const broken = `
      server {
        location ~* \\.(js|css)$ {
          expires 1y;
          add_header Cache-Control "public, immutable";
        }
      }
    `
    expect(findLocationsMissingSecurityHeaders(broken)).toEqual(['~* \\.(js|css)$'])
  })

  it('does not flag a location block that sets add_header and includes the security-headers snippet', () => {
    const fixed = `
      server {
        location ~* \\.(js|css)$ {
          expires 1y;
          add_header Cache-Control "public, immutable";
          include /etc/nginx/security-headers.conf;
        }
      }
    `
    expect(findLocationsMissingSecurityHeaders(fixed)).toEqual([])
  })

  it('does not flag a location block with no add_header of its own (relies on inheritance)', () => {
    const inheriting = `
      server {
        location / {
          try_files $uri $uri/ /index.html;
        }
      }
    `
    expect(findLocationsMissingSecurityHeaders(inheriting)).toEqual([])
  })
})

describe('nginx.conf', () => {
  const confText = fs.readFileSync(NGINX_CONF_PATH, 'utf8')

  it('does not silently drop security headers in any location block', () => {
    expect(findLocationsMissingSecurityHeaders(confText)).toEqual([])
  })
})

describe('nginx/security-headers.conf', () => {
  it('exists and declares all required security headers with `always`', () => {
    const snippetText = fs.readFileSync(SECURITY_HEADERS_CONF_PATH, 'utf8')
    for (const [name, value] of REQUIRED_HEADERS) {
      const pattern = new RegExp(`add_header\\s+${escapeRegExp(name)}\\s+"${escapeRegExp(value)}"\\s+always;`)
      expect(snippetText).toMatch(pattern)
    }
  })

  it('is copied into the image at the exact absolute path nginx.conf includes', () => {
    const dockerfileText = fs.readFileSync(DOCKERFILE_PATH, 'utf8')
    const copyMatch = dockerfileText.match(
      /COPY\s+nginx\/security-headers\.conf\s+(\S+)/
    )
    expect(copyMatch, 'Dockerfile must COPY nginx/security-headers.conf somewhere').not.toBeNull()

    const imagePath = copyMatch[1]
    const confText = fs.readFileSync(NGINX_CONF_PATH, 'utf8')
    const includeLines = [...confText.matchAll(/include\s+(\S+security-headers\.conf)\s*;/g)]
    expect(includeLines.length, 'nginx.conf must include the security-headers snippet').toBeGreaterThan(0)
    for (const [, includedPath] of includeLines) {
      expect(includedPath).toBe(imagePath)
    }
  })
})

/**
 * Guards SEC-2 (docs/superpowers/specs/2026-07-12-security-audit-findings.md):
 * extracts the raw Content-Security-Policy header value from
 * nginx/security-headers.conf so directive-level assertions don't depend on
 * the exact ordering/formatting of the full policy string.
 */
function extractCspValue(snippetText) {
  const match = snippetText.match(/add_header\s+Content-Security-Policy\s+"([^"]+)"\s+always;/)
  return match ? match[1] : null
}

const CSP_PROFILES = ['off', 'ga4']
const cspProfilePath = profile => path.join(REPO_ROOT, 'nginx', `csp-${profile}.conf`)
const cspFor = profile => extractCspValue(fs.readFileSync(cspProfilePath(profile), 'utf8'))

describe.each(CSP_PROFILES)('Content-Security-Policy (SEC-2), %s profile', profile => {
  const csp = cspFor(profile)

  it('is declared with `always`', () => {
    expect(csp).not.toBeNull()
  })

  it.each([
    `default-src 'self'`,
    `img-src 'self' data:`,
    `style-src 'self' 'unsafe-inline'`,
    `media-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `frame-ancestors 'self'`,
  ])('includes the directive: %s', (directive) => {
    expect(csp).toContain(directive)
  })

  it('does not allow inline or eval script execution (no unsafe-inline/unsafe-eval on script-src)', () => {
    const scriptSrc = csp.match(/script-src ([^;]+)/)[1]
    expect(scriptSrc).not.toContain('unsafe-inline')
    expect(scriptSrc).not.toContain('unsafe-eval')
  })

  it('does not allow any wildcard host in default-src (would defeat the policy)', () => {
    const defaultSrc = csp.match(/default-src ([^;]+)/)[1]
    expect(defaultSrc).not.toContain('*')
  })
})

describe('server_tokens off (SEC-3)', () => {
  it('nginx.conf disables server_tokens so the nginx version is not disclosed', () => {
    const confText = fs.readFileSync(NGINX_CONF_PATH, 'utf8')
    expect(confText).toMatch(/server_tokens\s+off;/)
  })
})

/**
 * Guards SEC-4 (docs/superpowers/specs/2026-07-12-security-audit-findings.md):
 * a floating base-image tag (`alpine`, `latest`, no tag at all) makes builds
 * non-reproducible and silently inherits upstream regressions. Accepts a
 * tag containing a version number (major, or major.minor, or major.minor.patch)
 * or a `@sha256:` digest pin.
 */
function isPinnedImageTag(image) {
  if (/@sha256:[0-9a-f]{64}$/i.test(image)) return true
  const tagMatch = image.match(/:([^:]+)$/)
  if (!tagMatch) return false
  const tag = tagMatch[1]
  if (tag === 'latest') return false
  return /\d/.test(tag)
}

describe('isPinnedImageTag (validator)', () => {
  it('accepts a major.minor pinned tag', () => {
    expect(isPinnedImageTag('nginx:1.27-alpine')).toBe(true)
  })

  it('accepts a digest-pinned image', () => {
    expect(isPinnedImageTag(`nginx@sha256:${'a'.repeat(64)}`)).toBe(true)
  })

  it('rejects a floating alias tag with no version (e.g. nginx:alpine)', () => {
    expect(isPinnedImageTag('nginx:alpine')).toBe(false)
  })

  it('rejects an explicit latest tag', () => {
    expect(isPinnedImageTag('node:latest')).toBe(false)
  })

  it('rejects an image with no tag at all', () => {
    expect(isPinnedImageTag('nginx')).toBe(false)
  })
})

describe('Dockerfile image pinning and non-root runtime (SEC-4)', () => {
  const dockerfileText = fs.readFileSync(DOCKERFILE_PATH, 'utf8')
  const fromImages = [...dockerfileText.matchAll(/^FROM\s+(\S+)/gm)].map(([, image]) => image)

  it('pins every FROM image to a specific version (no floating tags)', () => {
    expect(fromImages.length).toBeGreaterThan(0)
    for (const image of fromImages) {
      expect(isPinnedImageTag(image), `${image} is not pinned to a version`).toBe(true)
    }
  })

  it('runs the runtime (final) stage on the non-root nginx-unprivileged image', () => {
    const runtimeImage = fromImages[fromImages.length - 1]
    expect(runtimeImage.startsWith('nginxinc/nginx-unprivileged:')).toBe(true)
  })
})

/**
 * Guards issue #193: Node only ever promotes an even-numbered major to
 * Active LTS (each October, for that year's April release) — odd majors are
 * short-lived "Current" releases that never go LTS at all. Landing the build
 * stage on an odd major would put the codebase on a release with no LTS
 * window whatsoever, unlike an even major before its own LTS date (merely
 * early, not permanently unsupported). See .github/dependabot.yml, which
 * blocks Dependabot from auto-opening major-bump PRs for this same reason.
 */
function nodeBuildStageMajor(dockerfileText) {
  const match = dockerfileText.match(/^FROM\s+node:(\d+)/m)
  return match ? Number(match[1]) : null
}

describe('nodeBuildStageMajor (validator)', () => {
  it('extracts the major version from the build-stage node image', () => {
    expect(nodeBuildStageMajor('FROM node:24-alpine AS build\n')).toBe(24)
  })

  it('returns null when no node build stage is found', () => {
    expect(nodeBuildStageMajor('FROM nginx:1.27-alpine\n')).toBeNull()
  })
})

describe('Dockerfile build-stage Node version is LTS-track (issue #193)', () => {
  const dockerfileText = fs.readFileSync(DOCKERFILE_PATH, 'utf8')
  const major = nodeBuildStageMajor(dockerfileText)

  it('pins the build stage to an even major (Node only ever promotes even majors to LTS)', () => {
    expect(major).not.toBeNull()
    expect(major % 2).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 2026-12-24 full audit (docs/superpowers/specs/2026-12-24-security-audit-findings.md)
// ---------------------------------------------------------------------------

/**
 * Minimal model of nginx location selection, enough for this file's config:
 * an exact `location = /x` match wins outright; otherwise the first matching
 * regex (`~` / `~*`) in file order; otherwise the longest prefix match.
 * Returns the matched block's body text, or null.
 */
function resolveLocation(confText, uri) {
  // Anchored to line start (after optional indentation): prose comments in
  // nginx.conf mention the word "location" too, and an unanchored match
  // would swallow the real block that follows one.
  const blocks = [...confText.matchAll(/^[ \t]*location\s+([^{]*)\{([^{}]*)\}/gm)].map(([, selector, body]) => {
    const parts = selector.trim().split(/\s+/)
    if (parts[0] === '=') return { kind: 'exact', value: parts[1], body }
    if (parts[0] === '~*') return { kind: 'regex', value: new RegExp(parts[1], 'i'), body }
    if (parts[0] === '~') return { kind: 'regex', value: new RegExp(parts[1]), body }
    return { kind: 'prefix', value: parts[0], body }
  })
  const exact = blocks.find(b => b.kind === 'exact' && b.value === uri)
  if (exact) return exact.body
  const regex = blocks.find(b => b.kind === 'regex' && b.value.test(uri))
  if (regex) return regex.body
  const prefixes = blocks.filter(b => b.kind === 'prefix' && uri.startsWith(b.value))
  prefixes.sort((a, b) => b.value.length - a.value.length)
  return prefixes[0]?.body ?? null
}

/** The Cache-Control value a location body sets, or null if it sets none. */
function cacheControlOf(body) {
  return body?.match(/add_header\s+Cache-Control\s+"([^"]+)"/)?.[1] ?? null
}

describe('resolveLocation (validator)', () => {
  const conf = `
    location / { try_files $uri /index.html; }
    location = /sw.js { add_header Cache-Control "no-cache"; }
    location ~* \\.(js|css)$ { add_header Cache-Control "public, immutable"; }
  `
  it('prefers an exact match over a regex that also matches', () => {
    expect(cacheControlOf(resolveLocation(conf, '/sw.js'))).toBe('no-cache')
  })
  it('falls through to the regex for other matching URIs', () => {
    expect(cacheControlOf(resolveLocation(conf, '/assets/app-abc123.js'))).toBe('public, immutable')
  })
  it('falls back to the longest prefix when no exact/regex matches', () => {
    expect(resolveLocation(conf, '/admin')).toContain('try_files')
  })
  it('negative: a "location" word inside a comment is not parsed as a block', () => {
    const withComment = `
      # any location block below that sets add_header must include the snippet
      location / { try_files $uri /index.html; }
    `
    expect(resolveLocation(withComment, '/admin')).toContain('try_files')
  })
  it('regex matching is case-insensitive for ~*', () => {
    expect(cacheControlOf(resolveLocation(conf, '/assets/APP.JS'))).toBe('public, immutable')
  })
})

describe('Cache policy for un-hashed entry points (SEC-9, issue #284)', () => {
  const confText = fs.readFileSync(NGINX_CONF_PATH, 'utf8')

  // /sw.js decides which precached build a client runs; /index.html is
  // where every SPA route ends up (try_files … /index.html re-matches
  // `location = /index.html` after the internal redirect). Neither filename
  // is content-hashed, so neither may ever be cached as immutable.
  it.each(['/sw.js', '/index.html', '/manifest.webmanifest'])('%s is served with Cache-Control: no-cache', uri => {
    expect(cacheControlOf(resolveLocation(confText, uri))).toBe('no-cache')
  })

  it.each(['/sw.js', '/index.html'])('negative: %s is never immutable or long-lived', uri => {
    const cc = cacheControlOf(resolveLocation(confText, uri)) ?? ''
    expect(cc).not.toMatch(/immutable/)
    expect(resolveLocation(confText, uri)).not.toMatch(/expires\s+(?!-1|0|off|epoch)\S+/)
  })

  it('the SPA fallback internally redirects to /index.html (so the exact block above applies to every route)', () => {
    expect(resolveLocation(confText, '/admin')).toMatch(/try_files\s+\$uri\s+\$uri\/\s+\/index\.html;/)
  })

  it('hashed Vite/Workbox assets keep the long immutable cache (fix did not remove caching)', () => {
    for (const uri of ['/assets/index-BljuYfFG.js', '/workbox-9c191d2f.js', '/assets/index-abc.css']) {
      expect(cacheControlOf(resolveLocation(confText, uri)), uri).toBe('public, immutable')
    }
  })

  it('every location that sets Cache-Control still includes the security headers (SEC-1 still holds)', () => {
    expect(findLocationsMissingSecurityHeaders(confText)).toEqual([])
  })
})

describe('Cross-origin isolation headers and CSP form-action (SEC-14, issue #289)', () => {
  const snippetText = fs.readFileSync(SECURITY_HEADERS_CONF_PATH, 'utf8')

  it.each([
    ['Cross-Origin-Opener-Policy', 'same-origin'],
    ['Cross-Origin-Resource-Policy', 'same-origin'],
  ])('declares %s: %s with `always`', (name, value) => {
    expect(snippetText).toMatch(new RegExp(`add_header\\s+${escapeRegExp(name)}\\s+"${escapeRegExp(value)}"\\s+always;`))
  })

  it.each(CSP_PROFILES)("restricts form submissions to the app's own origin in the %s profile (form-action does not fall back to default-src)", profile => {
    expect(cspFor(profile)).toContain(`form-action 'self'`)
  })

  it('negative: does not set Cross-Origin-Embedder-Policy (require-corp would block the opt-in GA script)', () => {
    expect(snippetText).not.toMatch(/add_header\s+Cross-Origin-Embedder-Policy/i)
  })
})

describe('e2e live-header test boots the same nginx image the Dockerfile ships', () => {
  it('nginx-headers.spec.js and the Dockerfile runtime stage name the identical image tag', () => {
    const dockerfileText = fs.readFileSync(DOCKERFILE_PATH, 'utf8')
    const runtimeImage = [...dockerfileText.matchAll(/^FROM\s+(\S+)/gm)].map(([, image]) => image).pop()
    const e2eText = fs.readFileSync(path.join(REPO_ROOT, 'e2e', 'nginx-headers.spec.js'), 'utf8')
    const e2eImages = [...e2eText.matchAll(/'(nginxinc\/nginx-unprivileged:[^']+)'/g)].map(([, image]) => image)
    expect(e2eImages.length).toBeGreaterThan(0)
    for (const image of e2eImages) expect(image).toBe(runtimeImage)
  })
})

// SEC-11 carry-over (issue #286): the Google tag host used to be in the CSP of
// every deployment, even ones that never enable GA. It is now a build-time
// choice: `PLAYGROUND_ANALYTICS=off` (default) or `ga4`, selecting
// nginx/csp-<profile>.conf. A runtime-rendered config was ruled out because
// SEC-16's read-only root filesystem forbids writing one at container start.
describe('CSP analytics profiles (SEC-11 carry-over)', () => {
  const dockerfileText = fs.readFileSync(DOCKERFILE_PATH, 'utf8')
  const snippetText = fs.readFileSync(SECURITY_HEADERS_CONF_PATH, 'utf8')
  const directives = csp => Object.fromEntries(csp.split(';').map(d => d.trim()).filter(Boolean).map(d => {
    const [name, ...values] = d.split(/\s+/)
    return [name, values]
  }))

  it('exactly the two profiles exist (nothing else can be selected by the build arg)', () => {
    const files = fs.readdirSync(path.join(REPO_ROOT, 'nginx')).filter(f => /^csp-.*\.conf$/.test(f)).sort()
    expect(files).toEqual(['csp-ga4.conf', 'csp-off.conf'])
  })

  it.each(CSP_PROFILES)('the %s profile declares its CSP with `always`', profile => {
    expect(cspFor(profile)).not.toBeNull()
  })

  it("off (the default) allows no third-party origin anywhere: script-src and connect-src are 'self' only", () => {
    const d = directives(cspFor('off'))
    expect(d['script-src']).toEqual(["'self'"])
    expect(d['connect-src']).toEqual(["'self'"])
    expect(cspFor('off')).not.toMatch(/https?:|\*\./)
  })

  it('ga4 adds exactly the Google tag script host and the GA collection hosts, nothing more', () => {
    const d = directives(cspFor('ga4'))
    expect(d['script-src']).toEqual(["'self'", 'https://www.googletagmanager.com'])
    expect(d['connect-src']).toEqual(["'self'", 'https://*.google-analytics.com', 'https://*.googletagmanager.com'])
  })

  it('apart from script-src/connect-src the two profiles are identical (no accidental drift)', () => {
    const off = directives(cspFor('off'))
    const ga4 = directives(cspFor('ga4'))
    for (const key of ['script-src', 'connect-src']) { delete off[key]; delete ga4[key] }
    expect(ga4).toEqual(off)
  })

  it('negative: the shared snippet no longer hard-codes a CSP; it includes the selected profile', () => {
    expect(extractCspValue(snippetText)).toBeNull()
    expect(snippetText).toMatch(/include\s+\/etc\/nginx\/csp\.conf;/)
  })

  it("the Dockerfile's runtime stage takes PLAYGROUND_ANALYTICS with a default of off", () => {
    const runtimeStage = dockerfileText.slice(dockerfileText.lastIndexOf('FROM '))
    expect(runtimeStage).toMatch(/^ARG PLAYGROUND_ANALYTICS=off$/m)
  })

  it('the Dockerfile copies the selected profile to the exact path the snippet includes', () => {
    expect(dockerfileText).toMatch(/^COPY nginx\/csp-\$\{PLAYGROUND_ANALYTICS\}\.conf \/etc\/nginx\/csp\.conf$/m)
  })

  it('docker-compose.yml passes the build arg through, defaulting to off', () => {
    const compose = fs.readFileSync(path.join(REPO_ROOT, 'docker-compose.yml'), 'utf8')
    expect(compose).toMatch(/PLAYGROUND_ANALYTICS:\s*["']?\$\{PLAYGROUND_ANALYTICS:-off\}["']?/)
  })
})

describe('docs/DEPLOYMENT.md shows the real nginx config (no drift)', () => {
  const deploymentMd = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'DEPLOYMENT.md'), 'utf8').replace(/\r\n/g, '\n')
  it.each([
    ['nginx.conf', NGINX_CONF_PATH],
    ['nginx/security-headers.conf', SECURITY_HEADERS_CONF_PATH],
  ])('the annotated %s matches the shipped file byte for byte', (_label, file) => {
    expect(deploymentMd).toContain(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim())
  })

  it('documents both CSP profiles and the build arg that selects them', () => {
    expect(deploymentMd).toContain('nginx/csp-off.conf')
    expect(deploymentMd).toContain('nginx/csp-ga4.conf')
    expect(deploymentMd).toMatch(/PLAYGROUND_ANALYTICS=ga4/)
  })
})

// Every e2e spec that boots a live nginx container (nginx-headers, pwa-csp,
// confetti-csp) must run the Dockerfile's image AND mount every file the
// shipped config includes. pwa-csp/confetti-csp had stayed on 1.30-alpine
// after the 1.31 bump, and broke outright when security-headers.conf began
// including /etc/nginx/csp.conf, because they didn't mount it.
describe('every live-nginx e2e spec matches the shipped image and include set', () => {
  const dockerfileText = fs.readFileSync(DOCKERFILE_PATH, 'utf8')
  const runtimeImage = [...dockerfileText.matchAll(/^FROM\s+(\S+)/gm)].map(([, image]) => image).pop()
  const specs = fs.readdirSync(path.join(REPO_ROOT, 'e2e'))
    .filter(f => f.endsWith('.spec.js'))
    .map(f => ({ f, text: fs.readFileSync(path.join(REPO_ROOT, 'e2e', f), 'utf8') }))
    .filter(({ text }) => /'nginxinc\/nginx-unprivileged:/.test(text))
  const includes = [...fs.readFileSync(SECURITY_HEADERS_CONF_PATH, 'utf8').matchAll(/^\s*include\s+(\S+);/gm)].map(([, p]) => p)

  it('finds all three live-nginx specs (the checks below are not vacuous)', () => {
    expect(specs.map(s => s.f).sort()).toEqual(['confetti-csp.spec.js', 'nginx-headers.spec.js', 'pwa-csp.spec.js'])
    expect(includes).toContain('/etc/nginx/csp.conf')
  })

  it.each(['confetti-csp.spec.js', 'nginx-headers.spec.js', 'pwa-csp.spec.js'])('%s boots exactly the Dockerfile runtime image', f => {
    const { text } = specs.find(s => s.f === f)
    const images = [...text.matchAll(/'(nginxinc\/nginx-unprivileged:[^']+)'/g)].map(([, image]) => image)
    for (const image of images) expect(image).toBe(runtimeImage)
    // prose mentions of the tag must not drift either
    expect(text.match(/nginx-unprivileged:[\w.-]+/g).every(t => t === runtimeImage.replace(/^nginxinc\//, ''))).toBe(true)
  })

  it.each(['confetti-csp.spec.js', 'nginx-headers.spec.js', 'pwa-csp.spec.js'])('%s mounts every file security-headers.conf includes', f => {
    const { text } = specs.find(s => s.f === f)
    for (const inc of includes) expect(text, inc).toContain(`:${inc}:ro\``)
  })
})
