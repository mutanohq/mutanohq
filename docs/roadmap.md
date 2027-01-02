---
status: APPROVED
last_updated: 2027-01-02
scope: How real games and focused experiments guide engine development and tooling.
---

# Game development roadmap

The [architecture](architecture.md) sets the boundaries in advance. Games supply the reasons to build each part. Building a general-purpose engine first would delay playable games and leave its interfaces untested against real needs. Developing each game in isolation would let incompatible solutions accumulate.

These workstreams can overlap. Early experiments can resolve a risk in the ocean game while the web games are still taking shape. They describe intended outcomes without release dates or a required launch order.

## Establish shared foundations with Drift

Use [Drift's performance scenarios](../games/drift/docs/performance.md) to identify useful work in an existing game. Frame timing, diagnostics, background sector preparation, resource lifetimes, input and scenario reproduction are candidates. A useful outcome is a tested capability with a real caller and a repeatable demonstration of what improved. A local fix can be enough.

Preserve [Drift's browser launch and portability criteria](../games/drift/docs/vision.md#platform-and-portability). Its TypeScript and three.js implementation can keep serving players while the native engine develops.

## Make lightweight games quick to build

Use chess practice and the game hub to establish a short path from rules to a playable browser game. An opening lesson exercises position input, background analysis and saved progress. Switching between puzzles exercises shared controls, accessible interfaces, localization, persistence and cleanup. Evaluate WASM for demanding computation and Tauri when an installed version has a purpose.

Success means a new puzzle can use the parts it needs without starting a continuous simulation or loading another game's assets.

## Investigate native 3D risks early

The ocean game can prioritize native desktop quality. Isolate the questions most likely to change its design before building a large world.

| Experiment                         | Evidence to collect                                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Rust application and wgpu renderer | Time to first control, frame stability and GPU cost on intended hardware.                                             |
| Underwater light and sound         | Whether a player can judge depth, distance and direction as visibility changes.                                       |
| One immense swimming creature      | Whether anatomy, acceleration, turns, body deformation and familiar scale cues make its size and movement convincing. |
| A school of fish                   | How population and simulation detail affect responsiveness and visible behavior.                                      |
| Crossing a streaming boundary      | The longest interruption, resource growth and any missing scenery on approach and return.                             |

Combine promising results in a small playable encounter. One environment, a small ecosystem and one large creature should let a player move through depth and experience the intended awe and fear. Evaluate visual and audio quality, playtest the encounter and measure it on target hardware before expanding the world. Faster isolated demos alone cannot establish that the combined experience works.

## Consolidate repeated work

Repeated integration can justify optional 2D and 3D runtimes. Recurring production needs can justify shared asset processing, distribution tools, performance regression checks and project generation. Prioritize a scenario runner, diagnostics, an inspector and asset processing as their first uses emerge. Combine tools into an editor only when a shared workflow saves work. Maintaining a complete editor from the outset would compete with developing the games.
