---
status: IMPLEMENTED
last_updated: 2026-12-12
scope: Core exploration loop, scanning, Discovery Codex, 3D Star Map, milestones and upgrades, saves, and UI flow.
---

# Game loop

Drift needs a complete, satisfying exploration loop that motivates players to travel further and brave closer approaches without introducing combat, grinding, or story quests.

## Core loop: Locate -> Travel -> Approach -> Scan -> Catalog

1. **Locate:** Spot an intriguing star, black hole, or faint anomaly signal visually in the sky or through the 3D Star Map and scanner ping.
2. **Travel:** Lock destination and engage Interstellar Warp to reach the system, then fly in System Cruise toward a planet, moon, ring system, or horizon.
3. **Approach:** Bring the ship within active scanner range — intentionally close enough for massive worlds and black holes to fill the view and trigger cosmic-scale tension.
4. **Scan:** Hold target lock briefly while the scanner sweeps the body, measuring physical properties, atmospheric composition, orbital data, and rarity traits.
5. **Catalog:** Record the discovery in the **Discovery Codex**, advancing milestones and unlocking subtle exploration capabilities.

## Discovery Codex and 3D Star Map

- **Discovery Codex:** A persistent catalog organized by world/seed and body type (stars, planets, moons, black holes, anomalies). Each entry stores physical metrics, procedural or real-catalog classification, rarity tags (e.g., ringed ocean world, supermassive accretion hole, binary-adjacent ice moon), discovery timestamp, and player bookmarks/notes for instant revisit plotting.
- **3D Star Map:** An interactive spatial map centered on the ship's current sector showing visited systems, charted bodies, notable targets (nearest black holes, unvisited bright stars, detected anomaly signals), and direct waypoint selection for System Cruise or Interstellar Warp.

## Milestones and light exploration upgrades

Milestones reward curiosity and daring approaches (such as surveying every world in a system, scanning a ringed gas giant inside its shadow, or completing a close-range scan of a supermassive black hole) with light, non-combat upgrades:

- **Scanner range and speed:** Reduces required hover time and reveals distant planetary/anomaly signatures sooner.
- **Deep-space anomaly ping:** Extends detection of rare phenomena across neighboring light-year sectors.
- **Warp efficiency and range:** Unlocks longer single-jump interstellar hops and faster warp spin-up.
- **Survey & camera tools:** Adds expanded free-camera zoom, exposure/framing controls, and photo-mode bookmarking.

- **Rejected alternative — combat, mining, or resource crafting:** Gathering ore or fighting pirates conflicts with Drift's meditative cosmic-terror identity and explicit non-goals.
- **Rejected alternative — zero progression screensaver:** Leaving the game with no scanning, catalog, or milestones makes an Alpha feel unfinished after the first ten minutes, even when visuals are strong.

## UI and session flow

All menus and HUD elements stay clean, legible, and secondary to the viewport:

- **Title screen:** Opens cleanly over a live space vista with _Continue_ (most recent world), _Worlds_ (manage/load/create), _Settings_, and quick controls summary.
- **World manager:** Create a new world from a random or custom seed (and choose between Procedural or Real Universe once Phase 3 lands), load saved worlds, rename or delete saves, and copy shareable seed links. Game state (discovered Codex entries, milestones, upgrades, ship position, bookmarks) persists locally per world.
- **In-game HUD.** The reticle and scan ring track the object. Target details stay in the upper left and gravity warnings in the upper right, leaving speed and flight mode readable on either side of the crosshair. The compass stays centered between the nearest system and the shortcuts. A single key hides the HUD for unobstructed flight and screenshots.
- **Pause and settings menu:** Graphics quality presets (resolution scale, shadow/terrain detail, lensing quality), camera FOV and dynamic framing options, mouse sensitivity and axis inversion, full control reference, and audio sliders.
