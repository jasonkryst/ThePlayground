import { test, expect } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Verifies the real nginx.conf's runtime behavior against a live nginx
// server (SEC-1, SEC-2, SEC-3) — the static check in
// nginx/__tests__/securityHeaders.test.js catches the config-text pattern,
// but only a live request proves nginx actually sends the headers. Spins up
// the same pinned, non-root image the Dockerfile ships
// (nginxinc/nginx-unprivileged:1.31-alpine) directly (not the full
// Dockerfile build, which requires `npm run build` first and is slow),
// mounting this repo's nginx.conf/security-headers.conf plus minimal
// fixture assets. Also asserts the nginx process itself is non-root
// (SEC-4) and that the Server header discloses no version (SEC-3).
// Requires Docker; skips (not fails) when unavailable so `npm run e2e`
// still runs on machines without it.

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')
const CONTAINER_NAME = `playground-nginx-headers-test-${process.pid}`

const EXPECTED_SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  // SEC-14 (issue #289)
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
}

// Checked separately from EXPECTED_SECURITY_HEADERS (exact-match map) since
// the full CSP string is long — directive-level substring checks are more
// resilient to reordering and easier to read on failure.
const EXPECTED_CSP_DIRECTIVES = [
  `default-src 'self'`,
  `script-src 'self';`, // default `off` profile: no Google tag host (SEC-11)
  `connect-src 'self';`,
  `object-src 'none'`,
  `frame-ancestors 'self'`,
  `form-action 'self'`, // SEC-14 (issue #289)
]

