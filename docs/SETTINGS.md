# Settings Reference

Every option on the admin page, reachable from the dashboard via the gear icon (⚙). The admin page sits behind the [Parental Lock](#parental-lock). Stored defaults live in `DEFAULT_SETTINGS` in `src/storage/adapter.js`.

| Setting | Default | Options |
|---|---|---|
| Child's Name | *(empty)* | Any text |
| Language | English | English, Español, Polski |
| Answer choices | 2 | 2, 3, 4 |
| Feedback mode | Immediate | Immediate, Parent tap |
| Questions per session | 10 | 5, 10, 15, 20 |
| Celebration animations | On | On, Off |
| Timer | Show timer | Off, Show timer, Answer within 5/10/15/20s |
| Speed record threshold | 70% | 70, 75, 80, 85, 90, 95, 100 |
| Retry attempts | None | None, 1, 2, 3, 4, 5, Unlimited |
| Hints | Off | On, Off |
| Show hint after | 2 | 1, 2, 3, 4, 5 (only shown when Hints is On) |
| Retry counts toward streak | On | On, Off |
| Spaced repetition | Off | On, Off |
| Adaptive item selection | Off | On, Off |
| Difficulty auto-progression | Off | On, Off |
| Pairs per board | 5 | 3, 4, 5, 6 |
| Sound effects | On | On, Off |
| Theme | System | System, Light, Dark, High Contrast |
| Google Analytics ID | *(empty)* | Any valid GA4 Measurement ID (e.g. `G-XXXXXXXXXX`) |
| Parental Lock | On (math challenge) | On/Off; optional 4-digit PIN |

## General

**Child's Name** — when set, the dashboard title reads "&lt;Name&gt;'s Playground"; when left blank, it shows the default "My Playground".

**Theme** — "System" follows the device's light/dark preference automatically; "Light", "Dark", and "High Contrast" are explicit overrides. Also reachable via a quick-toggle button in the header on every page (cycles through all four), independent of the Admin page. All three rendered themes (Light, Dark, High Contrast) meet WCAG AA contrast (4.5:1 text, 3:1 borders/non-text).

**Sound effects** — gates memory-game celebration sounds (e.g. the matched animal's sound) and quiz games' correct/wrong chimes.

**Celebration animations** — when on, a confetti burst plays on every correct answer (and fireworks on completing a memory board) and the game header shows the current answer streak once it reaches 2; the end-of-game screen lists any missed items. Turning this off disables the confetti only — streak tracking and the missed-items summary remain.

## Quiz sessions

**Questions per session** — if a game's item set is smaller than the selected count (for example, a 12-item game with "20" selected), items repeat to fill the session. Repeats are distributed evenly across the pool and the same item is never asked twice in a row.

**Feedback mode**

- **Immediate** — correct/wrong feedback shown instantly; next question advances automatically after 1.5 s.
- **Parent tap** — feedback shown after a parent taps "Next", giving time to discuss the answer.

**Timer** — "Show timer" is a running stopwatch, purely informational. "Answer within Ns" instead counts down; when it reaches zero the question locks in as missed (same as exhausting retries) and always advances after a "Time's up!" message, regardless of feedback mode. "Off" hides the timer and enforces no limit. Memory games use the stopwatch for the fastest-board record but are not subject to the countdown.

**Speed record threshold** — the minimum session accuracy required for a new average-speed personal best to be announced, so a fast-but-mostly-wrong session can't set a "speed record."

**Retry attempts** — how many wrong taps are allowed on a question before it locks in as missed. "None" reproduces the original behavior (locks on the very first wrong tap). Each wrong choice becomes disabled (but stays visible) so the child can try a different one.

**Hints** — when on, the correct answer is highlighted once the child has reached "Show hint after" wrong taps on the current question, without locking it. The highlight starts subtle and grows bolder with each further wrong tap, reaching full strength on the last try before the question locks in as missed (or, with Retry attempts set to Unlimited, after a fixed few wrong taps past the threshold).

**Retry counts toward streak** — when on, getting a question right after 1+ wrong taps still counts toward the answer streak. When off, a correct-after-retry still scores as correct but resets the streak to 0.

## Learning aids

**Spaced repetition** — when on, a missed item reappears a few questions later in the same session (replacing one of the not-yet-asked items, so the session length stays the same).

**Adaptive item selection** — when on, future sessions weight their queue toward items your child has missed before (weighted more heavily the more recently they were missed), on top of — and independent from — same-session spaced repetition.

**Difficulty auto-progression** — when on, finishing a session with a perfect score offers to raise Answer Choices by 1 (up to the maximum of 4) on the results screen.

## Memory games

**Pairs per board** — pairs per board for memory games, 3–6 (10 tiles at the default 5).

## Privacy and access

**Google Analytics**: when a valid GA4 Measurement ID (`G-…`) is entered, the GA4 script is injected at runtime and one page view (path only) fires per navigation, cookieless, with Google signals and ad personalisation off. Other Google tag IDs (`GTM-`, `AW-`, `UA-`…) are refused and flagged on the Admin page. **The server must also allow it**: the default Content-Security-Policy permits no third-party origin, so build with `PLAYGROUND_ANALYTICS=ga4` or use the `-ga4` image (see [`docs/DEPLOYMENT.md`](DEPLOYMENT.md#nginx-configuration-annotated)). Leaving the field blank disables tracking entirely. The ID is stored in `localStorage` alongside other settings. See [`SECURITY.md`](../SECURITY.md) for the privacy analysis.

### Parental Lock

Gates `/admin` and `/parent` behind a single shared unlock: by default, a generated math problem (e.g. "What's 7 + 8?"); setting a 4-digit PIN here replaces it with that PIN instead, until removed. Unlocking once covers the rest of the browser session (closing the tab/browser re-locks it). See [`SECURITY.md`](../SECURITY.md#parental-lock) for what this does and doesn't protect against.
