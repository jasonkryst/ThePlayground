import { render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { useEffect, useState } from 'react'
import { pinAudioPlays } from '../pinAudioPlays'

// Visual-regression determinism for question-audio stories (Animal Sounds,
// Fruit & Veggie ID). Whether Chromium rejected un-gestured autoplay before or
// after the screenshot was a race: the Fruit & Veggie Linux baseline caught
// the "Tap 🔊 to hear it!" blocked hint, its Windows baseline and both Animal
// Sounds baselines didn't. The decorator makes play() resolve immediately, so
// these stories always settle in the normal "audio played" state. The blocked
// hint keeps its own deterministic coverage via ReplayButton's Blocked story.

function PlaysOnMount() {
  const [outcome, setOutcome] = useState('pending')
  useEffect(() => {
    const audio = document.createElement('audio')
    Promise.resolve(audio.play()).then(
      () => setOutcome('played'),
      err => setOutcome(`rejected:${err?.name}`),
    )
  }, [])
  return <p>{outcome}</p>
}

describe('pinAudioPlays (story decorator)', () => {
  it('makes HTMLMediaElement.play() resolve while the story is mounted', async () => {
    render(pinAudioPlays(() => <PlaysOnMount />))
    await waitFor(() => expect(screen.getByText('played')).toBeInTheDocument())
  })

  it('negative: never rejects (so the autoplay-blocked hint cannot appear mid-screenshot)', async () => {
    render(pinAudioPlays(() => <PlaysOnMount />))
    await waitFor(() => expect(screen.queryByText('pending')).not.toBeInTheDocument())
    expect(screen.queryByText(/^rejected:/)).not.toBeInTheDocument()
  })

  it('restores the original play() on unmount, so it never leaks into the next story', () => {
    const original = HTMLMediaElement.prototype.play
    const { unmount } = render(pinAudioPlays(() => <PlaysOnMount />))
    expect(HTMLMediaElement.prototype.play).not.toBe(original)
    unmount()
    expect(HTMLMediaElement.prototype.play).toBe(original)
  })

  describe('Web Speech API (Fruit & Veggie ID speaks its prompt)', () => {
    function withFakeSynth(fn) {
      const calls = []
      const fake = { speak: u => { calls.push(u); queueMicrotask(() => u.onerror?.({ error: 'not-allowed' })) }, cancel: () => {} }
      const had = 'speechSynthesis' in window
      const prev = window.speechSynthesis
      Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true, writable: true })
      try { return fn(fake, calls) } finally {
        if (had) Object.defineProperty(window, 'speechSynthesis', { value: prev, configurable: true, writable: true })
        else delete window.speechSynthesis
      }
    }

    function SpeaksOnMount() {
      const [outcome, setOutcome] = useState('pending')
      useEffect(() => {
        const u = { onstart: null, onerror: null }
        u.onstart = () => setOutcome('started')
        u.onerror = () => setOutcome('errored')
        window.speechSynthesis.speak(u)
      }, [])
      return <p>{outcome}</p>
    }

    it('makes speechSynthesis.speak() report start (never the error that sets `blocked`)', async () => {
      await withFakeSynth(async () => {
        render(pinAudioPlays(() => <SpeaksOnMount />))
        await waitFor(() => expect(screen.getByText('started')).toBeInTheDocument())
        await new Promise(r => setTimeout(r, 10))
        expect(screen.queryByText('errored')).not.toBeInTheDocument()
      })
    })

    it('restores the original speak() on unmount', () => {
      withFakeSynth(fake => {
        const original = fake.speak
        const { unmount } = render(pinAudioPlays(() => <p>story</p>))
        expect(window.speechSynthesis.speak).not.toBe(original)
        unmount()
        expect(window.speechSynthesis.speak).toBe(original)
      })
    })

    it('is a no-op (does not throw) where speech synthesis is unsupported, e.g. jsdom', () => {
      const had = 'speechSynthesis' in window
      const prev = window.speechSynthesis
      delete window.speechSynthesis
      try {
        expect(() => render(pinAudioPlays(() => <p>story</p>)).unmount()).not.toThrow()
      } finally {
        if (had) Object.defineProperty(window, 'speechSynthesis', { value: prev, configurable: true, writable: true })
      }
    })
  })

  it('is applied by both question-audio game stories', async () => {
    const stories = await Promise.all([
      import('../../src/games/animal-sounds/AnimalSoundsGame.stories.jsx'),
      import('../../src/games/fruit-veggie-id/FruitVeggieIdGame.stories.jsx'),
    ])
    for (const mod of stories) expect(mod.default.decorators).toContain(pinAudioPlays)
  })

  it('the blocked hint still has its own visual coverage (ReplayButton Blocked story)', async () => {
    const mod = await import('../../src/components/ReplayButton.stories.jsx')
    expect(mod.Blocked.args.blocked).toBe(true)
  })
})
