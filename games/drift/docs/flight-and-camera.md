---
status: IMPLEMENTED
last_updated: 2026-12-13
scope: Travel regimes, flight physics, gravitational approach tension, camera modes, dynamic scale framing, and input separation.
---

# Flight and camera

Flight in Drift must convey the physical reality of crossing impossible distances and the dread of nearing immense mass. Camera behavior must work alongside flight controls to let the player admire their ship, survey a horizon freely, and feel the ship grow small against colossal worlds.

## Three-gear altitude-scaled spacecraft drive

Travel is organized into three intuitive spacecraft gears rather than a raw scientific speed slider:

1. **Normal Flight (`W`/`S`, `Shift` boost):** Intuitive percentage throttle (`0%–100%`) whose top speed scales automatically with clearance from the nearest star, planet, or black-hole surface — weighty and slow when skimming low orbit (a few kilometres per second over peaks and craters), and brisk in open orbit so approaching any planet smoothly takes 6–12 seconds until it fills 165°+ of the viewport without ever pushing the ship backward. Boost engages progressively rather than snapping instantly.
2. **Pulse Drive (`Space` or `Tab`):** High-speed in-system transit across compressed playable sightlines (5–15 seconds between worlds) with smooth ignition buildup, streaking local space dust, and smooth automatic drop-out near low orbit on approach to a target. Sustained open-space Pulse Drive smoothly escalates into interstellar **Supercruise**, automatically tapering back to safe in-system cruise whenever entering a star, planet, or black-hole gravity well.
3. **Hyperdrive (`J`):** Dedicated interstellar jump locked onto a selected star, black hole, or charted coordinate. Engaging Hyperdrive holds the ship on bearing while FOV slowly widens and the camera draws back cleanly during charge-up, punches forward with an explosive sprint/dash in continuous log-space through a spectral starlight tunnel, and hands off early while the target is already resolved ahead so Hyperdrive streaks peel away during a long, weighty deceleration glide. Jumps to ringed black holes align nearly edge-on into the gently tilted equatorial ring plane right above the smoky outer cloud disk (`10 Rs`), where autopilot station-keeping holds view without drifting inward.

In manual Pulse flight, holding the nose within four degrees of a visible star or planet gently corrects the course. Local worlds take priority over distant stars. Steering overrides the correction, which releases once the approaching body spans about nine degrees. Guidance leaves the target selection and throttle alone.

At standard drive speed a jump charges for 2.1 seconds and crosses space in 3.3 seconds. The closing speed carries into a 3.9-second glide, extended to 6.6 seconds for a black hole so the dust has about four seconds to clear.

- **Reversed alternative — manual exponential `m/s` throttle (`10 m/s` to `10,000 ly/s`):** Playtesting proved a raw exponent slider leaves pilots trapped crawling at `500 m/s` across millions of kilometres or fighting a speed governor that stops them far outside a planet. Altitude-scaled throttle and Pulse Drive eliminate speed-slider guesswork completely.

## Smooth damped flight physics

Manual flight models physical momentum and rotational inertia instead of snapping orientation directly to raw mouse movement:

- **Damped angular velocity:** Pitch, yaw, and roll inputs apply angular acceleration toward a responsive target rate with smooth rotational damping so turns feel weighty, fluid, and free of mouse jitter.
- **Translational smoothing and brake.** Thrust eases the velocity vector toward the commanded heading and speed. A reversal carries the ship forward briefly before it accelerates back. Braking slows the ship along its existing path even if the pilot turns. Supercruise reserves braking distance on the way into a system so crossing the gravity well boundary causes no speed jump.
- **Autopilot and wander:** Optional autopilot (fly to target, `F`) and passive Auto-Tour (`C`) steer cleanly along curved approaches and immediately yield control back to the pilot when manual flight inputs are engaged. Autopilot never pushes the ship backward if it is already closer than the target viewing distance.

## Approach, gravity, and black-hole tension

Bodies must feel dangerous and immense rather than cushioned by an invisible bumper:

Manual flight can skim a star at 1.05 stellar radii. Normal flight allows more speed along the limb than in a dive. Approach braking limits the inward component of motion so pilots can turn and fly around the star.

Autopilot aims for 1.72 stellar radii at a star and 1.25 planetary radii at a planet, measured from the centre. A star spans the default vertical field of view and a planet extends past its edges. Ringed planets use the same approach so a wide ring system cannot hold the ship far from the clouds. Hyperdrive follows the moving planet through the glide to reach the same orbit.

- **Orbital carriage:** Within a planet or moon's local frame, the ship inherits the body's orbital velocity smoothly so hovering above a cloud deck or ring edge feels natural rather than forcing the player to chase a moving sphere.
- **Felt gravitational pull:** Massive stars and black holes exert real inward gravitational drift as distance closes, requiring active thrust or warp disengagement awareness to hold station or pull away.
- **Non-lethal tension boundary:** Instead of silently clamping speed far away like molasses, gravitational pull, hull-stress audio, and visual distortion escalate sharply near the danger threshold (photon-sphere / Roche neighborhood), with an emergency thruster/safety margin that keeps the ship barely escapable under full power so dread stays high without frustrating soft-locks or arbitrary game-over screens.

## Camera modes and grounded framing

Free orbit and zoom ease to rest. Recentering takes the short way around, even after multiple revolutions. Near a black hole, the lens tightens smoothly between 32 and 10 horizon radii. At the default field of view the shadow spans just over the full height of the view. Keeping the ship at 10 radii preserves the foreground disk and the tidal forces at that distance. The ship stays small in the frame as the lens tightens, and flying away restores the wider view.

The camera decouples viewing direction from ship steering so the player is never forced to stare strictly down the ship's nose:

The orbit wheel changes both chase distance and lens angle. Pulling back spreads the view to include more stars and shrinks the ship in the foreground. Recentering restores the local field of view, including the black-hole lens when applicable.

- **Stable grounded chase camera:** Follows the ship smoothly at a steady close distance behind and slightly above the craft, with subtle speed pullback only during active Boost or Pulse Drive rather than jarring automatic pullback on load or near planets (which playtesting showed felt like being pushed away from worlds).
- **Free-orbit camera:** At any time during manual flight, pulse, or autopilot, the player can freely orbit the camera around the ship, zoom in or out within a generous range (`Wheel` while orbiting), and pan across surrounding moons, rings, or black-hole lensing without altering the ship's heading. A single input (`R`) smoothly re-centers behind the ship.
- **Cockpit view:** Press `V` to sit at the pilot's eye level. Gloved hands move with the controls under a framed canopy. The world through the canopy appears 45% larger than in chase view at the same speed and field of view setting. As the black-hole lens tightens, the difference eases to about 16% at ten horizon radii to keep the arcs visible. The controls stay the same size. Free look turns the pilot's head independently of the ship and slows with magnification.

## Input and UI separation

Flight pointer capture (when enabled for direct mouse steering) must never fight menus, the star map, settings panels, or Codex overlays:

- Opening any UI overlay or pausing immediately releases cursor capture and suspends flight steering until the player returns to active flight.
- A clear on-screen reticle/mode indicator distinguishes active mouse-flight from cursor-free camera/UI interaction, and steering remains fully playable with keyboard-only controls or mouse-drag/pointer-lock options configured in Settings.
