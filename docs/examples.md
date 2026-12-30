# Examples and starter workflows

Run `npm run editor` and open `/editor/editor_build.html`. Open **Workflows → Demos → Editor lessons**. Selecting a lesson loads the workflow and opens a collapsible guide with steps and an expected result. The editor asks before discarding unsaved changes when switching demos. Opening a demo stops playback.

**Step** runs one graph cycle. **Play** runs continuously. Network and audio examples have their own prerequisites.

## Manage workflows

**Workflows → Empty** starts a blank graph. **Save** stores a named workflow under **My workflows** in this browser profile on this origin. Choose a different name to keep a second copy. Replacing or deleting a save requires confirmation. When available, **Recovery** lists the page backup or a previous unnamed save.

**Download** exports the current graph directly as JSON. The filename comes from the saved name or demo title, then the first group or node title, with a fallback of `Workflow.json`. Use a download to move a workflow to a different browser or machine.

**Quick start → Add Number → Watch** appends a connected pair. Press **Step** to see 42, then edit the number and step again. **Browse nodes** opens the palette. **Fit workflow** frames the current graph. **Organize** uses the built-in layered layout for two or more selected nodes, or for the whole graph when fewer are selected. Pinned nodes keep their positions.

## Editor lessons

The modern editor loads all the bundled editor extensions. These lessons show where to find their tools and give you a workflow to practice with.

| Lesson | Tools to try |
|---|---|
| Reroutes and link labels | Move a reroute without changing the connection. Toggle link labels from the canvas menu. |
| Groups, keyboard and layout | Move a group by its title, follow connected nodes with Tab, toggle the minimap with Alt+M, and arrange the graph. |
| Widgets to Watch and Widget input | Edit canvas widgets or open node details. Try the node palette and see how a linked input takes over a widget. |
| Subgraph and Linked subgraphs and promoted widgets | Enter a subgraph, use the breadcrumb to return, and edit the independent promoted values on two linked instances. |
| Quick connect on an empty drop and Autoconnect extension | Drop a link with Shift to search for a compatible node. Press A to connect a selection to a target. |
| Copy and paste | Duplicate connected nodes and use F2 to rename the copy. |
| Node execution modes and Bypass | Use the graph status chip, inspect the node pin and try a different execution mode. |
| Node packs and missing-node repair | Replace an old selector through the Missing nodes panel while keeping its input link. |
| Edit many, find problems, trace a run | Edit three nodes at once, save a preset, find a broken text in the Problems panel, see which nodes take the time, and switch settings profiles. |

## Legacy and minimal editors

Start the editor server with `npm run editor`. Open **Legacy editor** from the current toolbar. Its **Demo** menu includes the original Features, Benchmark, Subgraph, audio and MIDI examples and two new examples that use the upstream 0.4 workflow format. Under **New → Numbers and math**, choose **Number and Watch** or **Multiply** and press **Step** to see 42 in Watch.

