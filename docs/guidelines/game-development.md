---
status: APPROVED
last_updated: 2027-01-02
scope: How to start a game, isolate a playable scenario and build development tools as needs recur.
---

# Game development

Start with a player action and the result that makes it worth taking. A useful first chess lesson lets a player choose an opening, try a move, see why it works and return to the same line later. This exercises the rules, presentation and storage boundary before a large repertoire or analysis engine is needed.

## Describe the smallest playable experience

Keep game-specific decisions under `games/<name>/docs/` with an index linked from the [documentation index](../README.md). Describe behavior independently of implementation so a change of stack preserves what the player experiences. A short design can cover several concerns in one place.

| Decision                               | Example for an opening lesson                                                                                                                            |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What should a player learn or feel?    | Recognize the next move in a practiced line and understand a mistake. Competitive matchmaking can wait.                                                  |
| How does the interaction unfold?       | Choose a line, respond to a position, receive feedback and retry or advance. Explain the first visit with no saved lines.                                |
| Where does it run?                     | Open from a link. Identify supported devices, input methods and what remains usable if storage is denied.                                                |
| What state matters?                    | Separate the current position, saved practice history, transient selection and pending analysis. Define what survives closing the lesson.                |
| What would make it feel broken?        | A frozen board during analysis, feedback for the previous position or a lost lesson after an update. Define budgets and recovery checks for those cases. |
| How can someone repeat the experience? | Supply a known opening, starting position and sequence of moves with expected outcomes.                                                                  |

## Build one path through the game

Use the [architecture](../architecture.md) to choose the smallest suitable stack. Keep the rules executable with controlled inputs. Map device events into actions, apply the rules, render the resulting state and send persistence requests through an adapter. Keep transient interface state separate when it can change independently of the rules.

For the lesson, ordinary TypeScript can handle the board and training flow. Add a background analyzer when the lesson needs it. Compare computation options with [representative measurements](../specs/performance.md). Preserve a working interaction when analysis is slow. Switching lines while analysis runs should exercise the [runtime's result ownership rules](../specs/game-runtime.md#scheduling-and-overload).

Exercise the same path under the [quality requirements](../specs/game-quality.md). Keep game-specific policy local when sharing a capability. A generic position evaluator should not decide how often a learner sees an opening.

## Make the difficult moment easy to repeat

Prefer an isolated scenario over a long setup. Capture the starting state, configuration, relevant seed, actions, expected observations and reset behavior. Use disposable fixtures. Keep scenarios runnable without a graphical editor and support headless execution for rules and simulations. Use the same game systems as normal play so experiments do not drift from the experience.

For a swimming creature, load one body in adjustable light and depth. Pause, step or reset its turn. Show skeleton, collisions and steering forces alongside the visible motion. Then replay the turn in the full encounter to check scale, timing and interaction with the environment. This separates an animation problem from a streaming stall.

## Add tools where iteration costs time

Prefer focused tools that can work independently. A scenario runner restores the situation, an inspector exposes live state, a profiler locates delays and an asset processor prepares repeatable inputs. Add scene or asset viewers, debug drawing, shader previews, input replay and project generators when their workflows recur. Use existing specialist tools for authoring where they fit.

Keep code and documented data formats authoritative. Visual tools should read and write those formats. Builds and essential processing must work without the editor. Keep privileged development controls and debugging interfaces out of production builds.

Prefer live updates for shaders, materials, textures, audio and configuration where practical. Validate replacements before switching and preserve the usable version on failure. For native code, prefer incremental builds and scenario restoration until the cost of restarting warrants more complex live replacement. The [roadmap](../roadmap.md) describes when combining these tools into an editor makes sense.
