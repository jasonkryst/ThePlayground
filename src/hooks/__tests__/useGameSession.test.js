import { renderHook, act, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockAddScore, mockFireConfetti, mockRecordStreak, mockUpdateSetting,
        mockGetSessionResume, mockSaveSessionResume, mockClearSessionResume } = vi.hoisted(() => ({
  mockAddScore: vi.fn().mockResolvedValue(undefined),
  mockFireConfetti: vi.fn(),
  mockRecordStreak: vi.fn().mockResolvedValue(undefined),
  mockUpdateSetting: vi.fn().mockResolvedValue(undefined),
  mockGetSessionResume: vi.fn(),
  mockSaveSessionResume: vi.fn(),
  mockClearSessionResume: vi.fn(),
}))

const mockRecordSession = vi.fn().mockResolvedValue({
  accuracy: { isNewRecord: false, value: 0, previous: null },
  speed: { isNewRecord: false, value: null, previous: null },
})
const mockAwardSession = vi.fn().mockResolvedValue([])

let mockSettings = {
  numChoices: 2, feedbackMode: 'parent-tap', questionsPerSession: 3, animationsEnabled: true,
  timerMode: 'countUp', timeLimitSeconds: 10, speedRecordMinAccuracy: 70,
  maxTries: 'none', hintsEnabled: false, hintAfterWrongTaps: 2, retryCountsAsStreak: true,
  spacedRepetitionEnabled: false, difficultyAutoProgressionEnabled: false,
  soundEffectsEnabled: true, adaptiveItemSelectionEnabled: false,
  introDismissed: {},
}
let mockLoaded = true

vi.mock('../useSettings', () => ({
  default: () => ({ settings: mockSettings, loaded: mockLoaded, updateSetting: mockUpdateSetting }),
}))

vi.mock('../useScores', () => ({
  default: () => ({ addScore: mockAddScore }),
}))

vi.mock('../useBestStreak', () => ({
  default: () => ({ bestStreak: 4, recordStreak: mockRecordStreak }),
}))

vi.mock('../usePersonalBest', () => ({
  default: () => ({ personalBest: null, recordSession: mockRecordSession }),
}))

vi.mock('../useBadges', () => ({
  default: () => ({ badgeData: { awards: {}, lifetimeQuestions: {} }, awardSession: mockAwardSession }),
}))

const mockRecordMisses = vi.fn().mockResolvedValue(undefined)
let mockItemStats = {}

vi.mock('../useItemStats', () => ({
  default: () => ({ itemStats: mockItemStats, recordMisses: mockRecordMisses }),
}))

vi.mock('../../storage/index', () => ({
  default: {
    getSessionResume: mockGetSessionResume,
    saveSessionResume: mockSaveSessionResume,
    clearSessionResume: mockClearSessionResume,
  },
}))

vi.mock('../../lib/confetti', () => ({
  fireConfetti: mockFireConfetti,
}))

import useGameSession from '../useGameSession'

const items = [
  { id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' },
]

function setSettings(overrides) {
  mockSettings = { ...mockSettings, ...overrides }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockLoaded = true
  mockItemStats = {}
  mockGetSessionResume.mockResolvedValue(null)
  mockRecordSession.mockResolvedValue({
    accuracy: { isNewRecord: false, value: 0, previous: null },
    speed: { isNewRecord: false, value: null, previous: null },
  })
  mockAwardSession.mockResolvedValue([])
  mockSettings = {
    numChoices: 2, feedbackMode: 'parent-tap', questionsPerSession: 3, animationsEnabled: true,
    timerMode: 'countUp', timeLimitSeconds: 10, speedRecordMinAccuracy: 70,
    maxTries: 'none', hintsEnabled: false, hintAfterWrongTaps: 2, retryCountsAsStreak: true,
    spacedRepetitionEnabled: false, difficultyAutoProgressionEnabled: false,
    soundEffectsEnabled: true, adaptiveItemSelectionEnabled: false,
    introDismissed: {},
  }
})

