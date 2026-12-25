// @vitest-environment node
//
// Guards the 2026-11-11 Dependabot alert triage (see SECURITY.md → Dependency
// policy → "Dev-tree advisories"). Reads the committed package-lock.json, so
// it checks what `npm ci` actually installs, not just the declared ranges.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..')
const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
const lock = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8'))
const securityMd = fs.readFileSync(path.join(REPO_ROOT, 'SECURITY.md'), 'utf8')

/** Every installed copy of `name` in the lockfile: [{ at, version, dev }]. */
function installed(name) {
  return Object.entries(lock.packages)
    .filter(([key]) => key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`))
    .map(([at, meta]) => ({ at, version: meta.version, dev: meta.dev === true }))
}

/** Numeric x.y.z comparison (no prerelease handling needed for these packages). */
function cmp(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i]
  return 0
}
const inRange = (v, min, maxExclusive) => cmp(v, min) >= 0 && cmp(v, maxExclusive) < 0

describe('cmp (validator)', () => {
  it('orders by major, then minor, then patch', () => {
    expect(cmp('6.16.1', '6.15.9')).toBeGreaterThan(0)
    expect(cmp('11.1.1', '9.0.1')).toBeGreaterThan(0)
    expect(cmp('1.2.3', '1.2.3')).toBe(0)
  })
  it('negative: does not compare lexically ("10" > "9")', () => {
    expect(cmp('9.0.1', '10.0.0')).toBeLessThan(0)
  })
})

describe('fixed advisories stay fixed (package-lock.json)', () => {
  it('qs is installed somewhere (the check below is not vacuous)', () => {
    expect(installed('qs').length).toBeGreaterThan(0)
  })

  it('negative: no qs copy is in GHSA-q8mj-m7cp-5q26 / GHSA-6pq8-jhm2-2vcw ranges (6.7.0 – 6.16.0)', () => {
    for (const { at, version } of installed('qs')) {
      expect(inRange(version, '6.7.0', '6.16.1'), `${at}@${version}`).toBe(false)
    }
  })

  it('uuid is installed somewhere (the check below is not vacuous)', () => {
    expect(installed('uuid').length).toBeGreaterThan(0)
  })

  it('negative: no uuid copy is in a GHSA-w5hq-g745-h8pq range (<11.1.1, 12.0.0, 13.0.0)', () => {
    for (const { at, version } of installed('uuid')) {
      const vulnerable =
        cmp(version, '11.1.1') < 0 || inRange(version, '12.0.0', '12.0.1') || inRange(version, '13.0.0', '13.0.1')
      expect(vulnerable, `${at}@${version}`).toBe(false)
    }
  })

  it('package.json overrides force patched qs and uuid', () => {
    expect(pkg.overrides?.qs).toBe('^6.16.2')
    expect(pkg.overrides?.['@storybook/addon-actions']?.uuid).toBe('^11.1.1')
  })

  it('negative: the uuid override is scoped to @storybook/addon-actions, not global (other consumers already use a newer major)', () => {
    expect(pkg.overrides?.uuid).toBeUndefined()
  })

  it('negative: no glob copy is in the GHSA-3g3m-2fjr-6pw4 range (9.0.0 – 14.0.1)', () => {
    const copies = installed('glob')
    expect(copies.length).toBeGreaterThan(0)
    for (const { at, version } of copies) {
      expect(inRange(version, '9.0.0', '14.0.2'), `${at}@${version}`).toBe(false)
    }
  })

  it('glob is overridden to ^14.0.6 for exactly its two affected consumers (workbox-build, docgen-typescript)', () => {
    // Floor raised from ^14.0.2 to ^14.0.6 for GHSA-qxr8-q827-836c / GHSA-c6wh-w8c3-cv3g (2026-12-24, SEC-8).
    expect(pkg.overrides?.['workbox-build']?.glob).toBe('^14.0.6')
    expect(pkg.overrides?.['@joshwooding/vite-plugin-react-docgen-typescript']?.glob).toBe('^14.0.6')
  })

  it('terser is overridden to ^5.51.3 (GHSA-6jpm-p5cq-9q44; @rollup/plugin-terser via workbox pinned an older 5.x)', () => {
    expect(pkg.overrides?.terser).toBe('^5.51.3')
  })

  it('negative: every terser consumer is on major 5 (so the global terser override cannot cross a breaking major)', () => {
    const copies = installed('terser')
    expect(copies.length).toBeGreaterThan(0)
    for (const { at, version } of copies) expect(version.split('.')[0], `${at}@${version}`).toBe('5')
  })

  it('negative: glob is not overridden globally (glob 7 consumers predate the advisory and use a different API)', () => {
    expect(pkg.overrides?.glob).toBeUndefined()
  })

  it('negative: no basic-ftp copy is in the GHSA-c475-qrg2-pj4r range (<= 6.2.0)', () => {
    const copies = installed('basic-ftp')
    expect(copies.length).toBeGreaterThan(0)
    for (const { at, version } of copies) {
      expect(cmp(version, '6.2.1') < 0, `${at}@${version}`).toBe(false)
    }
  })

  it('negative: no colord copy is in the GHSA-2wm5-q62r-hmrv range (< 2.9.4)', () => {
    const copies = installed('colord')
    expect(copies.length).toBeGreaterThan(0)
    for (const { at, version } of copies) {
      expect(cmp(version, '2.9.4') < 0, `${at}@${version}`).toBe(false)
    }
  })

  // Production-tree advisories (2026-12-10). These gate `npm-audit` in CI,
  // which blocks every PR, so a regression here stalls all merges.
  it('negative: no react-router copy is in the GHSA-2rq8-3rm6-2w8f / GHSA-qhgm-jj2j-75wj ranges (7.0.0 – 7.18.4, 8.0.0 – 8.5.0)', () => {
    const copies = installed('react-router')
    expect(copies.length).toBeGreaterThan(0)
    for (const { at, version } of copies) {
      const vulnerable = inRange(version, '7.0.0', '7.18.5') || inRange(version, '8.0.0', '8.5.1')
      expect(vulnerable, `${at}@${version}`).toBe(false)
    }
  })

  it('negative: no i18next copy is in the GHSA-6jcc-5g8w-32mx range (< 26.3.4)', () => {
    const copies = installed('i18next')
    expect(copies.length).toBeGreaterThan(0)
    for (const { at, version } of copies) {
      expect(cmp(version, '26.3.4') < 0, `${at}@${version}`).toBe(false)
    }
  })

  it('package.json declares patched floors for react-router-dom and i18next (a fresh resolve cannot regress)', () => {
    const floor = range => range.replace(/^[\^~]/, '')
    expect(cmp(floor(pkg.dependencies['react-router-dom']), '7.18.5')).toBeGreaterThanOrEqual(0)
    expect(cmp(floor(pkg.dependencies.i18next), '26.3.4')).toBeGreaterThanOrEqual(0)
  })
})

// 2026-12-24 full audit: SEC-7 (issue #282, production tree) and SEC-8
// (issue #283, dev tree). Ranges are copied from each advisory; the
// `toBeGreaterThan(0)` checks keep every loop from passing vacuously.
describe('2026-12-24 audit: SEC-7 / SEC-8 advisories stay fixed', () => {
  /** Every installed copy must sit outside [min, maxExclusive). */
  function expectNoneInRange(name, min, maxExclusive) {
    const copies = installed(name)
    expect(copies.length, `${name} is not installed at all`).toBeGreaterThan(0)
    for (const { at, version } of copies) {
      expect(inRange(version, min, maxExclusive), `${at}@${version}`).toBe(false)
    }
  }

  it('SEC-7 negative: no es-toolkit copy is in the GHSA-mc5p-3gj7-h877 range (1.26.0 – 1.53.0)', () => {
    expectNoneInRange('es-toolkit', '1.26.0', '1.53.1')
  })

  it('SEC-7: es-toolkit (via recharts) is still a production dependency, so this guard is meaningful', () => {
    expect(installed('es-toolkit').some(c => !c.dev)).toBe(true)
  })

  it('SEC-8 negative: no vite copy is in the GHSA-p4f5-76q4-ffq7 range (4.0.0 – 6.4.5, dev-server RCE)', () => {
    expectNoneInRange('vite', '4.0.0', '6.4.6')
  })

  it('SEC-8: package.json declares a patched vite floor (a fresh resolve cannot regress)', () => {
    const floor = pkg.devDependencies.vite.replace(/^[\^~]/, '')
    expect(cmp(floor, '6.4.6')).toBeGreaterThanOrEqual(0)
  })

  it('SEC-8 negative: no ws copy is in the GHSA-37g9-w4hg-h9qr range (8.0.0 – 8.22.x)', () => {
    expectNoneInRange('ws', '8.0.0', '8.23.0')
  })

  it('SEC-8 negative: no parse5 copy is in the GHSA-wp8c-jm64-5g84 range (7.0.0 – 8.1.0)', () => {
    expectNoneInRange('parse5', '7.0.0', '8.1.1')
  })

  it('SEC-8 negative: no glob copy is in the GHSA-qxr8-q827-836c / GHSA-c6wh-w8c3-cv3g ranges (13.0.5 – 14.0.5)', () => {
    expectNoneInRange('glob', '13.0.5', '14.0.6')
  })

  it('SEC-8 negative: no terser copy is in the GHSA-6jpm-p5cq-9q44 range (5.0.0 – 5.51.2)', () => {
    expectNoneInRange('terser', '5.0.0', '5.51.3')
  })

  it('SEC-8 negative: no postcss-selector-parser copy is in the GHSA-67xj-gfww-g738 range (7.0.0 – 7.1.7)', () => {
    expectNoneInRange('postcss-selector-parser', '7.0.0', '7.1.8')
  })

  it('SEC-8 negative: no semver copy outside Stryker is in a GHSA-rfgr-cjwv-66j6 range', () => {
    const vulnerable = installed('semver')
      .filter(({ version }) => inRange(version, '6.0.0', '6.3.2') || inRange(version, '7.0.0', '7.8.6'))
      .filter(({ at }) => !at.includes('@stryker-mutator/'))
    expect(vulnerable.map(c => `${c.at}@${c.version}`)).toEqual([])
  })

  it('SEC-8 negative: semver is never a production dependency (Stryker-only dismissal rationale)', () => {
    for (const { at, version, dev } of installed('semver')) {
      expect(dev, `${at}@${version} is in the production tree`).toBe(true)
    }
  })

  it('SEC-8 negative: no minimatch copy outside Stryker is in any 2026-12 advisory range (7.0.0 – 11.0.9)', () => {
    const vulnerable = installed('minimatch')
      .filter(({ version }) => inRange(version, '7.0.0', '11.0.10'))
      .filter(({ at }) => !at.includes('@stryker-mutator/'))
    expect(vulnerable.map(c => `${c.at}@${c.version}`)).toEqual([])
  })

  it('SEC-8: the Storybook dev server is bound to loopback, never the LAN (vite dev-server exposure)', () => {
    expect(pkg.scripts.storybook).toMatch(/--host[ =]127\.0\.0\.1\b/)
  })

  it('SEC-8 negative: no dev-server script binds to all interfaces', () => {
    for (const [name, script] of Object.entries(pkg.scripts)) {
      expect(script, `scripts.${name}`).not.toMatch(ALL_INTERFACES_HOST)
    }
  })

  // A bare `--host` (vite/storybook: "listen on all addresses") or an explicit
  // all-interfaces value — but not `--host 127.0.0.1`.
  const ALL_INTERFACES_HOST = /--host(?:[ =](?:0\.0\.0\.0|::|true)(?=\s|$)|(?=\s+-|\s*$))/

  it.each([
    ['vite --host', true],
    ['vite --host --port 5173', true],
    ['vite --host 0.0.0.0', true],
    ['vite --host=::', true],
    ['storybook dev -p 6006 --host 127.0.0.1', false],
    ['vite --host=localhost', false],
    ['vite', false],
  ])('ALL_INTERFACES_HOST (validator): %s → %s', (script, expected) => {
    expect(ALL_INTERFACES_HOST.test(script)).toBe(expected)
  })

  it('SEC-8: vite.config.js never sets server.host / preview.host to an all-interfaces value', () => {
    const viteConfig = fs.readFileSync(path.join(REPO_ROOT, 'vite.config.js'), 'utf8')
    expect(viteConfig).not.toMatch(/host\s*:\s*(true|['"]0\.0\.0\.0['"]|['"]::['"])/)
  })

  it.each(['GHSA-mc5p-3gj7-h877', 'GHSA-p4f5-76q4-ffq7', 'GHSA-rfgr-cjwv-66j6'])('SECURITY.md documents %s', ghsa => {
    expect(securityMd).toContain(ghsa)
  })
})

describe('dismissed advisories: rationale still holds', () => {
  // GHSA-g3hv-75wg-m249 (minimatch) and GHSA-gcqx-w48m-w2h4 (deepmerge) were
  // dismissed as tolerable risk because both are dev/build-only and only see
  // patterns/options from this repo's own config. If either ever ships in the
  // production tree, that reasoning is void — fail and force a re-review.
  it.each(['minimatch', 'deepmerge'])('negative: %s is never a production dependency', name => {
    const copies = installed(name)
    expect(copies.length).toBeGreaterThan(0)
    for (const { at, version, dev } of copies) {
      expect(dev, `${at}@${version} is in the production tree`).toBe(true)
    }
  })

  it('negative: the only minimatch copy still in the GHSA-g3hv-75wg-m249 range (7.0.0 – 11.0.0) is Stryker’s own', () => {
    // glob 14 moved workbox's and docgen's paths to minimatch 11; Stryker pins
    // ~10.2.4 directly. A new vulnerable copy anywhere else means a new
    // consumer to fix, not one already covered by the dismissal.
    const vulnerable = installed('minimatch').filter(({ version }) => inRange(version, '7.0.0', '11.0.1'))
    expect(vulnerable.map(c => c.at)).toEqual(['node_modules/@stryker-mutator/core/node_modules/minimatch'])
  })

  it.each(['GHSA-g3hv-75wg-m249', 'GHSA-gcqx-w48m-w2h4'])('SECURITY.md documents the %s dismissal', ghsa => {
    expect(securityMd).toContain(ghsa)
  })
})
