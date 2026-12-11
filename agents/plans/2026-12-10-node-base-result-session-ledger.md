# Node-base result and session policy ledger

> **Date** 2026-12-10 · **Kind** plan · **Status** proposed · **Base** `LG/dev` @ `15a53431` plus uncommitted compatibility work

Concrete NBC-4/5 choices from the [consolidation proposal](2026-12-10-node-base-compatibility-consolidation.md). This records useful workflows and migration costs; it does not adopt a new compatibility policy. The [compatibility charter](../../docs/compatibility.md#rules-for-changes) leaves behavior trade-offs to the maintainer. The current defaults are retained while these choices await acceptance.

## Result workflows (NBC-5)

[Before/current traces](../executions/evidence/2026-12-10-node-base-follow-up/) compare historical `c19e52f4` with the working source. Values shown as `<undefined>` distinguish undefined from JSON null. These probes are controlled source characterization, not remote-service acceptance.

| Node and workflow | Before → current | Useful trade-off and recommendation |
|---|---|---|
| Selector: select A=`A`, then B=undefined | `A` → `A` before; `A` → undefined now | A legacy graph can use the implicit hold as a latch; a routing graph expects B's actual missing value. **Retain current routing by default**, with an explicitly authored Data Store capture for held state. This is a migration cost, not proof every old latch was a bug. Restoring implicit hold needs a separately approved setting/load rule. |
| Property reader: object `{value:'A'}`, then absent object | `A` → `A` before; `A` → undefined now | Holding can smooth intermittent sources; clearing prevents attributing A's property to a missing/new object. **Retain current source semantics**, document explicit held state. Null versus undefined follows the actual absent object rather than one normalized sentinel. |
| Image: loaded A, request B before another execution | Previous frame survives the property edit before; current clears immediately. **Both return null after executing while B is pending.** | This is an edit-to-next-step timing change, not loss of persistent hold-last behavior. Keep immediate invalidation and stale-handler cleanup. A true keep-visible-until-success preview requires explicit separate storage/ownership of the completed image and release rules, not retaining a cancelled image request. No such flag is added speculatively. |
| File: A loaded, valid replacement B pending | Both keep `A` while B loads | **Preserve current last-success behavior**. Cancellation suppresses late results; an error clears to null and reports failure. A source change is not a blanket reason to erase useful data. |
| File: Stop while B pending, then B resolves despite abort | Old accepts `B`; current retains `A` and ignores B | Keep cancellation/ownership safety. The previous completed result is retained; the stopped invocation cannot publish. Later execution can reacquire from the saved/wired source. |
| File: no valid source / native-file reopen | Current publishes the missing wired value or null; a dropped-file name is not bytes and reports that it must be dropped again | Keep the P0 saved-source correction. No filename-as-URL fallback or permission bypass. |
| JSON Parse / Script successful result followed by failure / disabled scripts | Current holds last successful output; Script executes no code without permission | Keep these distinct contracts. Retention does not authorize stale request publication or disabled execution. |

`basic/data_store` is an explicit capture operation, not a universal drop-in missing-value filter. Its `assign` input captures the input at the action; ordinary execution publishes the stored value. A migration must choose when to assign. With `serialize=false`, runtime state is excluded from saved documents. No graphs are rewritten automatically in this pass.

## Session workflows (NBC-4)

| Phase | WebSocket | WebRTC | File |
|---|---|---|---|
| Configure / reopen | Saved endpoint/options; no serialized socket or decoder callbacks | Saved configuration; no serialized peer/channel | Queue reconciliation of final URL/type, never revive dropped bytes |
| Start | Rearm next execution's connection attempt | Offerer acquires on execution; an answerer needs new signaling | Execution reconciles the source |
| Run / manual step | May connect/send; current incoming callbacks publish data before events | May acquire/signaling; current channel callbacks publish data before events | Reconcile source and expose last success during valid loading |
| Ordinary Stop | Disconnect once, cancel reconnect timer, reject captured stale handlers; received data remains inspectable | Close peer/channel, clear signaling/data and cached descriptions, reject stale work | Cancel pending/queued work; completed data remains inspectable |
| Restart | New transport; last-sent cache resets so unchanged input can resend | New peer and fresh SDP exchange; old offer/answer strings are not a live session | Reacquire interrupted work on execution |
| Removal / clear | Disconnect and discard live decoder registrations | Close owned resources and invalidate queued work | Abort/cancel and release native File ownership |
| Clone / save / reopen | Copy saved settings, never transport or host decoder functions | Copy saved settings, never peer or channel | Copy URL/format or dropped-file marker, never native handle |

Historical WebSocket Stop retained the same transport; current Stop closes it. A host that pauses stepping but needs server notifications while paused has a legitimate different workflow. **Recommended:** retain graph-owned Stop cleanup; put a persistent service under an explicit host owner and bridge its messages into graphs. If node-owned persistence is required, first decide callback/event delivery while stopped, reconnect behavior, owner disposal, and old absent-field semantics. A boolean alone does not resolve these questions. No transport-persistence option or global Compat switch is introduced here.

## Pending maintainer decisions

1. Accept graph-owned session cleanup as the default, or provide a concrete persistent-session owner/workflow to support alongside it.
2. Accept current-source routing/property semantics and explicit held-state migration, or retain historical implicit hold through an approved saved setting/load rule.

Neither question blocks restoring the independently verified Gamepad metadata. They do block claiming that NBC-4/5 have a maintainer-approved historical behavior policy. The earlier series' source/ownership repairs remain intact.

## Phase and restructuring review (P2/P3)

File's queued edit reconciliation, HTTP's explicit action and native media capture have different acquisition/completion contracts. No shared base class or universal cancellation/result helper is justified by those superficial similarities. Existing network channel cleanup is category-local. `restartServer` remains callable through BaseServer inheritance in `src/nodes/nodejs_only/nodejs_network.js`; moving its owner was not API removal. `graphics/webcam.streamReady` is still present; restoring an additional alias is unnecessary.

Readiness, configure, Start, Stop and removal are documented separately in the [guide](../../docs/guide.md#results-and-resource-phases). Constructor/ready callbacks must not resurrect removed resources. Existing focused lifecycle suites cover removal, replacement, repeated stop/start and stale callback rejection; no speculative style refactor is needed to satisfy this deliverable.

P3 presentation changes are deferred as optional: retain saved dimensions/positions, default ports, the fixed Script menu, pack flavours and current authoring improvements. No cosmetic rename, default resizing or port movement is needed for compatibility closure. The independent shader snapshot acceptance and native GPU limitations are recorded in the [execution](../executions/2026-12-10-node-base-follow-up.md).
