---
status: IMPLEMENTED
last_updated: 2026-11-30
scope: Travel regimes, flight physics, gravitational approach tension, camera modes, dynamic scale framing, and input separation.
---

# Flight and camera

Flight in Drift must convey the physical reality of crossing impossible distances and the dread of nearing immense mass. Camera behavior must work alongside flight controls to let the player admire their ship, survey a horizon freely, and feel the ship grow small against colossal worlds.

## Three-gear altitude-scaled spacecraft drive

Travel is organized into three intuitive spacecraft gears rather than a raw scientific speed slider:

1. **Normal Flight (`W`/`S`, `Shift` boost):** Intuitive percentage throttle (`0%–100%`) whose top speed scales automatically with clearance from the nearest star, planet, or black-hole surface — weighty and slow when skimming low orbit (a few kilometres per second over peaks and craters), and brisk in open orbit so approaching any planet smoothly takes 6–12 seconds until it fills 165°+ of the viewport without ever pushing the ship backward. Boost engages progressively rather than snapping instantly.
2. **Pulse Drive (`Space` or `Tab`):** High-speed in-system transit across compressed playable sightlines (5–15 seconds between worlds) with smooth ignition buildup, streaking local space dust, and smooth automatic drop-out near low orbit on approach to a target. Sustained open-space Pulse Drive smoothly escalates into interstellar **Supercruise**, automatically tapering back to safe in-system cruise whenever entering a star, planet, or black-hole gravity well.
3. **Hyperdrive (`J`):** Dedicated interstellar jump locked onto a selected star, black hole, or charted coordinate. Engaging Hyperdrive holds the ship on bearing while FOV slowly widens and the camera draws back cleanly during charge-up, punches forward with an explosive sprint/dash in continuous log-space through a spectral starlight tunnel, and hands off early while the target is already resolved ahead so Hyperdrive streaks peel away during a long, weighty deceleration glide. Jumps to ringed black holes align nearly edge-on into the gently tilted equatorial ring plane right above the smoky outer cloud disk (`10 Rs`), where autopilot station-keeping holds view without drifting inward.

- **Reversed alternative — manual exponential `m/s` throttle (`10 m/s` to `10,000 ly/s`):** Playtesting proved a raw exponent slider leaves pilots trapped crawling at `500 m/s` across millions of kilometres or fighting a speed governor that stops them far outside a planet. Altitude-scaled throttle and Pulse Drive eliminate speed-slider guesswork completely.

## Smooth damped flight physics

Manual flight models physical momentum and rotational inertia instead of snapping orientation directly to raw mouse movement:

- **Damped angular velocity:** Pitch, yaw, and roll inputs apply angular acceleration toward a responsive target rate with smooth rotational damping so turns feel weighty, fluid, and free of mouse jitter.
- **Translational smoothing and brake:** Ship velocity blends smoothly toward the commanded heading and speed tier, with an explicit brake/stop action to arrest drift.
- **Autopilot and wander:** Optional autopilot (fly to target, `F`) and passive Auto-Tour (`C`) steer cleanly along curved approaches and immediately yield control back to the pilot when manual flight inputs are engaged. Autopilot never pushes the ship backward if it is already closer than the target viewing distance.

## Approach, gravity, and black-hole tension

Bodies must feel dangerous and immense rather than cushioned by an invisible bumper:

- **Orbital carriage:** Within a planet or moon's local frame, the ship inherits the body's orbital velocity smoothly so hovering above a cloud deck or ring edge feels natural rather than forcing the player to chase a moving sphere.
- **Felt gravitational pull:** Massive stars and black holes exert real inward gravitational drift as distance closes, requiring active thrust or warp disengagement awareness to hold station or pull away.
- **Non-lethal tension boundary:** Instead of silently clamping speed far away like molasses, gravitational pull, hull-stress audio, and visual distortion escalate sharply near the danger threshold (photon-sphere / Roche neighborhood), with an emergency thruster/safety margin that keeps the ship barely escapable under full power so dread stays high without frustrating soft-locks or arbitrary game-over screens.

## Camera modes and grounded framing

The camera decouples viewing direction from ship steering so the player is never forced to stare strictly down the ship's nose:

- **Stable grounded chase camera:** Follows the ship smoothly at a steady close distance behind and slightly above the craft, with subtle speed pullback only during active Boost or Pulse Drive rather than jarring automatic pullback on load or near planets (which playtesting showed felt like being pushed away from worlds).
- **Free-orbit camera:** At any time during manual flight, pulse, or autopilot, the player can freely orbit the camera around the ship, zoom in or out within a generous range (`Wheel` while orbiting), and pan across surrounding moons, rings, or black-hole lensing without altering the ship's heading. A single input (`R`) smoothly re-centers behind the ship.
- **Cockpit view:** First-person cockpit perspective with free-look pan inside a clean forward arc, toggled seamlessly with exterior views.

## Input and UI separation

Flight pointer capture (when enabled for direct mouse steering) must never fight menus, the star map, settings panels, or Codex overlays:

- Opening any UI overlay or pausing immediately releases cursor capture and suspends flight steering until the player returns to active flight.
- A clear on-screen reticle/mode indicator distinguishes active mouse-flight from cursor-free camera/UI interaction, and steering remains fully playable with keyboard-only controls or mouse-drag/pointer-lock options configured in Settings.
