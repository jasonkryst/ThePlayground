# Features

What The Playground does, for parents and anyone evaluating it. For configuration options, see [`SETTINGS.md`](SETTINGS.md); for how it's built, see [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Games

There are two game types: *quiz games* (a prompt is shown or played; the child picks the matching answer from picture buttons) and *memory games* (face-down tiles flipped two at a time to find pairs).

| Game | Type | How it plays |
|---|---|---|
| **Animal Sounds** | Quiz | An animal sound plays automatically; the child picks the matching animal from picture buttons. Animals: elephant, lion, cow, dog, cat, frog, duck, horse, pig, sheep, rooster, owl. |
| **Fruit & Veggie ID** | Quiz | A fruit or vegetable's name is spoken aloud (browser speech synthesis); the child taps the matching picture from picture-only buttons (falls back to on-screen text where the browser has no speech synthesis). |
| **Color Match** | Quiz | A color swatch is shown; the child picks the matching colored object from picture buttons. |
| **Emotions Match** | Quiz | An emotion word is shown (and spoken aloud); the child picks the matching face from picture buttons. |
| **Number Tap** | Quiz | A target number (1–5) is shown; the child taps that many objects on screen, then confirms with the checkmark. |
| **Character Match** | Quiz | A character's name is shown; the child picks the matching character from picture buttons (real images rather than emoji). |
| **Character Match - Bluey** | Quiz | The same Character Match gameplay, themed around the Bluey cast, as its own auto-discovered game with its own manifest and assets. |
| **Animal Memory Match** | Memory | Face-down tiles (3–6 animal pairs, parent-configurable); the child flips two at a time, hearing the animal's sound on each match, with fireworks on completing the board. |
| **Sound Memory Match** | Memory | The same memory engine, but a tile's sound *is* its face: flipping a tile plays a clip instead of revealing a picture, so pairs are found by ear rather than by sight; a matched pair reveals its real picture afterward as a reward, never as a hint beforehand. |

New games are auto-discovered: drop a folder into `src/games/` and it appears on the dashboard. See [`ADDING_A_GAME.md`](ADDING_A_GAME.md).

## App features

