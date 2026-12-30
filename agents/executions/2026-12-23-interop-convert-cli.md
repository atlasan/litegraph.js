# Multi-format interop I3: command-line converter

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `214eaa1e` · **Plan** [multi-format interop](../plans/2026-12-23-multi-format-interop.md)

Step 9 of the plan. Files of other node editors are turned into LiteGraph files and back without opening the editor. [Guide](../../docs/guide.md#convert-files-on-the-command-line)

## Changes

- **`tools/convert-graph.mjs`**, also `lg convert`: one file to standard output or `--out`, several into `--out-dir`, a report per file, exit codes for scripts. Existing files are kept without `--force`, and credentials are removed without `--keep-secrets`.
- **`Interop.load(graph, text)`** adds a foreign graph without a canvas. `Interop.insert` shares its code, so the editor and the command line give the same nodes.
- **`LGraph.insertFragment(fragment, pos)`** holds what `LGraphCanvas.insertFragment` did apart from selecting. The canvas method calls it.
- **Node-RED credentials:** only the `credentials` block and credential environment entries were removed. A key in a plain field, such as `apiKey`, now goes too, as in the other formats.

## Decisions

- The plan named the headless entry. The interop bundle imports the main entry, which also loads without a canvas, so the tool uses that.
- One foreign format to a different one is refused: their nodes have no counterparts. That is step 8 of the plan. `--to` with the file's own format is allowed and writes a copy without credentials.
- The tool stays in the repository. The package has no commands today, and adding one is a separate decision.

## Verification

Samples as in the earlier parts of I3: public files, used for testing only and not stored here.

| Check | Result |
|---|---|
| To LiteGraph text and back with the built library | equal for 444 of 444: n8n 104, Drawflow 79, JSON Canvas 79, Rete 57, Langflow 53, Flowise 51, BaklavaJS 21 |
| Written again in their own format, without credentials | 444 of 444 written |
| Jest, all suites | 2265 pass, 2 todo |
| node:test integration | 317 of 317, 6 new; the 6 also pass on Bun |
| Lint, 20 builds, `check:types`, `check:build`, `check:classic` | pass |
| Browser smoke (Firefox) | 53 of 53 |
| Execution parity, browser and Node | 5 of 5 |

## Left open

- Nodes of other editors inside LiteGraph subgraphs are not looked at.
- Nothing was loaded into a running host program, and the tool was not tried on Windows.
- The steps of `check` ran separately on the uncommitted working tree, so there is no Local-CI line yet.
- Left in I3: Unreal write-back, which needs a person with Unreal Engine 5.
