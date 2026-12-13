---
status: APPROVED
last_updated: 2026-12-12
scope: How Mutano games own their runtime and share reusable capabilities.
---

# Game architecture

Mutano games share small, independently usable libraries in `packages/`. Each game in `games/` chooses its stack and assembles the libraries it needs. A visual novel can reuse input handling without taking on a 3D renderer, a physics simulation, or a particular frame loop.

## What belongs where

The game owns the order of work in a frame, its rules, its presentation, and its save format. A library owns a capability that can be described and tested without starting a game. Dependencies point from games to libraries, following the [code guidelines](guidelines/code.md). A game adapts its own data at that boundary.

For example, Drift could use a shared worker queue to prepare sectors. The queue would schedule jobs and report completion. Drift would decide which sectors are visible, which jobs to cancel when a player changes worlds, and whether a result still belongs to the active universe. Another game could use the same queue to decode scenery without knowing what a sector is.

## When to extract a library

Start with a concrete use in a game. Extract a capability when there is a credible independent use, a small interface, and a way to test it in isolation. Move the first caller with the implementation so the shared code has a real consumer. Follow [tooling](tooling.md) for workspace setup and document the public interface with its tests. Leave game-specific choices with the caller.

Drift is the first place to evaluate this approach. Frame timing, background work, and graphics resource lifetimes are candidates. Flight controls, the universe model, black-hole lensing, and the discovery loop stay in Drift. Profiling can justify improving one of these systems without making it a shared library.

## Why this boundary

Separate engines for every game would duplicate work such as tracking frame stalls and disposing of graphics resources. A single mandatory engine would make every game depend on the same lifecycle and constrain stack choices before their requirements are known. Independent libraries let fixes reach multiple games while keeping adoption optional. If games repeatedly assemble the same libraries in the same way, that integration becomes a candidate for a shared runtime.
