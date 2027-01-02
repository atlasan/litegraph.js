# Demos rebuilt

> **Date** 2027-01-02 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `cfbb28a0` · **Decision** [0018](../memories/decisions/0018-when-held-values-show.md)

The 31 demos built before decision 0018 are built again with the same scripts, so they show how new graphs behave. The historical examples are frozen and stay as they are.

## What changed in the files

- `config.always_values` is `at-once` in all of them.
- Seven nodes run On Request: Get property and Object keys in *Objects and JSON*, the selectors in *Page builder*.
- Nodes carry the optional inputs they gained since (min, max, factor, precision, separator) and are taller. Seven layouts got more room: *Counter panel*, *Coin flip*, *Text toolkit*, *Calculator board*, *Day and night*, *Node features*, *Stress test*.
- *Savings plan* is saved with `strict` again. It explains that model, but lost it when the demos were first rebuilt in code. Its expected result is corrected; a test now checks the model.
- The builder numbers the random ids of subgraphs and slots, so a second build writes the same files.

## Verification

| Check | Result |
|---|---|
| Every link and shown value, step by step with button presses and changed inputs, old file against new, same seed | 24 demos can run that way; 22 identical in every frame |
| *Page builder* | Differs as meant: the selectors run when a button needs them, so Paint and Remove find the card in the same click. Create, Paint and Remove checked in the editor |
| *Objects and JSON* | Before the first Parse the object is undefined, not null: the current rule for JSON Parse. After Parse the same |
| *Savings plan*, 12 steps | Saved 600, Full years 1, Months into the year 0 |
| Editor, 15 demos whose nodes, layout or results changed most | No overlap, no errors |
| `npm run check` | pass: 2709 Jest, 382 integration, browser smoke 55/55, execution parity 5/5 |
| Local CI | `Local-CI: pass d471a69 node22.23.4 jest 2709/2711 int 382/387 browser 55/55 execution parity 5/5 snapshot ok` |

## Left open

- The seven audio, MIDI and network demos are loaded and checked by the tests, not played. In five only the setting changed; *Synth voice* and *Generative melody* also have the new inputs, and were looked at in the editor.
