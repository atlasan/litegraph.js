import { LiteGraph } from "../litegraph.js";

// The tree display lives in this pack. The node itself is part of Basics.
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/watch", version: LiteGraph.VERSION, title: "Watch", description: "The expandable tree display of basic/watch and the saved watch/value replacement.", tags: ["debug", "display"], tier: "essential", builtin: true });

class WatchTreeView {

    static font = "16px Arial";
    static lineHeight = 20;
    static padding = 10;
    static maxChildren = 6;
    static colors = {
        key: "#9cdcfe",
        string: "#ce9178",
        number: "#b5cea8",
        boolean: "#569cd6",
        null: "#569cd6",
        bracket: "#d4d4d4",
        loadMore: "#ffa500",
    };

    constructor() {
        this.expanded = new Set();
        this.loaded = new Set();
        this.clickRegions = [];
    }

    draw(ctx, [width, height]) {
        this.clickRegions = [];
        if (!(width > 0) || !(height > 6)) return;

        const colors = WatchTreeView.colors;
        const lineHeight = WatchTreeView.lineHeight;
        let y = 6;
        const text = (value, x, color) => {
            ctx.fillStyle = color;
            ctx.fillText(value, x, y);
        };
        const target = (path, loadMore, x, targetWidth) => {
            const visibleWidth = Math.min(targetWidth, width - x);
            if (visibleWidth > 0) {
                this.clickRegions.push({
                    path, loadMore, x, y, width: visibleWidth, height: Math.min(lineHeight, height - y),
                });
            }
        };
        const valueText = (value, x) => {
            const type = value === null ? "null" : typeof value;
            text(type === "string" ? '"' + value + '"' : String(value), x, colors[type] ?? colors.null);
        };

        // snapshot() has already copied and bounded the data. Drawing only reads that copy.
        const drawContainer = (data, path, depth) => {
            if (y >= height) return;
            const array = Array.isArray(data);
            const x = WatchTreeView.padding + depth * 20;
            text(array ? "[" : "{", x, colors.bracket);
            y += lineHeight;
            const keys = Object.keys(data);
            const limit = this.loaded.has(path) ? keys.length : Math.min(keys.length, WatchTreeView.maxChildren);

            for (let index = 0; index < limit && y < height; index++) {
                const key = keys[index];
                const value = data[key];
                const label = '"' + key + '":';
                const keyX = x + 20;
                text(label, keyX, colors.key);
                const valueX = keyX + ctx.measureText(label + " ").width;
                if (value !== null && typeof value === "object") {
                    const childPath = path + "/" + key.replace(/~/g, "~0").replace(/\//g, "~1");
                    const expanded = this.expanded.has(childPath);
                    target(childPath, false, keyX - 15, 10);
                    text(expanded ? "-" : "+", keyX - 15, colors.bracket);
                    if (expanded) {
                        y += lineHeight;
                        drawContainer(value, childPath, depth + 1);
                        continue;
                    }
                    const summary = Array.isArray(value) ? "array [" + value.length + "]" : "object {" + Object.keys(value).length + "}";
                    valueText(summary, valueX);
                } else {
                    valueText(value, valueX);
                }
                y += lineHeight;
            }

            if (limit < keys.length && y < height) {
                const label = "... Load More";
                text(label, x + 20, colors.loadMore);
                target(path, true, x + 20, ctx.measureText(label).width);
                y += lineHeight;
            }
            if (y < height) {
                text(array ? "]" : "}", x, colors.bracket);
                y += lineHeight;
            }
        };

        ctx.save();
        ctx.font = WatchTreeView.font;
        ctx.textBaseline = "top";
        ctx.textAlign = "left";
        try {
            const value = this.value;
            if (value !== null && typeof value === "object") {
                drawContainer(value, "", 0);
            } else {
                const type = value === null ? "null" : typeof value === "boolean" ? "bool" : typeof value;
                const label = type === "undefined" ? "" : '"' + type + '": ';
                const color = colors[type === "bool" ? "boolean" : type] ?? colors.null;
                if (label) text(label, 18, color);
                text(String(value), 18 + ctx.measureText(label).width, color);
            }
        } finally {
            ctx.restore();
        }
    }

    handleClick([x, y]) {
        const region = this.clickRegions.find(hit =>
            x >= hit.x && x < hit.x + hit.width && y >= hit.y && y < hit.y + hit.height);
        if (!region) return false;
        const { path, loadMore } = region;
        if (loadMore) this.loaded.add(path);
        else if (this.expanded.has(path)) this.expanded.delete(path);
        else this.expanded.add(path);
        return true;
    }
}

const WatchNode = LiteGraph.registered_node_types["basic/watch"];
if (WatchNode?.displays) {
    const sampleTree = node => {
        node.value = node.getInputData(0);
        const viewer = node._treeViewer ??= new WatchTreeView();
        viewer.value = WatchNode.snapshot(node.value);
        node.setDirtyCanvas(true);
    };

    WatchNode.displays.tree = {
        setup(node) {
            if (node.inputs?.[0]) node.inputs[0].label = "";
            if (!("clip_area" in node.properties)) node.addProperty("clip_area", true, "toggle");
            node.clip_area = node.properties.clip_area;
            sampleTree(node);
        },
        execute: sampleTree,
        connectionChanged(node) {
            sampleTree(node);
            node._treeViewer.clickRegions = [];
        },
        draw(node, ctx) {
            const viewer = node._treeViewer;
            if (!viewer) return;
            if (node.flags?.collapsed) {
                viewer.clickRegions = [];
                return;
            }
            viewer.draw(ctx, node.size);
        },
        mouseDown(node, _event, pos) {
            if (node.flags?.collapsed || !node._treeViewer?.handleClick(pos)) return;
            node.setDirtyCanvas(true);
            return true;
        },
    };
}
LiteGraph.registerNodeReplacement({
    old_type: "watch/value", new_type: "basic/watch", auto: true,
    inputs: { data: "value" },
    properties: { clip_area: "clip_area" },
    set: { properties: { display: "tree" } },
    reason: "one watch node: basic/watch with display \"tree\"",
});

LiteGraph.packs.close("litegraph/watch");
