---
status: IMPLEMENTED
last_updated: 2027-01-02
scope: Index of the project documentation.
---

# Documentation

`docs/` holds durable project knowledge. [Contributing](../CONTRIBUTING.md) contains the contributor workflow, and [agent instructions](../AGENTS.md) contain how agents work here. The [documentation guidelines](guidelines/documentation.md) define how these documents are written, what their status means, and how they change.

Every document in `docs/` is listed here. Adding, moving, or deleting one updates this index in the same change.

## Overview

| Document                        | Contains                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------- |
| [Architecture](architecture.md) | Game ownership, engine capabilities, optional runtimes and language boundaries. |
| [Roadmap](roadmap.md)           | How games and technical experiments guide engine and tooling development.       |

## Guidelines

| Document                                           | Contains                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [Brand](guidelines/brand.md)                       | The name, the voice, and the visual identity, and why each was chosen.                                           |
| [Code](guidelines/code.md)                         | Naming, design, errors, inputs and state, testing practices, and documentation in code.                          |
| [Dependencies](guidelines/dependencies.md)         | Build or adopt decisions, licensing, maintenance and replacement.                                                |
| [Documentation](guidelines/documentation.md)       | Metadata, prompts, status and authority, recording decisions, exceptions, document roles, layout, and the voice. |
| [Game development](guidelines/game-development.md) | Starting a game, isolating playable scenarios and choosing development tools.                                    |
| [Stack](guidelines/stack.md)                       | The conventions of the project's languages and the tools that check them.                                        |
| [Security](guidelines/security.md)                 | Secrets, untrusted input, what stays out of logs, and reviewing a change.                                        |

## Repository references

| Document                  | Contains                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| [Workspace](workspace.md) | The root scripts and what each guarantees, the shared tool configurations, the pinned toolchain, installs, and dependency versions. |
| [Tooling](tooling.md)     | Setup, how the scripts are implemented, the compiler and test runner configuration, narrowing a run, and adding a package.          |
| [CI](ci.md)               | The verification jobs, the setup action, action pinning, dependency updates, and branch protection.                                 |
| [Assets](assets.md)       | Every brand file under `assets/`, what it is for, and how `pnpm assets` generates it.                                               |

<!-- The project's own references for one repository area or process (for example assets or releases), as a table with the same columns. -->

## Specifications

| Document                                | Contains                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------- |
| [Tests](specs/tests.md)                 | Test categories, where each lives, and coverage.                           |
| [Stack tests](specs/stack-tests.md)     | The stack's runners, file names, configuration, scripts, and commands.     |
| [Game runtime](specs/game-runtime.md)   | Simulation, clocks, scheduling, rendering and resource lifetimes.          |
| [Platforms](specs/platforms.md)         | Delivery paths, device capabilities, input, interruptions and persistence. |
| [Performance](specs/performance.md)     | Game-specific budgets, measurement and repeatable comparisons.             |
| [Binary assets](specs/binary-assets.md) | Authoring choices, Git budgets, the planned asset pipeline and streaming.  |
| [Game quality](specs/game-quality.md)   | Player experience, accessibility and evidence for accepting game features. |

## Games

| Game                                   | Contains                                                        |
| -------------------------------------- | --------------------------------------------------------------- |
| [Drift](../games/drift/docs/README.md) | Game design, architecture, performance evaluation, and roadmap. |
