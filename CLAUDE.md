# CLAUDE.md

## What to build

Build a single-player Three.js browser fan game set on Floor One of Matt Dinniman’s *Dungeon Crawler Carl*. The player is Carl, barefoot and in boxers, entering an alien-broadcast dungeon with Princess Donut, a prizewinning Persian cat. Give a first-time player a five-to-ten-minute run with one clear objective: get both crawlers to the down staircase before the floor collapses. Descending ends the demo.

The rooms and encounters below are original to this adaptation. Write fresh Dungeon AI announcements and use original or appropriately licensed art and audio. Credit the series and identify the game as an unofficial fan project on the title screen.

## The playable route

Use a small, hand-authored floor. A player should be able to retrace the whole route on foot.

| Location | What the player does |
| --- | --- |
| Entry landing | Start beside Donut. The first stairwell is visible through a grate, and its reader flashes “Maintenance pass required.” A lit doorway leads to the tutorial guild. |
| Tutorial guild | Meet Mordecai in a safe room. A short, skippable exchange points to the goblin mailroom. Give Carl one healing biscuit. Keep the objective visible after the exchange. |
| Goblin mailroom | A goblin foreman guards the pass. Carl can dodge its wind-up and punch, or lure it onto a marked sorting pad and activate the adjacent console to stamp it “Return to sender.” Mark the pad and show its active area before the player needs it. Both solutions leave the pass within reach. |
| Down staircase | Collect the pass and open the grate from the landing. Donut catches up at the threshold. Show the pair descending, the elapsed time, and a replay action. |

Make Donut matter during play. She follows Carl through doorways and hisses before the foreman charges. Pair the hiss with a visible cue so the timing also reads with sound off. Let the Dungeon AI celebrate the player’s *actual* solution with a different, original achievement for each. Announcements should leave movement and the view of incoming attacks clear.

## Play and presentation

- Use an elevated three-quarter camera. **WASD or arrow keys** move relative to the screen, **Space** punches in Carl’s facing direction, **Shift** dodges, **E** interacts, **H** eats the biscuit, and **Esc** pauses. Show the relevant interaction prompt near its target.
- Keep health, time until collapse, and the current objective readable. Start the clock when the player begins the run. Pause simulation and the clock together on pause or tab blur. At zero health or time, show the cause and offer an immediate retry.
- Make the landing recognizable on the return trip. Give the stairwell a steady green light and the mailroom a mechanical sorting bell. Use silhouettes, floor markings, and text alongside color.

## Implementation order

1. Bootstrap the empty repo in place with Vite, TypeScript, Three.js, and npm. Preserve this file and commit the lockfile. Provide `npm run dev` for local play and `npm run build` for type-checking and a production bundle.
2. Greybox the complete walk from landing to stairwell first. Store walls, doorways, triggers, and spawn points in one floor definition. Use it for both meshes and collision so visible openings are traversable by Carl and Donut.
3. Add the encounter, pass, countdown, and end states. Keep health, inventory, encounter resolution, and run state independent of meshes. Route both ways of defeating the foreman through one resolution so the pass drops exactly once.
4. Add lighting, audio cues, achievements, and character details once the run works end to end. Keep one animation loop across retries and advance movement and cooldowns by elapsed game time.

## Before calling the floor playable

- From a clean checkout, run `npm ci`, `npm run build`, and `npm run dev`. Open the game in a desktop browser and check for console errors.
- Finish one run by fighting and another using the sorting pad. Try the grate before collecting the pass. Confirm it opens afterward, each solution earns its own achievement, and Donut reaches the ending even if Carl doubles back.
- Trigger both defeat conditions. Pause mid-charge and switch tabs during the countdown. Verify health, enemies, and the clock stay still until play resumes.
- Replay after victory and defeat. Verify the timer, biscuit, pass, gate, and foreman reset, and that a single keypress still performs one action.
