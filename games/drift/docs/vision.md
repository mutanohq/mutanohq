---
status: IMPLEMENTED
last_updated: 2026-11-30
scope: Emotional identity, aesthetic direction, core pillars, explicit non-goals, and platform portability for Drift.
---

# Vision

Drift is a real-scale space exploration game built around cosmic awe and cosmic terror. The player pilots a lone ship across light-years of silence, approaching stars, worlds, and black holes whose sheer physical scale makes the ship feel tiny and exposed.

## Emotional core: terror, not horror

Drift targets **terror** — the overwhelming weight of scale, isolation, and gravitational indifference — rather than **horror** (monsters, gore, jump scares, or scripted threats).

- Approaching a gas giant or rocky world should feel slow and imposing, as a distant speck swells into a wall of rock, cloud, and shadow while the ship visibly diminishes against the horizon.
- Approaching a black hole should feel genuinely unsettling: blinding asymmetry, warped starlight, absolute blackness at the event horizon, and mounting physical and auditory stress as the ship nears the danger threshold.
- Deep interstellar space should feel vast, cold, and silent rather than busy or comfortable.

## Aesthetic direction

Drift pairs modern visual polish — crisp physically based ship materials, multi-scale planetary terrain, atmospheric scattering, volumetric dust lanes, and dramatic lensing — with **realistic physical scale, harsh high-contrast lighting, and austere natural color palettes**.

- **Rejected alternative — bright, saturated space fog:** Colorful, cramped planetary clusters and pastel nebulae (as in _No Man's Sky_) make space feel cozy and close. That aesthetic was rejected because dense ambient color and artificially close horizons erase the feeling of void, distance, and dread that Drift exists to convey.

## Sound as a core pillar

Procedural audio is treated on equal footing with rendering rather than added as background music after the fact. Near-total silence in deep void establishes a baseline so that proximity sub-bass pressure, hull stress creaks, and distorted gravitational drones around massive bodies carry immediate emotional weight.

## Explicit non-goals

The following features are outside Drift's scope so effort stays focused on scale, flight feel, lighting, and exploration:

- **No planetary landing or surface traversal:** Ships remain in space and orbit; terrain is built to hold up from low orbit, not on foot.
- **No combat, weapons, or hostile NPCs:** Nothing shoots at the ship or chases it.
- **No authored story, dialogue, or quest chains:** Meaning comes from discovery, scale, and the player's own route through the universe.

## Platform and portability

Drift launches as a **browser application** (targeting WebGL2 and WebGPU) so anyone can open a universe by visiting a URL without an installer. All game behavior, coordinate math, flight models, and universe contracts are specified in plain language in these documents first so that the game remains portable across stacks.

- **Rejected alternative — immediate C/C++ WebAssembly rewrite:** Compiling simulation or flight logic to WebAssembly in the browser does not lift Drift's primary visual bottlenecks (lighting, reflections, planetary surface richness, and screen-space lensing), which are governed by GPU shaders and rendering pipelines rather than CPU math. Adding a native build toolchain inside the browser bundle slows iteration without solving lighting or texture quality.
- **Rejected alternative — immediate native desktop engine rewrite:** Moving to a native desktop engine (such as C++/Vulkan, Rust, or Godot) would sacrifice zero-friction URL sharing before the browser ceiling is reached. A move to native desktop is reconsidered only if browser execution hits a concrete, measured trigger: sustained frame-time or VRAM limits on target desktop GPUs under the final lighting pipeline, or required rendering features that WebGL2 and WebGPU cannot expose.