- **Ocean & Dream design** — soft aquas, teals, lavenders, and lilacs; 64×64 px minimum tap targets on primary/child-facing controls (compact secondary controls, e.g. the dashboard's category tab strip and the admin tab bar, are a deliberate exception — see [`accessibility_usability.md`](accessibility_usability.md))
- **Admin / Settings** — tabbed settings page (Settings · Games · Badges); configure child's name, answer choices (2–4), feedback mode, questions per session, memory board size, Google Analytics ID, and per-game tag overrides. Every option is described in [`SETTINGS.md`](SETTINGS.md).
- **Parental Lock** — `/admin` and `/parent` are gated behind a generated math challenge by default (or an optional 4-digit PIN a parent sets), so a toddler tapping around the dashboard can't reach settings or the parent dashboard
- **My Progress page** — a kid-facing `/my-progress` page (🌟 link on the dashboard) showing each game's best score, best streak, total questions answered, and earned badges (memory games show fewest flips and pairs matched instead of score/questions), with locked badges shown dimmed rather than as unreadable text; separate from the parent-facing `/parent` analytics dashboard and the admin `/admin` settings page
- **How-to-play intro screens** — each game shows a brief instructional screen before its first question; parents can permanently dismiss it per game, or bring it back from the admin Games tab
- **Persistent scoring** — game history stored in `localStorage`; swappable for a backend without touching game code (see [Storage Adapter](ARCHITECTURE.md#storage-adapter))
- **Personal bests** — quiz games track best accuracy and average answer speed; memory games track fewest flips and fastest board time per board size; new records are announced on the results screen
- **Milestone badges** — repeatable per-game achievements (streak tiers, perfect sessions, lifetime totals); memory games ship their own badge catalog via per-game `badges.js` files
- **Kid-safe exit guard** — leaving a game mid-session requires a deliberate second tap, so a stray toddler tap can't kill a session
- **Session resume** — a browser crash, tab close, reload, or even a deliberate exit mid-session leaves a resumable snapshot; reopening that game within 4 hours offers to continue where the child left off, or start fresh
- **Installable / offline (PWA)** — installs to a home screen like a native app; a service worker precaches the app shell plus every game's images and audio, so a game already visited once keeps working fully offline (car/travel use) — updates activate silently on the next load, with no interrupting prompt
- **Version display** — app version shown in the dashboard footer; game version shown alongside it on game routes
- **Google Analytics** — optional GA4 tracking configured at runtime via the admin page; one cookieless, path-only page view per React Router navigation. Needs the `ga4` server CSP profile (off by default — see [`SECURITY.md`](../SECURITY.md))

## Dashboard

### Daily Challenge

Each day, one game is automatically selected as "Today's Game" and displayed as a featured hero card above the game grid. The selection is deterministic (based on a date-seeded hash), so all users see the same featured game each day. This encourages daily return visits and variety in play. The banner stays visible no matter which category tab is selected, and the featured game also appears in its normal category section or grid position — it is not hidden or removed from the list underneath.

### Recently Played Badges

When a game has been played, its card displays a colored glow border and a badge showing when it was last played:

- "Today · N plays" — played today
- "Yesterday · N plays" — played yesterday
- "N days ago · N plays" — played N days ago

This visual indicator comes from your existing score history with no additional storage needed.

### Game Categories & Tags, Search

Games are organized under category headings ("Sounds 🔊", "Visual 👁️", "Memory 🧠", etc.) on the dashboard. A search box filters games by name, and a row of tag pills below it lets parents select one or more categories at once — a game must carry every selected tag to stay visible (e.g. "Visual" + "Colors" narrows to games tagged with both). Selected pills always sort to the front of the row so an active filter is never hidden; once there are more tags than fit on one line, the rest collapse behind a "+N more" toggle. A "Clear filters" button appears whenever search text or a tag is active, resetting both at once. The "Today's Game" featured banner is unaffected by any of this and always stays at the top.

Each game's category is defined by a `"tags"` array in its `manifest.json` (required field, minimum one tag). Tags can be customized per-game in the admin panel under the **Games** tab, allowing you to reorganize games without modifying code.

### How-to-Play Intro

The first time a game is opened, it shows a full-screen intro with the game's icon, name, and a one-sentence explanation of how to play, before any question appears. A "Don't show this again" checkbox permanently dismisses it for that game (stored in the `introDismissed` setting); leaving it unchecked means the intro reappears the next time the game is opened fresh (it does not reappear after tapping "Play Again" within the same visit). Parents can bring back a dismissed intro from the admin page's **Games** tab via the "Replay Intro" button next to each game's tags.

### My Progress Page

A dedicated `/my-progress` page, linked via the 🌟 button on the main dashboard, shows kids their own progress: for each game, a best-score percentage, best streak, and lifetime questions answered, plus every milestone badge earned so far. Memory games show memory-appropriate stats instead — fewest flips and lifetime pairs matched. Locked badges are shown as dimmed icons with no text label (rather than the admin page's "Locked" text), since the intended audience can't read yet — earned/locked state is still conveyed to assistive tech via each badge's `aria-label`.

### Parent Analytics Dashboard

A dedicated `/parent` page shows six sections built from score history: **Score Trend** (accuracy % per game over time), **Response Time** (average answer speed per game), **Streak History** (longest correct-answer run in the last 7 days, last 30 days, and all-time), **Play Calendar** (a GitHub-style heatmap of daily activity, with month labels above the week columns), **Missed Items** (which items are answered incorrectly most often, per game), and **Session History** (the raw per-session score list — moved here from Settings' old History tab in issue #173, so every score-related view lives in one encompassing place instead of being split across two pages).

Every section reacts to the **date-range filter** at the top of the page: quick presets (7 days / 30 days / 90 days / All time) or a custom from–to range. The heatmap resizes to span exactly the selected range instead of always showing a fixed window, and Streak History's "last 7/30 days" columns re-anchor to the end of the selected range rather than always meaning "as of right now" — so a past custom range still shows meaningful streak data. The selected range is remembered across visits (stored alongside the other settings). CSV export via the toolbar button reflects whatever range is currently active.
