---
status: IMPLEMENTED
last_updated: 2026-12-13
scope: Lighting contrast, ship reflections, starfields and nebulae, planetary surfaces and rings, black-hole visuals, and procedural Web Audio.
---

# Visuals and audio

Every visual and acoustic system in Drift serves one goal: making astronomical scale, darkness, and cosmic energy feel physically overwhelming in a browser.

## Harsh HDR lighting and eclipses

Space has no global ambient light. Drift renders lighting in high dynamic range with stark contrast before tone mapping:

- **True night sides:** Areas turned away from the system's star fall to near-absolute black, punctuated only by real nearby light sources such as lava rifts, aurora/city-free atmospheric scattering limbs, or reflected **planet-shine** from a bright parent world or ring system.
- **Mutual eclipses:** Planets, major moons, and ring systems occlude direct starlight when aligned between a star and the ship or another world, plunging the ship and shadowed terrain into genuine eclipse darkness.
- **Rejected alternative — constant ambient hemisphere fill:** Keeping a permanent baseline fill light on the dark side of the ship and planets prevents true silhouettes, makes every world look flatly lit like plastic, and eliminates the dread of entering a planet's shadow.

## Ship rendering and environment reflections

The player's ship is the constant human-scale reference point on screen. Drift's original survey craft has swept wings, twin canted fins, a glazed flight deck and two engines. Each engine and maneuvering jet shares a mounting point with the hull so its exhaust stays attached through a bank or roll.

- **Dynamic environment reflections (IBL):** A lightweight real-time environment cubemap or analytical multi-source reflection rig captures the current star, nearby planet hemisphere, ring glow, nebula backdrop, and accretion disk so metallic and glass hull surfaces reflect the actual world around them.
- **Reactive engine plumes, RCS jets, and hull lighting:** Twin volumetric additive thruster plumes flare from subtle pilot glow at rest to roaring white-amber boost jets and electric cyan Pulse/Hyperdrive exhaust, casting dynamic stern bounce light onto rear tail fins alongside subtle wingtip/bow RCS jets on maneuvers and zero-G idle micro-float. Direct starlight and eclipse occlusion hit the hull cleanly without cheap constant fill.

## Starfields, galactic structure, and nebulae

Interstellar space should look deep, crisp, and structured rather than cluttered with soft glowing spheres:

- **Pinpoint HDR stars and multi-depth parallax:** Unresolved stars render as sharp, sub-pixel-core HDR points with physically ordered brightness distribution; only the brightest nearby suns carry subtle optical glare and bloom, eliminating soft "light balls" floating past the camera. A three-layer wrapping parallax starfield drifts continuously with ship motion and stretches softly at high velocity so even slow manual cruising conveys depth and forward momentum.
- **Galactic plane and dark dust:** The background sky renders a coherent galactic band threaded with **dark dust lanes that actively occlude background starlight** and subtly drifts across light-year travel, giving the sky depth, orientation, and ominous dark voids.
- **Local space-dust motion field:** Subtle wrapping dust motes move past the ship inside a local volume around the camera, stretching softly with velocity and tinting inside nebulae so speed and scale are immediately legible without cluttering space.
- **Raymarched 3D volumetric nebulae:** Reachable system-scale gas and dark-dust clouds march jittered 3D volumetric density in view space with analytical planet and star occlusion, so planets and black holes physically emerge out of fog as the ship flies through the cloud rather than looking like flat background billboards.

The corona follows the true stellar limb, even when a close star sits at the edge of the frame. Inside a nebula, bright filaments scatter light, dark knots obscure the stars behind them, and nearby dust picks up the cloud's color. The diffuse gas causes no flight drag.

## Planetary surfaces, atmospheres, and rings

Planetary close-ups must sustain scrutiny from thousands of kilometres down to orbital skim altitudes:

- **Rich multi-scale surfaces:** Solid worlds combine macro tectonic plates, impact crater fields with rims and ejecta gradients, deep canyons/rifts, and fine procedural rock, ice, or coastline detail — replacing simple three-color blended noise.
- **Physically grounded atmospheres and layered clouds:** Precomputed Rayleigh and Mie scattering produces sharp horizon limbs, blue daylight skies, amber-red terminators, and multi-layered clouds that cast crisp shadows onto terrain and shift parallax against the surface.
- **Two-way ring shadows:** Planetary rings cast patterned shadow bands onto the planet's cloud tops and surface, while the planet's spherical shadow slices cleanly across the back of its rings.

## Black holes as the terror centerpiece

Black holes are Drift's defining emotional set piece and must feel violently luminous and deeply unsettling:

Starlight stretches during charge and fades as the ship slows. During a jump to a black hole, faint wisps build from the start of transit. Dense strands hide the stars first, with gaps closing as the ship enters the cloud. Backlighting picks out the disk through those gaps as they reopen, then the last wisps recede to expose the shadow and the bright arcs. The reveal follows the exit glide so an upgraded drive still finishes the sequence at arrival. Interrupting transit lets the streaks and dust fade from their current intensity.

Lensing follows the observer. Seen nearly edge-on, the far side of the disk appears above and below the shadow. Looking down the disk axis brings the arcs together into a ring. The inner gas streams faster than the outer clouds, and its folds change the brightness along the arcs. Bare holes retain a cold, faint rim without the hot disk.

- **Absolute horizon void:** Inside the shadow boundary, zero light escapes into obsidian darkness; the surrounding photon sphere forms a needle-sharp golden hairline separated by a dark smoky gap from the inner plasma disk.
- **Interstellar two-zone accretion disk:** Disks sit nearly galactic-horizontal with a subtle tilt so every encounter opens across a razor-sharp horizontal cut with sweeping upper and lower gravitationally lensed arches. An incandescent copper-amber-cream inner plasma core transitions outward into cool dark-to-silver stormy mist clouds, with mass-independent Keplerian orbital streaming keeping rings visibly alive.
- **Dark interstellar cloud shroud & wide lensing:** Curved-space ray integration bends distant stars, nebulae, and the galactic band around the shadow; Hyperdrive and high-speed approaches unveil black holes from dark light-blocking dust clouds that break into silver-grey smoky wisps and amber rim scatter as the blazing arches emerge.

## Procedural Web Audio soundscape

All sound is synthesized in real time via Web Audio, reacting continuously to physical state rather than looping fixed tracks:

- **Void silence:** Deep interstellar space is nearly silent, broken only by faint, cold ship-interior room tone so sound earns its impact when something massive appears.
- **Scale and proximity pressure:** As a planet or star fills a larger solid angle of the screen, an ultra-low sub-bass rumble swells proportionally to angular size and mass.
- **Gravitational hull stress and layered engines:** Deep sine reactor sub-hum, filtered brown-noise thruster wash, and delicate ion sheen keep mouse steering completely silent, while Hyperdrive delivers the loudest spacetime harmonic boom and dash shockwave over high-speed hull creaks and steep black-hole gravity-well stress.
- **Black-hole dread:** Approaching an event horizon layers a heavy, pulsing low-frequency drone, warped harmonic interference, and rising tidal tension that peaks at the approach threshold.
- **Warp and UI feedback:** Crisp, restrained sonic cues accompany warp charge/discharge, scanner lock, scan completion, and Codex logging, with independent master, ambience, and effects volume controls and one-click mute.

- **Rejected alternative — static licensed music tracks:** Looping pre-recorded ambient tracks cannot swell with a planet's angular size, distort smoothly with black-hole tidal gradient, or stay lightweight and license-clean in a browser build.
