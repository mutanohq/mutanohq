---
status: APPROVED
last_updated: 2026-11-30
scope: When a binary file may be committed, the size budgets that warn and refuse, how to prepare one, and the asset toolchain planned for later.
---

# Binary assets

This repository will hold many games, and git keeps every version of every file forever. A 5 MB model edited ten times costs every clone 50 MB, and deleting it later shrinks nothing. Binary assets are therefore settled before they are committed, not after.

A binary asset is any committed file that is not text: models, textures, images, audio, fonts, and video. Text that a tool generates, such as `pnpm-lock.yaml`, is not covered here.

## Make it in code first

An asset is made in code by default: procedural meshes, shaders and generated textures, synthesized audio. Code is small, diffs and reviews like code, scales to any resolution, and carries no third-party license. Drift already works this way: its planets, stars, black holes, nebulae, and soundscape are code, and its ship will be too.

A committed binary file is the exception, and the change that adds it says why code would not do. Fonts are the usual such case: a typeface cannot reasonably be drawn in code. So are the brand files under `assets/`, which [assets](../assets.md) describes.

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

- **Git LFS.** It moves the bytes out of git history, but every clone and every CI job then needs LFS, and storage and bandwidth count against a quota. It hides the cost rather than avoiding it, and nothing here needs it yet.
- **Loading assets from an outside URL at runtime.** The game would break offline and whenever that host changes, and the license would be separated from the file it covers.
- **A limit with no warning.** It stops only the file that crosses it, too late to change course cheaply. See [budgets](#budgets).

## Later: an asset toolchain

A planned direction, not a decision yet. Large assets live in a repository or store whose job is to own them, and a game records only where each one comes from: the source, its version or checksum, and its license. A build step fetches them. This repository then holds provenance, not bytes.

What it needs to settle first: which sources are acceptable, how a fetched file is pinned and verified, how its license travels with it, and how development and CI fetch and cache it. Those answers need real cases, so this waits until a second game exists and its needs can be compared with Drift's. Until then, the rules above apply.
