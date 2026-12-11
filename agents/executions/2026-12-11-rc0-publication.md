# 0.18.3-rc.0 linked compatibility acceptance

> **Date** 2026-12-11 · **Kind** execution · **Status** verified · **Base** `LG/dev` @ `d1fdc9ee`

NBC-4 and NBC-5 implement the accepted [session lifetime](../memories/decisions/0011-session-lifetime-compatibility.md) and [output retention](../memories/decisions/0012-output-retention-compatibility.md) decisions. New graphs use current policies; ambiguous affected historical imports require an explicit choice. Saved graph/node markers survive nested and linked graph round trips without changing node IDs, ports, geometry or wiring. Needed decoder, routing, permission and stale-resource fixes remain in both profiles. The [guide](../../docs/guide.md#versioned-session-and-retention-policies-0183-rc0) defines the bounded contracts and metadata-only migration.

## Component commits

| Part | Source revision | Record |
|---|---|---|
| Accepted decisions | `5efac000` | Decisions 0011/0012 above |
| Shared metadata/import policy | `76d66b21` | [Profiles](2026-12-11-compatibility-profiles.md) |
| NBC-4 session adapter | `ea62e548` | [Session lifetime](2026-12-11-nbc4-session-policy.md) |
| NBC-5 output adapter | `2e601ec0` | [Output retention](2026-12-11-nbc5-retention-policy.md) |
| RC0 version and 12-bundle milestone | `1b370b4d` | [Milestone](2026-12-11-0.18.3-rc0.md) |
| Optional Engine.IO security | `3844b365` | [Security patch](2026-12-11-rc0-engineio-security.md) |
| Bun cyclic logging correction | `d1fdc9ee` | [Bun logging](2026-12-11-rc0-bun-logging.md) |

## Exact source and host relationship

The release source is [`d1fdc9ee1683088030e1eeb98e85dff7671c2d51`](https://github.com/atlasan/litegraph.js/commit/d1fdc9ee1683088030e1eeb98e85dff7671c2d51). The coupled host runtime/vendor/import integration is [`d9dc5d64557812bd279590b8d382b63039253af6`](https://github.com/atlasan/nunuStudio_LiteGraph/commit/d9dc5d64557812bd279590b8d382b63039253af6), with its [compatibility record](https://github.com/atlasan/nunuStudio_LiteGraph/blob/d9dc5d64557812bd279590b8d382b63039253af6/source/lib/litegraph/RC0-COMPATIBILITY.md) and [curated-asset provenance](https://github.com/atlasan/nunuStudio_LiteGraph/blob/d9dc5d64557812bd279590b8d382b63039253af6/source/lib/litegraph/RC0-POLICY-PROVENANCE.json).

The ESM SHA-256 is `505d444226af79f6ccda1cd116dd958495d9b91de224866dbb423b35a6916b27` in both repositories. The separate security dependency and Node-only logger fixes leave that browser payload unchanged. Host project version 0.98.48 is independent of its embedded LiteGraph version.

The annotated `v0.18.3-rc.0` tags target these exact source and host commits. The host tag identifies the embedded LiteGraph integration. Both annotations carry both target IDs, this ledger's documentation commit ID and the final full CI summary, avoiding circular commit references. This documentation commit follows the source target without changing executable content. The earlier `node-base-compat-2026-12-11` tags remain immutable. No npm publication or GitHub release is included.

## Verification

```text
Local-CI: pass d1fdc9e node22.23.4 jest 1642/1642 int 224/224 browser 38/38 execution parity 5/5 snapshot ok audit 0 pack bun 11/11, node 11/11 comfy 79/79 bun 224/224
```

This is the final clean-clone `npm run ci:local -- d1fdc9ee1683088030e1eeb98e85dff7671c2d51 --full` result, including the complete required gate, tracked snapshot preservation, production dependency audit, packed Node/Bun consumers, ComfyUI probes and Bun tools/integration cases. No GitHub workflow, CI switch, note publication or report posting was used. `npm run build:milestone` and `npm run check:fresh` pass. Native WebGL 1/2 pixel, recovery, feedback, resize/removal and context-ownership acceptance uses the same unchanged browser payload.

Host verification covers **145 distinct cases**: the first combined run passed 93 and failed 52 during final asset/vendor rebuilds and heavy contention with full swap. On a fresh server with one worker, all 52 failed cases passed at their original limits. This is aggregate acceptance, not a single uninterrupted 145/145 run. Runtime/asset/test fingerprints stayed unchanged for the retry, with no relaxed assertions or timeouts. The focused three historical host cases also passed separately. Host lint adds no diagnostics against its existing baseline with a syntax-compatible parser; the configured ES2015 parser still encounters pre-existing syntax debt.

Earlier candidate full CI found the optional Engine.IO advisory and Bun native cyclic-JSON delay; separate fixes above resolve them. A subsequent security-only candidate was superseded while checking. The pre-commit gate's one Firefox search-opening timeout passed 38/38 on isolated retry and parity passed 5/5; the final clean-clone result above is the release proof. These earlier failed/partial runs are not relabeled as passes.

The parallel `LG/dev_node_base` shader checkout remains at `46e86409` with its existing work preserved. Manual native-prompt interaction was inconclusive; the passing automated editor cancellation/choice/save/reopen case supplies import-flow evidence. Physical controller/XR hardware and remote services are outside this bounded acceptance.

Reproduce the host acceptance in a quiet environment:

```sh
npm run test:e2e -- --workers=1 'test/e2e/(litegraph|shader)'
```
