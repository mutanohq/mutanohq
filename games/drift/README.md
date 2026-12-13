# Drift

Wander an endless universe at its real scale. There is nothing to fight, collect, or land on. You fly, look, and let the autopilot drift from star to star while the music plays.

[Design documentation](docs/README.md) holds the target engine-agnostic specifications and roadmap for evolving this prototype.

```sh
pnpm --filter @mutano/drift dev
```

This opens the game at the address Vite prints. `pnpm --filter @mutano/drift build` writes a static site to `dist/`.

Each visit opens a new universe, and the address records its seed, as in `?seed=42`. Reloading or sharing the address opens the same universe. An address with a seed that is not a whole number from 0 to 4294967295 opens a random universe instead.

In development, `?place=` starts the ship next to something to look at, for checking how it is drawn: `hole:10` (10 horizon radii from a black hole with a disk; add `:0` for edge-on, `:3` for from above), `bare-hole:10`, `planet:ocean:1.5` (any planet type), or `star:4`. `src/dev-placement.ts` lists the forms. Production builds leave it out.

## Controls

To explore without a target, point the nose at a star or planet marker and press `Space`. A cyan Pulse label shows when the drive is helping you line up. Turn to break away, or hold course and watch the world grow as you approach.

| Input              | Action                                                   |
| ------------------ | -------------------------------------------------------- |
| Left click         | Steer with the mouse (Esc lets go)                       |
| Right drag / O     | Free-orbit camera around the ship                        |
| R                  | Re-center camera behind the ship                         |
| Arrows             | Turn                                                     |
| Q / E              | Roll                                                     |
| W / S, mouse wheel | Throttle 0–100% (wheel zooms while orbiting)             |
| Shift              | Boost thrusters                                          |
| Space / Tab        | Toggle Pulse Drive (fast system crossing)                |
| J                  | Hyperdrive jump to distant target                        |
| X                  | Cut throttle & stop                                      |
| T                  | Target what is in your crosshair                         |
| B                  | Target the nearest black hole                            |
| F                  | Fly to your selected target (auto-jumps if interstellar) |
| N                  | Open 3D Star Map & current system schematic              |
| K                  | Open Discovery Codex & Milestones                        |
| P / Esc            | Open Flight Menu & Settings                              |
| G                  | Toggle black-hole gravity pull                           |
| C                  | Start or stop Auto-Tour (picks sights on its own)        |
| V                  | Switch between the chase view and the cockpit            |
| M                  | Mute or unmute procedural soundscape                     |
| H                  | Hide the instruments                                     |
| ?                  | Show the controls                                        |

Any steering takes the ship back from the autopilot.

To see the black hole approach, select a distant black hole with a disk on the Star Map and jump. The camera narrows its view as the ship emerges from the dust, then holds above the disk. Press `V` to see the approach from the pilot's seat. Right-drag to look around the cockpit and press `R` to face forward again.

## How it works

- **First draw.** When the browser supports parallel shader compilation, Drift prepares the visible materials and planet texture passes while menus remain interactive. The first visit to a new surface type can show “Preparing view…” while its shader compiles. Later visits reuse compiled programs. See [Performance](docs/performance.md) for how to measure startup, world changes, and flight separately.
- **Scale.** Distances, sizes, and luminosities are real: stars are light-years apart, a sun-like star is 1.4 million km across, and a black hole's horizon is a few kilometres per solar mass. A position is a whole light-year cell plus metres inside it (`src/universe/position.ts`), so the ship stays precise however far it goes, and the camera stays at the origin while everything else is drawn at its offset from the ship.
- **Generation.** Space is split into cubic sectors whose contents depend only on the seed and the sector's coordinates (`src/universe/`). Stars come in luminosity bands. Each band's sector size is set so that every star bright enough to see is loaded, which keeps about 30,000 stars in reach. Black holes, from stellar to supermassive, have their own sectors. Planets are generated per star when the ship comes close.
- **The ship.** Drift builds its own 22-metre survey ship from hull cross sections, swept wings, a glass canopy and twin engines (`src/render/hull.ts`). The hull and exhaust share mounting points so the plumes stay seated during a turn. The camera follows behind and above the ship. The ship draws after the black hole lens so its silhouette stays intact against the bent light.
- **No collisions.** Approach braking leaves room to skim above the peaks of solid worlds, the clouds of giants and the glowing surface of stars. The ship can slide along a horizon and stays clear of black holes (`src/flight/governor.ts`). Near a planet it moves with the planet along its orbit (`src/flight/surroundings.ts`).
- **Black holes.** Near a black hole the instruments say what hovering there would take and how hard its tide would stretch a person head to foot, from the Schwarzschild metric. G turns on a gentle pull toward the hole that grows as the ship closes in and dies away at the safe distance, so the pilot can always leave (`src/flight/tides.ts`).
- **Light.** A star too far to show a disk is a point whose glow grows with its brightness. Close stars are spheres with procedural surfaces. A close planet is traced against its own terrain: the largest solid worlds on screen bake their coarse noise into cube maps once, rays are marched against that height down to its mountains, and finer detail is added per pixel, so the ground holds up from orbit to a few kilometres over the peaks. Clouds cast soft shadows on the ground below. Giants have banded storms and an atmosphere that scatters light like a real one: a thin glowing rim, blue skies and orange edges where it should (`src/render/planet/`). A black hole that is big enough on screen is drawn by tracing light through its curved space (`src/render/black-hole.ts`): the sky behind it bends into rings, its accretion disk rises over the shadow, and the disk's near-light-speed motion brightens its approaching side.

Some liberties are taken for the view. Planets are lit as an eye would adapt. Accretion disks glow in visible light, not X-rays. A disk's turning is slowed to what the eye can follow. Black holes are rarer than in the real galaxy, so they stay a find.

## Credits

Interface typography uses locally bundled **Marcellus** and **Jost** (`public/fonts/`), licensed under the [SIL Open Font License 1.1](public/fonts/LICENSE.txt).