describe('useGameSession — existing behavior', () => {
  it('loads a queue sized to questionsPerSession', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(3))
  })

  it('fills the queue to questionsPerSession even when the item pool is smaller', async () => {
    setSettings({ questionsPerSession: 10 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(10))
  })

  it('caps at questionsPerSession without repeats when the pool is at least as large', async () => {
    setSettings({ questionsPerSession: 4 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(4))
  })

  it('correct answer increments score and streak, fires confetti, records streak', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    await act(async () => { result.current.handleChoice(correctItem) })

    expect(result.current.score).toBe(1)
    expect(result.current.streak).toBe(1)
    expect(mockFireConfetti).toHaveBeenCalledTimes(1)
    expect(mockRecordStreak).toHaveBeenCalledWith(1)
  })

  it('does not fire confetti when animationsEnabled is false', async () => {
    setSettings({ animationsEnabled: false })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    await act(async () => { result.current.handleChoice(correctItem) })

    expect(mockFireConfetti).not.toHaveBeenCalled()
  })

  it('wrong answer with default maxTries locks immediately, resets streak, adds missed item', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })

    expect(result.current.locked).toBe(true)
    expect(result.current.streak).toBe(0)
    expect(result.current.missed).toEqual([correctItem])
    expect(mockFireConfetti).not.toHaveBeenCalled()
  })

  it('handleChoice is a no-op once locked', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    await act(async () => { result.current.handleChoice(correctItem) })
    await act(async () => { result.current.handleChoice(correctItem) })

    expect(result.current.score).toBe(1)
  })

  it('advance() moves to the next question and resets locked/selected', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    await act(async () => { result.current.advance() })

    expect(result.current.index).toBe(1)
    expect(result.current.locked).toBe(false)
    expect(result.current.selected).toBe(null)
  })

  it('advance() past the last question calls addScore and sets done', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    for (let i = 0; i < 3; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(result.current.done).toBe(true)
    expect(mockAddScore).toHaveBeenCalledWith(
      expect.objectContaining({ gameId: 'test-game', score: 3, total: 3 })
    )
  })

  // A score's `date` is the player's local calendar day. It used to be the UTC
  // day (toISOString), so a 9pm session in Chicago was recorded as tomorrow.
  it("records the player's LOCAL calendar day as the score date, not the UTC day", async () => {
    const originalTz = process.env.TZ
    process.env.TZ = 'America/Chicago'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-24T03:00:00Z')) // 21:00 CST on Dec 23
    try {
      const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
      await waitFor(() => expect(result.current.current).toBeDefined())
      for (let i = 0; i < 3; i++) {
        await act(async () => { result.current.handleChoice(result.current.current.correct) })
        await act(async () => { result.current.advance() })
      }
      expect(mockAddScore).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-23' }))
    } finally {
      vi.useRealTimers()
      process.env.TZ = originalTz
    }
  })

  it('restart() rebuilds the queue and clears score, streak, missed, done', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const wrongItem = result.current.current.choices.find(c => c.id !== result.current.current.correct.id)
    await act(async () => { result.current.handleChoice(wrongItem) })

    await act(async () => { result.current.restart() })

    expect(result.current.score).toBe(0)
    expect(result.current.streak).toBe(0)
    expect(result.current.missed).toEqual([])
    expect(result.current.done).toBe(false)
    expect(result.current.index).toBe(0)
  })

  it('records a timing entry with attemptNumber for a correct answer', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    await act(async () => { result.current.handleChoice(correctItem) })

    expect(result.current.timings).toHaveLength(1)
    expect(result.current.timings[0].questionIndex).toBe(0)
    expect(result.current.timings[0].correct).toBe(true)
    expect(result.current.timings[0].attemptNumber).toBe(1)
    expect(result.current.timings[0].durationMs).toBeGreaterThanOrEqual(0)
  })

  it('clears timings on restart', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    expect(result.current.timings).toHaveLength(1)

    await act(async () => { result.current.restart() })
    expect(result.current.timings).toHaveLength(0)
  })

  it('includes peakStreak in the addScore call after completing a session', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    for (let i = 0; i < 3; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(mockAddScore).toHaveBeenCalledWith(
      expect.objectContaining({ peakStreak: expect.any(Number) })
    )
  })

  it('currentElapsedMs ticks up in countUp mode', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})
    expect(result.current.currentElapsedMs).toBe(0)

    act(() => { vi.advanceTimersByTime(300) })
    expect(result.current.currentElapsedMs).toBeGreaterThanOrEqual(300)
    vi.useRealTimers()
  })
})

describe('useGameSession — handleAttempt (generalized attempt reporting)', () => {
  it('handleAttempt(true) scores, streaks, fires confetti, and locks, same as handleChoice with the correct item', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    await act(async () => { result.current.handleAttempt(true) })

    expect(result.current.score).toBe(1)
    expect(result.current.streak).toBe(1)
    expect(result.current.locked).toBe(true)
    expect(mockFireConfetti).toHaveBeenCalledTimes(1)
    expect(mockRecordStreak).toHaveBeenCalledWith(1)
  })

  it('handleAttempt(false) with default maxTries locks immediately and records the correct item as missed', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    const correctItem = result.current.current.correct

    await act(async () => { result.current.handleAttempt(false) })

    expect(result.current.locked).toBe(true)
    expect(result.current.streak).toBe(0)
    expect(result.current.missed).toEqual([correctItem])
  })

  it('handleAttempt(false) with maxTries=2 does not lock on the first wrong attempt, allowing a retry', async () => {
    setSettings({ maxTries: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    await act(async () => { result.current.handleAttempt(false) })
    expect(result.current.locked).toBe(false)

    await act(async () => { result.current.handleAttempt(true) })
    expect(result.current.score).toBe(1)
    expect(result.current.locked).toBe(true)
  })

  it('records a timings entry keyed to the current question on every attempt', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    const correctId = result.current.current.correct.id

    await act(async () => { result.current.handleAttempt(true) })

    expect(result.current.timings).toHaveLength(1)
    expect(result.current.timings[0]).toMatchObject({ questionIndex: 0, itemId: correctId, correct: true, attemptNumber: 1 })
  })

  // Negative/regression: handleChoice must still behave identically after the extraction
  it('handleChoice still scores and locks exactly as before', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    const correctItem = result.current.current.correct

    await act(async () => { result.current.handleChoice(correctItem) })

    expect(result.current.score).toBe(1)
    expect(result.current.streak).toBe(1)
    expect(result.current.locked).toBe(true)
  })
})

describe('useGameSession — retries and maxTries', () => {
  it('maxTries=2 allows one retry before locking', async () => {
    setSettings({ maxTries: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })

    expect(result.current.locked).toBe(false)
    expect(result.current.disabledChoiceIds).toEqual([wrongItem.id])
  })

  it('correct answer on a retry still resolves the question and scores it', async () => {
    setSettings({ maxTries: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    await act(async () => { result.current.handleChoice(correctItem) })

    expect(result.current.locked).toBe(true)
    expect(result.current.score).toBe(1)
  })

  it('exhausting maxTries with 3 choices locks the question as wrong after 2 wrong taps', async () => {
    setSettings({ maxTries: 2, numChoices: 3 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItems = result.current.current.choices.filter(c => c.id !== correctItem.id)
    expect(wrongItems.length).toBeGreaterThanOrEqual(2)

    await act(async () => { result.current.handleChoice(wrongItems[0]) })
    await act(async () => { result.current.handleChoice(wrongItems[1]) })

    expect(result.current.locked).toBe(true)
    expect(result.current.missed).toEqual([correctItem])
  })

  it('maxTries="unlimited" never locks on a wrong answer', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 3 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItems = result.current.current.choices.filter(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItems[0]) })
    await act(async () => { result.current.handleChoice(wrongItems[1]) })

    expect(result.current.locked).toBe(false)
    expect(result.current.disabledChoiceIds).toEqual([wrongItems[0].id, wrongItems[1].id])
  })

  it('a disabled wrong choice is tracked in disabledChoiceIds and stays there after further taps', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 3 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    await act(async () => { result.current.handleChoice(correctItem) })

    expect(result.current.disabledChoiceIds).toContain(wrongItem.id)
  })

  it('advance() resets disabledChoiceIds and wrongAttempts-derived hintActive for the next question', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 3, hintsEnabled: true, hintAfterWrongTaps: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    expect(result.current.hintActive).toBe(true)

    await act(async () => { result.current.handleChoice(correctItem) })
    await act(async () => { result.current.advance() })

    expect(result.current.disabledChoiceIds).toEqual([])
    expect(result.current.hintActive).toBe(false)
  })
})

