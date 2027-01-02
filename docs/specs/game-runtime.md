---
status: APPROVED
last_updated: 2027-01-02
scope: State, time, scheduling, rendering and resource ownership in games and optional runtimes.
---

# Game runtime

A game owns its update order and can delegate recurring work to an [optional runtime](../architecture.md). These rules apply to the systems a game uses. An event-driven board game can wait for input and redraw only on change or during an animation.

## State and simulation

Choose representations for the operations that dominate the workload. Prefer contiguous batches of frequently accessed data in performance-sensitive loops. A board can use a compact array, an opening repertoire a graph and a large school of fish a specialized batch simulation.

An entity component system (ECS) is optional. It suits populations where systems regularly process different combinations of data, such as velocity and position for movement or hunger and prey detection for hunting. A compulsory ECS adds indirection to a fixed puzzle grid. Deep object hierarchies can scatter the data needed to update thousands of creatures. Evaluate existing ECS libraries before building one.

Keep gameplay rules and simulation runnable without rendering or live devices. Supply controlled inputs, time and randomness for tests. The renderer consumes a view of simulation state. Interpolated poses must not change collision results or feed back into the rules.

Control simulation detail, decision frequency and visual detail separately. A concealed creature about to strike may need accurate collision and movement even when it contributes no pixels. A distant school might need visible motion but only occasional decisions. Check transitions for jumps, lost interactions and inconsistent state.

## Clocks

Each timed behavior identifies what advances it and what happens during a pause, stall or suspension.

| Clock             | Use                                                                                       | Example                                                       |
| ----------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Monotonic time    | Elapsed durations, deadlines and profiling, accounting for platform behavior during sleep | Time from a move to its visible acknowledgment.               |
| Simulation time   | Game progression under game-defined pause and speed controls                              | Swimming stops when the encounter pauses.                     |
| Presentation time | Interpolation, camera and interface animation                                             | A menu can keep moving over a paused world.                   |
| Wall-clock time   | Calendar events and timestamps                                                            | Select a daily puzzle according to the game's calendar rules. |

A chess clock follows the rules of the match. Counting displayed frames loses time during a stall. On resume, reconcile the clock against the game's time source. A paused ocean scene can discard the same gap.

## Scheduling and overload

An optional scheduler supports several kinds of work. Each scheduled system declares when it runs, what it reads and writes, and what must finish first. Only independent work or explicitly synchronized work can run concurrently.

| Mode          | Appropriate use                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Fixed step    | Advance physics by consistent intervals. Use separate rates for movement and decisions when appropriate. |
| Variable step | Update presentation with elapsed time when the effect tolerates variable intervals.                      |
| Event driven  | Recompute legal moves or update an inventory after a change.                                             |
| Asynchronous  | Prepare a sector or analyze a chess position while interaction continues.                                |

A variable physics step can change behavior after a long frame. Running every task at the highest rate wastes work. For a fixed simulation, accumulate elapsed game time, advance whole steps and optionally interpolate for display. The game specifies a bound on catch-up work and what happens to remaining time. Defer optional work or lower detail before sacrificing essential behavior. Report missed deadlines and backlog through diagnostics. Do not silently drop required transitions or let catch-up monopolize the next frame.

For background work, identify the owner and the state the result belongs to. Cancel obsolete work where possible. Check relevance again before applying a result because completion can race cancellation. A late evaluation of a previous chess position must never annotate the current one. Surface failures to the owner so it can retry, use a fallback or explain what failed.

## Rendering

Mutano's optional custom renderer uses Rust, [wgpu](https://wgpu.rs/) and WGSL shaders. Mutano controls the rendering pipeline. wgpu handles differences between graphics APIs, reducing the cost of maintaining separate native backends. Direct access to a backend would need a demonstrated limitation. Existing renderers and simpler web presentation remain valid choices.

Select rendering paths from available features and limits under the game's [platform contract](platforms.md). Share shaders and rendering code where supported. Verify target devices independently because native and browser capabilities differ.

As passes begin to share resources, use a render graph to express which passes produce and consume each resource and determine execution order and lifetimes. Add techniques for specific scenes. For instance, large worlds may benefit from a floating origin, culling and multiple levels of detail. A school may benefit from instancing or GPU compute. Measure the complete scene at equivalent quality before adopting a more complex path.

## Resource lifetimes and checks

Identify who owns a resource, what can still use it and when it can be released. A scene change releases the old scene's claims, including pending loads. Shared resources stay valid for remaining consumers and in-flight work. Dispose of unused results even if they arrive after teardown. [Binary assets](binary-assets.md) covers preparing and streaming content.

Test a controlled sequence at different render rates, after a stall and across pause and resume. Check the game outcome and the chosen time policy. Complete a pending job after switching scenes and verify that it cannot mutate the replacement. Repeat the switch and check for retained resources using the [performance measurements](performance.md).
