import { render, screen, within, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { axe } from 'jest-axe'
import AdminPage from '../AdminPage'

const mockSettingsDefaults = {
  numChoices: 2, feedbackMode: 'immediate', questionsPerSession: 10, childName: '', animationsEnabled: true,
  timerMode: 'countUp', timeLimitSeconds: 10, speedRecordMinAccuracy: 70,
  maxTries: 'none', hintsEnabled: false, hintAfterWrongTaps: 2,
  retryCountsAsStreak: true, spacedRepetitionEnabled: false, adaptiveItemSelectionEnabled: false, difficultyAutoProgressionEnabled: false,
  memoryPairs: 5, soundEffectsEnabled: true,
  parentalLock: { enabled: false, pin: '' },
  theme: 'system',
}
const mockUpdateSetting = vi.fn()
const mockResetSettings = vi.fn()
let mockIntroDismissed = {}

vi.mock('../../hooks/useSettings', () => ({
  default: () => ({
    settings: {
      ...mockSettingsDefaults,
      tagOverrides: {},
      introDismissed: mockIntroDismissed,
    },
    updateSetting: mockUpdateSetting,
    resetSettings: mockResetSettings,
  }),
}))

vi.mock('../../hooks/useBadges', () => ({
  default: () => ({
    badgeData: {
      awards: { 'animal-sounds': { hotStreak: 2 } },
      lifetimeQuestions: { 'animal-sounds': 45 },
    },
  }),
}))

const manifestsFixture = [
  { id: 'animal-sounds', nameKey: 'animalSounds.manifestName', tags: ['sounds', 'animals'], icon: '🐘', color: '#B39DDB' },
  { id: 'color-match',   nameKey: 'colorMatch.manifestName',   tags: ['visual', 'colors'],  icon: '🎨', color: '#CE93D8' },
]

function renderAdmin() {
  return render(<MemoryRouter><AdminPage manifests={manifestsFixture} /></MemoryRouter>)
}

beforeEach(() => {
  vi.clearAllMocks()
  mockIntroDismissed = {}
})

describe('AdminPage', () => {
  it('renders all setting controls', () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.getByText(/answer choices/i)).toBeInTheDocument()
    expect(screen.getByText(/feedback mode/i)).toBeInTheDocument()
    expect(screen.getByText(/questions per session/i)).toBeInTheDocument()
  })

  it('renders the child name field', () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.getByLabelText(/child's name/i)).toBeInTheDocument()
  })

  it('links each tab to its tabpanel via aria-controls/id, labeled back via aria-labelledby', () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const settingsTab = screen.getByRole('tab', { name: 'Settings' })
    expect(settingsTab.id).toBeTruthy()
    const controlsId = settingsTab.getAttribute('aria-controls')
    expect(controlsId).toBeTruthy()
    const panel = document.getElementById(controlsId)
    expect(panel).toHaveAttribute('role', 'tabpanel')
    expect(panel).toHaveAttribute('aria-labelledby', settingsTab.id)
  })

  it('calls updateSetting when child name is typed', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const input = screen.getByLabelText(/child's name/i)
    await userEvent.type(input, 'M')
    expect(mockUpdateSetting).toHaveBeenCalledWith('childName', 'M')
  })

  it('calls updateSetting when a radio changes', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const answerChoicesSection = screen.getByText(/answer choices/i).closest('.admin__section')
    const { getByRole } = within(answerChoicesSection)
    const radioFor4 = getByRole('radio', { name: '4' })
    await userEvent.click(radioFor4)
    expect(mockUpdateSetting).toHaveBeenCalledWith('numChoices', 4)
  })

  it('requires a second click within a confirm window before calling resetSettings', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    await userEvent.click(screen.getByRole('button', { name: 'Reset to Defaults' }))
    expect(mockResetSettings).not.toHaveBeenCalled()

    const confirmBtn = screen.getByRole('button', { name: /are you sure/i })
    await userEvent.click(confirmBtn)
    expect(mockResetSettings).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Reset to Defaults' })).toBeInTheDocument()
  })

  it('reverts the reset button to its normal label after the confirm window elapses without a second click', async () => {
    vi.useFakeTimers()
    try {
      render(<MemoryRouter><AdminPage /></MemoryRouter>)
      fireEvent.click(screen.getByRole('button', { name: 'Reset to Defaults' }))
      expect(screen.getByRole('button', { name: /are you sure/i })).toBeInTheDocument()

      await act(async () => { vi.advanceTimersByTime(4001) })
      expect(screen.getByRole('button', { name: 'Reset to Defaults' })).toBeInTheDocument()
      expect(mockResetSettings).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders the animations toggle and calls updateSetting when clicked', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const animationsSection = screen.getByText(/celebration animations/i).closest('.admin__section')
    expect(animationsSection).toBeInTheDocument()
    const { getByRole } = within(animationsSection)
    await userEvent.click(getByRole('button', { name: /off/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('animationsEnabled', false)
  })

  it('renders the retry attempts radio group and calls updateSetting when changed', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const retrySection = screen.getByText(/retry attempts/i).closest('.admin__section')
    expect(retrySection).toBeInTheDocument()
    const { getByRole } = within(retrySection)
    await userEvent.click(getByRole('radio', { name: '3' }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('maxTries', 3)
  })

  it('calls updateSetting with "unlimited" when that option is selected', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    await userEvent.click(screen.getByRole('radio', { name: /unlimited/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('maxTries', 'unlimited')
  })

  it('renders the hints toggle and only shows hintAfterWrongTaps when hints are on', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.queryByText(/show hint after/i)).not.toBeInTheDocument()
  })

  it('renders hintAfterWrongTaps when hintsEnabled is true', async () => {
    mockSettingsDefaults.hintsEnabled = true
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.getByText(/show hint after/i)).toBeInTheDocument()
    mockSettingsDefaults.hintsEnabled = false
  })

  it('calls updateSetting when the hints toggle is turned on', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const hintsSection = screen.getByRole('heading', { name: /hints/i }).closest('.admin__section')
    const { getByRole } = within(hintsSection)
    await userEvent.click(getByRole('button', { name: /💡.*on/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('hintsEnabled', true)
  })

  it('renders the retry-counts-as-streak toggle', () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.getByText(/retry counts toward streak/i)).toBeInTheDocument()
  })

  it('renders the spaced repetition toggle and calls updateSetting when turned on', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const spacedRepSection = screen.getByText(/spaced repetition/i).closest('.admin__section')
    const { getByRole } = within(spacedRepSection)
    await userEvent.click(getByRole('button', { name: /^on$/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('spacedRepetitionEnabled', true)
  })

  it('renders the adaptive item selection toggle and calls updateSetting when turned on', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const section = screen.getByText(/adaptive item selection/i).closest('.admin__section')
    const { getByRole } = within(section)
    await userEvent.click(getByRole('button', { name: /^on$/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('adaptiveItemSelectionEnabled', true)
  })

  it('renders the difficulty auto-progression toggle and calls updateSetting when turned on', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const section = screen.getByText(/difficulty auto-progression/i).closest('.admin__section')
    const { getByRole } = within(section)
    await userEvent.click(getByRole('button', { name: /^on$/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('difficultyAutoProgressionEnabled', true)
  })

  it('has no accessibility violations', async () => {
    const { container } = render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('renders a tag input for each game', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    expect(screen.getByRole('heading', { name: /game tags/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/tags for animal sounds/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/tags for color match/i)).toBeInTheDocument()
  })

  it('pre-populates tag input with current effective tags', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    expect(screen.getByLabelText(/tags for animal sounds/i)).toHaveValue('sounds, animals')
  })

  it('deletes override when empty string is saved', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    const input = screen.getByLabelText(/tags for animal sounds/i)
    await user.clear(input)
    await user.click(screen.getAllByRole('button', { name: /save tags/i })[0])
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'tagOverrides',
      expect.not.objectContaining({ 'animal-sounds': expect.anything() })
    )
  })

  it('saves tagOverrides when valid tags are entered', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    const input = screen.getByLabelText(/tags for animal sounds/i)
    await user.clear(input)
    await user.type(input, 'numbers, math')
    await user.click(screen.getAllByRole('button', { name: /save tags/i })[0])
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'tagOverrides',
      expect.objectContaining({ 'animal-sounds': ['numbers', 'math'] })
    )
  })

  it('reset button clears override and restores manifest default', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    const input = screen.getByLabelText(/tags for animal sounds/i)
    const tagResetButtons = screen.getAllByRole('button', { name: 'Reset' })
    await user.click(tagResetButtons[0])
    expect(input).toHaveValue('sounds, animals')
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'tagOverrides',
      expect.not.objectContaining({ 'animal-sounds': expect.anything() })
    )
  })

  it('renders a Replay Intro button for each game', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    expect(screen.getAllByRole('button', { name: /replay intro/i })).toHaveLength(2)
  })

  it('clears introDismissed for the clicked game only, leaving other games untouched', async () => {
    mockIntroDismissed = { 'animal-sounds': true, 'color-match': true }
    const user = userEvent.setup()
    renderAdmin()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    await user.click(screen.getAllByRole('button', { name: /replay intro/i })[0])
    expect(mockUpdateSetting).toHaveBeenCalledWith('introDismissed', { 'color-match': true })
  })

  it('shows a translated empty-state message on the Games tab when there are no games', async () => {
    render(<MemoryRouter><AdminPage manifests={[]} /></MemoryRouter>)
    await userEvent.click(screen.getByRole('tab', { name: /games/i }))
    expect(screen.getByText('No games found.')).toBeInTheDocument()
  })

  it('renders the timer radio row with 6 options', () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const timerSection = screen.getByRole('heading', { name: 'Timer' }).closest('.admin__section')
    expect(within(timerSection).getByRole('radio', { name: 'Off' })).toBeInTheDocument()
    expect(within(timerSection).getByRole('radio', { name: '⏱️ Show timer' })).toBeInTheDocument()
    expect(within(timerSection).getByRole('radio', { name: 'Answer within 5s' })).toBeInTheDocument()
    expect(within(timerSection).getByRole('radio', { name: 'Answer within 10s' })).toBeInTheDocument()
    expect(within(timerSection).getByRole('radio', { name: 'Answer within 15s' })).toBeInTheDocument()
    expect(within(timerSection).getByRole('radio', { name: 'Answer within 20s' })).toBeInTheDocument()
  })

  it('selecting a countdown option updates both timerMode and timeLimitSeconds', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const timerSection = screen.getByRole('heading', { name: 'Timer' }).closest('.admin__section')
    await userEvent.click(within(timerSection).getByRole('radio', { name: 'Answer within 15s' }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('timerMode', 'countdown')
    expect(mockUpdateSetting).toHaveBeenCalledWith('timeLimitSeconds', 15)
  })

  it('selecting "Off" sets timerMode to off', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const timerSection = screen.getByRole('heading', { name: 'Timer' }).closest('.admin__section')
    await userEvent.click(within(timerSection).getByRole('radio', { name: 'Off' }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('timerMode', 'off')
  })

  it('renders the speed record threshold radio row', () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const section = screen.getByRole('heading', { name: 'Speed Record Threshold' }).closest('.admin__section')
    expect(within(section).getByRole('radio', { name: '70%' })).toBeInTheDocument()
    expect(within(section).getByRole('radio', { name: '100%' })).toBeInTheDocument()
  })

  it('selecting a speed threshold option calls updateSetting', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const section = screen.getByRole('heading', { name: 'Speed Record Threshold' }).closest('.admin__section')
    await userEvent.click(within(section).getByRole('radio', { name: '90%' }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('speedRecordMinAccuracy', 90)
  })

  it('renders a Badges tab', () => {
    render(<MemoryRouter><AdminPage manifests={manifestsFixture} /></MemoryRouter>)
    expect(screen.getByRole('tab', { name: 'Badges' })).toBeInTheDocument()
  })

  // Regression guard (issue #173): the History tab and its raw score list
  // moved to the Parent Dashboard, which is the one encompassing place for
  // score-related data now — Settings/Games/Badges stay, nothing else does.
  it('no longer renders a History tab (issue #173)', () => {
    render(<MemoryRouter><AdminPage manifests={manifestsFixture} /></MemoryRouter>)
    expect(screen.queryByRole('tab', { name: /history/i })).not.toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(3)
  })

  it('shows the badge gallery when the Badges tab is active', async () => {
    render(<MemoryRouter><AdminPage manifests={manifestsFixture} /></MemoryRouter>)
    await userEvent.click(screen.getByRole('tab', { name: 'Badges' }))
    expect(screen.getByText('Animal Sounds')).toBeInTheDocument()
    expect(screen.getByText('×2')).toBeInTheDocument() // hotStreak count for animal-sounds
  })
})

describe('settings groups', () => {
  it('renders the three group headings as h2 landmarks', () => {
    renderAdmin()
    for (const name of ['General', 'Quiz Games', 'Memory Games']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
  })

  it('demotes section headings to h3 (no section remains an h2)', () => {
    renderAdmin()
    expect(screen.getByRole('heading', { level: 3, name: 'Answer Choices' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Pairs Per Board' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: 'Answer Choices' })).not.toBeInTheDocument()
  })

  it('selecting a pair count updates memoryPairs', () => {
    renderAdmin()
    const group = screen.getByRole('heading', { level: 3, name: 'Pairs Per Board' }).closest('.admin__section')
    fireEvent.click(within(group).getByLabelText('3'))
    expect(mockUpdateSetting).toHaveBeenCalledWith('memoryPairs', 3)
  })

  it('only offers pair counts 3 through 6', () => {
    renderAdmin()
    const group = screen.getByRole('heading', { level: 3, name: 'Pairs Per Board' }).closest('.admin__section')
    expect(within(group).getAllByRole('radio')).toHaveLength(4)
    expect(within(group).queryByLabelText('2')).not.toBeInTheDocument()
    expect(within(group).queryByLabelText('7')).not.toBeInTheDocument()
  })

  it('toggling sound effects updates soundEffectsEnabled', () => {
    renderAdmin()
    fireEvent.click(screen.getByRole('button', { name: /🔊 On/ }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('soundEffectsEnabled', true)
  })

  it('existing controls still update their keys after regrouping', () => {
    renderAdmin()
    fireEvent.click(screen.getByLabelText('4', { selector: 'input[name="numChoices"]' }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('numChoices', 4)
  })

  it('renders the parental lock toggle', () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.getByText(/parental lock/i)).toBeInTheDocument()
  })

  it('calls updateSetting with the lock enabled when turned on', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const lockSection = screen.getByRole('heading', { name: /parental lock/i }).closest('.admin__section')
    await userEvent.click(within(lockSection).getByRole('button', { name: /^on$/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('parentalLock', { enabled: true, pin: '' })
  })

  it('does not show PIN fields when the lock is off (negative)', () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.queryByLabelText(/set a pin/i)).not.toBeInTheDocument()
  })

  it('shows PIN fields when the lock is on', () => {
    mockSettingsDefaults.parentalLock = { enabled: true, pin: '' }
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.getByLabelText(/set a pin/i)).toBeInTheDocument()
    mockSettingsDefaults.parentalLock = { enabled: false, pin: '' }
  })

  it('saves a PIN when the confirmation matches', async () => {
    mockSettingsDefaults.parentalLock = { enabled: true, pin: '' }
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    await userEvent.type(screen.getByLabelText(/set a pin/i), '1234')
    await userEvent.type(screen.getByLabelText(/confirm pin/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /save pin/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('parentalLock', { enabled: true, pin: '1234' })
    mockSettingsDefaults.parentalLock = { enabled: false, pin: '' }
  })

  it('rejects a mismatched PIN confirmation and does not save (negative)', async () => {
    mockSettingsDefaults.parentalLock = { enabled: true, pin: '' }
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    await userEvent.type(screen.getByLabelText(/set a pin/i), '1234')
    await userEvent.type(screen.getByLabelText(/confirm pin/i), '5678')
    await userEvent.click(screen.getByRole('button', { name: /save pin/i }))
    expect(screen.getByText(/pins don't match/i)).toBeInTheDocument()
    expect(mockUpdateSetting).not.toHaveBeenCalledWith('parentalLock', expect.anything())
    mockSettingsDefaults.parentalLock = { enabled: false, pin: '' }
  })

  it('rejects a PIN that is not exactly 4 digits (negative)', async () => {
    mockSettingsDefaults.parentalLock = { enabled: true, pin: '' }
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    await userEvent.type(screen.getByLabelText(/set a pin/i), '12')
    await userEvent.type(screen.getByLabelText(/confirm pin/i), '12')
    await userEvent.click(screen.getByRole('button', { name: /save pin/i }))
    expect(screen.getByText(/must be exactly 4 digits/i)).toBeInTheDocument()
    mockSettingsDefaults.parentalLock = { enabled: false, pin: '' }
  })

  it('removes an existing PIN, reverting to math-challenge mode', async () => {
    mockSettingsDefaults.parentalLock = { enabled: true, pin: '1234' }
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    await userEvent.click(screen.getByRole('button', { name: /remove pin/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('parentalLock', { enabled: true, pin: '' })
    mockSettingsDefaults.parentalLock = { enabled: false, pin: '' }
  })

  it('does not show the Remove PIN button when no PIN is set (negative)', () => {
    mockSettingsDefaults.parentalLock = { enabled: true, pin: '' }
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(screen.queryByRole('button', { name: /remove pin/i })).not.toBeInTheDocument()
    mockSettingsDefaults.parentalLock = { enabled: false, pin: '' }
  })
})

describe('AdminPage — game visibility (issue #19)', () => {
  it('shows Show and Hide buttons for each game on the Games tab', async () => {
    renderAdmin()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    expect(screen.getAllByRole('button', { name: /show/i })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: /hide/i })).toHaveLength(2)
  })

  it('calls updateSetting with the game added to hiddenGames when Hide is clicked', async () => {
    mockSettingsDefaults.hiddenGames = []
    renderAdmin()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    const hideButtons = screen.getAllByRole('button', { name: /hide/i })
    await user.click(hideButtons[0])
    expect(mockUpdateSetting).toHaveBeenCalledWith('hiddenGames', ['animal-sounds'])
    delete mockSettingsDefaults.hiddenGames
  })

  it('calls updateSetting with the game removed from hiddenGames when Show is clicked', async () => {
    mockSettingsDefaults.hiddenGames = ['animal-sounds']
    renderAdmin()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: /games/i }))
    const showButtons = screen.getAllByRole('button', { name: /show/i })
    await user.click(showButtons[0])
    expect(mockUpdateSetting).toHaveBeenCalledWith('hiddenGames', [])
    delete mockSettingsDefaults.hiddenGames
  })
})

describe('AdminPage — theme', () => {
  it('calls updateSetting with each theme option and marks it active', async () => {
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /dark/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('theme', 'dark')

    await user.click(screen.getByRole('button', { name: /high contrast/i }))
    expect(mockUpdateSetting).toHaveBeenCalledWith('theme', 'high-contrast')
  })

  it('re-clicking the already-selected theme option does not throw or duplicate the active state', async () => {
    mockSettingsDefaults.theme = 'dark'
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    const user = userEvent.setup()
    const darkButton = screen.getByRole('button', { name: /dark/i })
    expect(darkButton).toHaveClass('active')

    await user.click(darkButton)
    expect(darkButton).toHaveClass('active')
    expect(screen.getAllByRole('button', { name: /dark/i })).toHaveLength(1)
    mockSettingsDefaults.theme = 'system'
  })
})

// SEC-11 (issue #286, 2026-12-24 audit): the GA field tells the parent when
// the stored value is not a GA4 Measurement ID (and therefore will not load),
// instead of silently accepting e.g. a Tag Manager container ID.
describe('AdminPage — Google Analytics ID validation (SEC-11)', () => {
  afterEach(() => { delete mockSettingsDefaults.gaId })

  function gaInput() {
    return screen.getByLabelText(/google analytics measurement id/i)
  }

  it('shows no error for an empty field (GA off is a valid choice)', () => {
    renderAdmin()
    expect(gaInput()).not.toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByText(/not a valid google analytics 4 measurement id/i)).not.toBeInTheDocument()
  })

  it('shows no error for a valid GA4 ID', () => {
    mockSettingsDefaults.gaId = 'G-ABC1234567'
    renderAdmin()
    expect(gaInput()).not.toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByText(/not a valid google analytics 4 measurement id/i)).not.toBeInTheDocument()
  })

  it.each(['GTM-ABC1234', 'AW-123456789', 'UA-12345-1', 'G-ABC', 'G-ABC123&l=evil'])(
    'negative: flags the stored non-GA4 value %j as invalid, linked to the input for screen readers',
    gaId => {
      mockSettingsDefaults.gaId = gaId
      renderAdmin()
      const input = gaInput()
      expect(input).toHaveAttribute('aria-invalid', 'true')
      const error = screen.getByText(/not a valid google analytics 4 measurement id/i)
      expect(input.getAttribute('aria-describedby')).toContain(error.id)
    }
  )

  it('still saves exactly what the parent typed (normalisation/validation happens at load time)', () => {
    renderAdmin()
    fireEvent.change(gaInput(), { target: { value: 'g-abc1234567' } })
    expect(mockUpdateSetting).toHaveBeenCalledWith('gaId', 'g-abc1234567')
  })

  it('caps the field length so a pasted blob cannot be stored', () => {
    renderAdmin()
    const max = Number(gaInput().getAttribute('maxlength'))
    expect(gaInput()).toHaveAttribute('maxlength')
    expect(max).toBeGreaterThanOrEqual(18) // 'G-' + 16, the longest valid GA4 ID
    expect(max).toBeLessThanOrEqual(32)
  })

  // SEC-11 carry-over: the default server CSP allows no third-party origin, so
  // GA also needs the server built with PLAYGROUND_ANALYTICS=ga4 (or the
  // `-ga4` image). Say so where the parent enters the ID.
  it('tells the parent analytics also needs the ga4 server build', () => {
    renderAdmin()
    expect(screen.getByText(/PLAYGROUND_ANALYTICS=ga4/)).toBeInTheDocument()
  })

  it('has no axe violations while showing the invalid-ID error', async () => {
    mockSettingsDefaults.gaId = 'GTM-ABC1234'
    const { container } = renderAdmin()
    expect(await axe(container)).toHaveNoViolations()
  })
})
