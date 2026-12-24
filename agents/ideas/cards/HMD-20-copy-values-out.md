# HMD-20: Copy values and data out of a graph in view-only and Live mode

| Field | Value |
|---|---|
| Purpose | P9 P10 (see [purposes](../purposes.md)) |
| Kind | core hook + extension |
| Area | [human feedback](../landscape/human-feedback-usability.md) |
| Inspiration | User feedback 2026-12-24 while debugging a nunuStudio LiteGraph Script; browser devtools "Copy value", ComfyUI "Copy image" (design reference only) |
| License of the inspiration | own concept; ComfyUI frontend GPL-3.0, design reference only |
| Effort | M |
| Maturity | seed |
| Depends on | HMD-12 (Live mode), HMD-14 (socket value cards), X-02 (host services: clipboard, files) |
| Last reviewed | 2026-12-24 |

## Why

While a graph runs, in Live mode or with the canvas read-only (debugging), the user sees values on sockets, links, Watch nodes and previews but cannot take them out. Copying a text, a number, a path, an image or a whole structured value (a "data pack") into the clipboard or a file is the next step of debugging: paste it into a bug report, a test or another graph.

## What it would look like here

- A **Copy** action wherever a value is shown, allowed in read-only and Live mode because it changes nothing: the socket and link value cards, Watch-like nodes, widgets, property rows in Details.
- Formats chosen by the value: text as is; numbers and booleans as text; objects and arrays as JSON (with a size bound and a note when cut); images (canvas, `ImageData`, `ImageBitmap`, blobs) as PNG through `ClipboardItem`; paths and URLs as text; a selection of several values as one JSON "data pack" keyed by node and slot.
- **Copy as…** and **Save as file…** for large values, through the host's clipboard and file services (X-02), so nunuStudio, ComfyUI hosts and the runner can supply their own.
- Each piece a setting (`LiteGraph.Canvas.CopyValues`: on / off, formats, size bound), off-safe in core; the menu and Save-as UI in an extension. No per-frame cost: the value is read only when the action runs.

## Prior art

- Browser devtools copy a value or an object as JSON from the inspector.
- ComfyUI offers Copy / Open / Save Image on image previews [I].

## Open questions

- Which surfaces first: value cards and Watch, or every widget?
- Values that cannot be serialized (functions, cyclic objects, engine objects such as a three.js `Object3D`): a summary, a host-supplied serializer (`LiteGraph.valueTypes` `format`), or refused with a reason?
- A data pack format that a graph can load back as Const nodes?
- Clipboard permissions outside a user gesture and in insecure contexts.

## Smallest experiment

A "Copy value" item on the socket value card's right-click, text and JSON only, enabled in Live mode; measure that it adds nothing to the draw path.

## History

- 2026-12-24: created from user feedback.
