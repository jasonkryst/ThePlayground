// @vitest-environment node
//
// Guards the README split (v1.2.5): README.md became a landing page and its
// sections moved into docs/*.md. Moving text silently breaks relative links
// and #anchors, so every relative link in the maintained docs must resolve to
// a real file, and every #fragment to a real heading in that file.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..')

// Maintained, cross-linked docs. Point-in-time audit snapshots (docs/audits,
// accessibility_usability.md) and generated plans are deliberately excluded.
const DOCS = [
  'README.md',
  'CLAUDE.md',
  'SECURITY.md',
  'docs/FEATURES.md',
  'docs/SETTINGS.md',
  'docs/ARCHITECTURE.md',
  'docs/ADDING_A_GAME.md',
  'docs/DEPLOYMENT.md',
  'docs/TESTING.md',
  'docs/ENHANCEMENTS.md',
]

/** GitHub's heading → anchor slug: lowercase, drop punctuation/emoji, spaces → hyphens. */
export function slugify(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_~]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-')
}

/** Strip fenced code blocks so `#` comments and sample links inside them are ignored. */
const stripFences = md => md.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '')

/** Every anchor a file exposes, with GitHub's -1/-2 suffixes for duplicate headings. */
function anchorsOf(file) {
  const seen = new Map()
  const anchors = new Set()
  for (const [, text] of stripFences(fs.readFileSync(file, 'utf8')).matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = slugify(text)
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    anchors.add(n === 0 ? base : `${base}-${n}`)
  }
  return anchors
}

/** Relative markdown links in a file: [{ target, fragment, line }]. */
function relativeLinks(file) {
  const md = stripFences(fs.readFileSync(file, 'utf8'))
  const links = []
  for (const m of md.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const href = m[1]
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) continue // http:, mailto:, …
    const [target, fragment] = href.split('#')
    links.push({ href, target, fragment, line: md.slice(0, m.index).split('\n').length })
  }
  return links
}

describe('slugify (validator)', () => {
  it('matches GitHub slugs for the headings these docs link to', () => {
    expect(slugify('Storage Adapter')).toBe('storage-adapter')
    expect(slugify('Wrapper UI (AppShell)')).toBe('wrapper-ui-appshell')
    expect(slugify('Game Categories & Tags, Search')).toBe('game-categories--tags-search')
  })
  it('negative: drops emoji and backticks instead of keeping them in the slug', () => {
    expect(slugify('`npm` scripts 🚀')).toBe('npm-scripts-')
  })
})

describe('relative links in maintained docs resolve', () => {
  it.each(DOCS)('%s exists and contains at least one checkable link', doc => {
    const file = path.join(REPO_ROOT, doc)
    expect(fs.existsSync(file), doc).toBe(true)
    // The README is the doc index; an empty link set there means the parser broke.
    if (doc === 'README.md') expect(relativeLinks(file).length).toBeGreaterThan(5)
  })

  it.each(DOCS)('negative: %s has no relative link to a missing file or heading', doc => {
    const file = path.join(REPO_ROOT, doc)
    const broken = []
    for (const { href, target, fragment, line } of relativeLinks(file)) {
      const dest = target ? path.resolve(path.dirname(file), decodeURIComponent(target)) : file
      if (!fs.existsSync(dest)) {
        broken.push(`${doc}:${line} → ${href} (no such file)`)
        continue
      }
      if (fragment && dest.endsWith('.md') && !anchorsOf(dest).has(fragment.toLowerCase())) {
        broken.push(`${doc}:${line} → ${href} (no such heading)`)
      }
    }
    expect(broken).toEqual([])
  })
})

describe('README split: content moved, not dropped', () => {
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8')

  it.each([
    'docs/FEATURES.md',
    'docs/SETTINGS.md',
    'docs/ARCHITECTURE.md',
    'docs/ADDING_A_GAME.md',
    'docs/DEPLOYMENT.md',
    'docs/TESTING.md',
  ])('README links to %s', doc => {
    expect(readme).toContain(`](${doc}`)
  })

  it('negative: the long reference sections no longer live in the README', () => {
    for (const heading of ['## Settings Reference', '## Architecture', '## Adding a New Game']) {
      expect(readme).not.toContain(heading)
    }
  })

  it('every game folder is listed in docs/FEATURES.md (the games table cannot silently go stale)', () => {
    const features = fs.readFileSync(path.join(REPO_ROOT, 'docs/FEATURES.md'), 'utf8')
    const gamesDir = path.join(REPO_ROOT, 'src/games')
    const ids = fs.readdirSync(gamesDir).filter(id => fs.existsSync(path.join(gamesDir, id, 'manifest.json')))
    expect(ids.length).toBeGreaterThan(0)
    const nameOf = id => {
      const { nameKey } = JSON.parse(fs.readFileSync(path.join(gamesDir, id, 'manifest.json'), 'utf8'))
      const en = JSON.parse(fs.readFileSync(path.join(gamesDir, id, 'i18n', 'en.json'), 'utf8'))
      return nameKey.split('.').reduce((o, k) => o?.[k], en)
    }
    const missing = ids.filter(id => !features.includes(`**${nameOf(id)}**`))
    expect(missing).toEqual([])
  })
})
