# Bun-first toolchain

> **Date** 2026-12-19 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `8dec5745` · **Decision** [0013](../memories/decisions/0013-bun-first-toolchain.md)

Bun becomes the default for running scripts, apps, docs and agent guidance; npm and Node 22 remain a fully supported fallback. Package scripts that chained `npm run` now go through `tools/run-scripts.mjs`, which keeps the package manager that started them, so `bun run check` no longer hands its steps back to npm. The local CI runs `bun run check` when Bun is installed. `package-lock.json` stays the only lockfile, because Bun installs the same tree from it.

## Changes

- `tools/run-scripts.mjs` (new): runs package scripts in order or with `--parallel`, using the package manager from `npm_execpath` / `npm_config_user_agent`, else Bun on PATH, else npm; `LG_PM=bun|npm` overrides; npm gets `--` before script arguments, Bun does not; `npm.cmd` through a shell on Windows. Tests in `tools/tests/run-scripts.test.mjs` (selection, argv, real runs under npm and Bun: order, arguments, stop at the first failure, parallel).
- `package.json`: `check`, `check:all`, `check:fresh`, `check:classic` and `start` use the runner; no script says `npm run`. `start` no longer goes through `concurrently` (the devDependency stays so the lockfile is unchanged). Node-only steps (Jest, `node --test`, `check-build`, `check-classic`) keep `node`.
- `tools/ci`: `checkStep(pm)` and `ciPackageManager(env, versions)` in `core.mjs`; the `check` step runs `bun run check` when Bun is installed, else `npm run check`, `LG_CI_PM` decides; the install stays `npm ci --ignore-scripts`; the report records `packageManager`; help text leads with `bun run ci:local`. Unit test in `tools/tests/ci.test.mjs`.
- `.gitignore`: `bun.lock`, `bun.lockb`.
- Docs: `docs/development.md` (setup, why Node is still needed, one lockfile, `bun run test` vs `bun test`, argument passing, command table, local CI, workflow switch, milestone builds), `docs/getting-started.md`, `README.md`.
- Records: decision 0013, `CHANGES.md`, roadmap (launcher track, D10), codebase map (`tools/run-scripts.mjs`, `tools/ci`), execution template.
- Not changed: `AGENTS.md`. The edit was blocked by the session's permission classifier; the proposed wording is under Left open. `.github/workflows/validate.yml` keeps `npm ci` / `npm run check` (the npm fallback, switched off).

## Verification

| Check | Result |
|---|---|
| Lockfile probe: `bun install --frozen-lockfile --ignore-scripts` with only `package-lock.json` (scratch copy) | No `bun.lock` written; 879 `name@version` pairs, identical to the `npm ci` tree, overrides included |
| `npm run check` | pass: 1,707 Jest, 236/236 integration, 12 builds and package check, browser smoke 44/44 (Firefox 162), execution parity 5/5 |
| `bun run check` | pass: 1,707 Jest, 236/236 integration, 12 builds and package check, browser smoke 44/44, execution parity 5/5. Two earlier runs at load average about 17 timed out in two `tools/tests/runner.test.mjs` cases (worker exit, WebSocket protocol); the file alone passes 8/8 under `bun run` and `node --test` |
| `bun run test:integration` and `npm run test:integration` (same tree, load about 11) | 236/236 each |
| `bun test --isolate tools/tests/run-scripts.test.mjs` | 4/4 |
| `bun run ci:local help`, `bun run ci:local list --json` | Arguments pass through without `--` |

## Left open

- `AGENTS.md` still says "install with `npm ci --ignore-scripts`" and leads with `npm run` in its Workflow section. Proposed: Bun-first commands with the npm form beside them, `bun install --frozen-lockfile --ignore-scripts`, "don't write `npm run` inside `package.json` scripts", `bun run test` vs `bun test`, a link to decision 0013. Needs the user's go-ahead.
- `concurrently` is now unused; removing it changes `package-lock.json` (a separate dependency change).
- The GitHub workflow still runs only npm; a Bun job would be a new workflow decision (D10).
