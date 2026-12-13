---
status: IMPLEMENTED
last_updated: 2026-12-12
scope: Index of Drift's design specifications, performance evaluation, and roadmap.
---

# Drift documentation

This directory records the design, behavior, and technical boundaries of Drift independently of any specific engine, language, or renderer. Code under `games/drift/` is a manifestation of these documents; when a document reaches `APPROVED` or `IMPLEMENTED`, implementation complies with it rather than the reverse.

| Document                                  | Covers                                                                                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Vision](vision.md)                       | Emotional core of cosmic awe and terror, aesthetic direction, sound pillar, explicit non-goals, and platform portability criteria.            |
| [Universe](universe.md)                   | Real-scale floating-origin coordinates, the stack-agnostic universe source boundary, body taxonomy, and procedural versus real-catalog modes. |
| [Flight and camera](flight-and-camera.md) | Travel regimes, damped flight physics, gravitational approach tension, camera framing, free-orbit view, and input separation.                 |
| [Visuals and audio](visuals-and-audio.md) | High-contrast HDR lighting, eclipses, ship reflections, crisp starfields, planetary detail, black-hole terror, and procedural audio.          |
| [Game loop](game-loop.md)                 | Locate-travel-approach-scan-catalog loop, Discovery Codex, 3D Star Map, exploration upgrades, saves, and UI flow.                             |
| [Performance](performance.md)             | How to measure world changes and flight, isolate stalls, and evaluate implementation choices.                                                 |
| [Roadmap](roadmap.md)                     | Phased delivery outcomes from foundation through real-universe data integration, and permanently excluded scope.                              |
