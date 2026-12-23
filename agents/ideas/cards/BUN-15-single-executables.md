# BUN-15: Single executables (`bun build --compile`)

| Field | Value |
|---|---|
| Purpose | P8 Process and automation; also P10 Host and editor (a launcher and runner without an install) (see [purposes](../purposes.md)) |
| Kind | app |
| Area | [Bun process runner](../landscape/bun-process-runner.md), [launcher](../landscape/launcher-cli.md) |
| Inspiration | Bun [single-file executables](https://bun.com/docs/compiler/executables); Deno `compile`, Node SEA |
| License of the inspiration | Bun MIT; the runtime links JavaScriptCore (WebKit, LGPL-2.1 for its JSC parts): ship its notice with binaries |
| Effort | M |
| Maturity | investigated (prototype 2026-12-19) |
| Depends on | BUN-23 (portable app roots); covers LCH-06 and BUN-24 |
| Last reviewed | 2026-12-23 |

## Why

Three audiences want litegraph without a JavaScript toolchain: someone trying the editor and runner, an operator running graphs on a server, and a host that bundles the runner. One downloadable file per platform, started with no `node_modules`, serves all three. Bun builds that file from the existing sources with no new dependency.

## What it would look like here

```
bun run compile            → .lg/bin/
  lg[.exe]                 launcher: setup, start, stop, status, open, ci
  litegraph-runner[.exe]   runner + worker entry, one LiteGraph bundle, apps/runner/public
  (later) litegraph-editor[.exe]  editor server with the editor pages and bundles as assets
LG_HOME (or beside the binary)  workflows/, logs, .lg/config.json, optional node packs
```

- **Build:** `bun build --compile --minify --no-compile-autoload-dotenv --no-compile-autoload-bunfig <entry> [worker entry] --asset <pages> --outfile .lg/bin/<name>`; per target `--target bun-<os>-<arch>` in a release run (local CI `--compile`, BUN-24), never in the routine gate.
- **Runtime paths:** one `appRoot()` (BUN-23) replaces the roots derived from `import.meta.url`; inside a binary those are `/$bunfs/root/...` and read-only, and `process.execPath` is the binary.
- **Security:** the runner binary keeps the Origin/Host checks, the recursive node-type denylist and the script lockdown; `--compile-exec-argv=--disallow-code-generation-from-strings` adds a second line under the lockdown; `.env`/`bunfig.toml` autoload off, so a file next to the binary cannot change the policy.

## Prototype (2026-12-19, Bun 1.5.0, Linux x64)

| Entry | Build | Size | Result |
|---|---|---|---|
| `tools/lg/lg.mjs` | 0.31 s | 161 MB; 164 MB with `--bytecode` | starts in 42–46 ms but prints nothing: its run-directly guard compares `process.argv[1]` and `import.meta.url`, both `/$bunfs/root/lg` |
| `apps/runner/server/index.js` + `apps/runner/graphRunners/graphRunner.js` | 0.14 s, 270 modules | 162 MB | `EROFS: mkdir '/$bunfs/workflows'` at start (`runnerRoot` from `import.meta.url`) |

The runtime is 159 MB of each file. The app adds 2 to 3 MB.

## Update (2026-12-23): `bun compile`

Bun 1.5 also compiles ahead of time (BUN-28). With the runner, its worker and the LiteGraph bundle as entry points, `public` as an asset and an absolute `WORKFLOWS_DIR`, the runner built this way (96 MB) runs graphs and keeps its Host, Origin and node-type refusals. The code-generation flag proposed above does not work for the runner yet: Express loads `depd`, which calls `new Function`. See the [audit](../../audits/2026-12-23-native-compilation.md) and [plan](../../plans/2026-12-23-native-compilation.md).

## Prior art

- Deno `deno compile` (embedded assets, permissions baked in), Node single executable applications (SEA, a blob injected into the node binary), `pkg` (archived).

## Open questions

- Are 160 MB downloads per target acceptable, or should releases ship the launcher only and fetch the runtime on first start?
- Which LiteGraph bundle does the runner binary embed, and how do node packs (`LibraryManager`) load from `LG_HOME`?
- Code signing and notarization on macOS and Windows.

## Experiments

1. Phase 2 of the [Bun track](../../plans/2026-12-19-bun-track.md): `appRoot()`, then compile `lg` again and run `version`, `info`, `setup --check`.
2. Point `tools/tests/runner*.test.mjs` at a compiled runner and run the security tests against it.
