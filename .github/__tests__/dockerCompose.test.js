// @vitest-environment node
//
// Guards SEC-16 (issue #291, docs/superpowers/specs/2026-12-24-security-audit-findings.md):
// docker-compose.yml used to publish "32800:8080", which Docker binds on every
// host interface and inserts ahead of host firewall rules, so the container was
// reachable over plain HTTP on the LAN, bypassing the TLS-terminating reverse
// proxy (Nginx Proxy Manager in the reference deployment). It also carried no
// runtime hardening.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..')
const composeText = fs.readFileSync(path.join(REPO_ROOT, 'docker-compose.yml'), 'utf8')
const compose = parse(composeText)
const service = compose.services.app
const deploymentMd = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'DEPLOYMENT.md'), 'utf8')
const e2eHeadersSpec = fs.readFileSync(path.join(REPO_ROOT, 'e2e', 'nginx-headers.spec.js'), 'utf8')

/**
 * Resolve the host address a compose short-syntax port mapping binds to,
 * expanding `${VAR:-default}` with an empty environment (the out-of-the-box
 * value). Returns null when no host address is given, i.e. Docker's
 * all-interfaces default.
 */
function hostBindAddress(mapping) {
  const expanded = String(mapping).replace(/\$\{[A-Z0-9_]+:-([^}]*)\}/g, '$1')
  const parts = expanded.split(':')
  return parts.length === 3 ? parts[0] : null
}

describe('hostBindAddress (validator)', () => {
  it.each([
    ['32800:8080', null],
    ['0.0.0.0:32800:8080', '0.0.0.0'],
    ['127.0.0.1:32800:8080', '127.0.0.1'],
    ['${PLAYGROUND_BIND_ADDR:-127.0.0.1}:32800:8080', '127.0.0.1'],
    ['${PLAYGROUND_BIND_ADDR:-0.0.0.0}:32800:8080', '0.0.0.0'],
  ])('%s → %s', (mapping, expected) => {
    expect(hostBindAddress(mapping)).toBe(expected)
  })
})

describe('published port does not bypass the reverse proxy (SEC-16)', () => {
  const ports = service.ports ?? []

  it('every published port names an explicit host address (Docker defaults to all interfaces)', () => {
    for (const mapping of ports) expect(hostBindAddress(mapping), String(mapping)).not.toBeNull()
  })

  it('negative: the out-of-the-box bind address is never all-interfaces', () => {
    for (const mapping of ports) {
      expect(['0.0.0.0', '::', '[::]', '']).not.toContain(hostBindAddress(mapping))
    }
  })

  it('defaults to loopback, overridable via PLAYGROUND_BIND_ADDR for a proxy on another host', () => {
    expect(ports).toContain('${PLAYGROUND_BIND_ADDR:-127.0.0.1}:32800:8080')
  })

  it('still targets the non-root nginx port 8080 inside the container', () => {
    for (const mapping of ports) expect(String(mapping).endsWith(':8080')).toBe(true)
  })
})

describe('runtime hardening (SEC-16)', () => {
  it('runs with a read-only root filesystem', () => {
    expect(service.read_only).toBe(true)
  })

  it('gives nginx-unprivileged a writable tmpfs for its pid/temp files (/tmp), so read_only does not crash it', () => {
    expect(service.tmpfs).toEqual(expect.arrayContaining([expect.stringMatching(/^\/tmp(:|$)/)]))
  })

  it('drops every Linux capability (nginx on 8080 as uid 101 needs none)', () => {
    expect(service.cap_drop).toEqual(['ALL'])
  })

  it('negative: adds no capabilities back', () => {
    expect(service.cap_add).toBeUndefined()
  })

  it('forbids privilege escalation (no-new-privileges)', () => {
    expect(service.security_opt).toContain('no-new-privileges:true')
  })

  it('caps memory and process count so a runaway or abused container cannot starve the host', () => {
    expect(service.mem_limit).toBeTruthy()
    expect(Number(service.pids_limit)).toBeGreaterThan(0)
  })

  it('negative: is never privileged, host-networked or given the Docker socket', () => {
    expect(service.privileged).not.toBe(true)
    expect(service.network_mode).not.toBe('host')
    expect(composeText).not.toMatch(/docker\.sock/)
  })

  it('keeps restart: unless-stopped', () => {
    expect(service.restart).toBe('unless-stopped')
  })
})

describe('the live e2e container runs with the same hardening (proves nginx actually starts under it)', () => {
  it.each(['--read-only', "'--tmpfs', '/tmp'", "'--cap-drop', 'ALL'", "'--security-opt', 'no-new-privileges:true'"])(
    'e2e/nginx-headers.spec.js passes %s to docker run',
    flag => {
      expect(e2eHeadersSpec).toContain(flag)
    }
  )
})

describe('docs/DEPLOYMENT.md documents the new deployment contract', () => {
  it('documents PLAYGROUND_BIND_ADDR', () => {
    expect(deploymentMd).toContain('PLAYGROUND_BIND_ADDR')
  })

  it('has a Nginx Proxy Manager section covering the cache, headers and shared-network setup', () => {
    expect(deploymentMd).toMatch(/Nginx Proxy Manager/)
    expect(deploymentMd).toMatch(/Cache Assets/)
    expect(deploymentMd).toMatch(/shared Docker network/i)
  })

  it('the compose snippet in DEPLOYMENT.md matches docker-compose.yml', () => {
    expect(deploymentMd).toContain(composeText.trim())
  })
})
