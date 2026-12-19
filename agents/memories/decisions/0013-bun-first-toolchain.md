# 0013: Bun-first toolchain with an npm fallback

> **Date** 2026-12-19 · **Kind** decision · **Status** accepted · **Base** LG/dev @ 1c23c423

## Context

Bun was already the preferred app and script runner (decision [0010](0010-dependency-free-core.md#dependency-maintenance), the launcher plan [2026-11-23](../../plans/2026-11-23-launcher-and-bun.md)), but the package scripts chained `npm run`. So `bun run check` handed every step back to npm, the local CI always ran `npm run check`, and the docs led with npm. The user asked for Bun as the default everywhere (agents, flows, docs, project configuration) with npm and Node still fully supported.

Evidence gathered for this decision (Bun 1.5.0, npm 10.9.9, Node 22.23.4):

- `bun install --frozen-lockfile --ignore-scripts` with only `package-lock.json` present migrates the lockfile in memory, writes no `bun.lock`, and installs the same 879 `name@version` pairs as `npm ci`, including the `overrides` (`ws` 8.23.0 through `$ws`, Engine.IO 6.6.13 / client 6.6.7, both `brace-expansion` pins).
- Under `bun run`, `npm_execpath` is the Bun executable and `npm_config_user_agent` starts with `bun/`; under `npm run`, `npm_execpath` is `npm-cli.js`. A `$npm_execpath run x` script works on POSIX but not under npm's `cmd.exe` on Windows.
- Jest needs Node (`--experimental-vm-modules`), the integration suite uses `node --test`, and the package check spawns Node flags (`--check`, `--input-type`) and `npm pack --dry-run --json`. Under `bun run` a script's `node` is the real Node when it is installed.

## Options

| Option | For | Against |
|---|---|---|
| A. Commit a `bun.lock` beside `package-lock.json` | Native Bun lockfile, faster cold installs | Two lockfiles drift; every dependency change must update both; `npm audit` and `npm ci` read only the npm one |
| B. `package-lock.json` only; Bun installs from it (`--frozen-lockfile`); `bun.lock` git-ignored | One source of truth; verified identical trees; npm audit unchanged | Bun migrates the lockfile on each frozen install (about 40 ms) |
| C. `packageManager: "bun@…"` in `package.json` | Declares the tool | Corepack rejects a `bun@` spec, which breaks npm users who enabled Corepack |
| D. `engines` in `package.json` | Declares Node 22 | Published with the library: consumer installs would warn or fail (Yarn), a compatibility change for 0.18.x |
| E. `$npm_execpath run …` in scripts | No helper | Fails on Windows under npm |
| F. A small runner, `tools/run-scripts.mjs`, for scripts that chain scripts | Keeps the invoking package manager on every platform; testable | One more tool |

## Decision

B and F. Bun is the default for running scripts, apps and the launcher; npm and Node 22 stay a fully supported fallback.

- **Lockfile:** `package-lock.json` is the only lockfile. Install with `bun install --frozen-lockfile --ignore-scripts` or `npm ci --ignore-scripts`; add or upgrade dependencies with `npm install`. `bun.lock` and `bun.lockb` are git-ignored. Local CI and the GitHub workflow keep `npm ci` as the reference install.
- **No `packageManager` and no `engines`** (C, D): `.nvmrc` pins Node for development, and the docs name Bun.
- **Scripts that chain scripts** call `node tools/run-scripts.mjs ...`, which runs each script with the package manager that started it (`npm_execpath` / `npm_config_user_agent`), else Bun when it is on PATH, else npm; `LG_PM=bun|npm` overrides. `package.json` scripts contain no `npm run`.
- **Node stays where Node is required:** Jest, the node:test integration tests, the package check and the browser checks keep `node` in their scripts and run on Node also under `bun run`. Bun's own integration run stays `bun run check:bun` / `test:integration:bun`.
- **Local CI** runs `bun run check` when Bun is installed, else `npm run check` (`LG_CI_PM`), and names the package manager in the report.

## Consequences

- `bun run check` and `npm run check` run the same steps; only the script runner differs.
- Docs and agent guidance show `bun run …` first with the npm form beside it; npm needs `--` before script arguments, Bun does not; `bun run test` (Jest) is not `bun test`.
- Without Node, the gate cannot run (Bun would stand in for `node` and Jest needs Node); this is documented in [development](../../../docs/development.md#setup).
- Revisit A if Bun's npm-lockfile migration stops matching `npm ci`, or if the project drops npm as a fallback.