function dockerAvailable() {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function assertSecurityHeaders(headers) {
  for (const [name, value] of Object.entries(EXPECTED_SECURITY_HEADERS)) {
    expect(headers[name], `missing/wrong ${name} header`).toBe(value)
  }
  for (const directive of EXPECTED_CSP_DIRECTIVES) {
    expect(headers['content-security-policy'], 'missing content-security-policy header').toContain(directive)
  }
  // Default profile allows no third-party origin anywhere (SEC-11 carry-over).
  expect(headers['content-security-policy']).not.toMatch(/https?:/)
}

test.describe('nginx security headers (live container)', () => {
  // Forced serial: this describe's tests share one docker container from
  // a single beforeAll. Without this, fullyParallel (playwright.config.js)
  // can shard those tests across multiple workers, and beforeAll runs once
  // per worker -- so up to N redundant containers get created/started
  // concurrently for what is semantically one shared fixture, needlessly
  // multiplying CPU/Docker load on constrained CI runners (observed
  // contributing to "container did not become ready in time" under a 2-CPU
  // constraint locally). Serial mode guarantees exactly one container.
  test.describe.configure({ mode: 'serial' })
  test.skip(!dockerAvailable(), 'Docker is not available in this environment')

  let fixtureDir
  let containerPort

  test.beforeAll(() => {
    fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-nginx-fixture-'))
    // mkdtempSync creates its directory with mode 0700 (owner-only) by
    // Node's design -- fine for a host-side temp dir, but nginx-unprivileged
    // runs as its own uid (101) inside the container, which a real Linux
    // Docker host enforces strictly against a bind-mounted 0700 directory it
    // doesn't own (403 Forbidden on every request, confirmed via the real
    // nginx access log on a GitHub Actions run). Never surfaced locally on
    // Docker Desktop for Windows, which doesn't enforce POSIX bind-mount
    // permissions the same way a native Linux host does.
    fs.chmodSync(fixtureDir, 0o755)
    fs.writeFileSync(path.join(fixtureDir, 'index.html'), '<!doctype html><title>fixture</title>')
    fs.mkdirSync(path.join(fixtureDir, 'assets'))
    fs.writeFileSync(path.join(fixtureDir, 'assets', 'app.js'), 'console.log(1)')
    fs.writeFileSync(path.join(fixtureDir, 'assets', 'app.css'), 'body{}')
    fs.writeFileSync(path.join(fixtureDir, 'assets', 'font.woff2'), 'fake-font')
    fs.writeFileSync(path.join(fixtureDir, 'assets', 'image.png'), 'fake-png')
    fs.mkdirSync(path.join(fixtureDir, 'sounds'))
    fs.writeFileSync(path.join(fixtureDir, 'sounds', 'test.mp3'), 'fake-mp3')
    // Un-hashed PWA entry points (SEC-9) next to a hashed Workbox runtime chunk.
    fs.writeFileSync(path.join(fixtureDir, 'sw.js'), 'self.addEventListener("install", () => {})')
    fs.writeFileSync(path.join(fixtureDir, 'workbox-9c191d2f.js'), 'console.log("workbox")')
    fs.writeFileSync(path.join(fixtureDir, 'manifest.webmanifest'), '{"name":"fixture"}')

    const run = spawnSync(
      'docker',
      [
        'run', '-d', '--rm',
        '--name', CONTAINER_NAME,
        '-p', '127.0.0.1:0:8080',
        // Same runtime hardening as docker-compose.yml (SEC-16, issue #291):
        // booting under it here proves nginx-unprivileged still starts and
        // serves with a read-only root, no capabilities and no privilege
        // escalation. .github/__tests__/dockerCompose.test.js keeps the two
        // flag sets in step.
        '--read-only',
        '--tmpfs', '/tmp',
        '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges:true',
        '-v', `${fixtureDir}:/usr/share/nginx/html:ro`,
        '-v', `${path.join(REPO_ROOT, 'nginx.conf')}:/etc/nginx/conf.d/default.conf:ro`,
        '-v', `${path.join(REPO_ROOT, 'nginx', 'security-headers.conf')}:/etc/nginx/security-headers.conf:ro`,
        // The Dockerfile's default CSP profile (PLAYGROUND_ANALYTICS=off).
        '-v', `${path.join(REPO_ROOT, 'nginx', 'csp-off.conf')}:/etc/nginx/csp.conf:ro`,
        'nginxinc/nginx-unprivileged:1.31-alpine',
      ],
      { encoding: 'utf8' }
    )
    if (run.status !== 0) {
      throw new Error(`docker run failed: ${run.stderr}`)
    }

    const portOutput = execFileSync('docker', ['port', CONTAINER_NAME, '8080'], { encoding: 'utf8' })
    containerPort = Number(portOutput.trim().split(':').pop())
  })

  test.afterAll(() => {
    spawnSync('docker', ['stop', CONTAINER_NAME])
    if (fixtureDir) fs.rmSync(fixtureDir, { recursive: true, force: true })
  })

  async function waitUntilReady(request) {
    // 200 attempts * 250ms = 50s. Even after eliminating redundant
    // container creation (serial mode, above), pre-pulling the image in
    // CI, and targeting 127.0.0.1 explicitly (matching the -p bind exactly,
    // ruling out an IPv6 "localhost" resolution mismatch), a real GitHub
    // Actions run still exhausted this same window every time. Since a
    // separate test that needs no HTTP at all (`docker exec ... whoami`)
    // reliably passes first, the container itself is confirmed running the
    // whole time -- so this is not a slow-start problem. Capturing the
    // last connection error plus live `docker ps`/`docker logs`/`docker
    // port` output on final failure, so the *next* CI failure (if any)
    // carries real diagnostic evidence instead of another blind guess.
    let lastError = null
    for (let attempt = 0; attempt < 200; attempt++) {
      try {
        const res = await request.get(`http://127.0.0.1:${containerPort}/`)
        if (res.ok()) return
      } catch (err) {
        lastError = err
      }
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    const ps = spawnSync('docker', ['ps', '-a', '--filter', `name=${CONTAINER_NAME}`], { encoding: 'utf8' })
    const logs = spawnSync('docker', ['logs', CONTAINER_NAME], { encoding: 'utf8' })
    const port = spawnSync('docker', ['port', CONTAINER_NAME], { encoding: 'utf8' })
    throw new Error(
      [
        'nginx container did not become ready in time',
        `containerPort=${containerPort}`,
        `last connection error: ${lastError?.message ?? '(none captured)'}`,
        `docker ps -a: ${ps.stdout}${ps.stderr}`,
        `docker logs: ${logs.stdout}${logs.stderr}`,
        `docker port: ${port.stdout}${port.stderr}`,
      ].join('\n')
    )
  }

  test('nginx worker process runs as a non-root user (SEC-4)', () => {
    const whoami = execFileSync('docker', ['exec', CONTAINER_NAME, 'whoami'], { encoding: 'utf8' }).trim()
    expect(whoami).not.toBe('root')
  })

  test('HTML document response carries all three security headers', async ({ request }) => {
    await waitUntilReady(request)
    const res = await request.get(`http://127.0.0.1:${containerPort}/`)
    expect(res.status()).toBe(200)
    assertSecurityHeaders(res.headers())
  })

  test('Server header discloses no version (server_tokens off, SEC-3)', async ({ request }) => {
    await waitUntilReady(request)
    const res = await request.get(`http://127.0.0.1:${containerPort}/`)
    expect(res.headers()['server']).toBe('nginx')
  })

  for (const [label, urlPath] of [
    ['JS asset', '/assets/app.js'],
    ['CSS asset', '/assets/app.css'],
    ['font asset', '/assets/font.woff2'],
    ['image asset', '/assets/image.png'],
    ['mp3 asset', '/sounds/test.mp3'],
  ]) {
    test(`${label} response carries all three security headers`, async ({ request }) => {
      await waitUntilReady(request)
      const res = await request.get(`http://127.0.0.1:${containerPort}${urlPath}`)
      expect(res.status()).toBe(200)
      assertSecurityHeaders(res.headers())
    })
  }

  test('hashed/immutable asset tier still sends its Cache-Control (fix did not remove caching)', async ({ request }) => {
    await waitUntilReady(request)
    const res = await request.get(`http://127.0.0.1:${containerPort}/assets/app.js`)
    expect(res.headers()['cache-control']).toBe('max-age=31536000, public, immutable')
  })

  test('mp3 tier still sends its own shorter Cache-Control (fix did not remove caching)', async ({ request }) => {
    await waitUntilReady(request)
    const res = await request.get(`http://127.0.0.1:${containerPort}/sounds/test.mp3`)
    expect(res.headers()['cache-control']).toBe('max-age=604800, public')
  })

  // SEC-9 (issue #284): un-hashed entry points must revalidate on every load.
  for (const [label, urlPath] of [
    ['service worker', '/sw.js'],
    ['root document', '/'],
    ['explicit /index.html', '/index.html'],
    ['SPA deep link (try_files fallback)', '/admin'],
    ['unknown SPA route', '/game/does-not-exist'],
    ['web app manifest', '/manifest.webmanifest'],
  ]) {
    test(`${label} (${urlPath}) is served with Cache-Control: no-cache and the security headers`, async ({ request }) => {
      await waitUntilReady(request)
      const res = await request.get(`http://127.0.0.1:${containerPort}${urlPath}`)
      expect(res.status()).toBe(200)
      expect(res.headers()['cache-control']).toBe('no-cache')
      expect(res.headers()['expires']).toBeUndefined()
      assertSecurityHeaders(res.headers())
    })
  }

  test('sw.js keeps a JavaScript MIME type (service workers refuse to register otherwise)', async ({ request }) => {
    await waitUntilReady(request)
    const res = await request.get(`http://127.0.0.1:${containerPort}/sw.js`)
    expect(res.headers()['content-type']).toMatch(/javascript/)
  })

  test('manifest keeps its application/manifest+json MIME type', async ({ request }) => {
    await waitUntilReady(request)
    const res = await request.get(`http://127.0.0.1:${containerPort}/manifest.webmanifest`)
    expect(res.headers()['content-type']).toMatch(/application\/manifest\+json/)
  })

  test('no-cache still revalidates cheaply: a conditional GET for sw.js returns 304', async ({ request }) => {
    await waitUntilReady(request)
    const first = await request.get(`http://127.0.0.1:${containerPort}/sw.js`)
    const etag = first.headers()['etag']
    expect(etag).toBeTruthy()
    const second = await request.get(`http://127.0.0.1:${containerPort}/sw.js`, { headers: { 'If-None-Match': etag } })
    expect(second.status()).toBe(304)
  })

  test('hashed Workbox runtime chunk keeps the 1-year immutable cache', async ({ request }) => {
    await waitUntilReady(request)
    const res = await request.get(`http://127.0.0.1:${containerPort}/workbox-9c191d2f.js`)
    expect(res.headers()['cache-control']).toBe('max-age=31536000, public, immutable')
  })

  test('container root filesystem is read-only (SEC-16)', () => {
    const write = spawnSync('docker', ['exec', CONTAINER_NAME, 'sh', '-c', 'touch /etc/nginx/probe'], { encoding: 'utf8' })
    expect(write.status).not.toBe(0)
    expect(write.stderr).toMatch(/Read-only file system/i)
  })

  test('nginx process has no effective capabilities (SEC-16 cap_drop ALL)', () => {
    const status = execFileSync('docker', ['exec', CONTAINER_NAME, 'sh', '-c', 'grep CapEff /proc/1/status'], { encoding: 'utf8' })
    expect(status.trim()).toMatch(/^CapEff:\s+0+$/)
  })

  test('a 404 for a missing asset still carries the security headers (add_header ... always)', async ({ request }) => {
    await waitUntilReady(request)
    const res = await request.get(`http://127.0.0.1:${containerPort}/assets/does-not-exist.js`)
    expect(res.status()).toBe(404)
    assertSecurityHeaders(res.headers())
  })
})

// SEC-11 carry-over: the opt-in `ga4` CSP profile (PLAYGROUND_ANALYTICS=ga4)
// is served when selected. A separate minimal container keeps the main
// describe's shared fixture on the default profile.
test.describe('nginx CSP analytics profile ga4 (live container)', () => {
  test.skip(!dockerAvailable(), 'Docker is not available in this environment')
  const NAME = `playground-nginx-ga4-test-${process.pid}`
  let dir
  let port

  test.beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-nginx-ga4-'))
    fs.chmodSync(dir, 0o755)
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>fixture</title>')
    const run = spawnSync('docker', [
      'run', '-d', '--rm', '--name', NAME, '-p', '127.0.0.1:0:8080',
      '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
      '-v', `${dir}:/usr/share/nginx/html:ro`,
      '-v', `${path.join(REPO_ROOT, 'nginx.conf')}:/etc/nginx/conf.d/default.conf:ro`,
      '-v', `${path.join(REPO_ROOT, 'nginx', 'security-headers.conf')}:/etc/nginx/security-headers.conf:ro`,
      '-v', `${path.join(REPO_ROOT, 'nginx', 'csp-ga4.conf')}:/etc/nginx/csp.conf:ro`,
      'nginxinc/nginx-unprivileged:1.31-alpine',
    ], { encoding: 'utf8' })
    if (run.status !== 0) throw new Error(`docker run failed: ${run.stderr}`)
    port = Number(execFileSync('docker', ['port', NAME, '8080'], { encoding: 'utf8' }).trim().split(':').pop())
  })

  test.afterAll(() => {
    spawnSync('docker', ['stop', NAME])
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  })

  test('serves the ga4 CSP: Google tag script host and GA collection hosts allowed, all else unchanged', async ({ request }) => {
    let res
    await expect(async () => {
      res = await request.get(`http://127.0.0.1:${port}/`)
      expect(res.ok()).toBe(true)
    }).toPass({ timeout: 50_000 })
    const csp = res.headers()['content-security-policy']
    expect(csp).toContain(`script-src 'self' https://www.googletagmanager.com;`)
    expect(csp).toContain(`connect-src 'self' https://*.google-analytics.com https://*.googletagmanager.com;`)
    expect(csp).toContain(`object-src 'none'`)
    expect(csp).toContain(`form-action 'self'`)
    expect(res.headers()['cross-origin-opener-policy']).toBe('same-origin')
  })
})
