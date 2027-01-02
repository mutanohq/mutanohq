---
status: APPROVED
last_updated: 2027-01-02
scope: Setting game-specific budgets, reproducing workloads and evaluating performance changes.
---

# Game performance

A game can average 120 frames per second and still freeze when a creature appears. Measure where players wait, including the worst interruptions. Use the same measurement rules across games. A puzzle waiting for input and a continuous 3D simulation need different budgets.

## Define the budget

For each supported target and quality level, the game records reference hardware and software, the workload, its target and minimum acceptable performance, and how to measure each applicable limit. Give thresholds units and name the statistic they apply to. Explain which trade-offs the game allows when it cannot sustain the target.

| Player experience                   | Measurements to consider                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Opening a link and starting to play | Bytes transferred, cold and warm startup to first visible frame and first response to input.                      |
| Moving a piece while analysis runs  | Input to visible feedback, longest delay, analysis throughput and idle cost after completion.                     |
| Switching games or loading a save   | Time to regain control, longest stall, peak and retained memory, live resources after repeated switches.          |
| Approaching a large creature        | Frame deadlines, CPU simulation and submission time, GPU time, streaming stalls, allocations and memory pressure. |
| Playing for an extended session     | Resource growth, thermal throttling, power use and sustained responsiveness where relevant.                       |

For paced rendering, the whole frame interval is 1,000 ms divided by the target frames per second. At 60 FPS that is about 16.67 ms and at 120 FPS about 8.33 ms. These examples set no universal target. An idle event-driven board has no obligation to draw frames. Time its response to a move instead.

## Reproduce the workload

1. Identify the build, device, operating system, browser or host, graphics adapter and backend, acceleration, resolution, refresh rate and quality settings. Report software rendering separately.
2. Specify starting state, route or input sequence, seed where relevant, duration, repetitions, warm-up, sample count and cache conditions. Use disposable state. [Drift's routes](../../games/drift/docs/performance.md#reproduce-the-route) illustrate how to separate startup, world changes and flight.
3. Separate first use, warm repeats, steady play and exceptional events. Include a sustained run when heat or resource accumulation could change the result. Preserve enough context around outliers to reproduce them without recording private data.
4. For sustained rendering, report frame times in milliseconds at P50, P95 and P99, the worst frame, and the number and proportion of frames missing the stated deadline. Keep the sample count visible. A high percentile from a short run says little about rare stalls.
5. State instrumentation limits. Time to submit a draw measures only part of input-to-display latency. CPU elapsed time can include waiting for the GPU. Use valid GPU timings where available and distinguish measured memory from estimates or resource counts.

## Decide whether a change helps

Compare against a baseline under equivalent conditions. Identify the budget missed and isolate the expensive stage before changing it. Avoid redundant updates, invisible rendering and unnecessary hot-path allocations. Move suitable work off the critical path and bound optional work. Use a focused benchmark to explain the cost, then repeat the player scenario.

For example, compare a batched WASM implementation with optimized TypeScript including initialization, transfers and calls. Check the same positions and answers, the time to interact during analysis and the effect of cancellation. A faster inner loop can still delay the player's first move.

Record the before and after results against the budget, any regressions and whether correctness and visual quality held. Report a quality reduction separately as a trade-off. Keep the scenario repeatable so later changes can use it again. A different scene, a missing creature or a skipped simulation step cannot establish an equivalent speedup.
