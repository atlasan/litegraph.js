/** true for a legacy Reroute node (ours, or one a host registered under the same type) */
export const isRerouteNode = (node) => node?.type === "Reroute";

/**
 * The legacy `Reroute` node (ComfyUI's frontend `Reroute` node and documents made with it): a
 * pass-through node with one input and one fan-out output, both `*`. It loads and runs such
 * documents unchanged; `LGraph.convertRerouteNodes` turns them into native reroutes and
 * `LGraph.convertReroutesToNodes` back. Step R8 of agents/plans/2026-12-19-reroutes-and-wire-editing.md.
 *
 * Its output takes the type of what feeds it (through other Reroute nodes), as ComfyUI's does.
 * The type saved in a document is kept on load: it changes only when a connection changes later.
 * The node is hidden from the add-node lists (`skip_list`): native reroutes are the way to add one.
 */
export class RerouteNode {
    static title = "Reroute";
    static def = {
        description: "Pass a value on to several nodes (the reroute node of ComfyUI documents).",
        usage: "Documents made with Reroute nodes open and run as they are. For new graphs, reroute the wire itself. Right click → Convert to native reroutes, or the command Convert Reroute nodes to native reroutes, replaces these nodes.",
        search_aliases: ["pass through", "dot"],
        keywords: ["reroute", "pass", "through", "comfyui"],
        properties: {
            showOutputText: { default: false, description: "Saved for ComfyUI: show the type beside the output." },
            horizontal: { default: false, description: "Saved for ComfyUI: slots at the top and bottom." },
        },
        inputs: [{ name: "", type: "*", tooltip: "Any value." }],
        outputs: [{ name: "", type: "*", tooltip: "The same value." }],
        examples: [{ title: "The value is unchanged", inputs: { "": 5 }, outputs: { "": 5 } }],
    };
    static skip_list = true;
    static title_mode = 1; // LiteGraph.NO_TITLE (no import: litegraph.js imports this module)
    static collapsable = false;

    constructor() {
        this.addInput("", "*");
        this.addOutput("", "*");
        this.properties = { showOutputText: false, horizontal: false };
        this.size = [75, 26];
        this.resizable = false;
    }

    computeSize() {
        return [75, 26];
    }

    onExecute() {
        this.setOutputData(0, this.getInputData(0));
    }

    /** an event that arrives is passed on */
    onAction(action, param, options) {
        this.triggerSlot(0, param, null, options);
    }

    /** node menu: turn this node (or every selected Reroute node) into native reroutes */
    getExtraMenuOptions(canvas) {
        const graph = this.graph;
        if (!graph || canvas?.read_only || typeof graph.convertRerouteNodes !== "function") return [];
        return [{
            content: "Convert to a native reroute",
            callback: () => {
                const selected = Object.values(canvas?.selected_nodes ?? {}).filter(isRerouteNode);
                const nodes = selected.includes(this) ? selected : [this];
                graph.transact("litegraph.reroute.convertNodes", () => graph.convertRerouteNodes(nodes));
            },
        }];
    }

    onConnectionsChange() {
        if (this.graph?.isConfiguring) return; // keep the type the document saved
        this.updateRerouteType();
    }

    /**
     * The type this node passes: that of the output feeding it (through other Reroute nodes), else
     * that of the first input it feeds, else "*". Sets its output and outgoing links to it.
     * @returns {string}
     */
    updateRerouteType(seen = new Set()) {
        seen.add(this.id); // nodes already updated (propagation), apart from resolving
        const type = RerouteNode.resolveType(this);
        const output = this.outputs?.[0];
        if (!output || output.type === type) return type;
        output.type = type;
        for (const id of output.links ?? []) {
            const link = this.graph?.links[id];
            if (link) link.type = type;
            const target = link ? this.graph.getNodeById(link.target_id) : null;
            if (isRerouteNode(target) && !seen.has(target.id) && typeof target.updateRerouteType === "function") target.updateRerouteType(seen);
        }
        this.setDirtyCanvas?.(true, true);
        return type;
    }

    /** the type a Reroute node passes (see updateRerouteType) */
    static resolveType(node, seen = new Set()) {
        if (seen.has(node.id)) return "*";
        seen.add(node.id);
        const graph = node.graph;
        const inLink = graph?.links[node.inputs?.[0]?.link];
        if (inLink) {
            const origin = graph.getNodeById(inLink.origin_id);
            if (isRerouteNode(origin)) {
                const type = RerouteNode.resolveType(origin, seen);
                if (type !== "*") return type;
            } else {
                const type = origin?.outputs?.[inLink.origin_slot]?.type;
                if (type !== undefined && type !== null && type !== "" && type !== "*") return type;
            }
        }
        for (const id of node.outputs?.[0]?.links ?? []) {
            const link = graph?.links[id];
            const target = link ? graph.getNodeById(link.target_id) : null;
            const type = target?.inputs?.[link.target_slot]?.type;
            if (!isRerouteNode(target) && type !== undefined && type !== null && type !== "" && type !== "*") return type;
        }
        return "*";
    }
}
