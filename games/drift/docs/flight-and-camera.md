---
status: APPROVED
last_updated: 2026-11-23
scope: Travel regimes, flight physics, gravitational approach tension, camera modes, dynamic scale framing, and input separation.
---

# Flight and camera

Flight in Drift must convey the physical reality of crossing impossible distances and the dread of nearing immense mass. Camera behavior must work alongside flight controls to let the player admire their ship, survey a horizon freely, and feel the ship grow small against colossal worlds.

## Three travel regimes

Travel is organized into three distinct regimes tailored to the scale being crossed:

1. **Orbital / Sub-light:** Deliberate movement from metres per second up to tens of kilometres per second for orbiting planets, skimming rings, inspecting moons, and approaching black-hole horizons where mass and scale dominate.
2. **System Cruise:** High-speed interplanetary transit across astronomical units. Distant planets start as sharp points of reflected light and swell slowly into overwhelming disks, while throttle control remains responsive enough to brake smoothly on approach.
3. **Interstellar Warp:** Dedicated star-to-star jump locked onto a selected star, black hole, or charted coordinate. Warp compresses interstellar transit into a deliberate, atmospheric transition with directional starlight stretching and audio buildup, exiting in the outskirts of the destination system.

- **Rejected alternative — single continuous exponential throttle (`100 m/s` to `10,000 ly/s`):** Flying between stars on a raw speed slider turns deep space into a noisy storm of passing star blobs ("light balls") that cheapen distance and destroy mood, while making fine orbital positioning overly sensitive to tiny scroll ticks.

## Smooth damped flight physics

Manual flight models physical momentum and rotational inertia instead of snapping orientation directly to raw mouse movement:

- **Damped angular velocity:** Pitch, yaw, and roll inputs apply angular acceleration toward a responsive target rate with smooth rotational damping so turns feel weighty, fluid, and free of mouse jitter.
- **Translational smoothing and brake:** Ship velocity blends smoothly toward the commanded heading and speed tier, with an explicit brake/stop action to arrest drift.
- **Autopilot and wander:** Optional autopilot (fly to target) and passive wander modes steer cleanly along curved approaches and immediately yield control back to the pilot when manual flight inputs are engaged.

## Approach, gravity, and black-hole tension

Bodies must feel dangerous and immense rather than cushioned by an invisible bumper:

- **Orbital carriage:** Within a planet or moon's local frame, the ship inherits the body's orbital velocity smoothly so hovering above a cloud deck or ring edge feels natural rather than forcing the player to chase a moving sphere.
- **Felt gravitational pull:** Massive stars and black holes exert real inward gravitational drift as distance closes, requiring active thrust or warp disengagement awareness to hold station or pull away.
- **Non-lethal tension boundary:** Instead of silently clamping speed far away like molasses, gravitational pull, hull-stress audio, and visual distortion escalate sharply near the danger threshold (photon-sphere / Roche neighborhood), with an emergency thruster/safety margin that keeps the ship barely escapable under full power so dread stays high without frustrating soft-locks or arbitrary game-over screens.

## Camera modes and dynamic scale framing

The camera decouples viewing direction from ship steering so the player is never forced to stare strictly down the ship's nose:

- **Chase camera with dynamic approach framing:** Follows the ship smoothly during turns with subtle attitude lag. As a massive planet, star, or black hole occupies a large fraction of the viewport, the camera dynamically pulls back and refines framing so the ship visibly shrinks into a tiny silhouette against the encroaching horizon.
- **Free-orbit camera:** At any time during manual flight, cruise, or autopilot, the player can freely orbit the camera around the ship, zoom in or out within a generous range, and pan across surrounding moons, rings, or black-hole lensing without altering the ship's heading. A single input (or short idle return option) smoothly re-centers behind the ship.
- **Cockpit view:** First-person cockpit perspective with free-look pan inside a clean forward arc, toggled seamlessly with exterior views.

## Input and UI separation

Flight pointer capture (when enabled for direct mouse steering) must never fight menus, the star map, settings panels, or Codex overlays:

- Opening any UI overlay or pausing immediately releases cursor capture and suspends flight steering until the player returns to active flight.
- A clear on-screen reticle/mode indicator distinguishes active mouse-flight from cursor-free camera/UI interaction, and steering remains fully playable with keyboard-only controls or mouse-drag/pointer-lock options configured in Settings.