describe('useGameSession — retryCountsAsStreak', () => {
  it('retryCountsAsStreak=true keeps the streak alive after a correct-on-retry', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 3, retryCountsAsStreak: true })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    await act(async () => { result.current.handleChoice(correctItem) })

    expect(result.current.streak).toBe(1)
  })

  it('retryCountsAsStreak=false resets the streak even on a correct-on-retry', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 3, retryCountsAsStreak: false })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    await act(async () => { result.current.handleChoice(correctItem) })

    expect(result.current.streak).toBe(0)
    expect(result.current.score).toBe(1) // still scored correct, just no streak
  })
})

describe('useGameSession — hints', () => {
  it('hintActive is false before hintAfterWrongTaps is reached', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 4, hintsEnabled: true, hintAfterWrongTaps: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItems = result.current.current.choices.filter(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItems[0]) })

    expect(result.current.hintActive).toBe(false)
  })

  it('hintActive becomes true once hintAfterWrongTaps is reached', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 4, hintsEnabled: true, hintAfterWrongTaps: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItems = result.current.current.choices.filter(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItems[0]) })
    await act(async () => { result.current.handleChoice(wrongItems[1]) })

    expect(result.current.hintActive).toBe(true)
  })

  it('hintActive stays false when hintsEnabled is false, regardless of wrong taps', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 4, hintsEnabled: false, hintAfterWrongTaps: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })

    expect(result.current.hintActive).toBe(false)
  })
})

