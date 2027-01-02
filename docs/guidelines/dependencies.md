---
status: APPROVED
last_updated: 2027-01-02
scope: When to build, adopt or replace infrastructure and how licensing affects the decision.
---

# Dependency decisions

Own the architecture and the behavior that distinguishes a game. Adopt infrastructure when a simple in-house solution is clearly worse under the [coding guidelines](code.md#architecture-and-design). Maintaining separate graphics backends would take time away from underwater lighting. Using wgpu leaves Mutano responsible for the rendering pipeline, visual quality and resource policy.

## Where ownership matters

| Prefer                                  | Examples and reason                                                                                                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build and own                           | Game rules, scheduling policy, world streaming, creature behavior and specialized animation determine how the game feels and scales.                                       |
| Evaluate existing implementations first | Math, entity component systems, general physics and audio libraries may already solve the problem. Compare them on a representative workload before taking on maintenance. |
| Adopt established infrastructure        | Window management, GPU bindings, codecs, compression and established cryptographic libraries carry substantial correctness, portability or security costs.                 |
| Combine                                 | Mutano controls how a platform feature or development tool fits the game. Existing libraries can handle device access or file decoding.                                    |

Building every layer would consume time on commodity problems. Adopting every convenient package can couple unrelated game decisions to a vendor.

## Evaluate a significant dependency

Describe the need, the simpler alternative and the cost of replacement. Record consequential choices and why alternatives lost in the document that owns the affected capability. Cover the following questions where relevant.

- Can the intended targets build and distribute it? Check license terms, notices and obligations for the actual version, linking arrangement and distribution method, including bundled components.
- Does it meet the [performance budget](../specs/performance.md) on a representative workload? Include startup, transfer, download size and tooling costs.
- Is the project maintained and documented? Consider compatibility, update history, transitive dependencies, install scripts, permissions and how failures or security fixes would reach players.
- Can a game still work without a vendor account or remote service? Prefer interoperable data formats and the ability to maintain or fork critical infrastructure where the license permits.
- Which decisions would spread into the game? Keep vendor details within the affected capability. A renderer can use wgpu types internally without wrapping every call. A creature's behavior should remain independent of GPU types.

## License review

| Terms                                                       | Treatment                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| MIT, BSD, ISC, Zlib, Apache-2.0, applicable CC0 dedications | Prefer these where suitable. Verify the exact terms and carry required notices, attribution and other obligations. |
| MPL-2.0 or LGPL                                             | Review individually, including affected files, linking, replacement and distribution obligations as applicable.    |
| GPL or AGPL                                                 | Require explicit maintainer approval after compatibility review, including network use where relevant.             |
| Proprietary SDKs, royalty or revenue-sharing terms          | Require explicit maintainer approval. Explain cost, restrictions and the exit path.                                |
| Unclear or missing permission                               | Do not adopt until clarified.                                                                                      |

This policy concerns using third-party work. It leaves the project's own licensing choices intact. [Binary assets](../specs/binary-assets.md) covers content provenance.

## Keep builds reproducible

Pin resolved inputs and retain the information needed to reproduce a build. The [workspace](../workspace.md#dependency-installs) owns pnpm version and install controls. Review upgrades for changes to permissions, dependencies and licensing. Follow the [security guidelines](security.md) and [upstream fix policy](code.md#fix-it-upstream) when evaluating a workaround.