The minimal legacy page at `/editor/editor_legacy_minimal.html` opens and downloads upstream workflow files and provides **Play** and **Step**. The embed example at `/editor/editor_embed.html` shows an editable graph inside a host page. Change the **Number** and press **Step** to update **Watch**. [Editor launch commands](getting-started.md#the-apps-in-this-repository)

## Basics, flows and showcases

Every listed example states its execution model (`config.execution`) and opens with a header note that says what it shows and what to press. Its nodes sit in titled, colored sections that read left to right: controls (green), sources (cyan), logic (blue), events (purple), state (brown), outside world (red) and results (yellow). Each demo has a guide with steps and an expected result.

| Category | Demo | Model | What to try |
|---|---|---|---|
| Basics | Counter panel | `ancestors` | Click +1, then change Factor and Goal |
| Basics | Coin flip: sequence and branch | `ancestors` | Flip; turn on “Always heads” |
| Basics | FOR loop: times table | `ancestors` | Print table; the console shows every row |
| Basics | WHILE loop: count up to a limit | `ancestors` | Run with different limits |
| Basics | Text toolkit; Objects and JSON | `ancestors` | Edit the texts; click Parse |
| Event scripting | Turnstile; Lucky draw | `ancestors` | Tap the card; Play and move the threshold |
| Dataflow | Calculator board | `ancestors` | Play, then drag A, B and the °C knob |
| Realtime | Signal lab; Street lights at dusk | `ancestors` | Play; turn the knobs |
| Stepped | Savings plan, one month per step | `strict` | Step: each step is one month |
| Reactive | Order form: only on change | `event` | Change the form, no Play |
| Mixed | Welcome: a tour of LiteGraph; Node execution modes | `ancestors` | Five live islands; one box per node mode |
| Audio and MIDI | Sound lab; Echo; Reverb hall; Synth voice with LFO; Generative melody | `ancestors` | Play, then ▶ Play (a click starts browser audio) |
| Graphics | Day and night crossfade; Canvas drawing | `ancestors` | Play |
| Editor and widgets | Node features gallery; Stress test; Page builder | `ancestors` | Try every widget; watch FPS; build a card on the page |
| Network | WebSocket messenger; Load a library from a CDN | `ancestors` | Needs a server or the internet |

In the editor an event output links to one input (`allow_multi_output_for_events` is off in `js/defaults.js`); the demos fan events out with a Sequence.

### Authoring demos

The demos above are authored in code under `tools/examples/demos/` with a small builder (`tools/examples/builder.mjs`) that places nodes in columns, sizes them for their titles, draws the sections and the header note, and refuses an event output with two links. Build them and check how they behave:

```bash
npm run examples:build
node tools/examples/run-demo.mjs basics/button_counter.json
UPDATE_EXAMPLE_SNAPSHOTS=1 node --test tools/tests/examples.test.mjs
```

`examples:build` rewrites the demo files and their entries in `apps/editor/examples/index.json`, and reports overlapping nodes or sections and layouts too large to frame at a readable zoom. `run-demo.mjs` steps a demo headless, presses its buttons and prints what the result nodes show. The editor lessons, essentials and subgraph examples are saved workflows and are edited in the editor. The hidden **Historical** category keeps four older example files byte-identical, because `test/compatibility-policy.test.js` uses them as legacy-profile compatibility fixtures. Their rebuilt demos have their own files and keep the original menu ids.

## Essentials lessons

| Lesson | What to try | Expected result |
|---|---|---|
| Boolean: value and toggle action | Step, edit the boolean widget, or click Toggle | The watched boolean follows the stored value; each action inverts it |
| Watch: structured values | Step, edit the JSON, compare auto/value/tree displays | Auto shows declared and observed type plus a bounded object preview |
| Watch: multiline text | Step, change the string or Watch font size | Three readable lines with adjustable presentation |
| Widget input: linked value | Step, then disconnect the linked number input | Output is 7 while linked and returns to the saved local value 2 when disconnected |
| Bypass: pass a value through | Step with ABS bypassed, then choose Always and Step | Output changes from -3 to 3 |
| Slot icons: readable and compact | Compare glyph+text and glyph-only; right-click the socket | Original names/types remain available; watched value is 42 |

Three workflows under **Basics** use only the Essential packs. They show filtering and joining data, counting with a timer and a reset, and one subgraph used twice.

The source graphs are in `apps/editor/examples/essentials/`. Their manifest entries in `apps/editor/examples/index.json` carry `guide.steps`, `guide.expected` and `guide.settings`. The editor renders this metadata as plain text. Pack templates retain the existing `description` field.

## Verification

The integration suite loads every visible workflow, checks its execution model and compares the outputs of runnable examples with saved snapshots. The missing-node lesson checks the expected placeholder and applies its replacement before execution. Network, audio and MIDI workflows load without contacting services. The Firefox smoke test checks that every enabled editor extension has a guide and exercises reroutes, linked widgets and the missing-node replacement.

## Generate a starter from a section or pack

Open **Quick start → Place nodes by pack or section**. Choose a **Node pack**, a **Section**, or their intersection. The preview lists every visible type in scope, its description/usage, and any reason it will be skipped. Missing descriptions receive clearly marked starter suggestions. The tool does not construct nodes during preview.

**Add nodes to workflow** inserts one available node of each type, in rows grouped by category, below your current content. Groups fill the available row from left to right and wrap below the tallest group. It creates no connections, starts no playback and preserves existing nodes. Stop a running graph first. Insertion is one undo step; as with other edits, a fresh graph needs an earlier saved history entry to have an undo baseline.

**Export metadata** downloads the current scope and entries as JSON (`litegraph-starter-metadata`, version 1), including proposed descriptions and skip reasons. The graph's normal Save/Download controls save the generated workflow itself. **Refresh packs** reads the live registry again after a pack registers new types; generate a fresh starter to explore the expanded pack. Updating a manually edited starter in place remains future work.

Hidden types stay out of the preview. Deprecated types, subgraph interface types, unsupported types and nodes declaring device/DOM/network or other individual-setup capabilities are reported as skipped. Constructors that fail are reported after insertion; unexpected graph insertion failures roll the operation back. Capability filtering depends on the pack's declarations and does not sandbox third-party constructors. The runner's existing execution policy remains authoritative when a graph is sent to it.

For embedders, `LiteGraph.palette.starterPreview({pack, category})` returns metadata without constructing nodes; `insertStarter(canvas, {pack, category})` returns `{nodes, skipped, entries}`. Pack and category filters are optional; categories include descendants. The UI remains part of the existing editor/runner direction, with no new runner shell or automatic wiring contract.

## Local screenshots and workability audit

Build current sources, then capture every visible example through the actual Demo picker:

```sh
npm run build
npm run capture:examples
npm run capture:examples -- --mobile --shortcuts --only quick-connect,sequence-branch
npm run capture:examples -- --page editor_event_based.html --output .lg/event-captures
```

The local module `tools/browser/examples.mjs` reuses the repository's Firefox BiDi driver, starts a temporary localhost server and writes PNGs plus `report.json` to `.lg/example-captures/` by default. `--output` chooses another folder; `--only` accepts comma-separated manifest IDs. Add `--shortcuts` to capture the keyboard panel and check that it fits and focuses its search field. `--page` selects `editor_build.html`, `index.html`, `editor_mobile.html`, `editor_debug.html` or `editor_event_based.html`. Firefox is required; set `LG_FIREFOX` to choose its executable. No browser package is downloaded.

Each capture opens the normal picker item, waits for its guide, and runs one step for examples without declared service/device prerequisites. The missing-node repair lesson remains a deliberate placeholder and is not executed. The JSON records graph geometry, guide bounds, zoom, execution errors and browser errors; errors fail the command. These captures supplement the integration output snapshots and pointer/keyboard smoke checks. They do not prove audio, MIDI, GPU or remote-service behavior.

Expanded guides dock beside the canvas on wide screens and below it on narrow screens. Collapse a guide to recover canvas space. Opening a lesson frames its nodes; narrow canvases start at a readable 60% minimum zoom, so wide graphs require panning or zooming out. The toolbar scrolls horizontally when needed and keeps playback on its own row on narrow screens. Canvas resize and pointer coordinates share the library's DPI handling. All source-page presets enable undo; switching presets restores their owned defaults.