describe('useGameSession — hint strength ramp', () => {
  it('hintStrength is 0 before hintAfterWrongTaps is reached', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 4, hintsEnabled: true, hintAfterWrongTaps: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItems = result.current.current.choices.filter(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItems[0]) })

    expect(result.current.hintStrength).toBe(0)
  })

  it('hintStrength is 0 when hintsEnabled is false, regardless of wrong taps', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 4, hintsEnabled: false, hintAfterWrongTaps: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })

    expect(result.current.hintStrength).toBe(0)
  })

  it('hintStrength is 0 when hintAfterWrongTaps is set past maxTries (totalHintSteps would be negative)', async () => {
    setSettings({ maxTries: 2, numChoices: 4, hintsEnabled: true, hintAfterWrongTaps: 3 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })

    expect(result.current.hintStrength).toBe(0)
  })

  it('hintStrength ramps across a multi-step numeric maxTries window, reaching 1 on the last try', async () => {
    setSettings({ maxTries: 3, numChoices: 4, hintsEnabled: true, hintAfterWrongTaps: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItems = result.current.current.choices.filter(c => c.id !== correctItem.id)

    await act(async () => { result.current.handleChoice(wrongItems[0]) })
    expect(result.current.hintStrength).toBe(0.5)

    await act(async () => { result.current.handleChoice(wrongItems[1]) })
    expect(result.current.hintStrength).toBe(1)
  })

  it('hintStrength is 1 immediately when only one try separates the threshold from lock', async () => {
    setSettings({ maxTries: 2, numChoices: 2, hintsEnabled: true, hintAfterWrongTaps: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)

    await act(async () => { result.current.handleChoice(wrongItem) })
    expect(result.current.hintStrength).toBe(1)
  })

  it('hintStrength ramps over a fixed 3 steps then holds at 1 when maxTries is unlimited', async () => {
    const fiveItems = [...items, { id: 'e' }]
    setSettings({ maxTries: 'unlimited', numChoices: 5, hintsEnabled: true, hintAfterWrongTaps: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items: fiveItems }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItems = result.current.current.choices.filter(c => c.id !== correctItem.id)
    expect(wrongItems.length).toBe(4)

    await act(async () => { result.current.handleChoice(wrongItems[0]) })
    expect(result.current.hintStrength).toBeCloseTo(1 / 3)

    await act(async () => { result.current.handleChoice(wrongItems[1]) })
    expect(result.current.hintStrength).toBeCloseTo(2 / 3)

    await act(async () => { result.current.handleChoice(wrongItems[2]) })
    expect(result.current.hintStrength).toBe(1)

    await act(async () => { result.current.handleChoice(wrongItems[3]) })
    expect(result.current.hintStrength).toBe(1)
  })

  it('hintStrength resets to 0 after advance() moves to the next question', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 3, hintsEnabled: true, hintAfterWrongTaps: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    expect(result.current.hintStrength).toBeGreaterThan(0)

    await act(async () => { result.current.handleChoice(correctItem) })
    await act(async () => { result.current.advance() })

    expect(result.current.hintStrength).toBe(0)
  })

  it('hintStrength resets to 0 after restart()', async () => {
    setSettings({ maxTries: 'unlimited', numChoices: 3, hintsEnabled: true, hintAfterWrongTaps: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    expect(result.current.hintStrength).toBeGreaterThan(0)

    await act(async () => { result.current.restart() })

    expect(result.current.hintStrength).toBe(0)
  })
})

describe('useGameSession — spaced repetition', () => {
  it('reinserts a missed item into the queue when spacedRepetitionEnabled is true', async () => {
    setSettings({ spacedRepetitionEnabled: true, questionsPerSession: 4 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(4))

    const missedCorrect = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== missedCorrect.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    await act(async () => { result.current.advance() })

    // Walk the rest of the queue and confirm the missed item's id reappears as a `.correct.id`
    const seenCorrectIds = []
    while (!result.current.done) {
      seenCorrectIds.push(result.current.current.correct.id)
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }
    expect(seenCorrectIds.filter(id => id === missedCorrect.id).length).toBeGreaterThanOrEqual(1)
  })

  it('does not reinsert when spacedRepetitionEnabled is false', async () => {
    setSettings({ spacedRepetitionEnabled: false, questionsPerSession: 4 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(4))

    const missedCorrect = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== missedCorrect.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    await act(async () => { result.current.advance() })

    const seenCorrectIds = []
    while (!result.current.done) {
      seenCorrectIds.push(result.current.current.correct.id)
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }
    expect(seenCorrectIds.filter(id => id === missedCorrect.id)).toHaveLength(0)
  })

  it('stays locked after a wrong tap that triggers reinsertion (parent-tap mode)', async () => {
    // Regression test: reinsertMissed() gives the queue a new array reference,
    // which must not re-trigger the per-question reset effect and undo the
    // setLocked(true) that handleChoice just applied for this same question.
    setSettings({ spacedRepetitionEnabled: true, questionsPerSession: 4, feedbackMode: 'parent-tap' })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(4))

    const missedCorrect = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== missedCorrect.id)
    await act(async () => { result.current.handleChoice(wrongItem) })

    expect(result.current.locked).toBe(true)
    expect(result.current.index).toBe(0)
  })
})

describe('useGameSession — difficulty auto-progression', () => {
  it('offers a difficulty bump after a perfect session when enabled and below the ceiling', async () => {
    setSettings({ difficultyAutoProgressionEnabled: true, numChoices: 2, questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(result.current.offerDifficultyBump).toBe(true)
  })

  it('does not offer a bump when the session was not perfect', async () => {
    setSettings({ difficultyAutoProgressionEnabled: true, numChoices: 2, questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    const wrongItem = result.current.current.choices.find(c => c.id !== result.current.current.correct.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    await act(async () => { result.current.advance() })
    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    await act(async () => { result.current.advance() })

    expect(result.current.offerDifficultyBump).toBe(false)
  })

  it('does not offer a bump when numChoices is already at the ceiling of 4', async () => {
    setSettings({ difficultyAutoProgressionEnabled: true, numChoices: 4, questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(result.current.offerDifficultyBump).toBe(false)
  })

  it('does not offer a bump when the setting is disabled', async () => {
    setSettings({ difficultyAutoProgressionEnabled: false, numChoices: 2, questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(result.current.offerDifficultyBump).toBe(false)
  })

  it('acceptDifficultyBump raises numChoices by 1 and clears the offer', async () => {
    setSettings({ difficultyAutoProgressionEnabled: true, numChoices: 2, questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }
    await act(async () => { result.current.acceptDifficultyBump() })

    expect(mockUpdateSetting).toHaveBeenCalledWith('numChoices', 3)
    expect(result.current.offerDifficultyBump).toBe(false)
  })

  it('dismissDifficultyBump clears the offer without changing settings', async () => {
    setSettings({ difficultyAutoProgressionEnabled: true, numChoices: 2, questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }
    await act(async () => { result.current.dismissDifficultyBump() })

    expect(mockUpdateSetting).not.toHaveBeenCalled()
    expect(result.current.offerDifficultyBump).toBe(false)
  })

  it('restart() clears offerDifficultyBump', async () => {
    setSettings({ difficultyAutoProgressionEnabled: true, numChoices: 2, questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }
    await act(async () => { result.current.restart() })

    expect(result.current.offerDifficultyBump).toBe(false)
  })
})

describe('useGameSession — how-to-play intro', () => {
  it('shows the intro on initial mount when the game has no introDismissed entry', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true))
    expect(result.current.showIntro).toBe(true)
  })

  it('does not show the intro when introDismissed is set for this gameId', async () => {
    setSettings({ introDismissed: { 'test-game': true } })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true))
    expect(result.current.showIntro).toBe(false)
  })

  it('shows the intro when only a different gameId is dismissed', async () => {
    setSettings({ introDismissed: { 'other-game': true } })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true))
    expect(result.current.showIntro).toBe(true)
  })

  it('settingsLoaded and showIntro are both false before settings resolve', () => {
    mockLoaded = false
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    expect(result.current.settingsLoaded).toBe(false)
    expect(result.current.showIntro).toBe(false)
  })

  it('introResolved starts false before settings resolve, alongside settingsLoaded and showIntro', () => {
    mockLoaded = false
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    expect(result.current.settingsLoaded).toBe(false)
    expect(result.current.introResolved).toBe(false)
    expect(result.current.showIntro).toBe(false)
  })

  it('introResolved becomes true in the same tick showIntro resolves — never a render behind, ' +
     'unlike settingsLoaded (which flips a render before showIntro is correct)', async () => {
    // Regression test for the render-N race: settingsLoaded flips true the
    // moment useSettings()'s async load resolves, but showIntro only gets
    // its correct value one render later, from an effect reacting to that
    // flip. Consumers that gated only on settingsLoaded could therefore
    // render for one commit with a stale showIntro=false (briefly showing
    // real game content, and — in Animal Sounds — firing the sound-autoplay
    // effect, before the intro was ever dismissed).
    //
    // introResolved is set in the exact same effect invocation that
    // resolves showIntro, so the two must always be observed together: by
    // the time introResolved is true, showIntro already holds its final,
    // correct value.
    mockLoaded = false
    const { result, rerender } = renderHook(() => useGameSession({ gameId: 'test-game', items }))

    expect(result.current.settingsLoaded).toBe(false)
    expect(result.current.introResolved).toBe(false)
    expect(result.current.showIntro).toBe(false)

    mockLoaded = true
    // async act: `loaded` flipping also fires the resume-check effect, whose
    // adapter.getSessionResume().then(...) callback lands as a microtask
    // after a synchronous act() would already have returned — leaving that
    // state update unwrapped (same pattern as line ~1364's fake-timer test).
    await act(async () => { rerender() })

    // The instant settingsLoaded flips true (and the intro-init effect has
    // had a chance to run), introResolved must already be true too — and
    // showIntro must already hold its final, correct value alongside it.
    expect(result.current.settingsLoaded).toBe(true)
    expect(result.current.introResolved).toBe(true)
    expect(result.current.showIntro).toBe(true)
  })

  it('dismissIntro(false) hides the intro without persisting a setting', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.showIntro).toBe(true))

    await act(async () => { result.current.dismissIntro(false) })

    expect(result.current.showIntro).toBe(false)
    expect(mockUpdateSetting).not.toHaveBeenCalled()
  })

  it('dismissIntro(true) hides the intro and persists introDismissed for this gameId', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.showIntro).toBe(true))

    await act(async () => { result.current.dismissIntro(true) })

    expect(result.current.showIntro).toBe(false)
    expect(mockUpdateSetting).toHaveBeenCalledWith('introDismissed', { 'test-game': true })
  })

  it('dismissIntro(true) preserves other games\' existing introDismissed entries', async () => {
    setSettings({ introDismissed: { 'other-game': true } })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.showIntro).toBe(true))

    await act(async () => { result.current.dismissIntro(true) })

    expect(mockUpdateSetting).toHaveBeenCalledWith('introDismissed', { 'other-game': true, 'test-game': true })
  })

  it('showIntro does not reappear after restart()', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.showIntro).toBe(true))

    await act(async () => { result.current.dismissIntro(false) })
    await act(async () => { result.current.restart() })

    expect(result.current.showIntro).toBe(false)
  })

  it('setDontShowAgain toggles the dontShowAgain flag, defaulting to false', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true))
    expect(result.current.dontShowAgain).toBe(false)

    act(() => { result.current.setDontShowAgain(true) })

    expect(result.current.dontShowAgain).toBe(true)
  })
})

