---
status: APPROVED
last_updated: 2027-01-02
scope: How games use the modular engine, where capabilities live and when to share a runtime.
---

# Game architecture

A chess lesson can wait for a move without running a frame loop. An ocean simulation can advance creatures at several rates while drawing a new view on every display refresh. Mutano owns a modular engine so these games can share capabilities without sharing a lifecycle.

Each game chooses its platforms and assembles what it needs. It can use individual libraries, adopt an optional runtime or supply its own integration. The [roadmap](roadmap.md) describes planned capabilities. A place in this design does not imply a package exists.

## What belongs where

| Location               | Responsibility                                                                                                      | Example                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `games/<name>/`        | Player experience, rules, presentation, save formats and migrations, target platforms and the order of work         | Drift decides which sectors matter and when a world change invalidates them.     |
| `engine/<capability>/` | A reusable game system, with its implementations, bindings, shaders, tests and documentation together as applicable | A scheduler accepts work, reports completion and supports cancellation.          |
| `engine/` runtimes     | Optional combinations of systems that repeatedly need the same integration                                          | A 3D runtime could coordinate frame timing, graphics resources and presentation. |
| `packages/`            | General-purpose libraries useful outside the engine                                                                 | A localization library can serve a game and the website.                         |
| `tools/`               | Development utilities that can use the same systems as a game                                                       | A scene viewer could load the same materials as the renderer.                    |

Group code by capability. For example, a Rust simulation and its WebAssembly bindings change together and can share test cases. Organizing by language would separate those changes. A single `packages/` layout for reusable libraries fits npm packages but leaves the ownership of a crate, its shaders and its bindings unclear. [Tooling](tooling.md#adding-a-package) describes current workspace support.

## Dependency direction

Games choose and configure runtimes, systems and platform adapters. Runtimes compose independently usable systems. Each system declares its dependencies and exposes a small interface that can be tested without launching a game. Foundation code such as math and timekeeping stays independent of platform implementations. Supply clocks, storage, devices and other environmental inputs at the boundary. Keep dependencies acyclic and engine code free of game imports and hidden global state.

For example, the ocean game can pass simulated poses to a renderer. The simulation can then run with no GPU, and a viewer can draw a recorded pose with no running simulation. A game can replace either side without adopting an entire engine package. [Game runtime](specs/game-runtime.md) defines how these systems cooperate.

## Choosing an implementation

- Prefer TypeScript for web interfaces, lightweight rules and development tools. A puzzle can validate a move locally without starting a second runtime.
- Prefer Rust for native runtimes, performance-sensitive systems and computation shared across native and web targets. A native application can consume a crate directly.
- Use WebAssembly (WASM) to expose suitable Rust functionality to a web client. Keep working data with the code that updates it. Submit a position for analysis or advance a school of fish in a batch. Calling across the boundary once per fish adds overhead and splits ownership of the data.
- Prefer one implementation with bindings when it serves both targets. A second implementation needs a concrete reason. Compare startup, transfers and the full player interaction when [evaluating speed](specs/performance.md).

Requiring Rust everywhere would add a build and integration cost to simple web interactions. Requiring TypeScript everywhere would constrain native games that need direct control over memory layout and scheduling. Games retain their choice of stack. [Platform support](specs/platforms.md) describes delivery options.

## When to share

Start with a game requirement or a focused experiment. Extract a capability when there is a credible independent use, a small interface and an isolated test. Move the first caller with it and document the public behavior and failures. A clear independent use can justify starting in the engine with that caller. No second implementation is needed to prove reuse.

For example, Drift could schedule sector preparation through a shared queue. Drift still decides what to cancel, whether a result belongs to the active universe and how to recover from a failed job. Another game could use that queue to decode scenery. Flight controls, black-hole lensing and the discovery loop stay in Drift.

When games repeatedly coordinate the same systems in the same way, offer that integration as a runtime. Let games replace a subsystem, customize the schedule or bypass the runtime. Leaving every game to assemble everything duplicates integration work. A mandatory engine would make even turn-based games inherit the same lifecycle and constrain stack choices.
