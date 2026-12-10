# Adding a New Game

Games are auto-discovered, so adding one needs no registry or import edits (see [Auto-Discovery](ARCHITECTURE.md#auto-discovery)).

## Steps

1. Create a folder under `src/games/<your-game-id>/`
2. Add `manifest.json` — `tags` is **required** (it places the game in a dashboard category). `nameKey`/`descriptionKey` point at strings you'll add to the game's own `i18n/en.json`/`es.json`/`pl.json` (see [Optional extension points](#optional-extension-points)) rather than literal text:

   ```json
   {
     "id": "your-game-id",
     "nameKey": "yourGame.manifestName",
     "descriptionKey": "yourGame.manifestDescription",
     "icon": "🎮",
     "color": "#80DEEA",
     "version": "1.0.0",
     "tags": ["visual"]
   }
   ```

   The `icon` value is normally an emoji, rendered as text — it's always required, even for games using an image icon (it's the fallback if the image is ever removed). To use an image instead, drop an `icon.png`/`icon.gif`/`icon.jpg`/`icon.jpeg`/`icon.webp`/`icon.svg` file directly in the game's own folder (see Character Match) — it's auto-discovered and rendered in place of the emoji, no manifest field needed. Each game may have at most one `icon.<ext>` file. Memory-type games add `"gameType": "memory"`, which switches the My Progress page to memory-appropriate stat tiles.

   Games that only lay out well in one orientation can add `"orientation": "landscape"` or `"orientation": "portrait"`. The engine then enforces it for that game's whole route: a full-screen rotate prompt blocks play (and pauses the memory-session/quiz-session timer) whenever the device/viewport is in the wrong orientation, the intro slide announces the requirement, and the dashboard card shows a ↔️ *Landscape only* badge (or a ↕️ *Portrait only* badge). Detection is hybrid — physical device orientation on touch devices, viewport aspect ratio on desktop. No game code is needed beyond the manifest field (pass `manifest.orientation` to `GameIntro` if the game renders its own intro).

3. Add `index.jsx` with a default export that accepts `onGameEnd`:

   ```jsx
   export default function YourGame({ onGameEnd }) {
     // call onGameEnd() when the session is complete
     return <div>Your game here</div>
   }
   ```

That's it — the game appears on the dashboard and gets its own route automatically.

## Optional extension points

All auto-discovered:

- `i18n/en.json` — the game's own UI strings and item names, merged into the app's i18n resources at startup (see [`TESTING.md`](TESTING.md) for the string conventions).
- `badges.js` — a per-game badge catalog that fully replaces the global quiz catalog for that game (Animal Memory Match's six badges work this way).

## Engine hooks

Quiz games get their entire session loop (queue building, retries, hints, timers, scoring, personal bests, badges, intro screen) from `useGameSession`; memory games use `useMemorySession`. Settings and score persistence come from `useSettings` / `useScores`:

```js
import useSettings from '../../hooks/useSettings'
import useScores   from '../../hooks/useScores'

const { settings } = useSettings()
const { addScore }  = useScores()
```

New quiz games should render their answer choices via `GameChoiceGrid` (render-prop pattern — see `AnimalSoundsGame`/`ColorMatchGame`) rather than duplicating the correct/wrong/hint/disabled logic.

Games render inside the shared `AppShell` and must not render their own `header`/`main`/`footer` — see [Wrapper UI (AppShell)](ARCHITECTURE.md#wrapper-ui-appshell). Use the [design tokens](ARCHITECTURE.md#design-tokens) rather than hardcoded colors.

## Sound assets

Shared sound files live in the shared sound library (`src/assets/sounds/`) and must be named `<animal>.mp3` (several games share them, including Animal Sounds, Number Tap, and both memory games). Games resolve URLs through a single Vite asset glob in `src/lib/soundLibrary.js`, so the paths are production-safe and multiple games can share one copy of each file:

```js
// src/lib/soundLibrary.js
const sounds = import.meta.glob('../assets/sounds/*.mp3', { eager: true, query: '?url', import: 'default' })
```

Play them through the `useSoundPlayer` hook rather than constructing `Audio` directly. Free CC0 animal sounds are available at [freesound.org](https://freesound.org).

## Before you ship

Add tests next to the game (`src/games/<id>/__tests__/`) following the patterns in [`TESTING.md`](TESTING.md), then follow [Versioning](ARCHITECTURE.md#versioning) to bump versions and add a changelog entry.
