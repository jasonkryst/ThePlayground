import { useEffect, useRef } from 'react'

// Pins question-audio stories (Animal Sounds, Fruit & Veggie ID) to the
// normal "audio played" state, deterministically. In a real browser an
// un-gestured audio.play() may reject with NotAllowedError (or a speech
// utterance fire 'error') some time after mount, which flips
// useSoundPlayer's / useSpeech's `blocked` flag and shows ReplayButton's
// "Tap 🔊 to hear it!" hint. Whether that landed before the visual-regression
// screenshot was a race (one committed baseline caught the hint, three
// didn't), so resolve immediately instead. No sound is produced. The blocked
// state keeps its own deterministic coverage in ReplayButton's Blocked story.
//
// Same render-phase override + unmount restore pattern as the stories'
// pinRandom decorator: renders run parent-before-child, so the override is
// active before the story's own effects call play(), and it never leaks into
// whichever story is viewed next.
export const pinAudioPlays = (Story) => {
  function PinnedAudioPlays() {
    const original = useRef(null)
    if (original.current === null) {
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
      original.current = { play: HTMLMediaElement.prototype.play, synth, speak: synth?.speak }
      // Sound clips (Animal Sounds → useSoundPlayer).
      HTMLMediaElement.prototype.play = function play() {
        return Promise.resolve()
      }
      // Spoken prompts (Fruit & Veggie ID → useSpeech): report 'start' and
      // never 'error', which is what flips useSpeech's `blocked` flag. Nothing
      // is actually spoken.
      if (synth) {
        synth.speak = utterance => {
          queueMicrotask(() => utterance?.onstart?.(new Event('start')))
        }
      }
    }
    useEffect(() => () => {
      HTMLMediaElement.prototype.play = original.current.play
      if (original.current.synth) original.current.synth.speak = original.current.speak
    }, [])
    return Story()
  }
  return <PinnedAudioPlays />
}
