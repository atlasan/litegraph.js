/**
 * EXAMPLE EXTENSION TO AUTOCONNECT SELECTED NODES TO ANOTHER (SINGLE) NODE
 * press "a", then click on the target node: every selected node is auto-connected to it
 * (one undo step). Command `litegraph.autoconnect`, key "a".
 */

import { LiteGraph } from "../litegraph.js";

const armByCanvas = new WeakMap();

export const autoconnectExtension = {
    name: "litegraph.autoconnect",
    label: "Auto Connect",
    toggleable: true,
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
                            if (graph.getNodeById(source.id) === source) graph.autoConnectNodes(source, target);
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