describe('useGameSession — countdown timer', () => {
  it('does not enforce a limit or expose timeLimitMs when timerMode is "countUp"', async () => {
    setSettings({ timerMode: 'countUp' })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})
    expect(result.current.timeLimitMs).toBeUndefined()
  })

  it('exposes timeLimitMs derived from timeLimitSeconds when timerMode is "countdown"', async () => {
    setSettings({ timerMode: 'countdown', timeLimitSeconds: 5 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})
    expect(result.current.timeLimitMs).toBe(5000)
  })

  it('locks the question, marks timedOut, and records a timedOut timing entry when the countdown runs out', async () => {
    vi.useFakeTimers()
    setSettings({ timerMode: 'countdown', timeLimitSeconds: 5 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})
    expect(result.current.current).toBeDefined()

    act(() => { vi.advanceTimersByTime(5001) })

    expect(result.current.locked).toBe(true)
    expect(result.current.timedOut).toBe(true)
    expect(result.current.streak).toBe(0)
    expect(result.current.missed).toHaveLength(1)
    expect(result.current.timings).toHaveLength(1)
    expect(result.current.timings[0]).toEqual(expect.objectContaining({ correct: false, timedOut: true }))
    vi.useRealTimers()
  })

  it('does not time out a question that was already answered correctly', async () => {
    vi.useFakeTimers()
    setSettings({ timerMode: 'countdown', timeLimitSeconds: 5 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})

    act(() => { result.current.handleChoice(result.current.current.correct) })
    act(() => { vi.advanceTimersByTime(5001) })

    expect(result.current.timedOut).toBe(false)
    expect(result.current.timings).toHaveLength(1)
    vi.useRealTimers()
  })

  it('auto-advances after a timeout even in parent-tap feedback mode', async () => {
    vi.useFakeTimers()
    setSettings({ timerMode: 'countdown', timeLimitSeconds: 5, feedbackMode: 'parent-tap', questionsPerSession: 3 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})

    act(() => { vi.advanceTimersByTime(5001) }) // triggers timeout
    expect(result.current.index).toBe(0)

    act(() => { vi.advanceTimersByTime(1501) }) // triggers the auto-advance delay
    expect(result.current.index).toBe(1)
    vi.useRealTimers()
  })

  it('does not auto-advance a normal wrong answer in parent-tap mode (regression guard)', async () => {
    setSettings({ feedbackMode: 'parent-tap' })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const correctItem = result.current.current.correct
    const wrongItem = result.current.current.choices.find(c => c.id !== correctItem.id)
    await act(async () => { result.current.handleChoice(wrongItem) })

    expect(result.current.locked).toBe(true)
    expect(result.current.index).toBe(0)
  })

  it('resets timedOut on advance() to the next question', async () => {
    vi.useFakeTimers()
    setSettings({ timerMode: 'countdown', timeLimitSeconds: 5, questionsPerSession: 3 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})

    act(() => { vi.advanceTimersByTime(5001) })
    expect(result.current.timedOut).toBe(true)
    act(() => { vi.advanceTimersByTime(1501) }) // auto-advance fires
    expect(result.current.timedOut).toBe(false)
    vi.useRealTimers()
  })

  it('respects spaced repetition on a timeout, reinserting the missed item', async () => {
    vi.useFakeTimers()
    setSettings({ timerMode: 'countdown', timeLimitSeconds: 5, spacedRepetitionEnabled: true, questionsPerSession: 4 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})
    const missedCorrectId = result.current.current.correct.id

    act(() => { vi.advanceTimersByTime(5001) }) // timeout
    act(() => { vi.advanceTimersByTime(1501) }) // auto-advance

    const seenCorrectIds = []
    while (!result.current.done) {
      seenCorrectIds.push(result.current.current.correct.id)
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }
    expect(seenCorrectIds.filter(id => id === missedCorrectId).length).toBeGreaterThanOrEqual(1)
    vi.useRealTimers()
  })

  it('currentElapsedMs still ticks up when timerMode is "off"', async () => {
    vi.useFakeTimers()
    setSettings({ timerMode: 'off' })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})
    expect(result.current.currentElapsedMs).toBe(0)

    act(() => { vi.advanceTimersByTime(300) })
    expect(result.current.currentElapsedMs).toBeGreaterThanOrEqual(300)
    vi.useRealTimers()
  })
})

