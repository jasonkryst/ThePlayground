import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..')
const DOCKER_IMAGE_YML_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'docker-image.yml')

let workflow
let dockerImageYmlText

beforeAll(() => {
  dockerImageYmlText = fs.readFileSync(DOCKER_IMAGE_YML_PATH, 'utf8')
  workflow = parse(dockerImageYmlText)
})

function jobSteps() {
  return workflow.jobs['docker-release'].steps
}

// Same validator as .github/__tests__/ci.test.js — kept local rather than
// shared, matching this repo's convention of small inline config validators.
function isShaPinned(usesValue) {
  const atIndex = usesValue.lastIndexOf('@')
  if (atIndex === -1) return false
  return /^[0-9a-f]{40}$/i.test(usesValue.slice(atIndex + 1))
}

describe('.github/workflows/docker-image.yml', () => {
  it('triggers only on a published release', () => {
    expect(workflow.on.release.types).toEqual(['published'])
  })

  it('declares least-privilege permissions (contents:read, packages:write for the registry pushes)', () => {
    expect(workflow.permissions).toEqual({ contents: 'read', packages: 'write' })
  })

  it('pins every third-party action to a commit SHA, not a floating tag', () => {
    const unpinned = jobSteps()
      .filter(s => s.uses)
      .filter(s => !isShaPinned(s.uses))
      .map(s => s.uses)
    expect(unpinned).toEqual([])
  })

  it('carries a human-readable version comment alongside every SHA pin', () => {
    const usesLines = dockerImageYmlText.split('\n').filter(line => /uses:\s*\S+@[0-9a-f]{40}/i.test(line))
    expect(usesLines.length).toBeGreaterThan(0)
    for (const line of usesLines) {
      expect(line, line).toMatch(/#\s*v[\w.]+/)
    }
  })

  // Guards issue #145's "release image never directly Trivy-scanned"
  // finding: the image that gets pushed must be built locally (not pushed
  // straight from docker/build-push-action) and scanned before any push
  // step runs.
  describe('release-image Trivy scan gate (issue #145)', () => {
    it('builds the release image locally without pushing it', () => {
      const buildStep = jobSteps().find(s => s.uses && s.uses.startsWith('docker/build-push-action'))
      expect(buildStep).toBeDefined()
      expect(buildStep.with.push).toBe(false)
      expect(buildStep.with.load).toBe(true)
      expect(buildStep.with.tags).toBe('playground:release')
    })

    it('negative: no build-push-action step pushes directly (that would skip the scan gate)', () => {
      const pushingSteps = jobSteps().filter(s => s.uses && s.uses.startsWith('docker/build-push-action') && s.with.push === true)
      expect(pushingSteps).toEqual([])
    })

    it('scans the exact locally-built release image before any push step', () => {
      const steps = jobSteps()
      const buildIndex = steps.findIndex(s => s.uses && s.uses.startsWith('docker/build-push-action'))
      const scanIndex = steps.findIndex(s => s.uses && s.uses.startsWith('aquasecurity/trivy-action'))
      const firstPushIndex = steps.findIndex(s => s.run && s.run.includes('docker push'))

      expect(buildIndex).toBeGreaterThanOrEqual(0)
      expect(scanIndex).toBeGreaterThan(buildIndex)
      expect(firstPushIndex).toBeGreaterThan(scanIndex)

      const scanStep = steps[scanIndex]
      expect(scanStep.with['image-ref']).toBe('playground:release')
    })

    it('scan gate fails on fixable CRITICAL/HIGH findings, unsilenced', () => {
      const scanStep = jobSteps().find(s => s.uses && s.uses.startsWith('aquasecurity/trivy-action'))
      expect(scanStep.with.severity).toBe('CRITICAL,HIGH')
      expect(scanStep.with['ignore-unfixed']).toBe(true)
      expect(String(scanStep.with['exit-code'])).toBe('1')
      expect(scanStep['continue-on-error']).toBeUndefined()
      expect(scanStep.if).toBeUndefined()
    })

    it('negative: the scan step does not accidentally narrow severity or ignore-unfixed away from the gate', () => {
      const scanStep = jobSteps().find(s => s.uses && s.uses.startsWith('aquasecurity/trivy-action'))
      expect(scanStep.with.severity).not.toMatch(/LOW|MEDIUM|UNKNOWN/)
    })
  })

  it('pushes both the version tag and the ghcr mirror from the scanned image', () => {
    const step = jobSteps().find(s => s.name === 'Tag and push version tags')
    expect(step).toBeDefined()
    expect(step.run).toContain('docker tag playground:release')
    expect(step.run).toMatch(/docker push .*DOCKERHUB_IMAGE/)
    expect(step.run).toMatch(/docker push .*ghcr_image/)
  })

  it('only pushes the latest tag when is_latest is true', () => {
    const step = jobSteps().find(s => s.name === 'Tag and push latest tag')
    expect(step).toBeDefined()
    expect(step.if).toBe("steps.vars.outputs.is_latest == 'true'")
  })

  it('negative: the latest-tag push step is unconditional nowhere else (only this one step is gated)', () => {
    const steps = jobSteps().filter(s => s.run && s.run.includes(':latest'))
    expect(steps.every(s => s.if === "steps.vars.outputs.is_latest == 'true'")).toBe(true)
  })

  // SEC-11 carry-over: the CSP's Google tag host is now opt-in at build time
  // (PLAYGROUND_ANALYTICS). Prebuilt-image users can't pass build args, so
  // each release also publishes a separately built and scanned `-ga4` variant.
  describe('ga4 CSP-profile image variant (SEC-11 carry-over)', () => {
    const builds = () => jobSteps().filter(s => s.uses && s.uses.startsWith('docker/build-push-action'))
    const scans = () => jobSteps().filter(s => s.uses && s.uses.startsWith('aquasecurity/trivy-action'))

    it('the default image is built with the default (off) CSP profile, no analytics build arg', () => {
      const def = builds().find(s => s.with.tags === 'playground:release')
      expect(String(def.with['build-args'] ?? '')).not.toMatch(/PLAYGROUND_ANALYTICS=(?!off\b)/)
    })

    it('builds a ga4 variant locally, without pushing, with PLAYGROUND_ANALYTICS=ga4', () => {
      const ga4 = builds().find(s => s.with.tags === 'playground:release-ga4')
      expect(ga4).toBeDefined()
      expect(ga4.with.push).toBe(false)
      expect(ga4.with.load).toBe(true)
      expect(String(ga4.with['build-args'])).toMatch(/^PLAYGROUND_ANALYTICS=ga4$/m)
    })

    it('Trivy-gates the ga4 variant with the same fixable CRITICAL/HIGH gate, before any push', () => {
      const steps = jobSteps()
      const scanIndex = steps.findIndex(s => s.uses?.startsWith('aquasecurity/trivy-action') && s.with['image-ref'] === 'playground:release-ga4')
      const firstPushIndex = steps.findIndex(s => s.run && s.run.includes('docker push'))
      expect(scanIndex).toBeGreaterThanOrEqual(0)
      expect(firstPushIndex).toBeGreaterThan(scanIndex)
      const scan = steps[scanIndex]
      expect(scan.with.severity).toBe('CRITICAL,HIGH')
      expect(scan.with['ignore-unfixed']).toBe(true)
      expect(String(scan.with['exit-code'])).toBe('1')
      expect(scan['continue-on-error']).toBeUndefined()
    })

    it('every built image is scanned (no build without a matching scan)', () => {
      const scanned = new Set(scans().map(s => s.with['image-ref']))
      for (const b of builds()) expect(scanned.has(b.with.tags), b.with.tags).toBe(true)
    })

    it('pushes <version>-ga4 to both registries from the scanned ga4 image', () => {
      const step = jobSteps().find(s => s.name === 'Tag and push ga4 version tags')
      expect(step).toBeDefined()
      expect(step.run).toMatch(/docker tag playground:release-ga4 .*DOCKERHUB_IMAGE.*:.*version.*-ga4/)
      expect(step.run).toMatch(/docker push .*ghcr_image.*-ga4/)
    })

    it('pushes latest-ga4 only when is_latest is true', () => {
      const step = jobSteps().find(s => s.name === 'Tag and push ga4 latest tag')
      expect(step).toBeDefined()
      expect(step.if).toBe("steps.vars.outputs.is_latest == 'true'")
      expect(step.run).toContain(':latest-ga4')
    })

    it('negative: no cross-contamination: ga4 images only get -ga4 tags, default images never do', () => {
      const tags = jobSteps().filter(s => s.run)
        .flatMap(s => [...s.run.matchAll(/docker tag (\S+) ("[^"]+"|\S+)/g)])
        .map(([, source, target]) => ({ source, target }))
      expect(tags.some(t => t.source === 'playground:release-ga4')).toBe(true)
      expect(tags.some(t => t.source === 'playground:release')).toBe(true)
      for (const { source, target } of tags) {
        if (source === 'playground:release-ga4') expect(target).toMatch(/-ga4"?$/)
        if (source === 'playground:release') expect(target).not.toMatch(/-ga4/)
      }
    })
  })
})
