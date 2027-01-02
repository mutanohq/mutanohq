---
status: APPROVED
last_updated: 2027-01-02
scope: Choosing delivery targets and handling device capabilities, input, persistence and interruptions.
---

# Platform support

Players should know where a game runs and which features they can rely on. Each game declares its supported environments, input devices, required capabilities and any quality differences between targets. A common minimum across all games would constrain demanding scenes while adding work to games that need only a browser.

## Delivery paths

| Path              | When to use it                                                                                                               | What to check                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Web               | A player should be able to follow a link directly into a game. Use browser APIs and optional WASM.                           | Supported browsers, device input, startup cost, storage and graphics limits.                               |
| Installed web app | A web game benefits from installation or OS integration. Use Tauri with a web interface and narrowly scoped Rust operations. | Each target's system WebView, available features, permissions and cost of communication between processes. |
| Native app        | Direct control of memory, scheduling and GPU work matters to the experience. Prefer Rust and native platform libraries.      | Hardware, graphics backend, sustained performance and distribution requirements.                           |

Chess practice and the hub target browser access. [Drift](../../games/drift/docs/vision.md#platform-and-portability) keeps its browser commitment. The ocean game can prioritize native desktop quality. Additional mobile, installed, browser or console versions need their own evidence of support.

[Tauri uses a system WebView](https://v2.tauri.app/concept/process-model/) for the web interface. Packaging alone gives no guarantee of better rendering performance. Keep high-volume per-frame updates together. A command that imports an opening file is a better fit for the process boundary than sending each joint of a swimming creature through it every frame.

## Capability boundaries

A capability exposes an operation a game needs, such as persisting progress or detecting controller input. A platform adapter implements it using available services. Assemble only the capabilities the game uses. A single interface for every possible device would force simple clients to handle irrelevant operations. OS checks scattered across gameplay would make the next port harder.

- Check required capabilities before starting dependent work. If a necessary graphics feature is missing, offer a supported path or explain which requirement prevents play and what the player can do.
- Allow optional capabilities to be unavailable. A controller without vibration can still provide input. Never rely on optional feedback for essential information.
- Handle loss after startup. Permissions can change, devices can disconnect and storage can fill up. Request only the access needed for the action. Validate data crossing privileged boundaries under the [security guidelines](../guidelines/security.md).
- Test adapters independently and verify the actual feature on each supported environment. Include missing, denied and interrupted operations.

## Input and lifecycle

Map physical controls to game actions. A key, controller button or touch control can all invoke “interact”. Preserve precise pointer coordinates or raw device data where play needs them. The game defines what the action means. [Game quality](game-quality.md) covers player-facing controls and feedback.

On focus loss, suspension or device removal, clear or reconcile held inputs so a player cannot get stuck moving. Define which work stops, what can safely finish and how the player returns to control. On resume, recheck affected devices, restore resources as needed and apply the [game's time policy](game-runtime.md#clocks). Test an interruption with an action held and a save in progress.

## Persistence

The adapter reports whether reading or writing succeeded and distinguishes missing data from a failed read. A browser might use IndexedDB and a native app might use files. The game owns the meaning of the bytes, validation, versioning, migration and recovery.

For example, opening a repertoire from an older release can require a migration. Validate the migrated result before replacing recoverable progress. A denied read or an unknown version must not be interpreted as a fresh profile and overwritten. When saving fails, identify unsaved changes and offer a viable recovery action. Check that the player can reopen prior progress after an interrupted write.
