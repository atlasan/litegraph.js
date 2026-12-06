# 0010: Dependency-free core

> **Date** 2026-12-02 · **Kind** decision · **Status** accepted · **Base** LG/dev @ 0bb98c67

## Decision

An embedding application can register nodes, connect and execute them, serialize the graph and reopen it through the ESM or CommonJS core entry using only LiteGraph and the host runtime. Core execution must require no third-party packages, mandatory peers, bundled third-party runtimes or automatic CDN downloads. The existing canvas exports and package layout are part of the 0.18.x compatibility contract.

Keep external libraries with the decorator, pack, adapter or tool that uses them. Load optional integrations when selected, and identify the missing feature and installation command if loading fails. Development dependencies belong to the build and test environment. The minimal install omits optional packages. Revisit separate integration packages if a minimal *default* install becomes a distribution goal.

## Dependency maintenance

- **Security fixes.** Assess exposure promptly, including optional integrations. Prefer the smallest maintained fix compatible with supported hosts. For a release under 14 days old, disclose the version, publication date, age, risk of waiting and planned verification. Obtain confirmation once. A confirmed fix can ship as soon as verification passes.
- **Routine modernization.** Document a concrete benefit and review changelogs, licensing, transitive changes and compatibility. Wait the normal 14-day grace period. Prefer maintained stable versions and supported LTS lines where available. Exercise the affected integration and the migration path for major upgrades.
- **Runtimes.** Prefer Bun for scripts and apps. Keep the supported Node LTS baseline in the release gate. Review baseline changes independently of optional integrations.

## Verification

The build checks required dependencies, peers and bundled dependencies. Full local CI installs the tarball in a temporary consumer with optional packages omitted and checks both module formats on Bun and Node. The consumer must contain only LiteGraph, including nested and scoped packages. It must still execute the restored graph after an optional layout library fails to load. Full-install tests cover integrations with their packages present.
