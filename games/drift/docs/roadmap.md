---
status: IMPLEMENTED
last_updated: 2026-11-30
scope: Phased development roadmap and permanently excluded scope for Drift.
---

# Roadmap

Drift evolves through four sequential phases so each milestone produces a playable, testable build rather than half-wired subsystems. Phases carry no calendar dates; each phase completes when its stated outcomes are verified.

Phases 0 to 2 are implemented. Phase 3 is not started.

## Phase 0 — Foundation and specs

- Isolate Drift inside the stack-agnostic `games/drift/` workspace cleanly wired into repository checks.
- Establish engine-agnostic documentation covering vision, universe data boundaries, flight and camera feel, lighting/visuals/audio, and the Alpha game loop.
- **Outcome:** Agreed behavioral source of truth ready for review before major code rewrites begin.

## Phase 1 — Feel, scale, lighting, terror, and audio (Vertical Slice)

- Separate travel into Orbital/Sub-light, System Cruise, and Interstellar Warp, removing floating star-ball clutter during transit.
- Deliver smooth damped ship controls, free-orbit camera, cockpit free-look, and dynamic scale framing that makes the ship feel tiny against colossal bodies.
- Upgrade rendering to harsh high-contrast HDR lighting, mutual eclipses, real-time ship reflections, crisp pinpoint starfields with dark galactic dust lanes, multi-scale planetary terrain/ring shadows, and menacing relativistic black holes.
- Add the foundational real-time procedural Web Audio soundscape reacting to mass, proximity, gravity stress, and black holes.
- **Outcome:** Flying up to any planet or black hole delivers unmistakable cosmic scale and terror.

## Phase 2 — Playable Alpha loop and UI

- Implement the `UniverseSource` boundary cleanly in code for procedural worlds.
- Add target scanning, persistent Discovery Codex, interactive 3D Star Map, milestones, and light exploration upgrades.
- Build the Title Screen, World/Seed Save Manager, minimal toggleable HUD, and Pause/Settings menu with clean cursor/flight separation.
- **Outcome:** A complete, replayable Alpha anyone can open in a browser, save worlds in, explore, and share seeds from.

## Phase 3 — Real universe mode

- Add a real-catalog `UniverseSource` mode featuring a handcrafted Solar System alongside imported public catalogs (HYG Star Database, NASA Exoplanet Archive, and Sagittarius A\*), seamlessly blended with procedural companions and surface relief.
- **Outcome:** Players can choose between infinite procedural universes and flying from Earth out into our real galaxy.

## Permanently out of scope

Planetary landing, surface exploration, combat, weapons, resource grinding, multiplayer, and authored narrative quests remain outside the project unless a future vision change explicitly reverses them under the documentation guidelines.
