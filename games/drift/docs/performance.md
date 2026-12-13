---
status: APPROVED
last_updated: 2026-12-12
scope: How to evaluate Drift's responsiveness and decide where an optimization belongs.
---

# Performance

Measure how long the player waits for control and how consistently the game responds during flight. A smooth average can hide a long pause when entering a world. Keep first use, repeated visits, and sustained flight separate.

## Reproduce the route

Use a disposable save store. Record the build, browser, graphics backend and adapter, hardware acceleration, drawing buffer size, quality, seeds, starting positions, and cache state. Compare the same route under the same conditions. Report software rendering separately.

| Scenario                  | What to capture                                                                                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fresh launch              | Open a fixed seed in a fresh session. Time startup through the first displayed frame and the first response to input. Repeat after caches are warm.                                            |
| Saved world to new world  | Save one world, open another, load the first, then create a third without reloading. Measure each change separately. Repeat to check whether memory or live resources keep growing.            |
| Flight                    | Fly a fixed path in sparse and dense regions. Record the number of loaded bodies and cross a sector boundary. Separate ordinary frames from the frames that load new sectors.                  |
| First approach and return | Visit a gas giant, a solid planet with clouds, and a black hole. Repeat each approach from the same position. Include the [recorded warp arrival](flight-and-camera.md) and the entire reveal. |

## Locate a stall

1. Time the input handler, world preparation, first frame, and next input response separately. Record the longest pause, even if the run stops there. A handler can finish while the first draw still blocks the browser.
2. Capture a full frame before isolating stages. Separate simulation, scene preparation, graphics submission, and presentation. Record first-use work such as shader compilation, texture generation, and reflection captures. Disabling drawing can isolate CPU work but also removes synchronization and changes scheduling.
3. For sustained flight, report sample count, warm-up, median, 95th percentile, and worst frame. Preserve the trace around outliers. Compare against the display interval for the test device. A 60 Hz display gives the whole frame about 16.7 ms.
4. Distinguish CPU wall time from GPU execution. A synchronous readback includes waiting for queued work. A GPU timer spanning a whole frame can include idle gaps. Discard invalid timer samples. Resource counts help identify growth, but cannot establish graphics memory use in bytes.

## Choose the smallest change that addresses the measurement

Keep the browser delivery and portability criteria in [Vision](vision.md#platform-and-portability). Use the [shared library boundary](../../../docs/architecture.md) when a measured need extends beyond Drift.

- **CPU work.** Check for repeated queries, unnecessary sorting, and allocations in TypeScript first. For independent, long-running work, compare a worker with the main thread, including transfer time and cancellation when a world changes. Check that a late result cannot alter the new world.
- **Compute-intensive routines.** If a CPU routine still dominates, benchmark a batched implementation such as Rust compiled to WebAssembly against the optimized TypeScript version. Include initialization, data movement, and calls across the boundary. Check seeded results, coordinate precision, and end-to-end responsiveness before accepting another toolchain.
- **Rendering.** Isolate expensive passes and separate first-use costs from repeated draws. Test a WebGPU implementation of a specific bottleneck against WebGL2 at equivalent image quality. Keep the WebGL2 path available while evaluating compatibility, startup time, and sustained performance.

Recheck the full route after any isolated improvement. Preserve the same saved pose, seeded worlds, flight clearances, and arrival distances. A faster benchmark that changes the scene cannot establish a speedup for that scene.
