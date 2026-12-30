# Demos deep pass

> **Date** 2026-12-19 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `82d3eb0e` · **Plan** user request (refactor and enrich every demo)

The editor demos (Workflows → Demos) were small and uneven: a single wrapped note, three to ten nodes in a tight cluster, guides only on the editor lessons. This pass authors the content demos in code with a shared builder and one visual language, makes each a complete, friendly scenario with a guide, adds three demos, and refactors the demo node types in `apps/editor/js/demos.js`. Manifest ids stay the same, and so do file paths except for four files that `test/compatibility-policy.test.js` freezes byte for byte as legacy-profile fixtures (`basics/objects_json.json`, `midi_generation.json`, `graphics/image_fade.JSON`, `websocket/client.JSON`): they stay unchanged under a hidden “Historical (compatibility fixtures)” category with `-historical` ids, and their rebuilt demos live in `basics/objects_profile.json`, `midi/generative_melody.json`, `graphics/day_night_fade.json` and `websocket/messenger.json`.

## Changes

- **Builder** (`tools/examples/`, `npm run examples:build`). `builder.mjs` places nodes in columns whose x comes from the widest node of the column before, sizes nodes for their titles, draws a header note and titled sections around node sets, colors nodes and sections by role (controls green, sources cyan, logic blue, events purple, state brown, outside world red, results yellow), adds optional slots a node offers on first link, applies the execution model's node modes and serializes like the editor. It refuses a second link on an event output (the editor keeps one) and reports overlapping nodes or sections and layouts too large to open at a readable zoom. `build-examples.mjs` writes the files with a stable document id and merges the manifest entries. `run-demo.mjs` runs demos headless and prints their result nodes.
- **Rebuilt demos** (26, same ids): Counter panel, Coin flip, FOR times table, WHILE count-up, Text toolkit, Objects and JSON; Turnstile (event chain reads a fresh variable), Lucky draw, Calculator board, Signal lab, Savings plan (strict), Order form (event model), Welcome tour; Sound lab, Echo, Reverb hall, Generative melody (MIDI); Day and night crossfade; Node features gallery, Stress test (301 nodes), Page builder (HTML nodes); WebSocket messenger, CDN library loader. New: Street lights at dusk (realtime data driving a Trigger event), Synth voice with LFO, Canvas drawing. Two SVG pictures for the crossfade in `apps/editor/demodata/`.
- **Guides**: every rebuilt demo has `guide.steps` and `guide.expected` in `index.json`.
- **`demos.js`**: the nine `features/*` types keep their names, slots and slot order; slot lists become data, the custom header drawing is factored, and the unused demo functions that referred to page globals are removed.
- **Operation and Condition titles**: a renamed node shows its title; the default title still shows the operator (`src/nodes/math.js`).
- Smoke test, `docs/examples.md`, codebase map, roadmap and `CHANGES.md` follow the new titles and tool.

Not rebuilt: the editor lessons, essentials and subgraph examples (saved workflows tied to the browser smoke steps and to subgraph definitions), the legacy editor's original demos and pack templates.

## Verification

| Check | Result |
|---|---|
| `npm run examples:build` | 26 demos built; no overlap or event fan-out reports; frame-size notes only for the Stress test (by design), Text toolkit and Page builder |
| `node --test tools/tests/examples.test.mjs` | 52 pass; snapshot rewritten on purpose (`UPDATE_EXAMPLE_SNAPSHOTS=1`), then stable on a second run |
| `node tools/examples/run-demo.mjs …` | Times table logs `7 × 1 = 7` … `7 × 10 = 70`; WHILE logs Round 1–5; hypotenuse 5 and `77.0 °F`; Turnstile passes 3 of 3 with a valid card; Coin flip totals add up |
| Browser: `/editor/editor_build.html`, Counter panel, Street lights, Day/night crossfade, Canvas drawing, Features gallery, Synth voice, Welcome tour from the Workflows menu | Layout, colors and guide render; Counter reaches “Goal reached!” with a full bar; crossfade and canvas animate while playing |
| `npm run check` (clean worktree at `82d3eb0e` plus this change only) | pass: lint, 12 builds, types, 1,689 Jest, 231 integration, build and classic checks, 44/44 Firefox smoke, 5/5 execution parity |

## Left open

- The editor lessons, essentials and subgraph examples keep their saved layouts; restyling them needs the browser smoke steps updated with them.
- Demos wider than about 1,700 px (Stress test, Text toolkit) open below the 60 % zoom in narrow windows.
