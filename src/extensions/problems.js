import { LiteGraph } from "../litegraph.js";
import { addToolRow, addToolSetting, closeToolPanel, copyToolText, documentOf, goToNode, openToolPanel, toolButton, toolElement } from "./tool_panel.js";

/**
 * The Problems panel: the document's diagnostics store (`graph.diagnostics`) as a live list. A row
 * leads to its node, also inside subgraphs, and offers the fix the entry brings. Whatever reports to
 * the store shows here: the library's own checks, packs and hosts.
 */

const PROBLEMS_ID = "problems";
const PROBLEMS_SHOW = "LiteGraph.Problems.Show";
const PROBLEMS_HIGHLIGHT = "LiteGraph.Problems.Highlight";
const PROBLEM_TITLES = { error: "Errors", warning: "Warnings", info: "Notes" };
const PROBLEM_COLORS = { error: "#e0605a", warning: "#e0a030" };

/** the severities the setting lets through */
function shownSeverities() {
    const all = Object.keys(PROBLEM_TITLES);
    return all.slice(0, all.indexOf(LiteGraph.settings.get(PROBLEMS_SHOW)) + 1);
}

/** Opens the Problems panel of the document a canvas shows. @returns {object|null} the panel */
export function showProblemsPanel(canvas, { toggle = false } = {}) {
    let root = null, off = null;
    const highlight = (entries) => {
        for (const [severity, color] of Object.entries(PROBLEM_COLORS)) {
            const nodes = LiteGraph.settings.get(PROBLEMS_HIGHLIGHT)
                ? entries.filter((entry) => entry.severity === severity).flatMap((entry) => (entry.paths ?? [entry.path]).map((path) => path && root.resolvePath(path))) : [];
            canvas.setHighlight(`${PROBLEMS_ID}-${severity}`, nodes.filter((node) => node?.graph === canvas.graph), { color });
        }
    };
    return openToolPanel(canvas, {
        id: PROBLEMS_ID, title: "Problems", toggle, toolbar: { placeholder: "Search the problems", modified: false },
        setup(panel) {
            panel.addDisposer(() => {
                off?.();
                for (const severity of Object.keys(PROBLEM_COLORS)) canvas.clearHighlight(`${PROBLEMS_ID}-${severity}`);
            });
        },
        render(panel) {
            const current = documentOf({ canvas });
            if (current !== root) {
                off?.();
                root = current;
                off = root?.events.on("diagnostics-changed", panel.refreshSoon);
            }
            if (!root) return;
            addToolSetting(panel, PROBLEMS_SHOW, "Show");
            const store = root.diagnostics;
            const severities = shownSeverities();
            const entries = store.list().filter((entry) => severities.includes(entry.severity));
            const hidden = store.size - entries.length;
            for (const severity of severities) {
                const list = entries.filter((entry) => entry.severity === severity);
                if (!list.length) continue;
                panel.addSection(PROBLEM_TITLES[severity], { id: severity });
                for (const entry of list) {
                    const text = toolElement(panel, "span", "lg-tool-text", entry.message);
                    text.title = `${entry.source} · ${entry.code}`;
                    const actions = toolElement(panel, "span", "lg-tool-actions");
                    if (entry.count > 1) actions.append(toolElement(panel, "span", "lg-chip", `×${entry.count}`));
                    const paths = (entry.paths ?? [entry.path]).filter(Boolean);
                    for (const path of paths.slice(0, 8)) {
                        const node = root.resolvePath(path);
                        if (node) actions.append(toolButton(panel, `→ ${node.getEditableTitle?.() || node.type}`, `Show node ${path}`, () => goToNode(canvas, path), "lg-link-btn"));
                    }
                    if (paths.length > 8) actions.append(toolElement(panel, "span", "lg-muted", `and ${paths.length - 8} more`));
                    if (typeof entry.fix?.run === "function" && !canvas.read_only) {
                        actions.append(toolButton(panel, entry.fix.label || "Fix", "Fix this problem", () => {
                            entry.fix.run();
                            canvas.setDirty(true, true);
                            panel.refreshSoon();
                        }));
                    }
                    actions.append(toolButton(panel, "✕", "Take it off the list; it comes back when it is found again", () => { store.remove(entry); panel.refreshSoon(); }, "lg-icon-btn"));
                    addToolRow(panel, `lg-problem lg-problem-${severity}`, [entry.message, entry.source, entry.code, ...paths].join(" "), text, actions);
                }
            }
            panel.endSection();
            if (!entries.length) panel.addNote(hidden ? "No problems at this level." : "No problems found.", "lg-note");
            if (hidden) panel.addNote(`${hidden} more at other levels.`, "lg-note lg-muted");
            highlight(entries);
            panel.addButton("Check again", () => { store.refresh(); panel.refreshSoon(); }).title = "Run the checks again";
            if (entries.length) panel.addButton("Copy", () => copyToolText(canvas, JSON.stringify(store.toJSON(), null, 2), "Problems")).title = "Copy all problems as JSON";
        },
    });
}

export const problemsExtension = {
    name: "litegraph.problems",
    label: "Problems Panel",
    description: "The Problems panel (Alt+P): errors, warnings and notes found in the document, live, with a way to each node and the fixes on offer. Off: the panel is gone; problems are still collected for hosts that read them.",
    toggleable: true,
    settings: [
        { id: PROBLEMS_SHOW, name: "Problems shown", type: "combo", default: "info",
            options: [{ text: "Errors", value: "error" }, { text: "Errors and warnings", value: "warning" }, { text: "Everything", value: "info" }],
            tooltip: "Which problems the Problems panel lists. The document keeps all of them." },
        { id: PROBLEMS_HIGHLIGHT, name: "Outline nodes with problems", default: true,
            tooltip: "While the Problems panel is open, nodes with an error or a warning get an outline on the canvas. Off: only the list." },
    ],
    commands: [
        {
            id: "litegraph.problems.show",
            label: "Problems",
            category: "view",
            when: (ctx) => !!documentOf(ctx) && !!ctx.canvas,
            run: (ctx) => !!showProblemsPanel(ctx.canvas, { toggle: ctx.source !== "menu" }),
        },
    ],
    keybindings: [{ combo: "alt+p", commandId: "litegraph.problems.show" }],
    setup(ctx) {
        ctx.menus.register("canvas", () => [{ command: "litegraph.problems.show" }]);
        ctx.onCanvas((canvas) => () => closeToolPanel(canvas, PROBLEMS_ID));
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_problems(graphcanvas) {
    if (!LiteGraph.extensions?.has(problemsExtension.name)) LiteGraph.registerExtension(problemsExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_problems();
