/**
 * EXAMPLE EXTENSION TO AUTOCONNECT SELECTED NODES TO ANOTHER (SINGLE) NODE
 * press "a", then click on the target node: every selected node is auto-connected to it
 * (one undo step). Command `litegraph.autoconnect`, key "a". Free inputs only: an existing link
 * is never replaced unless `LiteGraph.AutoConnect.ReplaceLinks` is on.
 */

import { LiteGraph } from "../litegraph.js";

const armByCanvas = new WeakMap();

export const autoconnectExtension = {
    name: "litegraph.autoconnect",
    label: "Auto Connect",
    description: "Press A with nodes selected, then click a target node: each selected node is connected to it through compatible slots, as one undo step. Off: the A key and the command do nothing.",
    toggleable: true,
    settings: [
        { id: "LiteGraph.AutoConnect.ReplaceLinks", name: "Auto connect may replace existing links", type: "boolean", default: false,
            tooltip: "Off: only inputs that have no link are used, so existing links are never replaced; an output with no free compatible input stays unconnected. On: when no compatible input is free, an occupied one is used and its link replaced (the earlier behaviour)." },
        { id: "LiteGraph.AutoConnect.FreeOutputsFirst", name: "Auto connect: unconnected outputs first", type: "boolean", default: true,
            tooltip: "Outputs that have no links yet pick their inputs before outputs that are already connected elsewhere, so a node's free outputs are used first. Off: outputs in their order." },
        { id: "LiteGraph.AutoConnect.ConnectedOutputs", name: "Auto connect: also outputs that already have links", type: "boolean", default: true,
            tooltip: "An output that already feeds other nodes also connects to the target (outputs can have many links). Off: only outputs without links connect." },
    ],
    commands: [{
        id: "litegraph.autoconnect",
        label: "Auto-connect selection to the next clicked node",
        category: "edit",
        when: (ctx) => !!ctx.canvas?.graph && !ctx.canvas.read_only && !ctx.canvas.live_mode
            && ctx.selectedNodes?.length > 0 && armByCanvas.has(ctx.canvas),
        run: (ctx) => armByCanvas.get(ctx.canvas)?.([...ctx.selectedNodes]),
    }],
    keybindings: [{ combo: "a", commandId: "litegraph.autoconnect" }],
    setup(ctx) {
        ctx.onCanvas((canvas, scope) => {
            let cancelClick;
            let cancelOnConfigure;
            const cancel = () => {
                cancelClick?.();
                cancelOnConfigure?.();
                cancelClick = cancelOnConfigure = null;
            };
            const arm = (sources) => {
                cancel();
                const graph = canvas.graph;
                cancelClick = scope.on("onMouseDown", (_info, event) => {
                    cancel();
                    if (canvas.graph !== graph || canvas.read_only || canvas.live_mode) return;
                    const target = graph.getNodeOnPos(event.canvasX, event.canvasY, canvas.visible_nodes, 5);
                    if (!target) return;
                    graph.transact("autoconnect", () => {
                        for (const source of sources) {
                            if (graph.getNodeById(source.id) !== source) continue;
                            const setting = (id, fallback) => LiteGraph.settings?.get?.("LiteGraph.AutoConnect." + id) ?? fallback;
                            graph.autoConnectNodes(source, target, {
                                replace: setting("ReplaceLinks", false) === true,
                                freeOutputsFirst: setting("FreeOutputsFirst", true) !== false,
                                keep_alredy_connected: setting("ConnectedOutputs", true) !== false,
                            });
                        }
                    });
                });
                cancelOnConfigure = scope.addDisposer(graph.events.on("configured", cancel));
            };
            armByCanvas.set(canvas, arm);
            scope.onEvent("canvas-graph-changed", cancel);
            scope.on("onKeyDown", (_info, event) => { if (event.key === "Escape") cancel(); });
            return () => {
                cancel();
                if (armByCanvas.get(canvas) === arm) armByCanvas.delete(canvas);
            };
        });
    },
};

/** Registers the extension once (kept for code that called it per canvas). */
export function registerExtension_autoconnect(graphcanvas) {
    if (!LiteGraph.extensions?.has(autoconnectExtension.name)) LiteGraph.registerExtension(autoconnectExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_autoconnect();
