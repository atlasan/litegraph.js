# Pack flavours

> **Date** 2026-12-09 · **Kind** execution · **Status** final · **Base** `LG/dev_pack_flavors` from `LG/dev` @ `34f49651` · **Plan** [Host runtime contract](../plans/2026-12-07-host-runtime-contract.md) B5

nunuStudio offered about 200 vendored node types (MIDI, HTML, network, libraries…) in game scripts (its task N12). The user asked for LiteGraph to offer distinct flavours over its separate packs, with the host picking its selection, packs off by default but easy to turn on, and host packs of its own. This is the palette slice of FLW-08 graph profiles: a later profile can name a flavour.

| Piece | Change |
|---|---|
| Flavours | `packs.registerFlavor({id, title, description, packs})`: pack ids, `prefix/` or `*`. Built in: `all` (default), `scripting`, `media`, `web`. `setDefaultFlavor(id)` for hosts; `getFlavor`, `listFlavors`, `activeFlavor`, `flavorIncludes` (`src/packs.js`) |
| Choice and tunings | Settings `LiteGraph.Packs.Flavor` (the user's choice wins over the host default; an unknown id falls back) and `LiteGraph.Packs.Tunings` (`{packId: boolean}`, written by `setOffered`; a value equal to the flavour's is dropped). `isOffered`, `offersType` (types without a pack are always offered), `describeOffers` for a packs panel, `subscribeOffers` |
| Surfaces | The palette's browse (`palette.offers`), the search box (definition filter `core.packs`) and the Add Node menu (types and categories) offer only the active flavour. A search with `is:all` lifts every definition filter, in the search box and the palette |
| Unchanged | With the default `all` every surface lists what it listed before. Packs outside the flavour stay registered: nodes load, run and save as before |

Docs: `docs/guide.md` (Packs and missing nodes), `CHANGES.md`, `src/litegraph.d.cts`.

## Verification

| Check | Result |
|---|---|
| `npm run check` in the topic worktree | pass: 1,536 Jest tests in 89 suites, 46 snapshots, 194 integration tests, browser smoke 38/38 (Firefox 162), execution parity 5/5. One existing test listed the `is:` flags and now includes `all` |
| Clean clone of `1ea89f60` (`npm run ci:local`, `LG_FIREFOX` set to the snap's Firefox binary) | `Local-CI: pass 1ea89f6 node22.23.4 jest 1536/1536 int 194/194 browser 38/38 execution parity 5/5 snapshot ok`; merged into `LG/dev` as `ec7212ad` |
| New tests | `test/pack-flavors.test.js`: default offers everything; a host flavour hides a pack from the palette, the search box and the Add Node menu while its nodes load; `is:all`; the user's choice and tunings win; validation |
| nunuStudio with this build | `LiteGraphNodePacks.js` registers one built-in pack per domain and the *nunuStudio game* flavour as default; a script graph's palette offers 243 types instead of 311, shader graphs keep their 35. The Packs view switches packs; tunings persist; the Add Node menu drops audio, MIDI, HTML, network, graphics, geometry and gamepad categories; `midi is:all` finds 12. LiteGraph and shader browser suites: 142 of 142 ([integration audit](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/INTEGRATION-AUDIT.md), N12) |

## Left open

- The LiteGraph editor's own palette panel has no flavour picker yet; the setting is in Options → Settings.
- FLW-08 profiles can later name a flavour per document.
