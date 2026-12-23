# Bun track, phase 1: setup command, dev loop, measurements, compile prototype

> **Date** 2026-12-19 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `56d779bc` · **Plan** [Bun track](../plans/2026-12-19-bun-track.md)

The launcher gained `lg setup` (alias `doctor`), the one entry point that shows the development setup, checks it against what the gate needs, and offers each fix, Bun's installer only after a yes. It runs on Bun or Node with no installed packages. New `bun --watch` scripts serve the editor and runner. The Bun gains and one loss were measured, `bun build --compile` was prototyped for the launcher and the runner, and the plan, the idea catalog, two area documents and a card record the phases that follow.

## Changes

- `tools/lg/setup.mjs` (new): `diagnose()` (Bun; Node against `.nvmrc` with an nvm hint; npm; Python 3; git; direct dependencies against `package-lock.json`, with missing, differing and optional-missing names; local build; Firefox through `findFirefox`), `summarize()`, `nextSteps()`, `runSetup()` (report, `[Y/n]` per fix on a terminal, re-check after fixes, next commands; `--check`, `--json`, `--yes`, `--install-bun`; colours through `term.mjs`). The install fix is `bun install --frozen-lockfile --ignore-scripts` with Bun, else `npm ci --ignore-scripts` (decision 0013); the build fix goes through `scriptArgv` from `tools/run-scripts.mjs`.
- `tools/lg/core.mjs`, `tools/lg/lg.mjs`: `setup` command with the `doctor` and `init` aliases, the new options, help text, a **Setup check** menu entry (report only), and hints to `lg setup` from the menu (missing dependencies or Bun) and `lg start` (missing dependencies); `lg info` points there too.
- `lg.sh`, `lg.bat`: the setup command in the header; with neither runtime found, the Bun installer command first and Node 22 from `.nvmrc`.
- `package.json`: `setup`, `editor:bun:watch`, `graphrunner:bun:watch`.
- Tests: `tools/tests/setup.test.mjs` (7: dependency states on a fake `node_modules`, commands, Bun missing, Node other than `.nvmrc`, missing Python, aliases and options, `--check` / `--yes` / `--json` with stand-in fixes; the Bun installer never runs under `--yes` alone); `tools/tests/launcher.test.mjs` options shape.
- Docs: `docs/development.md` (setup pointer, command rows, a **Bun** section: the setup command, what Bun brings with numbers, keeping npm and Node working), `docs/getting-started.md`, `README.md`.
- Records: [Bun track plan](../plans/2026-12-19-bun-track.md) (rules, measurements, compile findings, phases 1–7, expansions); catalog rows BUN-15 (investigated), BUN-23 to BUN-27, LCH-04 and LCH-10 (promoted), LCH-06 (investigated), LCH-09 (sketched), LCH-11, LCH-12; the BUN and LCH area documents; [card BUN-15](../ideas/cards/BUN-15-single-executables.md); roadmap, plans index, `CHANGES.md`, codebase map.

## Verification

| Check | Result |
|---|---|
| `bun run check` | pass: 1,715 Jest, 243/243 integration, 12 builds and package check, types, browser smoke 44/44 (Firefox 162), execution parity 5/5 |
| `npm run check` | pass: the same counts |
| `node --test` / `bun test --isolate` on `setup.test.mjs` and `launcher.test.mjs` | 16/16 on Node; 7/7 setup on Bun |
| `./lg.sh setup` (Bun), `node tools/lg/lg.mjs doctor --check`, `setup --json`, `bun run setup --check`, `npm run setup -- --check` | all checks ok on this machine; exit 0; colour only with `FORCE_COLOR` |
| Fresh-clone view: `package.json`, lock and `.nvmrc` in a scratch folder, Bun removed from `PATH`, Node | Bun ▲ with the installer command, dependencies ✖ with `npm ci --ignore-scripts`, build ● with `npm run build`, "1 to fix before the gate can run" |
| Measurements (plan) | launcher start 24–48 ms vs 79–110 ms; dispatch 77–104 ms vs 218–255 ms; warm install 0.84 s vs 6.95 s; editor first response 170–297 vs 268–309 ms; watch start 167–228 vs 365–589 ms; integration suite 22.9 s (`bun test --isolate`) vs 13 s (`node --test`), 243/243 each |
| `bun build --compile` prototype (scratch) | launcher 161 MB in 0.31 s, runs but its `/$bunfs` guard skips `main`; runner 162 MB in 0.14 s, `EROFS` on `/$bunfs/workflows`; both need BUN-23 |
| Local CI (`bun run ci:local b207e7fd`: `npm ci`, then `bun run check` in a clean clone) | `Local-CI: pass b207e7f node22.23.4 jest 1715/1715 int 243/243 browser 44/44 execution parity 5/5 snapshot ok` |

## Left open

- Phases 2–7 of the [plan](../plans/2026-12-19-bun-track.md); first portable app roots (BUN-23).
- `lg setup` does not yet check free ports or runner opt-ins (rest of LCH-04), or install Node (LCH-11).
- Cross-compiling (`--target`) and the JavaScriptCore notice were not tried (network, license check).
