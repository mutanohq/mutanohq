---
status: IMPLEMENTED
last_updated: 2026-11-30
scope: Real-scale coordinate system, stack-agnostic universe data boundary, celestial body taxonomy, and universe modes.
---

# Universe

Drift simulates space at **Playable Cosmic Scale**: stars, planets, and black holes preserve colossal physical radii (thousands to tens of thousands of kilometres against a 22-metre ship, maintaining accurate atmospheric scattering and overwhelming low-orbit horizon curvature), while **intra-system orbital distances are compressed to playable sightlines** (roughly two to thirty million kilometres). Neighboring worlds visibly loom across the sky, and system-scale volumetric nebulae sit directly within reach inside planetary systems.

- **Reversed alternative — strict 1:1 AU intra-system spacing and 40-ly billboard nebulae:** Playtesting showed that literal astronomical-unit gaps (`150,000,000 km+`) shrink neighboring planets into invisible pixels, force players onto an unintuitive 12-order-of-magnitude speed slider, and make light-year-wide nebulae physically unreachable in manual flight. Compressing intra-system spacing while keeping true planetary radii restores multi-world vistas, intuitive transit times, and traversable nebulae.

## Floating-origin coordinate model

Single-precision GPU coordinates break down within a planetary system if positions are measured from a single galactic origin. Drift prevents jitter and precision loss by splitting space into two levels:

- **Macro cell:** Integer light-year cell coordinates locating a region of space without upper bound.
- **Local offset:** High-precision metre offset within the cell.
- **Camera-centric rendering:** During every frame, the camera remains at the world origin `(0, 0, 0)` and every visible body is placed by subtracting the ship's position from the body's position in high precision before converting to render-space offsets.

## Stack-agnostic `UniverseSource` boundary

All consumers — flight physics, autopilot, renderer, audio engine, star map, and Discovery Codex — query celestial data through a single conceptual boundary (`UniverseSource`) rather than reading procedural sector generators or static tables directly.

- **Queries by region:** Given the ship's current position and sight range, yield all active stars, black holes, and rare cosmic anomalies within reach, along with deterministic stable identifiers.
- **System expansion:** Given a star, yield its planetary system (planets, moons, and ring structures) deterministically on demand so distant systems carry zero memory cost until approached.
- **Physical and visual attributes:** Every body exposes its mass, radius, luminosity, temperature or spectral class, axial tilt, rotation period, orbital parameters, classification tags, and surface/atmosphere descriptors.
- **Time evaluation:** Given a body and a universe timestamp `t`, compute its exact orbital position offset and rotation angle consistently across physics, camera framing, and rendering.

Separating `UniverseSource` from its consumers allows procedural universes and real-catalog universes to share identical flight, scanning, rendering, audio, and UI code.

## Body taxonomy

The universe populates five primary categories of celestial objects:

- **Stars:** Main-sequence stars across spectral classes, giants, supergiants, white dwarfs, neutron-style compact remnants, and binary/multi-star anchors, grouped into luminosity bands so bright distant beacons remain visible across thousands of light-years.
- **Solid planets:** Rocky barren worlds, volcanically active worlds with glowing tectonic rifts, ocean worlds with shorelines and polar caps, and fractured ice worlds, each supporting optional atmospheres and multi-layered cloud decks.
- **Gas and ice giants:** Banded atmospheric giants with jet streams, storm vortices, deep scattering atmospheres, and optional ring systems.
- **Moons:** Satellites orbiting solid and giant planets, capable of casting and receiving eclipses and framing colossal parent planets behind them.
- **Black holes and anomalies:** Stellar-mass and supermassive black holes (with or without relativistic accretion disks) plus system-scale volumetric nebulae (spanning millions of kilometres inside star systems so pilots can fly directly into and through them, watching worlds emerge out of the fog) and rare cosmic anomalies.

## Universe modes

### Procedural universe (Alpha)

Each world is defined by a numeric seed (shareable via URL or world export). Space is partitioned into cubic sectors sized per luminosity band so that any body bright enough to resolve on screen is loaded deterministically from `(seed, sector coordinates)`, and planetary systems are generated deterministically from their host star's identifier.

### Real universe (Phase 3)

Not implemented yet: the game ships only the procedural source until Phase 3 lands.

A second `UniverseSource` implementation models real astronomical space without turning the project into manual data entry:

- **Handcrafted Solar System:** Accurate physical, orbital, and visual parameters for the Sun, all eight planets, major dwarf planets, and notable moons.
- **Imported public catalogs:** Automated ingestion scripts build compact static datasets from open catalogs — the **HYG Star Database** for real 3D star positions, spectral classes, magnitudes, and proper names, the **NASA Exoplanet Archive** for confirmed exoplanets around real host stars, and **Sagittarius A\*** at the galactic core.
- **Procedural fill-in:** Deterministic procedural generation supplies uncatalogued planets, moons, and fine surface relief around real stars so every real system remains richly explorable.

- **Rejected alternative — real data only from day one:** Building and verifying real catalog ingestion and handcrafted Solar System assets before fixing flight feel, lighting, and the game loop would delay a playable Alpha indefinitely. Keeping `UniverseSource` clean lets Alpha ship with procedural seeds while preparing a drop-in slot for real space.
- **Rejected alternative — purely manual galaxy authoring:** Hand-authoring thousands of star systems is unsustainable and unnecessary when public star and exoplanet catalogs already exist in open, scriptable formats.
