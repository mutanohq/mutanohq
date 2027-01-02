---
status: APPROVED
last_updated: 2027-01-02
scope: Player experience requirements and evidence for accepting game features.
---

# Game quality

Every game defines how players start, act, understand the result and recover from an interruption. Apply the baseline to all games and the feature requirements wherever the corresponding feature exists. A puzzle should be easy to resume without inheriting a 3D camera settings screen.

## Baseline

- Make controls discoverable on supported devices. Acknowledge actions promptly, indicate meaningful state changes and explain blocked actions. When a result takes time, give feedback before the result arrives.
- Keep information legible and interaction accessible at supported sizes. Make menus operable with the supported navigation methods. On keyboard-accessible surfaces check focus order, visible focus and a way out of each dialog. Allow translated text and scaling without hiding essential controls.
- Keep player-facing text and formatting adaptable to other languages. Check long labels, empty collections and overflowing lists. A game can launch in one language.
- Protect progress and preferences. Explain failures in terms of what happened, what was preserved and what the player can do. Minimize data collection and explain permissions where requested. Follow the [security guidelines](../guidelines/security.md).
- Declare [supported environments](platforms.md) and [performance budgets](performance.md). Test the experience on the intended hardware and inputs, including slow paths.

## Requirements by feature

| When a game uses…                     | Verify that…                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Real-time play                        | Pause works where the rules allow it. Losing focus or resuming has a defined outcome, including for play that continues. |
| Configurable bindings                 | Players can rebind controls, identify conflicts and restore defaults.                                                    |
| Controllers                           | Navigation, prompts, disconnects and reconnection work through the supported flow.                                       |
| 3D cameras                            | Sensitivity, inversion, field of view and motion comfort are addressed for the view and devices in use.                  |
| Multiple audio categories or dialogue | Categories have independent levels and dialogue has readable subtitles.                                                  |
| Essential sound or color cues         | Another usable cue conveys the information, such as a visual indicator for sound or a distinct shape for color.          |
| Persistent progress                   | [Save recovery](platforms.md#persistence) covers older, damaged and interrupted saves.                                   |
| Long operations                       | Players receive progress feedback and can cancel where practical. The outcome of cancellation is clear.                  |
| Network features                      | Disconnects, retries and synchronization failures preserve a clear account of accepted and pending actions.              |
| Scalable graphics                     | Presets and relevant settings yield playable defaults for supported hardware.                                            |

For example, the ocean game can convey scale through darkness, movement and sound while allowing players to reduce camera shake or head bobbing. Check that the encounter still communicates an essential warning with audio muted. Preserving the intended fear and reducing avoidable motion discomfort are compatible goals.

## Evidence for a finished feature

Compare the result with the game's documented behavior. Cover the normal flow, failure and interruption, relevant devices and controls, performance and accessibility. Explain how to reproduce and diagnose problems. Record gaps and failed checks explicitly.

Use the [test categories](tests.md) for automated checks. Keep hardware measurements, real-time benchmarks and playtesting separate from the deterministic default suite. Choose additional evidence according to what could go wrong.

- For rules and integrations, check known inputs and expected results, including invalid transitions. For evolving simulations, run controlled scenarios across time and verify invariants.
- For a player journey, reproduce a complete interaction. For example, start with an empty repertoire, add a line, request analysis, change position before completion and reopen the saved line. Check both late results and recovery.
- For rendering, compare images where the environment makes the comparison reliable. Use repeatable visual inspection and playtesting for motion, readability, difficulty and game feel. A correct pose calculation cannot establish that a creature feels massive.
- Use performance comparisons for latency or resource changes and extended runs for possible leaks or progressive slowdown. Exercise platform-specific behavior on each affected target.

A feature is ready when the applicable requirements are met, behavior is documented and the evidence supports the claim. [Documented exceptions](../guidelines/documentation.md#exceptions) identify any deliberately accepted departure.
