# Development

Setup, the validation gate and the package contracts. The full stabilization record, including acceptance runs and screenshots, is in [agents/executions](../agents/executions/README.md). Working rules are in [AGENTS.md](../AGENTS.md).

## Setup

Requires Bun (preferred), Node.js 22 (pinned in `.nvmrc`) and Python 3. npm and Node alone remain a fully supported fallback: every `bun run <script>` below also works as `npm run <script>`.

**Start with `./lg.sh setup`** (`lg setup` on Windows, or `bun run setup` / `npm run setup`). It checks everything below and offers the fixes; see [Bun](#bun).

- **Bun runs the scripts and the apps:** `bun run <script>` runs the package scripts, `bun run editor:bun` and `bun run graphrunner:bun` run the servers on Bun, and `./lg.sh` / `lg` prefer Bun. Scripts that chain other scripts (`check`, `check:all`, `start`, ...) go through `tools/run-scripts.mjs`, which keeps using the package manager that started them: `bun run check` stays on Bun, `npm run check` on npm (`LG_PM=bun` or `LG_PM=npm` overrides).
- **Node is still required for the gate:** Jest (`--experimental-vm-modules`), the `node:test` integration tests, the package check (Node's `--check`, `--input-type` and `npm pack`) and the browser checks run on Node, also under `bun run`. Bun's own integration run is `bun run check:bun`. Install Node through nvm: `nvm install` once, then `nvm use` in each shell (both read `.nvmrc`).
- **One lockfile:** `package-lock.json` is the only lockfile ([decision 0013](../agents/memories/decisions/0013-bun-first-toolchain.md)). `bun install --frozen-lockfile --ignore-scripts` reads it and installs the same versions; `npm ci --ignore-scripts` is the reference install (local CI and the GitHub workflow use it). A `bun.lock` is git-ignored: don't commit one. Add or upgrade dependencies with `npm install`, which updates `package-lock.json`.
- **`bun run test`, not `bun test`:** `bun run test` runs the Jest script; `bun test` is Bun's built-in test runner, which the repository uses only for `tools/tests` through `bun run test:integration:bun`.
- **Script arguments:** Bun passes them on as they are (`bun run lint --fix`); npm needs `--` first (`npm run lint -- --fix`).

```sh
./lg.sh setup            # check and fix the setup (lg setup on Windows; npm run setup)
bun install --frozen-lockfile --ignore-scripts   # or: npm ci --ignore-scripts
nvm use                  # Node 22 from .nvmrc (Jest, node:test and the package check)
bun run check            # the gate (or npm run check): run before every commit that touches code
bun run check:bun        # native Bun integration tests and launcher, after the build in check
bun run editor:bun       # http://127.0.0.1:8000/  (editor_build.html loads the extensions); npm run editor on Node
bun run graphrunner:bun  # http://127.0.0.1:3000/; npm run graphrunner on Node
```

| Command (or `npm run ...`) | What it does |
|---|---|
| `bun run check` | Lint, builds, type checks, Jest, integration, package, browser smoke, and execution parity |
| `bun run check:bun` | Native Bun integration tests with per-file isolation, then the Bun launcher; requires a current local build (`bun run build` or `bun run check`) |
| `bun run test:integration:bun` | `bun test --isolate --timeout 60000 tools/tests`; matches Node's per-file test environments. Running without isolation shares the global node registry and test stubs across files |
| `bun run capture:examples` | Local Firefox screenshots and one-step workability audit of the visible examples; [options and limits](examples.md#local-screenshots-and-workability-audit) |
| `bun run check:browser` | The [browser smoke test](#browser-smoke-test): `editor_build.html` in a headless Firefox, driven by pointer and key input. Skipped (exit 0) when no Firefox is found |
| `bun run check:execution-parity` | [Browser and Node execution parity](#browser-and-node-execution-parity) across the built editor and Node runner. Requires Firefox. |
| `bun run build` | Builds the current source into the ignored package at `.lg/local-build/` |
| `bun run build:classic` | Builds the separate [classic browser script](#classic-browser-script) |
| `bun run check:classic` | Builds that script and checks the globals and a running graph. Included in `check` |
| `bun run build:milestone` | Regenerates the tracked compatibility snapshot at an agreed milestone |
| `bun run test` / `bun run test:integration` | Jest (`test/`) / node:test (`tools/tests/`), both on Node; `npm test` works too |
| `bun run check:fresh` | Rebuilds locally and compares the tracked bundle paths against the local build |
| `bun run check:all` | `check` plus the milestone snapshot comparison |
| `bun run ci:local` | The [local CI](#local-ci): the workflow's steps in a clean clone of a commit, with a proof report. Run it before a merge into `LG/dev` or a PR to `master` |
| `bun run ci:github` | The switch for the GitHub workflow (off by default): `status`, `on`, `off` |
| `bun run check:types` | Strict ESM and CJS consumers against the published declarations, plus export parity with the built modules: each entry's ESM and CommonJS declarations, `./core`, `./headless` and `./compile` included |
| `bun run check:build` | Every local bundle loads and runs a graph; the package contents, the exports map and each entry in ESM and CommonJS; the headless bundles hold no class from a `HEADLESS_EXCLUDED` module and run with no canvas side. Included in `check` |
| `bun run lint` | ESLint, with warnings (the gate fails on errors only) |
| `bun run docs` | JSDoc from `src/` into [docs/api](api/index.html); the plugin `docs/jsdoc-ts-types.cjs` turns TypeScript-style types JSDoc cannot parse into `function` / `Object` / `*` and keeps the original in the description |
| `bun run setup` | [`lg setup`](#the-setup-command): checks Bun, Node, Python, dependencies, the local build and Firefox, and offers the fixes |
| `bun run editor:bun:watch` / `graphrunner:bun:watch` | The servers on Bun with `bun --watch`: restart on any change to a module they import |
| `bun run examples:build` | Rebuilds the editor demos in `apps/editor/examples/` from `tools/examples/demos/` |

The [Basics compatibility corpus](../test/fixtures/node-base-compatibility/README.md) contains pre-node-base saved workflows and explicit older Watch alias shapes. Run `bun run test --runInBand test/node-base-compatibility.test.js test/shared-edit-compatibility.test.js` (or `npm test -- --runInBand ...`) for saved ports/geometry, effective inputs and fallbacks, resource ownership, Script permissions, Watch migration and accepted editor/history behavior. Regenerate fixtures only from their documented source revision, never automatically from the runtime under test.

`--ignore-scripts` skips native integration bindings. Browser GPU, audio and MIDI nodes, and external services, are outside the gate.

Runtime dependency security checks use `npm audit --omit=dev` with the npm lockfile. The direct `ws` dependency is pinned to 8.23.4, and the `ws: "$ws"` override makes nested Socket.IO/Engine.IO copies use the same reviewed version. Engine.IO is overridden to 6.6.12 for its invalid-upgrade error fix. Check both Socket.IO polling and WebSocket transport behavior on Bun and Node when changing these overrides. The [Engine.IO security verification](../agents/executions/2026-12-02-engineio-security-verification.md) records the completed fixes and clean runtime audit, following the [WebSocket update](../agents/executions/2026-12-02-websocket-dependency-security.md). The [latest `ws` update](../agents/executions/2026-12-31-ws-security-update.md) is from 2026-12-31.

Assess security fixes promptly and verify confirmed patches on Bun and Node. For routine modernization, review the benefit, license, dependency tree and migration impact and allow 14 days for the release to settle. Prefer supported stable or LTS lines. See [dependency maintenance](../agents/memories/decisions/0010-dependency-free-core.md#dependency-maintenance).

## Bun

Bun is the default toolchain and npm with Node 22 the supported fallback ([decision 0013](../agents/memories/decisions/0013-bun-first-toolchain.md)). The [Bun track plan](../agents/plans/2026-12-19-bun-track.md) holds the phases, the measurements and what comes next.

### The setup command

`./lg.sh setup` (`lg setup` on Windows; `bun run setup`, `npm run setup`; alias `doctor`) is the one place to see, check and fix the development setup. It runs on Bun or Node with no installed packages, so it works on a fresh clone.

| Check | ok | Otherwise |
|---|---|---|
| Bun | the version | ▲ to improve: npm and Node do everything; offers the official installer (`curl -fsSL https://bun.sh/install \| bash`, PowerShell `irm bun.sh/install.ps1 \| iex`) |
| Node.js | the version against `.nvmrc` | ✖ missing (the gate needs it), ▲ another major: `nvm install && nvm use` |
| npm | the version | ● optional when Bun is there |
| Python 3 | the version | ✖ missing: `build.py` needs it |
| git | the version | ▲ local CI needs it |
| dependencies | every direct dependency matches `package-lock.json` | ✖ missing, ▲ differing: offers `bun install --frozen-lockfile --ignore-scripts` (or `npm ci --ignore-scripts`) |
| local build | `.lg/local-build` exists | ● offers `bun run build` |
| Firefox | the executable | ● the browser checks are skipped (`LG_FIREFOX` points to one) |

- **On a terminal** it asks before each fix (`[Y/n]`); the Bun installer downloads and runs a script, so it is never run without a yes. After fixing, it checks again and prints the next commands.
- **`--check`** reports only and exits 1 when the gate cannot run (any ✖); **`--json`** prints the checks for tools; **`--yes`** runs the automatic fixes (install, build) without asking, and **`--install-bun`** adds the Bun installer to them.
- Colours follow `NO_COLOR`, `FORCE_COLOR` and `--no-color`; without a TTY it prints the fixes as commands. The menu's **Setup check** (`u`) shows the report. `lg start` and the menu point to `lg setup` when the dependencies are missing or Bun is not installed.

### What Bun brings here

Measured on Linux x64, Bun 1.5.0 and Node 22.23.4 ([plan](../agents/plans/2026-12-19-bun-track.md#measurements)):

| | Bun | Node / npm |
|---|---|---|
| Launcher start (`lg version`) | 25–50 ms | 80–110 ms |
| Script dispatch (`bun run` vs `npm run`) | 80–105 ms | 220–255 ms |
| Editor server to first response | 170–300 ms | 270–310 ms |
| Editor server with watch (`bun --watch` vs `node --watch`) | 170–230 ms | 365–590 ms |
| Install from `package-lock.json`, warm cache (879 packages) | 0.8 s (`bun install --frozen-lockfile`) | 7.0 s (`npm ci --prefer-offline`) |

- **Dev servers:** `bun run editor:bun:watch` and `bun run graphrunner:bun:watch` restart on changes to any imported module, without nodemon. `bun run editor` / `npm run editor` keep nodemon on Node, which polls only `server.js` and `tools/local-build.mjs` and so survives Linux watch limits (`ENOSPC`).
- **Tests:** `bun run check:bun` runs the `tools/tests` suites under `bun test --isolate`, beside the Node gate. It proves Bun compatibility, not speed: the suite takes 22.9 s there and 13 s under `node --test`, so the gate keeps `node --test`.
- **Single executables:** `bun build --compile` is planned, not shipped; the [plan](../agents/plans/2026-12-19-bun-track.md#single-executables-bun-build---compile) records the prototype and what must change first.

### Keeping npm and Node working

- Every package script works with `npm run`; chained scripts go through `tools/run-scripts.mjs`.
- Jest, `node:test`, the package check, the browser checks and the classic-script check stay on Node. Code under `tools/` and `apps/` runs on both runtimes and the integration suites run on both (`test:integration`, `test:integration:bun`).
- No Bun-only API (`Bun.serve`, `Bun.file`, `bun:sqlite`) in the library, the apps or the gate without a Node path; the [Bun track](../agents/plans/2026-12-19-bun-track.md#rules) lists the rules.

## Browser smoke test

`tools/browser/smoke.mjs` (`bun run check:browser`) serves the editor in-process on a free port and opens `/editor/editor_build.html` in a headless Firefox through WebDriver BiDi (`tools/browser/firefox-bidi.mjs`: Node's built-in `WebSocket`, no npm dependency, nothing downloaded). Each step checks the graph and fails on any uncaught page error, `console.error` or failed request:

1. the page loads with an empty graph;
2. `build/litegraph.js` and `build/litegraph.full.js` load as modules in a blank tab and run a two-node graph;
3. two nodes are created, then linked by dragging an output to an input;
4. a node is dragged by its title (the expected position follows the grid alignment);
5. a reroute is added from the link menu, then dragged;
6. a double click opens the search box, its input has the focus, `watch` is typed and Enter inserts the first result;
7. Ctrl+Z five times, each back to the state before the step.
8. Shift-drag reconnects one branch of a shared reroute. One undo restores the original branch and reopening the saved workflow restores the edited route.

| Setting | Effect |
|---|---|
| `LG_FIREFOX=/path/to/firefox` | The executable. Otherwise `firefox`, `firefox-esr`, ... on the `PATH`, then the usual install places. A wrong path fails the run |
| `LG_BROWSER_SMOKE=0` | Skip |
| `LG_BROWSER_SMOKE=require` | No Firefox is a failure instead of a skip |
| `--verbose` | Firefox's output and the page's console |

A snap Firefox (Ubuntu) gets its throwaway profile under `~/snap/firefox/common/`, because it cannot see the host's `/tmp`. Firefox is closed through BiDi `browser.close` first, signals only as a fallback. A run takes about 15 s, about half of it Firefox starting.

## Native compilation audit

`bun run check:native` (or `npm run check:native`) builds the headless entry and the runner with Bun's packaging and ahead-of-time compilers. It checks that every build gives the golden output, and that the compiled runner runs a graph and still refuses a foreign Host, a foreign Origin and a denied node type. Then it compares compiler findings, file sizes, start time and step time with `tools/native/baseline.json`. It needs a local build and Bun 1.5 or newer, takes about a minute, and is not part of the gate.

- `--quick` skips the timings. `--upstream` also asks the npm registry for the latest Bun version. `--update-baseline` stores the new values.
- Timings are ratios. When the load is above the CPU count they are reported but not judged or stored.
- Reports go to `.lg/native/` (`report.md`, `history.jsonl`).
- `bun run plan:native` prints the progress of the [native compilation plan](../agents/plans/2026-12-23-native-compilation.md).

## Performance suite

`bun run bench` (or `npm run bench`) times the engine, events, subgraphs, graph edits, undo, compiled graphs, whole jobs against plain code, growing graphs, the canvas and the runner, in Node.js, Bun, a compiled Bun binary and Firefox. `--ref <commit>` compares with another commit, and `--profile <case>` shows where the time goes. The [suite's README](../tools/bench/README.md) has every option, how to read the numbers and how to add a case.

```bash
bun run bench -- --targets node:src,firefox:src --filter engine,canvas --ref HEAD
```

`bun run bench:bytes` (or `npm run bench:bytes`) checks what each operation allocates against `tools/bench/budgets.json`, in about 40 s. Neither is part of the gate.

| When | Run |
|---|---|
| After a change to execution, graph edits or drawing | `bun run bench -- --ref HEAD --filter <area>` before you commit, and `bun run bench:bytes` |
| After a change that visits other nodes or follows links | `bun run bench -- --targets node:src --filter growth`: no line may become `steep` |
| Before a merge that touches those paths | `bun run ci:local HEAD --perf` |
| Before a release | `bun run ci:local HEAD --full`, which also times against the last tag, then `bun run bench:draw` |
| To see the results and the trend | `bun run bench:report`, then open `.lg/bench/report.html` |

An intended rise in allocations is accepted with `bun run bench -- --bytes --update-budgets --filter <case>`; say why in the commit.

**Fast paths to keep:**
- Do not `delete` a property of a node, link or graph. Assign `undefined`: a deleted property makes the object slow for the rest of its life.
- Do not compute the execution order after an edit. Read `graph._nodes_in_order`, which computes it once.
- Do not change an entry of `graph.history`: entries share their unchanged parts (`src/historyshare.js`).
- Do not recurse along links. A document may have thousands of nodes in a row.
- Measure text with `LGraphCanvas.textWidth(ctx, text)` when drawing, not with `ctx.measureText`.
- Do not read `ctx.fillStyle` or `ctx.font` back while drawing. Keep the value in a variable.

## Draw benchmark

`bun run bench:draw` (or `npm run bench:draw`) measures redraw, pan and pointer-move cost in a real Firefox on a 900-node, 1,189-link graph: the core alone, with all bundled extensions, and with 119 reroutes, at zoom 0.35 and 1. It uses the local build, so run `bun run build` first. `--base <ref>` adds the milestone bundle committed at that ref (for example `--base v0.18.3-rc.3`); `--runs <n>` repeats each page load (default 3); each value is the fastest of eight batches. Times depend on the machine, so the budget is a ratio: no case may cost more than `--budget` (default `1.25`) times the core redraw at the same zoom, and the exit code is 1 when one does. It is not part of the gate, because timings are noisy; run it before a release and after changes to drawing or pointer paths.

## Browser and Node execution parity

With Node 22 and Firefox available, run:

```sh
bun run build
bun run check:execution-parity
bun run check:execution-parity --json ../execution-parity-report.json   # npm: npm run check:execution-parity -- --json ...
```

Use `LG_FIREFOX` to select the executable. Choose a new report path outside the worktree. The JSON report (schema 2) contains the traces and stopped checkpoints for each fixture by host.

- [Branch and Counter](../tools/execution-parity/branch-counter.json) emits `1` on the first start, `2` after stop/start, and `1` after reopening.
- [Linked WaitAll](../tools/execution-parity/linked-wait-all.json) verifies two live instances of one saved definition. Pending inputs survive stop/start in their own instance. Reopening clears the pending inputs and counters.
- [Linked deferred actions](../tools/execution-parity/linked-deferred-actions.json) runs under `step`, `strict`, and the default `legacy` flags. A normal stop/start delivers each queued action once. Reopening a stopped snapshot or explicitly clearing the queues before restart delivers none.

It also runs the 140 node types whose result follows from their inputs in both hosts and compares the results.

The cases check paused inspection when the saved model is unavailable. The browser comparison follows `LG_BROWSER_SMOKE` in the validation gate. Node checks still run when Firefox is skipped. Local CI reports which hosts ran. [Execution parity plan](../agents/plans/2026-11-27-browser-node-execution-parity.md)

## Local CI

GitHub CI is kept but switched off (roadmap D10); the local CI is the proof for merges and releases. `tools/ci/ci.mjs` (`bun run ci:local ...`, `npm run ci:local -- ...`, or `./lg.sh ci ...`) checks out a commit into a clean clone under the git-ignored `.lg/ci/work/`, runs the steps of `.github/workflows/validate.yml` there, and writes a report. It never touches the working tree it is started from, so uncommitted changes are not tested: commit first.

```sh
bun run ci:local                       # HEAD: npm ci --ignore-scripts, bun run check, snapshot guard
bun run ci:local LG/dev my-branch -j 2  # several refs at once, each in its own clone
bun run ci:local --full                 # plus npm audit, the packed install, the ComfyUI probes, Bun, performance
bun run ci:local list                   # recent runs; show [run] --md|--json|--summary; clean
npm run ci:local -- --full              # the same with npm: arguments after --
```

| Step | What it runs | Flag |
|---|---|---|
| `clone` | `git clone --local`, `checkout --detach <commit>`; the checkout must be clean | always |
| `install` | `npm ci --ignore-scripts --prefer-offline` (the shared npm cache), also when the check runs on Bun: `package-lock.json` is the reference install | always |
| `check` | `bun run check` when Bun is installed, else `npm run check` (`LG_CI_PM=bun` or `LG_CI_PM=npm` picks one; the report names it). The Jest, node:test and browser smoke counts are read from the log | always |
| `snapshot` | Verifies that validation left the tracked bundle directories untouched. Older refs keep their original `fresh` check. | always |
| `audit` | `npm audit --omit=dev` (needs the network) | `--audit` |
| `pack` | Installs the tarball with `--omit=optional` in a temporary project outside the checkout. Tests public exports and defaults, a core graph round trip in ESM and CommonJS, and recovery after a missing optional layout library. The consumer must contain only LiteGraph. | `--pack` (Node alone, or Bun and Node when combined with `--bun` or `--full`) |
| `comfy` | the ComfyUI probes from the git-ignored `experiments/comfy-interop/` (schema, content, and the `comfyui` format of the interop module), copied into the clone; skipped when absent | `--comfy` |
| `nodered` | Builds flows from the Node-RED node list and has a real Node-RED load and run them. Uses the packages in the git-ignored `experiments/foreign-packs/work/` ([how to install them](../experiments/foreign-packs/README.md)); skipped when absent | `--nodered` |
| `bun` | `bun test --isolate --timeout 60000 tools/tests` gives each integration file a fresh global environment and module registry. CI also checks the launcher. Either failure fails the run; skipped when Bun is absent | `--bun` |
| `perf` | The performance suite's allocations against `tools/bench/budgets.json`. Over budget fails the run | `--perf` |
| `bench` | The suite's times on Node.js against the last release tag, 3 rounds. A case is reported when its best and its middle round are over 1.3 times slower. Informs only, since times depend on what else the machine does. Leaves `bench.json` and `bench.html` in the run's folder | `--bench` |

Each run has its own clone, `TMPDIR` and state, with `CI=true` and no npm settings inherited from an outer `npm run` or `bun run`; the tests use free ports (`listen(0)`), so runs can go in parallel (`--jobs N`, default 2). A passing run removes its clone; a failing one keeps it for inspection (`--keep` / `--no-keep` decide).

**Report:** `.lg/ci/runs/<sha>-<time>/` holds `report.json` (commit and tree, ref, branches, clean flag, host, Node, npm, Python, git and Bun versions, each step's exit code, duration, counts and log sha256, the runner's own commit and hash), `report.md` (paste it into a PR body, an issue or a comment), `summary.txt` and `logs/`. The summary is one line, usable as a commit trailer:

```
Local-CI: pass 1a2b3c4 node22.23.4 jest 1016/1016 int 151/151 browser 9/9 snapshot ok
```

`browser 9/9` is the browser smoke test inside `check`; `browser skip` means the machine had no Firefox, so that run did not exercise the browser. Commits from before the test show no `browser` token.

- `--note` (or `ci.mjs note [run]`) appends the summary as a git note under `refs/notes/ci`; `git log --notes=ci` shows it. Notes are local: the tool never pushes them (`git push origin refs/notes/ci` does, by hand).
- `--pr N` / `--issue N` (or `ci.mjs comment [run] --pr N`) print the `gh pr comment N --body-file report.md` command; only `--post` runs it. Posting is outward-facing: agents ask the user first.

### The GitHub workflow switch

`.github/workflows/validate.yml` runs its job only when the repository variable `LG_GITHUB_CI` is `on`. Unset (the default), pushes and pull requests show the check as skipped and use no runner minutes. A manual run (`workflow_dispatch`: the Actions tab's "Run workflow", or `gh workflow run validate.yml`) always runs, whatever the switch.

```sh
bun run ci:github status    # gh variable list (npm run ci:github -- status)
bun run ci:github on        # gh variable set LG_GITHUB_CI --body on
bun run ci:github off       # gh variable delete LG_GITHUB_CI
```

`on` and `off` change a repository setting (they need `gh auth` with admin rights on the repository); `--dry-run` prints the command, `--repo OWNER/NAME` picks another repository, `LG_CI_GH` another `gh`. Only the repository owner switches it; agents never do. Keep the workflow's steps and the runner's core steps the same. The one difference is the runner: the workflow runs `npm run check`, while the local CI runs the same `check` script with `bun run` when Bun is installed (`LG_CI_PM=npm` matches the workflow exactly).

## Classic browser script

Run `bun run build:classic` (or `npm run build:classic`) to generate `.lg/classic-build/litegraph.classic.js` from the same sources and standard node catalog as the browser ESM build. The classic artifact has a separate output directory from the package and tracked milestone builds. Serve it as a regular script before a host that reads LiteGraph from the browser global.

The script exposes `LiteGraph`, `LGraph`, `LGraphNode`, `LGraphCanvas`, `LGraphGroup`, `LLink`, `LGraphTexture`, `ContextMenu`, `CurveEditor`, and `DragAndScale`. Load one LiteGraph build per page. Where host scripts provide gl-matrix or LiteGL, load those first. WebGLStudio provides both. Script evaluation stays disabled by default.

For WebGLStudio, test the bundled runtime and the generated script as separate deployments using the host's `test/legacy-compat/verify.mjs` command. Host material templates can call `new LiteGraph.Shaders.ShaderContext().computeCodeBlocks(graph)` for the GLSL fragments generated by registered shader nodes. WebGLStudio resolves saved material node types to the active runtime when loading its graph resources. See the [compatibility targets](compatibility.md#targets) for the legacy document scope.

## Milestone builds

`bun run build` (or `npm run build`) creates a packable copy of the package at `.lg/local-build/`. The editor and Node runner use it when present and retain their existing browser URLs. A clean checkout can still use the checked-in snapshot. Direct imports from the repository root, git installs, and plain `npm pack` at the root use the snapshot. To pack current sources, use `npm pack ./.lg/local-build --ignore-scripts --pack-destination <artifact-directory>` after building.

Refresh the compatibility snapshot at an agreed milestone after the full validation pass. Make the version decision first so the package manifest, lockfile, and runtime version agree.

```sh
bun run check            # or the npm run equivalents
bun run build:milestone
bun run check:fresh
git diff --stat -- build build_node
```

Review the snapshot changes with the milestone. After the milestone commit exists, run `bun run ci:local --full` (or `npm run ci:local -- --full`) on that exact commit. A release can use the tarball from a clean build of the approved tag, with its checksum and versioned release notes.

## Entry points

| Import | Contents |
|---|---|
| `@litegraph/litegraph` | Graph classes and the standard node catalog |
| `@litegraph/litegraph/core` | Graph classes only, initialized and ready for registration |
| `@litegraph/litegraph/node` | Adds Node-only nodes (`sys`, `process`, `network`); CommonJS under both import styles |
| `@litegraph/litegraph/headless` | Graph classes and the compute nodes without the canvas, DOM and editor modules; runs saved graphs on a host clock |
| `@litegraph/litegraph/compile` | [Compiled execution](guide.md#compiled-graphs); holds no core, works on the LiteGraph loaded beside it |
| `build/litegraph.js` | Browser bundle |

The `.`, `./core`, `./headless`, `./compile` and `./node` entries support ESM and CommonJS (`moduleResolution: "NodeNext"`). Prefer named imports: the historical ESM default export is `LibraryManager`.

Importing directly from `src/` requires initialization after the classes load (`src/init_litegraph.js`). Bundles initialize themselves.

```js
import { LiteGraph, LGraph } from '@litegraph/litegraph';
const graph = new LGraph();
graph.add(LiteGraph.createNode('basic/const'));
await graph.whenReady();
graph.runStep();
```

**Versions:** `LiteGraph.VERSION` equals the package version; `build.py --update-version` keeps them in step. Identify development builds by branch and commit. A release needs an explicit version decision.

**Scripts:** `LiteGraph.allow_scripts` is off in every bundle (since Wave 5a no library build includes editor defaults; `check:build` enforces it). The editor app turns it on for its own pages; the runner keeps it off unless `RUNNER_ALLOW_SCRIPTS=1`.

## Contracts

### Initialization

- `createNode()` is synchronous.
- Each node exposes `ready` (a Promise), `initialization_state` (`loading`, `ready` or `error`) and `initialization_error`.
- Libraries listed in a node's `libraries` / `requiredLibraries` load before `onPostConstruct`. `onAdded` and `configure` must not assume they are loaded.
- `graph.whenReady()` waits for every node, including nodes in nested subgraphs.
- `startAsync()` resolves `true` once the graph has started, or `false` if `stop()` or `clear()` cancelled the start.
- A dependency failure rejects startup.
- `runStep()` skips nodes that are still loading or have failed.

### Execution

- `runStep(n)` advances `iteration` once per cycle.
- **Actions:** deferred actions drain through `actionDo`. Actions queued while a node is draining its queue run in the next cycle.
- **ON_REQUEST:** ancestors refresh in dependency order. An optional guard breaks synchronous event cycles.
- **Errors:** an error stops the graph. `LiteGraph.throw_errors` decides whether it propagates.

### Cleanup

- `stop()`, `clear()` and `remove()` start cleanup immediately.
- `stopAsync()`, `clearAsync()`, `removeAsync()` and `whenIdle()` also wait for cleanup hooks that return a Promise.
- Cleanup continues past hooks that throw. One error is rethrown; several are combined into an `AggregateError`.

### Edits and undo

- Wrap user edits in `graph.transact(label, fn)`, so that each one is one undo step.
- `beforeChange` / `afterChange` are hooks only.

### Platform

Introduced in Wave 1:
- **Registries:** `LiteGraph.commands`, `keybindings`, `settings` and `menus`.
- **Extensions:** `LiteGraph.registerExtension` (with disposal).
- **Widgets:** `LiteGraph.registerWidgetType`.
- **Node definitions:** `static def`, `getNodeDefinition`, `declareCapabilities`.
- **Libraries:** `describeLibraries()` and `probeLibraries()`.

[CHANGES.md](../CHANGES.md) lists them.

## Graph runner

`apps/runner` (formerly `headless/graphrunner`) executes graphs pushed from its browser page. Each graph runs in its own worker. The runner binds to loopback by default. Settings are in `.env.example`: `WORKFLOWS_DIR`, `RUNNER_ALLOWED_HOSTS`, `RUNNER_DENY_TYPES`, `RUNNER_ALLOW_SYS`, and for speed:

| Setting | Default | Values |
|---|---|---|
| `RUNNER_STEP_RATE` | `max` | [Steps per second](guide.md#step-rate) of a running graph: `max` (about 1000), `auto`, or a number; the page offers 240, 180, 120, 90, 72, 60 and 30. A client can set another rate for one graph |
| `RUNNER_STEP_INTERVAL` | 0 | The same as milliseconds between two steps, when no rate is set |
| `RUNNER_SPARE_WORKERS` | 1 | Workers that wait with the library loaded: a workflow opens in about 40 ms instead of 300. Each takes about 57 MB on Node.js, 34 MB on Bun; 0 turns them off |
| `RUNNER_COMPILED` | 0 | Runs what only computes as [compiled code](guide.md#compiled-graphs): `1` (all that can be), `graph` (a whole graph or nothing), or a list of types, prefixes and packs, with `-` to leave one out: `math/,pack:my-pack,-math/noise`. Compiled nodes do not report their status |
| `RUNNER_ON_REQUEST` | 0 | `1` runs the pure nodes of a workflow [only when something reads them](guide.md#running-only-what-is-needed). The workflow keeps its modes when it is saved or synced. The log says how many, or that the workflow's execution model does not allow it |
| `RUNNER_SKIP_UNCHANGED` | 0 | `1` [skips On Request nodes](guide.md#running-only-what-is-needed) that nothing before them changed. Use it with the setting above when little changes in a step |

**Security:**
- **Connections:** the WebSocket accepts only same-origin pages and the runner's own host names.
- **Node types:** workflows containing shell, file-write, process or service, or remote-library nodes are refused at any subgraph depth (`nodePolicy.js`).
- **Scripts:** script evaluation is off.
- **Documents:** every workflow is validated before it is built (`LiteGraph.validateGraphData`, strict): oversized or malformed workflows are refused with a report, and runtime-only fields are dropped.
- **Trusted use:** `RUNNER_ALLOW_SYS=1` lifts the node-type and script restrictions.
- **Not covered:** there is no authentication. Treat workflows as trusted programs. Decision D1 in the [roadmap](../agents/plans/roadmap.md) covers stricter defaults.

Requests have the form `{type, data, requestId?}`. Replies echo `requestId`.

| Request | Payload | Response |
|---|---|---|
| `open_graph` | `file` | `graph_opened` |
| `control_graph` | `graphId`, `action`: start / stop / status / clear / rate. A stop may include `dropQueued: true`; `rate` needs a `rate` and a start may have one. | `graph_status`, with `stepRate` as set and `stepsPerSecond` |
| `update_graph` | `graphId`, `serializedGraph` | `graph_updated` |
| `request_sync` | `graphId` | `graph_sync` |
| `unload_graph` | `graphId` | `graph_status: unloaded` |
| `get_active_graphs` / `stop_all_graphs` | — | `active_graphs` |

Broadcasts, without a request: `graph_status`, `active_graphs`, `console {graphId, level, message}`, and `execution_state {graphId, message}`. The message is the shared execution-state shape (`LiteGraph.ExecutionState`, protocol `v: 1`): `{v, kind: status | progress | error | reset, path, status, value?, max?, message?, time}`, one per change of a node's state; `path` is the node's path ("3:7" inside a subgraph). An editor applies one with `graph.applyExecutionState(message)`; the runner page does so for the open workflow and keeps the states per workflow (`apps/runner/public/execution-view-state.js`), so a tab switch redraws them. Nodes run by actions or pulls send `running` then `done`.

An ordinary stop retains deferred actions. A stop with `dropQueued: true` removes actions already queued in the graph and its nested instances, even if the graph is already stopped. It keeps the loaded document and node state.

A failed request answers `{type: "error", data: {message, report?}, requestId}`. `report` is present when the validated loader refused the workflow (`open_graph`, `update_graph`): every workflow is checked by `LiteGraph.validateGraphData` in strict mode, with the node-type policy as its type hook, before it is built. The report lists each issue with its `code`, JSON `path` and `message`; the limits are the `LiteGraph.Loader.*` settings ([guide](guide.md#untrusted-documents)).

Edits are applied in memory only; nothing is written back to the workflow file.

### Runner executable

`bun run build:runner` (or `npm run build:runner`) puts the runner, its page and the library into one file, `.lg/bin/graph-runner`. It needs a local build and Bun 1.5 or newer, and is experimental. Workflows are read from `workflows/` beside it, or `WORKFLOWS_DIR`; it reads no `.env`.

| `bun run build:runner --` | For | Size |
|---|---|---:|
| `packed` (default) | The engine at Bun's full speed | 166 MB |
| `bytecode` | The same, starting in less than half the time | 174 MB |
| `aot` | The fastest start and the least CPU when idle. The engine runs about 1.5 times slower; use it with `RUNNER_COMPILED=1` | 102 MB |

Bun gives modules, bundles and files inside an executable different paths in each kind. Take them from `tools/app-root.mjs` (`repositoryUrl`, `requireBundle`), never from `import.meta.url` directly. `check:native` starts all three. [Measurements and differences](../agents/executions/2026-12-31-step-rates-and-compile-scope.md)

### Node-RED runner

[`apps/node-red-runner`](../apps/node-red-runner/README.md) runs Node-RED flows, and the Node-RED nodes of a LiteGraph file, with the Node-RED you have installed. No node type runs until `--allow` names it. Its tests on a real Node-RED run when `NODE_RED_DIR` names one:

```bash
NODE_RED_DIR=<folder> node --test tools/tests/node-red-runner.test.mjs
```

## Editor and tester

| Page | Notes |
|---|---|
| `apps/editor/index.html` | Loads `src/` modules without the extensions |
| `apps/editor/editor_build.html` | Default editor. Loads the built bundle with extensions, history, property bindings, commands and key bindings |
| `apps/editor/editor_legacy.html` | Original editor shell restored from `684a5459`. Uses the MIT-licensed upstream `litegraph.js@0.7.18` browser runtime and opens, runs and downloads upstream 0.4 workflows |
| `apps/editor/editor_legacy_minimal.html` | Small upstream editor with Play, Step and workflow file controls |
| `apps/editor/editor_embed.html` | Example host page with an editable LiteGraph canvas and manual execution |
| `apps/node-pack/` | Example node pack in both authoring styles, on one graph ([tutorial](node-packs.md)) |
| `apps/compat/` | Editor for graphs of other hosts, with the Node-RED node list ([guide](guide.md#create-nodes-of-another-editor)) |
| `apps/tester/` | Generates per-node scenarios, with optional performance and stress runs. Coverage counts node types, not code |

### Shader acceptance

For `gltextures.js`, `glfx.js`, `glshaders.js`, native LiteGL resource changes or a host shader migration, run `bun run check:shaders` in addition to the required `bun run check` (or their `npm run` forms). It requires Firefox and local subprocess/socket access and performs WebGL 1/2 pixel readback, feedback, repeated context restoration, resize/removal and original-context ownership checks. It then draws every texture and effect node with each number format it offers, except the camera node. `LG_FIREFOX` selects an installed executable. Host re-vendor acceptance uses the exact local bundle hash and the host's existing material/texture suites; patched-host acceptance alone does not establish that core replacements were used.

### Session and retention compatibility acceptance

Run `bun run test --runInBand test/compatibility-policy.test.js test/session-policy.test.js test/output-retention-policy.test.js` (or `npm test -- --runInBand ...`) and `node --test tools/tests/compatibility-migration.test.mjs`, then the required gate. Historical fixtures and their source fingerprints are documented in `test/fixtures/node-base-compatibility/README.md`. Host imports must forward a deliberate profile/resolver; never make a test pass by globally guessing semantics for unmarked user graphs.

RC0 optional Socket.IO server validation includes Engine.IO 6.6.13, the unchanged ws 8.23.0 override, real network lifecycle tests and a clean production audit; see the [security verification record](../agents/executions/2026-12-11-rc0-engineio-security.md).
