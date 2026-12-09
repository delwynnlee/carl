# Floor One

An unofficial, single-player browser fan game set on Floor One of Matt Dinniman's
*Dungeon Crawler Carl*. You are Carl, barefoot and in boxers, with Princess Donut
at your heels. Get both of you to the down staircase before the floor collapses.

> **Unofficial fan project.** Based on the *Dungeon Crawler Carl* series by Matt
> Dinniman. Not affiliated with or endorsed by the author or his publishers. The
> rooms, encounters, dialogue, Dungeon AI announcements, art and audio in this
> repository are original to this adaptation.

## Play

```sh
npm ci
npm run dev      # local play at http://localhost:5173
npm run build    # type-check, then production bundle in dist/
npm run preview  # serve the production bundle
```

| Key | Action |
| --- | --- |
| **WASD** / **arrow keys** | Move (relative to the screen) |
| **Space** | Punch in the direction Carl is facing |
| **Shift** | Dodge |
| **E** | Interact (the prompt appears next to its target) |
| **H** | Eat the healing biscuit |
| **Esc** | Pause |

Also: **Q** skips Mordecai's exchange, **M** mutes, **Enter** starts and restarts.

### On a phone or tablet

Touch screens get on-screen controls automatically (add `?touch` to the URL to
force them on elsewhere). It plays in either orientation; sideways shows more of
the floor.

| Control | Action |
| --- | --- |
| **Left thumb** anywhere on the left half | Drag to move: the stick appears under your thumb |
| **PUNCH** | Punch in the direction Carl is facing |
| **DODGE** | Dodge (dims while it recharges) |
| **USE** | Interact; it lights up when something is in reach, and reads NEXT during Mordecai's exchange |
| **EAT** | Eat the healing biscuit |
| **Pause button** by the clock | Pause |

Tap Mordecai's dialogue box for the next line, or **skip** to end it. Sound
follows the phone's silent switch; every cue that matters, such as Donut's hiss,
also shows on screen. Double-tap zoom is switched off everywhere.

To play it full screen like an app, open the page in Safari, tap **Share**, then
**Add to Home Screen**. The icon (`public/icon.svg`, rendered to the PNG sizes in
`public/`) is picked up when the shortcut is added, so remove and re-add an old
shortcut to refresh it.

## The run

1. **Entry landing.** The stairwell is behind a grate whose reader wants a
   maintenance pass. A lit doorway leads to the tutorial guild.
2. **Tutorial guild.** Mordecai points you at the mailroom and hands over one
   healing biscuit. The exchange is skippable.
3. **Goblin mailroom.** The foreman wears the pass on a lanyard. Either dodge
   his charge and punch him while he is winded (Donut hisses a beat before he
   goes), or get him onto the striped sorting pad and hit the console beside it.
   Each solution earns its own achievement.
4. **Down staircase.** Swipe the pass at the grate and take the stairs with
   Donut.

## How it is put together

| Path | What lives there |
| --- | --- |
| `src/game/floor.ts` | The floor definition: one ASCII map holding walls, doorways, props, triggers and spawn points. Meshes, collision and path-finding are all generated from it. |
| `src/game/state.ts` | Run state (health, inventory, encounter, clock) as plain data, plus tuning values. |
| `src/game/sim.ts` | The simulation. Steps the run state by game time and emits events. No Three.js, DOM or audio. Both ways of beating the foreman go through `resolveForeman`, so the pass drops once. |
| `src/game/text.ts` | Every line of writing: announcements, dialogue, achievements. |
| `src/view/` | Three.js scene: world meshes, character models, effects, camera. Reads state, never writes it. |
| `src/ui.ts` | HUD, pinned labels, dialogue, and the title / pause / end screens. |
| `src/audio.ts` | Synthesised Web Audio cues. No audio assets. |
| `src/input.ts` | Keyboard and touch input; actions are edge-triggered. |
| `src/touch.ts` | On-screen thumb stick and buttons for touch screens. |
| `src/main.ts` | The single animation loop, fixed-step clock, pause and retry. |

All art is procedural (primitives and canvas textures) and all sound is
synthesised, so the repository contains no third-party assets.

Adding `?debug` to the URL exposes the live run as `window.__floorOne` for
inspection in the console.