describe('useGameSession — personal best and badges on finish', () => {
  it('calls recordSession with the session summary and minAccuracyPct when the session finishes', async () => {
    setSettings({ questionsPerSession: 2, speedRecordMinAccuracy: 80 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(mockRecordSession).toHaveBeenCalledWith(
      expect.objectContaining({ score: 2, total: 2, minAccuracyPct: 80 })
    )
  })

  it('exposes personalBestResult once the session finishes', async () => {
    mockRecordSession.mockResolvedValue({
      accuracy: { isNewRecord: true, value: 1, previous: { ratio: 0.5, score: 1, total: 2, timestamp: 1 } },
      speed: { isNewRecord: false, value: 900, previous: null },
    })
    setSettings({ questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(result.current.personalBestResult.accuracy.isNewRecord).toBe(true)
  })

  it('personalBestResult is null before any session has finished', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    expect(result.current.personalBestResult).toBe(null)
  })

  it('calls awardSession with peakStreak, isPerfect, and questionsAnswered when the session finishes', async () => {
    setSettings({ questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(mockAwardSession).toHaveBeenCalledWith('test-game', { peakStreak: 2, isPerfect: true, questionsAnswered: 2 })
  })

  it('exposes newBadges resolved from awardSession once the session finishes', async () => {
    mockAwardSession.mockResolvedValue([{ id: 'perfectSession', category: 'perfect', icon: '🎯', nameKey: 'badges.perfectSession.name', descKey: 'badges.perfectSession.desc' }])
    setSettings({ questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(result.current.newBadges.map(b => b.id)).toEqual(['perfectSession'])
  })

  it('newBadges defaults to an empty array before any session has finished', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})
    expect(result.current.newBadges).toEqual([])
  })

  it('restart() clears personalBestResult and newBadges', async () => {
    mockAwardSession.mockResolvedValue([{ id: 'perfectSession', category: 'perfect', icon: '🎯', nameKey: 'x', descKey: 'y' }])
    mockRecordSession.mockResolvedValue({
      accuracy: { isNewRecord: true, value: 1, previous: { ratio: 0.5, score: 1, total: 2, timestamp: 1 } },
      speed: { isNewRecord: false, value: null, previous: null },
    })
    setSettings({ questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(2))

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }
    expect(result.current.newBadges).toHaveLength(1)

    await act(async () => { result.current.restart() })

    expect(result.current.personalBestResult).toBe(null)
    expect(result.current.newBadges).toEqual([])
  })
})

describe('useGameSession — lastEvent', () => {
  it('starts null and emits correct with increasing seq on right answers', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    expect(result.current.lastEvent).toBeNull()

    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    expect(result.current.lastEvent).toEqual({ seq: 1, type: 'correct' })

    await act(async () => { result.current.advance() })
    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    expect(result.current.lastEvent).toEqual({ seq: 2, type: 'correct' })
  })

  it('emits wrong on every wrong tap, including non-locking retries', async () => {
    setSettings({ maxTries: 3 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const wrongItem = result.current.current.choices.find(c => c.id !== result.current.current.correct.id)
    await act(async () => { result.current.handleChoice(wrongItem) })
    expect(result.current.locked).toBe(false) // retry still available — event fires anyway
    expect(result.current.lastEvent).toEqual({ seq: 1, type: 'wrong' })
  })

  it('emits timeout when the countdown expires', async () => {
    vi.useFakeTimers()
    setSettings({ timerMode: 'countdown', timeLimitSeconds: 5 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {})
    act(() => { vi.advanceTimersByTime(5001) })
    expect(result.current.lastEvent).toEqual({ seq: 1, type: 'timeout' })
    vi.useRealTimers()
  })

  it('exposes soundEffectsEnabled from settings', async () => {
    setSettings({ soundEffectsEnabled: false })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    expect(result.current.soundEffectsEnabled).toBe(false)
  })

  it('negative: restart clears lastEvent', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    expect(result.current.lastEvent).not.toBeNull()
    await act(async () => { result.current.restart() })
    expect(result.current.lastEvent).toBeNull()
  })
})

describe('useGameSession — adaptive item selection', () => {
  it('calls recordMisses with the ids of items missed this session, on finish', async () => {
    setSettings({ questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    const wrongItem = result.current.current.choices.find(c => c.id !== result.current.current.correct.id)
    const missedId = result.current.current.correct.id
    await act(async () => { result.current.handleChoice(wrongItem) })
    await act(async () => { result.current.advance() })
    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    await act(async () => { result.current.advance() })

    expect(mockRecordMisses).toHaveBeenCalledWith([missedId])
  })

  it('calls recordMisses with an empty array when nothing was missed', async () => {
    setSettings({ questionsPerSession: 2 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    for (let i = 0; i < 2; i++) {
      await act(async () => { result.current.handleChoice(result.current.current.correct) })
      await act(async () => { result.current.advance() })
    }

    expect(mockRecordMisses).toHaveBeenCalledWith([])
  })

  it('does not throw and builds a full queue when adaptiveItemSelectionEnabled is on with existing stats', async () => {
    mockItemStats = { a: { missCount: 3, lastMissedAt: Date.now() } }
    setSettings({ adaptiveItemSelectionEnabled: true, questionsPerSession: 4 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(4))
  })

  it('builds an identical-shaped queue when adaptiveItemSelectionEnabled is off, regardless of stats', async () => {
    mockItemStats = { a: { missCount: 3, lastMissedAt: Date.now() } }
    setSettings({ adaptiveItemSelectionEnabled: false, questionsPerSession: 4 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.total).toBe(4))
  })

  it('actually weights a heavily-missed item higher through the real selectionWeightFn/computeItemWeight path', async () => {
    mockItemStats = { a: { missCount: 4, lastMissedAt: Date.now() } } // recent miss, near-max weight (3x, per computeItemWeight's cap)
    setSettings({ adaptiveItemSelectionEnabled: true, questionsPerSession: 2 })

    // With a 4-item pool, 2-per-session, and weights [3,1,1,1] (sum 6), the
    // weighted-shuffle math (Efraimidis-Spirakis, equivalent to sequential
    // weighted sampling without replacement) puts 'a' in the 2-item queue
    // with probability 0.8 per session vs 0.4 for each of b/c/d — so over
    // 150 sessions 'a' should land around ~120 hits against ~60 apiece for
    // the others. A fixed margin of 30 sits comfortably outside the noise
    // band on both sides: under the pre-fix bug (weightOf always sees the
    // full item object, coerces to "[object Object]", and computeItemWeight
    // falls back to a uniform weight of 1 for every item) all four items
    // are drawn uniformly at ~0.5 probability apiece, so any single
    // comparison against a fixed +30 margin has a false-pass chance under
    // 0.2% — this is not a "just don't throw" check, it is a real
    // statistical assertion that the bug would have failed.
    const SESSIONS = 150
    const MARGIN = 30
    const counts = { a: 0, b: 0, c: 0, d: 0 }
    for (let i = 0; i < SESSIONS; i++) {
      const { result, unmount } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
      await waitFor(() => expect(result.current.total).toBe(2))

      for (let q = 0; q < 2; q++) {
        counts[result.current.current.correct.id] += 1
        await act(async () => { result.current.advance() })
      }

      unmount()
    }

    expect(counts.a).toBeGreaterThan(counts.b + MARGIN)
    expect(counts.a).toBeGreaterThan(counts.c + MARGIN)
    expect(counts.a).toBeGreaterThan(counts.d + MARGIN)
  }, 15000) // 150 fresh mounts, each now with one extra real async round trip
            // through the (mocked) storage-backed resume-check before its
            // queue builds — pushes this past the default 5000ms test timeout
            // on its own, with no change to the statistical assertion itself.
})

describe('useGameSession — session resume', () => {
  it('offers to resume a valid same-game snapshot within the TTL', async () => {
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game',
      queue: [{ correct: items[0], choices: [items[0], items[1]] }],
      index: 0, score: 2, streak: 1, missed: [], timings: [], peakStreak: 1, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.resumeAvailable).toBe(true))
  })

  // Regression guard: QuizGameShell renders the resume prompt's progress
  // text ("question X of Y, score Z") from these same session fields, and it
  // does so for the entire awaiting-resume-choice window -- i.e. before
  // acceptResume() has ever run. If index/score/total only became correct
  // once acceptResume() ran, the prompt would show the still-fresh initial
  // state (0/0/0) instead of the saved progress.
  it('exposes the saved index/score/total for the resume prompt to display before the user decides', async () => {
    const savedQueue = [
      { correct: items[0], choices: [items[0], items[1]] },
      { correct: items[1], choices: [items[0], items[1]] },
      { correct: items[2], choices: [items[1], items[2]] },
    ]
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game', queue: savedQueue, index: 1, score: 5, streak: 2,
      missed: [], timings: [], peakStreak: 2, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.resumeAvailable).toBe(true))
    expect(result.current.index).toBe(1)
    expect(result.current.score).toBe(5)
    expect(result.current.total).toBe(3)
  })

  it('suppresses the intro for the entire awaiting-resume-choice window, and restores it on decline', async () => {
    // introDismissed is {} in the default mock settings (see beforeEach), so
    // 'test-game' has no entry — the intro-init effect would otherwise show
    // the intro. A valid resume snapshot must suppress it regardless.
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game',
      queue: [{ correct: items[0], choices: [items[0], items[1]] }],
      index: 0, score: 2, streak: 1, missed: [], timings: [], peakStreak: 1, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.resumeAvailable).toBe(true))
    expect(result.current.showIntro).toBe(false)

    await act(async () => { result.current.declineResume() })

    expect(result.current.resumeAvailable).toBe(false)
    expect(result.current.showIntro).toBe(true)
  })

  it('does not offer resume, and leaves storage untouched, when the snapshot is for a different gameId', async () => {
    mockGetSessionResume.mockResolvedValue({
      gameId: 'other-game', queue: [], index: 0, score: 0, streak: 0, missed: [], timings: [], peakStreak: 0, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    expect(result.current.resumeAvailable).toBe(false)
    expect(mockClearSessionResume).not.toHaveBeenCalled()
  })

  it('does not offer resume, and clears it, when the snapshot is older than 4 hours', async () => {
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game', queue: [], index: 0, score: 0, streak: 0, missed: [], timings: [], peakStreak: 0,
      savedAt: Date.now() - 5 * 60 * 60 * 1000,
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    expect(result.current.resumeAvailable).toBe(false)
    expect(mockClearSessionResume).toHaveBeenCalled()
  })

  it('treats a missing/undefined saved state as no snapshot', async () => {
    mockGetSessionResume.mockResolvedValue(undefined)
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())
    expect(result.current.resumeAvailable).toBe(false)
  })

  it('acceptResume restores score, streak, index, queue, and timings, and skips the intro', async () => {
    const savedQueue = [
      { correct: items[0], choices: [items[0], items[1]] },
      { correct: items[1], choices: [items[0], items[1]] },
      { correct: items[2], choices: [items[1], items[2]] },
    ]
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game', queue: savedQueue, index: 1, score: 1, streak: 1,
      missed: [], timings: [{ questionIndex: 0, itemId: items[0].id, correct: true, durationMs: 500, attemptNumber: 1 }],
      peakStreak: 1, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.resumeAvailable).toBe(true))

    await act(async () => { result.current.acceptResume() })

    expect(result.current.resumeAvailable).toBe(false)
    expect(result.current.index).toBe(1)
    expect(result.current.score).toBe(1)
    expect(result.current.streak).toBe(1)
    expect(result.current.total).toBe(3)
    expect(result.current.timings).toHaveLength(1)
    expect(result.current.showIntro).toBe(false)
    expect(result.current.introResolved).toBe(true)
  })

  it('declineResume clears storage and proceeds through the normal fresh-queue flow', async () => {
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game',
      queue: [{ correct: items[0], choices: [items[0], items[1]] }],
      index: 0, score: 5, streak: 2, missed: [], timings: [], peakStreak: 2, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.resumeAvailable).toBe(true))

    await act(async () => { result.current.declineResume() })

    expect(mockClearSessionResume).toHaveBeenCalled()
    expect(result.current.resumeAvailable).toBe(false)
    await waitFor(() => expect(result.current.current).toBeDefined())
    expect(result.current.score).toBe(0)
    expect(result.current.total).toBe(3)
  })

  // Regression guard: the resume-check effect now eagerly copies the saved
  // index/score/etc. into state as soon as a valid snapshot is found (so the
  // resume prompt can preview real progress -- see the "exposes the saved
  // index/score/total" test above). declineResume() must undo that preview,
  // not just the score, or a declined resume would silently keep starting
  // mid-queue at the old saved index instead of genuinely at question 1.
  it('declineResume resets a previewed non-zero index back to 0', async () => {
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game',
      queue: [
        { correct: items[0], choices: [items[0], items[1]] },
        { correct: items[1], choices: [items[0], items[1]] },
      ],
      index: 1, score: 1, streak: 1, missed: [], timings: [], peakStreak: 1, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.resumeAvailable).toBe(true))
    expect(result.current.index).toBe(1) // sanity: preview did populate it

    await act(async () => { result.current.declineResume() })

    await waitFor(() => expect(result.current.current).toBeDefined())
    expect(result.current.index).toBe(0)
  })

  it('saves a snapshot after each question transition', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    await act(async () => { result.current.advance() })

    expect(mockSaveSessionResume).toHaveBeenCalledWith(
      expect.objectContaining({ gameId: 'test-game', index: 1, score: 1 })
    )
  })

  // Regression guard for issues #147/#165: a freshly built queue must be
  // persisted from the refs the moment it's built (persistFreshSessionResume),
  // not solely via the downstream queue-state-driven effect a render pass
  // later -- the CI flake this guards against was exactly a navigation
  // landing in the gap between those two passes. This test can't prove the
  // pass-count directly (RTL flushes cascading effects within one act()),
  // but it locks in that the fresh, zeroed-out values are what get saved.
  it('persists a fresh snapshot with the freshly-reset values as soon as the first queue exists', async () => {
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    expect(mockSaveSessionResume).toHaveBeenCalledWith(
      expect.objectContaining({ gameId: 'test-game', index: 0, score: 0, streak: 0 })
    )
  })

  // Negative counterpart: acceptResume() suppresses the queue-build effect
  // (suppressNextBuildRef) precisely so a resumed session isn't clobbered by
  // a brand-new queue. If persistFreshSessionResume's early-return guard
  // above suppressNextBuildRef's check were ever reordered or dropped, this
  // would start persisting a fresh 3-item rebuilt queue over the resumed
  // 1-item one.
  it('does not persist a freshly rebuilt queue when accepting an existing resume snapshot', async () => {
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game',
      queue: [{ correct: items[0], choices: [items[0], items[1]] }],
      index: 0, score: 2, streak: 1, missed: [], timings: [], peakStreak: 1, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.resumeAvailable).toBe(true))
    mockSaveSessionResume.mockClear() // drop the harmless preview re-save of the unchanged resumed snapshot

    await act(async () => { result.current.acceptResume() })

    for (const call of mockSaveSessionResume.mock.calls) {
      expect(call[0].queue).toHaveLength(1)
    }
  })

  it('clears the snapshot once the session finishes', async () => {
    setSettings({ questionsPerSession: 1 })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await waitFor(() => expect(result.current.current).toBeDefined())

    await act(async () => { result.current.handleChoice(result.current.current.correct) })
    await act(async () => { result.current.advance() })

    expect(result.current.done).toBe(true)
    expect(mockClearSessionResume).toHaveBeenCalled()
  })

  // Regression guard for fb3aaa4: that commit moved real state population
  // (queue/index/score/streak/peakStreak/missed/timings) from acceptResume()
  // into the resume-check effect itself, so the resume prompt could preview
  // real progress. But two other pre-existing effects (the per-question
  // reset effect and the question-timers effect) were gated only on
  // `queueRef.current[indexRef.current]` being truthy -- not on
  // `sessionReady` -- so as soon as the resume-check effect populated the
  // queue/index ref, both effects fired for the entire awaiting-resume-
  // choice window, before the user ever decided anything. In countdown mode
  // this armed a real timeout that could lock the resumed question as missed
  // (resetting streak, pushing into missed, marking timedOut) and even
  // auto-advance into finishGame() -- silently corrupting/finalizing a
  // resumed session's real persisted data behind a screen the user hadn't
  // acted on. Fake timers are installed *before* render (not after) so that,
  // if the regression were reintroduced, the errant timer would be
  // registered against the very same fake clock this test advances --
  // installing fake timers only after the resume prompt appears would let a
  // real (unfaked) errant timer slip past this test undetected.
  it('does not fire per-question timers/reset while a resume prompt is pending, and arms them once accepted', async () => {
    vi.useFakeTimers()
    setSettings({ timerMode: 'countdown', timeLimitSeconds: 5 })
    mockGetSessionResume.mockResolvedValue({
      gameId: 'test-game',
      queue: [{ correct: items[0], choices: [items[0], items[1]] }],
      index: 0, score: 2, streak: 1, missed: [], timings: [], peakStreak: 1, savedAt: Date.now(),
    })
    const { result } = renderHook(() => useGameSession({ gameId: 'test-game', items }))
    await act(async () => {}) // flushes the mocked getSessionResume() promise

    expect(result.current.resumeAvailable).toBe(true)

    const preTimedOut = result.current.timedOut
    const preDone = result.current.done
    const preStreak = result.current.streak
    const preMissedLength = result.current.missed.length

    act(() => { vi.advanceTimersByTime(5001) }) // past the snapshot's time limit

    // The resume prompt is still up -- acceptResume()/declineResume() were
    // never called -- so nothing should have fired.
    expect(result.current.resumeAvailable).toBe(true)
    expect(result.current.timedOut).toBe(preTimedOut)
    expect(result.current.done).toBe(preDone)
    expect(result.current.streak).toBe(preStreak)
    expect(result.current.missed).toHaveLength(preMissedLength)

    // Positive-path check: the fix must not just suppress the timer forever
    // -- once the user actually accepts, it arms correctly.
    await act(async () => { result.current.acceptResume() })
    act(() => { vi.advanceTimersByTime(5001) })

    expect(result.current.timedOut || result.current.done).toBe(true)

    vi.useRealTimers()
  })
})
