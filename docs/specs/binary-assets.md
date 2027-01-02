---
status: APPROVED
last_updated: 2027-01-02
scope: Choosing and preparing game assets, Git size limits and requirements for the planned asset pipeline.
---

# Binary assets

This repository will hold many games, and git keeps every version of every file forever. A 5 MB model edited ten times costs every clone 50 MB, and deleting it later shrinks nothing. Binary assets are therefore settled before they are committed, not after.

A binary asset is any committed file that is not text: models, textures, images, audio, fonts, and video. Text that a tool generates, such as `pnpm-lock.yaml`, is not covered here.

## Choose how to make the asset

Procedural generation and authored content are both first-class choices. Choose for the intended result, cost of iteration, runtime budget and distribution size. Drift generates worlds and sound in code. An artist can sculpt a creature's anatomy and rig its skeleton while a simulation adapts its motion to the water. A single production technique would make one of these jobs harder.

Choosing how to make content is separate from choosing what to commit. Keep generators, shaders, manifests and other reviewable inputs in Git. For a committed binary, explain why the file belongs in the repository and apply the limits below. The root [brand assets](../assets.md) retain their own production workflow.

## Budgets

| Measure                                          | Warns at | Refused at |
| ------------------------------------------------ | -------- | ---------- |
| One binary file, anywhere in the repository      | 100 KB   | 500 KB     |
| All binary files under one game, `games/<name>/` | 2.5 MB   | 5 MB       |

The warning comes well before the limit on purpose. A limit alone only stops the file that crosses it, by which point the game already depends on large files and the fix is a rewrite. A warning at a fifth of the file limit and half the game budget asks the question while the answer is still cheap: can this be code, smaller, or compressed? A warning does not block; it is answered in the pull request that triggers it.

A file that is over its budget is not committed. A file that is over the warning stays only with a reason in its pull request.

The budgets are not yet enforced by a check. A repository check run by `pnpm verify` will report warnings and refuse files over the limit; until it lands, the budgets are checked in review.

## Preparing a binary file

When a file is committed, it is the smallest that looks right where it is used:

- **Format:** compressed formats the target platform decodes: WOFF2 for fonts, WebP or AVIF for images, KTX2 or WebP for textures, compressed meshes for models, Opus for audio.
- **Resolution:** the smallest that holds up at the closest distance the game shows it, not the source's.
- **Subset:** fonts carry only the glyphs and weights in use.
- **License:** a third-party file carries its license next to it and is credited where the license requires.

Replacing a file stores a second copy, so a binary file is settled before its first push. Until then, the branch can be rewritten to drop it. Decided in [#3](https://github.com/mutanohq/mutanohq/pull/3). A file that has reached `main` is never removed by rewriting `main`.

## Rejected alternatives

- **Require procedural generation by default.** Small, reviewable generators suit varied terrain. Requiring a case against code for every authored asset overlooks how directly an artist can control anatomy, silhouettes and animation timing. Requiring authored files everywhere would give up inexpensive procedural variation.
- **Git LFS.** It moves the bytes out of git history, but every clone and every CI job then needs LFS, and storage and bandwidth count against a quota. It hides the cost rather than avoiding it, and nothing here needs it yet.
- **Loading assets from an outside URL at runtime.** The game would break offline and whenever that host changes, and the license would be separated from the file it covers.
- **A limit with no warning.** It stops only the file that crosses it, too late to change course cheaply. See [budgets](#budgets).

## Planned asset pipeline

Large production sources belong in versioned external storage. Processed variants belong in build and distribution storage. The pipeline is planned. Until a representative production asset warrants implementation, the Git limits still apply and no provider, manifest format or new fetch step is assumed.

1. Record each external input's identity, source, pinned version, integrity checksum, license, credit requirements and processing recipe in a reviewed manifest. Include the tool versions, settings and any generator seeds needed to reproduce the output.
2. Resolve and verify the same inputs in development and CI, including cache hits. Report a missing input or failed integrity check before packaging. Never silently substitute the latest version.
3. Validate, convert, compress and prepare variants for target devices. For example, derive several mesh detail levels and texture mipmaps from one high-resolution creature. Keep source material available for editing and ship the appropriate runtime variants with their required notices.
4. Evaluate formats against decoding support, memory pressure, quality and loading time. An authoring file, interchange format and final runtime representation can differ. The first production case should establish the storage provider, source access, cache policy and concrete formats.

## Streaming at runtime

For content that cannot stay resident, budget memory, track dependencies and cache reusable work. Load asynchronously and support cancellation. A distant creature can use coarse geometry while finer detail loads. Keep usable content on an optional upgrade failure. Report missing or damaged required content and provide a recovery path. Apply the [resource lifetime rules](game-runtime.md#resource-lifetimes-and-checks) when replacing, cancelling or unloading content.
