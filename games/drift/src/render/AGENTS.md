# Drift rendering

- During untargeted Pulse flight toward the ocean world at `?seed=42&place=planet:ocean:480`, a single non-finite terrain hit near the limb at 1.69 radii blacked out the frame in accelerated Chrome on Windows. When a whole frame flashes black, inspect the floating-point scene buffer before bloom. Disabling bloom hid the problem, while reading the buffer revealed one invalid RGB pixel.

- In accelerated Chrome 158 on Windows with an AMD adapter, seed 2 could spend over a minute waiting for the combined planet shader on its first draw. The same scene with a flat surface took about four seconds. When changing surface branches or loop bounds, compare first use with a warm frame in a fresh browser profile. The development `bench()` helper warms up before timing and misses compilation stalls.
- When precompiling a fullscreen pass with Three, an empty mesh produced a second program at draw time on that setup. Matching the position and UV attributes of `FullScreenQuad` in `scene-programs.ts` removed the extra terrain bake compilation. Check the number of linked programs and the time in the first draw after preparation.
