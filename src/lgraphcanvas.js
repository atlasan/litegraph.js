import { LiteGraph } from "./litegraph.js";
import { RenderLink, LinkRouterRegistry, LinkStyleRegistry, linkWirePoints, linkWireBox, linkWireChunks, linkNearestOnPolyline } from "./linkrender.js";
import { Reroute } from "./reroute.js";
import { MiniMap } from "./minimap.js";
import { CallbackHandler, installHooks } from "./callbackhandler.js";
import { ExecutionEngine } from "./execution.js";
import { DragAndScale } from "./dragandscale.js";
import { ContextMenu } from "./contextmenu.js";
import { CanvasPointer } from "./canvaspointer.js";
import { LinkConnector } from "./linkconnector.js";
import { widgetImplementation, ToggleWidget } from "./widgets.js";
import { PanelBuilder } from "./panels.js";
import { NodeSearch } from "./nodesearch.js";
import { NodeSearchBox } from "./searchbox.js";
import { KeybindingRegistry } from "./keybindings.js";
import { LGraphEventTarget } from "./eventtarget.js";

/**
 * onSelectionChange (with `selected_nodes`, as before, then `{reason}`), then
 * `selection-changed {nodes, items, reason}`. The reason says what changed the selection:
 * "pointer", "keyboard", "context-menu" (a node selected to open its menu) or "api" (code).
 * A function, not a method: the selection methods also run on canvas-like objects (`deselectNode.call(obj, node)`).
 */
function selectionChanged(canvas) {
    const reason = canvas._selectionReason ?? "api";
    CallbackHandler.fireHookThenEvent(canvas, "onSelectionChange", [canvas.selected_nodes, { reason }], canvas, "selection-changed",
        () => ({ nodes: Object.values(canvas.selected_nodes), items: canvas.selectedItems, reason }));
}

// Widths of drawn text, per 2D context and font: the labels of a graph are the same on every frame,
// and measuring them again was the largest single cost of drawing nodes.
const TEXT_WIDTHS_MAX = 5000; // per font; streaming values make new strings for ever
const textWidthsOf = new WeakMap();
const watchedFonts = new WeakSet();
let fontGeneration = 0;

/** the widths known for the context's current font */
function textWidths(ctx) {
    let known = textWidthsOf.get(ctx);
    if (!known) {
        textWidthsOf.set(ctx, known = { generation: fontGeneration, fonts: new Map() });
        // a web font that finishes loading changes the width of text already measured with its fallback
        const fonts = ctx.canvas?.ownerDocument?.fonts;
        if (fonts?.addEventListener && !watchedFonts.has(fonts)) {
            watchedFonts.add(fonts);
            fonts.addEventListener("loadingdone", () => { fontGeneration++; });
        }
    }
    if (known.generation !== fontGeneration) {
        known.generation = fontGeneration;
        known.fonts.clear();
    }
    const font = ctx.font;
    let widths = known.fonts.get(font);
    if (!widths) {
        if (known.fonts.size >= 50) known.fonts.clear(); // a font size computed from the zoom
        known.fonts.set(font, widths = new Map());
    }
    return widths;
}

function textWidth(ctx, widths, text) {
    let width = widths.get(text);
    if (width === undefined) {
        width = ctx.measureText(text).width;
        if (widths.size >= TEXT_WIDTHS_MAX) widths.clear();
        widths.set(text, width);
    }
    return width;
}

// Clip the segment parameter to both axes. Bounding boxes alone overselect diagonal wires.
function wireSegmentInBox(a, b, rect) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 2; i++) {
        const delta = b[i] - a[i];
        const start = rect[i] - a[i], end = start + rect[i + 2];
        if (!delta) {
            if (start > 0 || end < 0) return false;
            continue;
        }
        lo = Math.max(lo, (delta > 0 ? start : end) / delta);
        hi = Math.min(hi, (delta > 0 ? end : start) / delta);
        if (lo > hi) return false;
    }
    return true;
}

function isCanvasWidgetVisible(node, widget) {
    // GraphInput keeps the old value widget with a null type for events and unsupported
    // types. Its inherited draw method is not a legacy custom widget hook.
    if (!widget || (widget.type === null && widget === node.value_widget)) return false;
    return !!widget._autoInputSlot || node.isSlotWidgetVisible(widget);
}

function isUnsetAutoInput(widget) {
    const slot = widget?._autoInputSlot;
    return slot && slot.link == null && !widget.options.property && !Object.hasOwn(slot, "localValue");
}

// Hover previews inspect a bounded sample. Do not serialize arbitrary graph data
// (cycles, getters, audio buffers and large typed arrays are all possible).
function tooltipValue(value) {
    const scalar = (item) => {
        if (item === null) return "null";
        if (typeof item === "string") return item.length > 60 ? item.slice(0, 59) + "…" : JSON.stringify(item);
        if (typeof item === "object") return Array.isArray(item) ? "[" + item.length + "]" : "{…}";
        return typeof item === "function" ? "function" : String(item);
    };
    if (typeof value === "string") return value || '""';
    if (!value || typeof value !== "object") return scalar(value);
    const items = [];
    if (Array.isArray(value) || (ArrayBuffer.isView(value) && typeof value.length === "number")) {
        for (let i = 0; i < Math.min(value.length, 12); i++) {
            items.push(scalar(Object.getOwnPropertyDescriptor(value, i)?.value));
        }
        if (value.length > items.length) items.push("… +" + (value.length - items.length));
        return "[" + items.join(", ") + "]";
    }
    for (const key in value) {
        if (!Object.hasOwn(value, key)) continue;
        if (items.length === 6) { items.push("…"); break; }
        const field = Object.getOwnPropertyDescriptor(value, key);
        items.push(key.slice(0, 60) + ": " + (field?.get ? "…" : scalar(field?.value)));
    }
    return items.length ? items.join("\n") : "{}";
}

function tooltipLines(ctx, text, width, limit) {
    const lines = [];
    // Keep explicit newlines and wrap unbroken paths without squeezing the font.
    const paragraphs = text.slice(0, 2048).replace(/\r\n?/g, "\n").split("\n");
    for (let line of paragraphs) {
        while (lines.length < limit && ctx.measureText(line).width > width) {
            const fit = LGraphCanvas.fitText(ctx, line, width);
            const end = Math.max(1, fit.length - 1);
            const space = line.lastIndexOf(" ", end);
            let cut = space > end / 2 ? space : end;
            if (cut > 1 && /[\uD800-\uDBFF]/.test(line[cut - 1])) cut--;
            lines.push(line.slice(0, cut));
            line = line.slice(cut).trimStart();
        }
        lines.push(line);
        if (lines.length > limit) break;
    }
    if (lines.length > limit || text.length > 2048) {
        lines.length = Math.min(lines.length, limit);
        // Keep a useful suffix (for instance the extension of a very long file path).
        const tail = Array.from(text.slice(-128).trimEnd().split("\n").at(-1)).reverse();
        const suffix = LGraphCanvas.fitText(ctx, tail.join(""), width - ctx.measureText("… ").width);
        lines[lines.length - 1] = limit > 1 && suffix ? "… " + Array.from(suffix.replace(/…$/, "")).reverse().join("")
            : LGraphCanvas.fitText(ctx, lines.at(-1).trimEnd() + "…", width);
    }
    return lines;
}

// All measurements are in CSS pixels, independent of graph zoom and device pixel ratio.
function drawHoverCard(canvas, ctx, anchor, info) {
    const { title, type, value, help, unset, largeTitle } = info;
    const scale = canvas.ds.scale;
    const [left, top, width, height] = Array.from(canvas.visible_area, v => v * scale);
    const right = left + (width || canvas.cssWidth) - 8;
    const bottom = top + (height || canvas.cssHeight) - 8;
    const size = LiteGraph.settings?.get("LiteGraph.Node.TooltipFontSize") ?? 12;
    const small = Math.max(9, size - 2);
    // info.largeTitle (socket cards): the name in a larger font than the type tag
    const titleSize = largeTitle ? size + 3 : small;
    const head = Math.max(titleSize, small);
    const pad = 10;
    const row = size + 5;
    const cx = anchor[0] * scale, cy = anchor[1] * scale;
    const maxWidth = Math.floor(Math.min(32 * size, right - left - 8)) - pad * 2;
    const space = Math.max(cy - top - 8, bottom - cy) - 16;
    const maxRows = Math.min(8, Math.floor((space - pad * 2 - head - 7) / row));
    if (maxWidth < 40 || maxRows < 1) return;

    ctx.save();
    ctx.scale(1 / scale, 1 / scale);
    const headerFont = "600 " + small + "px system-ui, sans-serif";
    const titleFont = "600 " + titleSize + "px system-ui, sans-serif";
    const textFont = size + "px system-ui, sans-serif";
    const valueFont = "600 " + size + "px monospace";
    ctx.font = headerFont;
    const measure = text => ctx.measureText(text).width;
    const runtimeType = Array.isArray(value) ? "array" : typeof value;
    const typed = type === LiteGraph.EVENT ? "event" : (!type || type === "*" || /[,|]/.test(type)) && value != null ? runtimeType : type;
    const kind = LGraphCanvas.fitText(ctx, String(typed || ""), maxWidth * 0.55);
    const tagWidth = kind ? Math.ceil(measure(kind)) + 12 : 0;
    ctx.font = titleFont;
    const label = LGraphCanvas.fitText(ctx, String(title ?? ""), maxWidth - tagWidth - 10);
    let contentWidth = Math.max(40, measure(label) + (kind ? tagWidth + 10 : 0));
    const lines = [];
    const append = (text, font, color) => {
        if (!text || lines.length >= maxRows) return;
        ctx.font = font;
        for (const line of tooltipLines(ctx, String(text), maxWidth, maxRows - lines.length)) {
            contentWidth = Math.max(contentWidth, measure(line));
            lines.push({ line, font, color });
        }
    };
    const accent = unset || value == null ? "#bbc3cf" : typeof value === "number" ? "#a5d6ff"
        : typeof value === "boolean" ? (value ? "#8de1b5" : "#ffbc9b")
        : typeof value === "string" ? "#f3d396" : "#d1bafa";
    if (unset) append("Click to set", textFont, accent);
    else if (Object.hasOwn(info, "value")) append(tooltipValue(value), valueFont, accent);
    append(help, textFont, "#e0e5ed");

    const w = Math.ceil(contentWidth) + pad * 2;
    const h = pad * 2 + head + (lines.length ? 7 + row * lines.length : 0);
    let x = Math.max(left + 8, Math.min(cx - w / 2, right - w));
    const above = cy - 16 - h;
    let y = above >= top + 36 || cy + 16 + h > bottom ? Math.max(top + 8, above) : cy + 16;
    // info.side "left" / "right": beside the anchor (a socket), vertically centred, when there is room
    if (info.side) {
        const sideX = info.side === "left" ? cx - 14 - w : cx + 14;
        if (sideX >= left + 8 && sideX + w <= right) {
            x = sideX;
            y = Math.max(top + 8, Math.min(cy - h / 2, bottom - h));
        }
    }
    ctx.globalAlpha = canvas.editor_alpha;
    ctx.shadowColor = "rgba(0,0,0,0.42)";
    ctx.shadowOffsetY = 3;
    ctx.shadowBlur = 9;
    // LiteGraph.Canvas.LinkTooltipStyle "shared": the node tooltip style preset's background and opacity
    const shared = LiteGraph.settings?.get("LiteGraph.Canvas.LinkTooltipStyle") === "shared";
    if (shared) {
        const styles = LGraphCanvas.tooltipStyles, style = LiteGraph.settings?.get("LiteGraph.Node.TooltipStyle");
        const [background, , opacity] = styles[Object.hasOwn(styles, style) ? style : "classic"];
        ctx.fillStyle = background;
        ctx.globalAlpha = opacity * canvas.editor_alpha;
    } else ctx.fillStyle = "#191e27";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, 7);
    else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "#485260";
    ctx.lineWidth = 1;
    if (!shared) ctx.stroke();
    ctx.globalAlpha = canvas.editor_alpha;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const mid = y + pad + head / 2;
    ctx.font = titleFont;
    ctx.fillStyle = largeTitle ? "#e6edf5" : "#c5cfdb";
    ctx.fillText(label, x + pad, mid);
    if (kind) {
        const tx = x + w - pad - tagWidth;
        ctx.font = headerFont;
        ctx.fillStyle = "#2d3645";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(tx, mid - small / 2 - 3, tagWidth, small + 6, 4);
        else ctx.rect(tx, mid - small / 2 - 3, tagWidth, small + 6);
        ctx.fill();
        ctx.fillStyle = "#bacbe1";
        ctx.fillText(kind, tx + 6, mid);
    }
    for (const [i, line] of lines.entries()) {
        ctx.font = line.font;
        ctx.fillStyle = line.color;
        ctx.fillText(line.line, x + pad, y + pad + head + 7 + (i + 0.5) * row);
    }
    ctx.restore();
}

// Socket text and automatic editors share the same row. Keep a gap between the
// input and output and leave rows occupied by top-aligned widgets to those widgets.
function slotTextWidth(node, input, index, pos) {
    if (node.widgets_up && node.widgets?.[index] && isCanvasWidgetVisible(node, node.widgets[index])) return 0;
    const shared = (input ? node.outputs : node.inputs)?.[index];
    const split = node.size[0] * 0.55;
    const room = input ? (shared ? split - 3 : node.size[0] - 6) - pos[0]
        : pos[0] - (shared ? split + 3 : 6);
    return Math.max(0, room - 10);
}

/** a connection of this node lies within its box: the built-in rule, and no position of its own */
function slotIsInside(node, slot) {
    return node.getConnectionPos.staysInside === true && !slot?.pos && !slot?.exec && slot?.name !== "onTrigger" && slot?.name !== "onExecuted";
}

/**
 * True when a link without reroutes is certainly outside `area`, from the nodes alone: both lie on
 * the same side of it. Working out where the slots are costs several times more, and most links of
 * a large graph are off screen. False only means "look closer".
 */
function linkIsFarOff(origin, origin_slot, target, target_slot, area) {
    const a = origin.pos, b = target.pos, room = 40;
    const right = area[0] + area[2] + room, below = area[1] + area[3] + room + LiteGraph.NODE_TITLE_HEIGHT;
    if (!((a[0] > right && b[0] > right) || (a[1] > below && b[1] > below)
        || (rightEdge(origin) < area[0] - room && rightEdge(target) < area[0] - room))) return false;
    return slotIsInside(origin, origin.outputs?.[origin_slot]) && slotIsInside(target, target.inputs[target_slot]);
}
const rightEdge = (node) => node.pos[0] + Math.max(node.size[0], node._collapsed_width || 0, LiteGraph.NODE_COLLAPSED_WIDTH);

/**
 * This class is in charge of rendering one graph inside a canvas. And provides all the interaction required.
 * Valid callbacks are: onNodeSelected, onNodeDeselected, onShowNodePanel, onNodeDblClicked
 *
 * @class LGraphCanvas
 * @constructor
 * @param {HTMLCanvas} canvas the canvas where you want to render (it accepts a selector in string format or the canvas element itself)
 * @param {LGraph} graph [optional]
 * @param {Object} options [optional] { skip_rendering, autoresize, viewport }
 */
export class LGraphCanvas {
    constructor(canvas, graph, options) {
        options ??= {
            skip_render: false,
            autoresize: false,
            clip_all_nodes: false,
            free_resize: true,

            groups_alpha: 0.21,
            groups_border_alpha: 0.45,
            groups_triangle_handler_size: 15,
            groups_title_font: "Arial",
            groups_title_alignment: "left",
            groups_title_font_size: 24, // group font size is actually a lgraphgroup property, and the default is in LiteGraph
            groups_title_wrap: true,
            groups_add_around_selected: true,
            groups_add_default_spacing: 15,


        };
        this.options = options;
        
        // if(graph === undefined)
        //	throw new Error("No graph assigned");
        this.background_image = LGraphCanvas.DEFAULT_BACKGROUND_IMAGE;

        if (canvas && canvas.constructor === String) {
            canvas = document.querySelector(canvas);
        }

        this.ds = new DragAndScale();
        this.pixel_ratio = 1; // backing-store pixels per CSS pixel (see resize)
        this.pointer = new CanvasPointer(); // click/drag/double-click state of the primary pointer
        this.zoom_modify_alpha = true; // otherwise it generates ugly patterns when scaling down too much

        this.title_text_font = `${LiteGraph.NODE_TEXT_SIZE}px Arial`;
        this.inner_text_font = `normal ${LiteGraph.NODE_SUBTEXT_SIZE}px Arial`;
        this.node_title_color = LiteGraph.NODE_TITLE_COLOR;
        this.default_link_color = LiteGraph.LINK_COLOR;
        this.default_connection_color = {
            input_off: "#778",
            input_on: "#7F7", // "#BBD"
            output_off: "#778",
            output_on: "#7F7", // "#BBD"
        };
        this.default_connection_color_byType = {}; /* number: "#7F7", string: "#77F", boolean: "#F77",*/
        this.default_connection_color_byTypeOff = {}; /* number: "#474", string: "#447", boolean: "#744",*/
        this.drag_mode = false; // never used ?
        this.dragging_rectangle = null;

        this.filter = null; // allows to filter to only accept some type of nodes in a graph

        this.highquality_render = true;
        this.use_gradients = false; // set to true to render titlebar with gradients
        this.editor_alpha = 1; // used for transition
        this.pause_rendering = false;
        this.clear_background = true;
        this.clear_background_color = "#222";

        this.read_only = false; // if set to true users cannot modify the graph
        //  this.render_only_selected = true; // @TODO Atlasan figures this isn't used
        this.live_mode = false;
        /** in Live mode, show every node (hidden ones faint) so their Live visibility can be toggled */
        this.live_edit_visibility = false;
        this.show_info = true;
        this.allow_dragcanvas = true;
        this.allow_dragnodes = true;
        this.allow_interaction = true; // allow to control widgets, buttons, collapse, etc
        this.multi_select = false; // allow selecting multi nodes without pressing extra keys
        this.allow_searchbox = true;
        //  this.allow_reconnect_links = true; // @TODO: replaced by Atlasan.  Clean up.  allows to change a connection with having to redo it again
        this.move_destination_link_without_shift = false;
        this.align_to_grid = false; // snap to grid

        this.drag_mode = false;
        this.dragging_rectangle = null;

        this.filter = null; // allows to filter to only accept some type of nodes in a graph

        this.set_canvas_dirty_on_mouse_event = true; // forces to redraw the canvas if the mouse does anything
        this.always_render_background = false;
        this.render_shadows = true;
        this.render_canvas_border = true;
        this.render_connections_shadows = false; // too much cpu
        this.render_connections_border = true;
        this.render_curved_connections = true;
        this.render_connection_arrows = false;
        this.render_collapsed_slots = true;
        this.render_execution_order = false;
        this.render_title_colored = true;
        this.render_link_tooltip = true;

        this.links_render_mode = LiteGraph.SPLINE_LINK;
        /** link router name (LiteGraph.linkRouters); null: from links_render_mode */
        this.link_router = null;
        /** active link style names; null: the setting LiteGraph.Canvas.LinkStyles */
        this.link_styles = null;
        /** a slot type whose links stay bright with the "dim-by-type" style */
        this.link_type_focus = null;

        // TODO refactor: options object do need refactoring .. all the options are actually outside of it
        this.autoresize = options.autoresize;
        this.skip_render = options.skip_render;
        this.clip_all_nodes = options.clip_all_nodes;
        this.free_resize = options.free_resize ?? true;
        this.node_min_size = options.node_min_size ?? Array.from(LiteGraph.NODE_MIN_SIZE);
        this.node_title_overflow = "selected";
        this.node_content_min_width = 0;
        this.node_label_visibility = "zoom";
        this.node_label_visibility_near = "inherit";
        this.node_label_visibility_mid = "inherit";
        this.node_label_visibility_overview = "inherit";
        this.node_content_reveal = "hover";
        this.node_bound_widgets = true;
        this.node_widget_min_width = 60;

        this.mouse = [0, 0]; // mouse in canvas coordinates, where 0,0 is the top-left corner of the blue rectangle
        this.graph_mouse = [0, 0]; // mouse in graph coordinates, where 0,0 is the top-left corner of the blue rectangle
        this.canvas_mouse = this.graph_mouse; // LEGACY: REMOVE THIS, USE GRAPH_MOUSE INSTEAD

        // to personalize the search box
        this.onSearchBox = null;
        this.onSearchBoxSelection = null;

        // callbacks
        this.onMouse = null;
        this.onDrawBackground = null; // to render background objects (behind nodes and connections) in the canvas affected by transform
        this.onDrawForeground = null; // to render foreground objects (above nodes and connections) in the canvas affected by transform
        this.onDrawOverlay = null; // to render foreground objects not affected by transform (for GUIs)
        this.onDrawLinkTooltip = null; // called when rendering a tooltip
        this.onNodeMoved = null; // called after moving a node
        this.onSelectionChange = null; // called if the selection changes
        this.onConnectingChange = null; // called before any link changes
        this.onBeforeChange = null; // called before modifying the graph
        this.onAfterChange = null; // called after modifying the graph

        this.connections_width = 3;
        this.round_radius = 8;

        this.current_node = null;
        this.node_widget = null; // used for widgets: active (clicked) widget
        this.over_widget = null;
        this.over_slot = null;
        this.over_node = null;
        this.over_link_center = null;
        /** the reroute whose link card shows (LiteGraph.Canvas.Reroute.HoverCard) */
        this.over_link_reroute = null;
        /** the reroute under the pointer (not while a link is dragged) */
        this.over_reroute = null;
        /** graph units a reroute renderer draws out to; the reroute hit radius is at least this */
        this.reroute_draw_radius = 0;
        this.last_mouse_position = [0, 0];
        this.visible_area = this.ds.visible_area;
        this.visible_links = [];
        /** wire segments drawn this frame, for hitTest: [{link, segment, rl, router}] */
        this._wireHits = [];

        this.viewport = options.viewport || null; // to constraint render area to a portion of the canvas
        this.low_quality_rendering_threshold = 5; // amount of slow fps to switch to low quality rendering

        // canvas options saved with "Save canvas as defaults" (options panel; setting LiteGraph.Canvas.Defaults)
        const savedDefaults = LiteGraph.settings?.has?.("LiteGraph.Canvas.Defaults") ? LiteGraph.settings.get("LiteGraph.Canvas.Defaults") : null;
        if (savedDefaults && typeof savedDefaults === "object") {
            for (const [key, value] of Object.entries(savedDefaults)) {
                if (key in this && typeof value !== "object" && typeof value !== "function") this[key] = value;
            }
        }

        // link canvas and graph
        graph?.attachCanvas(this);
        this.setCanvas(canvas,options.skip_events);
        this.clear();

        if (!this.skip_render && !options.skip_render) {
            this.startRendering();
        }

        CallbackHandler.fireHookThenEvent(LiteGraph, "on_lgraphcanvas_construct", [this], LiteGraph, "canvas-created", { canvas: this });
        // extensions registered through LiteGraph.registerExtension see every canvas
        LiteGraph.extensions?.attachCanvas(this);
    }

    /**
     * clears all the data inside
     *
     * @method clear
     */
    clear() {
        this._clearClickConnection();
        this._closeJump?.();
        this._guides = null;
        this.frame = 0;
        this.last_draw_time = 0;
        this.render_time = 0;
        this.fps = 0;
        this.low_quality_rendering_counter = 0;

        // this.scale = 1;
        // this.offset = [0,0];

        this.dragging_rectangle = null;
        this.dragging_reroute = null;

        this.selected_nodes = {};
        /** selected groups, reroutes and wires (nodes stay in selected_nodes; see selectedItems) */
        this._selected_items = new Set();
        this.selected_group = null;

        this.visible_nodes = [];
        this.node_dragged = null;
        this.node_over = null;
        this.node_capturing_input = null;
        this.linkConnector?.cancel(); // restores links being moved
        this.linkConnector = this._createLinkConnector(); // link-drag state; connecting_* are accessors over it
        this.clearSlotHighlights();
        this.highlighted_links = {};

        this.dragging_canvas = false;

        this.dirty_canvas = true;
        this.dirty_bgcanvas = true;
        this.dirty_area = null;

        // panels show nodes that are gone now
        if (this.canvas && typeof document !== "undefined") this.closePanels({ tools: false });
        this.node_in_panel = null;
        this._endWidgetTransaction();
        this.node_widget = null;

        this.last_mouse = [0, 0];
        this.last_mouseclick = 0;
        this.pointer_is_down = false;
        this.pointer_is_double = false;
        this.visible_area.set([0, 0, 0, 0]);

        // TAG callback graphrenderer event entrypoint
        this.processCallbackHandlers("onClear",{
            def_cb: this.onClear
        });
    }

    /**
     * assigns a graph, you can reassign graphs to the same canvas
     *
     * @method setGraph
     * @param {LGraph} graph
     */
    setGraph(graph, skip_clear) {
        if (this.graph == graph) {
            return;
        }

        if (this._clickConnection) this.cancelClickConnection();
        this._heldMove?.finish();
        if (!skip_clear) {
            this.clear();
        }

        // remove the graph stack in case a subgraph was open
        this._graph_stack &&= null;
        this._view_stack &&= null;
        if (!graph) {
            const previous = this.graph;
            previous?.detachCanvas(this);
            this.graph = null;
            this._emit("canvas-graph-changed", { graph: null, previous });
            return;
        }

        graph.attachCanvas(this);
        LiteGraph.log_debug("lgraphcanvas","setGraph",graph,this);
        this.setDirty(true, true);
    }

    /**
     * returns the top level graph (in case there are subgraphs open on the canvas)
     *
     * @method getTopGraph
     * @return {LGraph} graph
     */
    getTopGraph() {
        if(this._graph_stack?.length)
            return this._graph_stack[0];
        return this.graph;
    }

    /**
     * opens a graph contained inside a node in the current graph
     *
     * @method openSubgraph
     * @param {LGraph} graph
     */
    openSubgraph(graph) {
        if (!graph) {
            throw new Error("graph cannot be null");
        }

        if (this.graph == graph) {
            throw new Error("graph cannot be the same");
        }

        this.clear();
        
        if (this.graph) {
            this._graph_stack ||= [];
            this._graph_stack.push(this.graph);
            // remember the parent view, restored by closeSubgraph
            this._view_stack ||= [];
            this._view_stack[this._graph_stack.length - 1] = { offset: [...this.ds.offset], scale: this.ds.scale };
        }

        var prev_graph = this.graph;
        var cbRet = this.processCallbackHandlers("onOpenSubgraph",{
            def_cb: this.onOpenSubgraph
        }, graph, prev_graph);

        graph.attachCanvas(this);
        this.checkPanels();
        
        this.setDirty(true, true);
        this._emit("subgraph-opened", { graph, parent: prev_graph });
    }

    /**
     * closes a subgraph contained inside a node
     *
     * @method closeSubgraph
     * @param {LGraph} assigns a graph
     */
    closeSubgraph() {
        if (!this._graph_stack || this._graph_stack.length == 0) {
            return;
        }
        if (this._clickConnection) this.cancelClickConnection();
        var subgraph_node = this.graph._subgraph_node;
        var prev_graph = this.graph;
        var graph = this._graph_stack.pop();
        var saved_view = this._view_stack?.[this._graph_stack.length];
        if (this._view_stack) this._view_stack.length = this._graph_stack.length;
        this.selected_nodes = {};
        this.highlighted_links = {};

        var cbRet = this.processCallbackHandlers("onCloseSubgraph",{
            def_cb: this.onCloseSubgraph
        }, graph, prev_graph, subgraph_node );

        graph.attachCanvas(this);
        // the edits made inside become the definition; other linked instances follow (one undo step)
        // (only after an edit: values that running nodes or promoted widgets wrote are not edits)
        if (subgraph_node?.commitDefinition && subgraph_node.graph && subgraph_node.subgraph.revision !== subgraph_node._definition_revision) {
            subgraph_node.commitDefinition();
        }
        this.setDirty(true, true);
        if (saved_view) {
            // back to where the user was before opening the subgraph
            this.ds.offset = [...saved_view.offset];
            this.ds.scale = saved_view.scale;
        } else if (subgraph_node) {
            this.centerOnNode(subgraph_node);
        }
        if (subgraph_node) {
            this.selectNodes([subgraph_node]);
        }
        this._emit("subgraph-closed", { graph, subgraph: prev_graph, node: subgraph_node ?? null });
    }

    /**
     * Leaves open subgraphs until `level` is shown (0: the root graph). Each one left commits its edits.
     * @param {number} level
     */
    closeSubgraphTo(level) {
        while ((this._graph_stack?.length ?? 0) > Math.max(0, level)) this.closeSubgraph();
    }

    /** breadcrumb segments, root first: {title, level} */
    getBreadcrumb() {
        const stack = this._graph_stack ?? [];
        if (!stack.length) return [];
        const graphs = [...stack, this.graph];
        return graphs.map((graph, level) => ({
            level,
            title: level === 0 ? (graph.extra?.title || "Root") : (graph._subgraph_node?.getTitle?.() ?? "Subgraph"),
        }));
    }

    /**
     * Draws the path of open subgraphs at the top (outer levels can be clicked) and keeps their
     * rectangles for getBreadcrumbAt.
     */
    drawBreadcrumb(ctx, color = "#AAA") {
        const segments = this.getBreadcrumb();
        this._breadcrumb_rects = [];
        if (!segments.length) return;
        const separator = "  \u203A  ";
        ctx.font = "24px Arial";
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        const width = (text) => ctx.measureText?.(text)?.width ?? text.length * 12;
        const parts = segments.map((segment) => ({ ...segment, w: width(segment.title) }));
        const sep = width(separator);
        const total = parts.reduce((sum, part) => sum + part.w, 0) + sep * (parts.length - 1);
        let x = Math.max(10, (this.cssWidth ?? 0) * 0.5 - total * 0.5);
        const y = 40;
        parts.forEach((part, index) => {
            const current = index === parts.length - 1;
            ctx.fillStyle = current ? color : "#888";
            ctx.fillText(part.title, x, y);
            if (!current) this._breadcrumb_rects.push({ level: part.level, rect: [x - 4, y - 26, part.w + 8, 34] });
            x += part.w;
            if (!current) {
                ctx.fillStyle = "#666";
                ctx.fillText(separator, x, y);
                x += sep;
            }
        });
    }

    /** @returns {number|null} the level of the breadcrumb segment at a canvas-relative CSS position */
    getBreadcrumbAt(x, y) {
        if (!this._graph_stack?.length) return null;
        for (const { level, rect } of this._breadcrumb_rects ?? []) {
            if (x >= rect[0] && x <= rect[0] + rect[2] && y >= rect[1] && y <= rect[1] + rect[3]) return level;
        }
        return null;
    }

    /**
     * returns the visually active graph (in case there are more in the stack)
     * @method getCurrentGraph
     * @return {LGraph} the active graph
     */
    getCurrentGraph() {
        return this.graph;
    }

    /**
     * assigns a canvas
     *
     * @method setCanvas
     * @param {Canvas} assigns a canvas (also accepts the ID of the element (not a selector)
     */
    setCanvas(canvas, skip_events) {

        if (canvas) {
            if (canvas.constructor === String) {
                canvas = document.getElementById(canvas);
                if (!canvas) {
                    throw new Error("Error creating LiteGraph canvas: Canvas not found");
                }
            }
        }

        if (canvas === this.canvas) {
            return;
        }

        if (this.canvas) {
            if (this._clickConnection) this.cancelClickConnection();
            this._forgetKeyboardPointer();
            // listeners belong to the old element: detach them before switching (or detaching)
            if (this._events_binded) {
                this.unbindEvents();
            }
            if (this.canvas.data === this) {
                delete this.canvas.data;
            }
        }

        this.canvas = canvas;
        this.ds.element = canvas;

        if (!canvas) {
            return;
        }

        // this.canvas.tabindex = "1000";
        canvas.classList.add("lgraphcanvas");
        canvas.data = this;
        // focusable, to receive key events (a <canvas> is not focusable by default)
        if (!canvas.hasAttribute?.("tabindex")) {
            canvas.tabIndex = 0;
        }

        // bg canvas: used for non changing stuff
        this.bgcanvas = document.createElement("canvas");
        this.bgcanvas.width = this.canvas.width;
        this.bgcanvas.height = this.canvas.height;

        if (canvas.getContext == null) {
            if (canvas.localName != "canvas") {
                throw new Error("Element supplied for LGraphCanvas must be a <canvas> element, you passed a "+canvas.localName);
            }
            throw new Error("This browser doesn't support Canvas");
        }

        var ctx = this.ctx = canvas.getContext("2d");
        if (ctx == null) {
            if (!canvas.webgl_enabled) {
                LiteGraph.log_info("This canvas seems to be WebGL, enabling WebGL renderer");
            }
            this.enableWebGL();
        }

        if (!skip_events) {
            
            this.bindEvents();
        }
    }

    // used in some events to capture them
    _doNothing(e) {
        LiteGraph.log_verbose("pointerevents: _doNothing "+e.type);
        e.preventDefault();
        return false;
    }

    _doReturnTrue(e) {
        e.preventDefault();
        return true;
    }

    /**
     * binds mouse, keyboard, touch and drag events to the canvas
     * @method bindEvents
     **/
    bindEvents() {
        if (this._events_binded) {
            LiteGraph.log_warn("LGraphCanvas: events already binded");
            return;
        }
        this._events_binded = true;
        var canvas = this.canvas;
        var ref_window = this.getCanvasWindow();
        var document = ref_window.document; // multiwindows

        LiteGraph.log_info("[lgraphcanvas]", "BINDing events", canvas, document);

        // Pointer
        // pointer and key handlers label the selection changes they cause (selection-changed reason)
        this._mousedown_callback = (e) => this.withSelectionReason("pointer", () => this.processMouseDown(e));
        this._mousemove_callback = this.processMouseMove.bind(this);
        this._mouseup_callback = (e) => this.withSelectionReason("pointer", () => this.processMouseUp(e));
        this._key_callback = (e) => this.withSelectionReason("keyboard", () => this.processKey(e));
        canvas.addEventListener("pointerdown", this._mousedown_callback); //, true);
        canvas.addEventListener("pointermove", this._mousemove_callback);
        canvas.addEventListener("pointerleave", this._forgetKeyboardPointer);
        canvas.addEventListener("pointerup", this._mouseup_callback); //, true);
        this._pointercancel_callback = this.processPointerCancel.bind(this);
        canvas.addEventListener("pointercancel", this._pointercancel_callback);
        canvas.addEventListener("contextmenu", this._doNothing);

        // Wheel
        canvas.addEventListener("wheel", this.processMouseWheel);

        // Keyboard
        canvas.addEventListener("keydown", this._key_callback);
        document.addEventListener("keyup", this._key_callback); // in document, otherwise it doesn't fire keyup
        canvas.addEventListener("blur", this._endSpacePan); // a space released elsewhere does not keep panning
        ref_window.addEventListener("blur", this._endSpacePan);

        // Drop
        canvas.addEventListener("dragover", this._doNothing, false);
        canvas.addEventListener("dragend", this._doNothing, false);
        canvas.addEventListener("drop", this.processDrop);
        canvas.addEventListener("dragenter", this._doReturnTrue, false);
    }

    /**
     * unbinds mouse events from the canvas
     * @method unbindEvents
     **/
    unbindEvents() {
        this._closeJump?.();
        this._heldMove?.finish();
        this.hideInteractiveTooltip?.(true);
        this.setGroupHoverTitle(null);
        if (!this._events_binded) {
            LiteGraph.log_warn("LGraphCanvas: no events binded");
            return;
        }
        this._events_binded = false;
        var canvas = this.canvas;
        var ref_window = this.getCanvasWindow();
        var document = ref_window.document;
        
        LiteGraph.log_info("[lgraphcanvas]", "UNbinding events", canvas, document);

        // Pointer
        canvas.removeEventListener("pointerdown", this._mousedown_callback); //, true);
        canvas.removeEventListener("pointermove", this._mousemove_callback);
        canvas.removeEventListener("pointerleave", this._forgetKeyboardPointer);
        canvas.removeEventListener("pointerup", this._mouseup_callback); //, true);
        canvas.removeEventListener("pointercancel", this._pointercancel_callback);
        this._restoreDocumentPointerListeners();
        canvas.removeEventListener("contextmenu", this._doNothing);

        // Wheel
        canvas.removeEventListener("wheel", this.processMouseWheel);

        // Keyboard
        canvas.removeEventListener("keydown", this._key_callback);
        document.removeEventListener("keyup", this._key_callback);
        canvas.removeEventListener("blur", this._endSpacePan);
        ref_window.removeEventListener("blur", this._endSpacePan);
        if (this._space_pan) this._endSpacePan();

        // Drop
        canvas.removeEventListener("dragover", this._doNothing, false);
        canvas.removeEventListener("dragend", this._doNothing, false);
        canvas.removeEventListener("drop", this.processDrop);
        canvas.removeEventListener("dragenter", this._doReturnTrue, false);

        this._mousedown_callback = null;

    }

    /**
     * Typed canvas events: link-drag-start, link-drag-end (outcome: connected, rejected, dropped,
     * cancelled), link-dropped-on-empty (cancelable: skip the default menu), subgraph-opened,
     * subgraph-closed, selection-changed, selection-copied, graph-text-dropped (cancelable: skip
     * opening the file), disposed. See LGraphEventTarget.
     */
    get events() {
        return this._events ??= new LGraphEventTarget(this, (error, event) =>
            LiteGraph.log_error("lgraphcanvas", "event listener failed", event.type, error));
    }

    _emit(type, detail, options) {
        return this._events?.has(type) ? this._events.dispatch(type, detail, options) : null;
    }

    /** a LinkConnector whose lifecycle events are canvas events */
    _createLinkConnector() {
        const connector = new LinkConnector();
        connector.onEvent = (type, detail) => this._emit(type, { ...detail, canvas: this });
        return connector;
    }

    // link-drag state, kept as fields for compatibility (see LinkConnector)
    get connecting_node() { return this.linkConnector?.node ?? null; }
    set connecting_node(value) { (this.linkConnector ??= this._createLinkConnector()).node = value; }
    get connecting_output() { return this.linkConnector?.output ?? null; }
    set connecting_output(value) { (this.linkConnector ??= this._createLinkConnector()).output = value; }
    get connecting_input() { return this.linkConnector?.input ?? null; }
    set connecting_input(value) { (this.linkConnector ??= this._createLinkConnector()).input = value; }
    get connecting_slot() { return this.linkConnector?.slot ?? -1; }
    set connecting_slot(value) { (this.linkConnector ??= this._createLinkConnector()).slot = value; }
    get connecting_pos() { return this.linkConnector?.pos ?? null; }
    set connecting_pos(value) { (this.linkConnector ??= this._createLinkConnector()).pos = value; }
    /** legacy multi-link move descriptor: {inputs: [{node, slot}]} or false */
    get connecting() {
        const inputs = this.linkConnector?.movingInputs;
        return inputs ? { inputs } : false;
    }
    set connecting(value) { (this.linkConnector ??= this._createLinkConnector()).movingInputs = value?.inputs ?? null; }

    /**
     * Resolves a node shape setting (shape constant or name) to a shape constant.
     * @param {number|string} shape - e.g. LiteGraph.BOX_SHAPE or "box"
     * @param {number} fallback - returned for unknown values
     */
    /**
     * The way an arrow slot points, as a unit vector: along the flow (into the node for an input,
     * out of it for an output). `dir` is where links attach (LiteGraph.UP/DOWN/LEFT/RIGHT); without one
     * the arrow points right, as in the slot rows.
     */
    static slotFlow(is_input, dir) {
        const out = { [LiteGraph.UP]: [0, -1], [LiteGraph.DOWN]: [0, 1], [LiteGraph.LEFT]: [-1, 0], [LiteGraph.RIGHT]: [1, 0] }[dir];
        if (!out) return [1, 0];
        return is_input ? [-out[0], -out[1]] : out;
    }

    /** adds an arrow path at pos pointing along flow (tip 8 ahead, base 4 behind, 12 wide) */
    static pathSlotArrow(ctx, pos, flow) {
        const [fx, fy] = flow;
        const tip = [pos[0] + fx * 8, pos[1] + fy * 8 + 0.5];
        const base = [pos[0] - fx * 4, pos[1] - fy * 4 + 0.5];
        ctx.moveTo(tip[0], tip[1]);
        ctx.lineTo(base[0] - fy * 6, base[1] + fx * 6);
        ctx.lineTo(base[0] + fy * 6, base[1] - fx * 6);
        ctx.closePath();
    }

    static resolveShape(shape, fallback) {
        if (typeof shape === "number" && shape > 0) return shape;
        const named = {
            box: LiteGraph.BOX_SHAPE,
            round: LiteGraph.ROUND_SHAPE,
            circle: LiteGraph.CIRCLE_SHAPE,
            card: LiteGraph.CARD_SHAPE,
        }[shape];
        return named ?? fallback;
    }

    /**
     * Clamps a number to a widget's optional min/max range.
     * @param {number} value
     * @param {{min?: number, max?: number}} [options]
     */
    static clampWidgetNumber(value, options) {
        if (options?.min != null && value < options.min) value = options.min;
        if (options?.max != null && value > options.max) value = options.max;
        return value;
    }

    static getFileExtension(url) {
        // const urlObj = new URL(url);
        // const path = urlObj.pathname;
        // const lastDotIndex = path.lastIndexOf(".");
        // if (lastDotIndex === -1) return "";
        // return path.slice(lastDotIndex + 1).toLowerCase();
        url = url ? url+"" : "";
        return url.slice((url.lastIndexOf(".") - 1 >>> 0) + 2).toLowerCase();
    }

    /**
     * this function allows to render the canvas using WebGL instead of Canvas2D
     * this is useful if you plant to render 3D objects inside your nodes, it uses litegl.js for webgl and canvas2DtoWebGL to emulate the Canvas2D calls in webGL
     * @method enableWebGL
     **/
    enableWebGL() {
        if (typeof GL === "undefined") {
            throw new Error("litegl.js must be included to use a WebGL canvas");
        }
        if (typeof enableWebGLCanvas === "undefined") {
            throw new Error("webglCanvas.js must be included to use this feature");
        }

        this.gl = this.ctx = enableWebGLCanvas(this.canvas);
        this.ctx.webgl = true;
        this.bgcanvas = this.canvas;
        this.bgctx = this.gl;
        this.canvas.webgl_enabled = true;

        /*
    GL.create({ canvas: this.bgcanvas });
    this.bgctx = enableWebGLCanvas( this.bgcanvas );
    window.gl = this.gl;
    */
    }

    /**
     * marks as dirty the canvas, this way it will be rendered again
     *
     * @class LGraphCanvas
     * @method setDirty
     * @param {bool} fgcanvas if the foreground canvas is dirty (the one containing the nodes)
     * @param {bool} bgcanvas if the background canvas is dirty (the one containing the wires)
     */
    setDirty(fgcanvas, bgcanvas) {
        if (fgcanvas) {
            this.dirty_canvas = true;
        }
        if (bgcanvas) {
            this.dirty_bgcanvas = true;
        }
    }

    /**
     * Used to attach the canvas in a popup
     *
     * @method getCanvasWindow
     * @return {window} returns the window where the canvas is attached (the DOM root node)
     */
    getCanvasWindow() {
        if (!this.canvas) {
            return window;
        }
        var doc = this.canvas.ownerDocument;
        return doc.defaultView ?? doc.parentWindow;
    }

    /**
     * starts rendering the content of the canvas when needed
     *
     * @method startRendering
     */
    startRendering() {
        if (this.is_rendering) {
            return;
        } // already rendering

        this.is_rendering = true;
        // each start gets its own loop token, so a stop followed by a quick restart
        // cannot leave the previous animation-frame chain running alongside the new one
        const loop = this._render_loop = {};
        renderFrame.call(this);

        function renderFrame() {
            if (this._render_loop !== loop || !this.is_rendering) {
                return;
            }
            if (!this.pause_rendering) {
                this.draw();
            }

            var window = this.getCanvasWindow();
            if (this.is_rendering && this._render_loop === loop) {
                this._render_frame_window = window;
                this._render_frame_id = window.requestAnimationFrame(renderFrame.bind(this));
            }
        }
    }

    /**
     * stops rendering the content of the canvas (to save resources)
     *
     * @method stopRendering
     */
    stopRendering() {
        this.is_rendering = false;
        this._render_loop = null;
        if (this._render_frame_id != null) {
            this._render_frame_window?.cancelAnimationFrame?.(this._render_frame_id);
            this._render_frame_id = null;
            this._render_frame_window = null;
        }
        /*
    if(this.rendering_timer_id)
    {
        clearInterval(this.rendering_timer_id);
        this.rendering_timer_id = null;
    }
    */
    }

    /**
     * Releases everything this canvas holds: stops the render loop, closes panels and the
     * search box, detaches the graph and unbinds all DOM listeners. The instance must not be
     * used afterwards. Safe to call more than once.
     * @method dispose
     */
    dispose() {
        if (this._disposed) {
            return;
        }
        this.stopRendering();
        this.hideMinimap();
        if (this.canvas && typeof document !== "undefined") {
            this.closePanels?.();
            this.search_box?.close?.(false);
        }
        this._emit("disposed", { canvas: this });
        if (this.graph) {
            this.setGraph(null, true);
        }
        this.setCanvas(null);
        this._graph_stack = null;
        this._view_stack = null;
        this.bgcanvas = null;
        this.bgctx = null;
        this.ctx = null;
        this.visible_nodes = [];
        this._disposed = true;
        if (LGraphCanvas.active_canvas === this) {
            LGraphCanvas.active_canvas = null;
        }
    }

    /** Commits the transaction opened for a widget gesture (see processMouseDown), if any. */
    _endWidgetTransaction() {
        const graph = this._widget_transaction;
        this._widget_transaction = null;
        if (graph?.isInTransaction) {
            graph.commitTransaction();
        }
    }

    /* LiteGraphCanvas input */

    // used to block future mouse events (because of im gui)
    blockClick() {
        this.block_click = true;
        this.last_mouseclick = 0;
    }

    processUserInputDown(e) {

        if(this.pointer_is_down && e.isPrimary !== undefined && !e.isPrimary) {
            this.userInput_isNotPrimary = true;
            // DBG("pointerevents: userInput_isNotPrimary start");
            LiteGraph.log_debug("lgraphcanvas","processUserInputDown","userInput_isNotPrimary",e);
        } else {
            this.userInput_isNotPrimary = false;
        }

        this.userInput_type = e.pointerType?e.pointerType:false;
        this.userInput_id = e.pointerId?e.pointerId:false;

        if (e.pointerType) {
            switch (e.pointerType) {
                case "mouse":
                    break;
                case "pen":
                    break;
                case "touch":
                    break;
                default:
                    LiteGraph.log_debug("pointerType unknown " + e.pointerType);
            }
        }

        if (e.button !== undefined) {
            this.userInput_button = e.button;
            LiteGraph.log_verbose("input button ",e.button);
            switch(e.button) {
                case -1: // no changes since last event
                case 0: // Left Mouse, Touch Contact, Pen contact
                case 1: // Middle Mouse
                case 2: // Right Mouse, Pen barrel button
                case 3: // X1 (back) Mouse
                case 4: // X2 (forward) Mouse
                case 5: // Pen eraser button
                default: // ?? move without touches
            }
        }
        if (e.buttons !== undefined) {
            this.userInput_button_s = e.buttons;
            LiteGraph.log_verbose("input button_S ",e.buttons);
        }

        this.userInput_touches = (e.changedTouches!==undefined && e.changedTouches.length!==undefined) ? e.changedTouches : false;
        if (this.userInput_touches && this.userInput_touches.length) {
            LiteGraph.log_debug("check multiTouches",e.changedTouches);
        }

        return this.processMouseDown(e);
    }

    processMouseDown(e) {
        // a pointer down on the canvas while the reconnect menu is open abandons the move
        this._pendingReconnect?.cancel();
        // and ends a moved link held while its release menu was open
        this._heldMove?.finish();

        if( this.set_canvas_dirty_on_mouse_event )
            this.dirty_canvas = true;

        if (!this.graph) {
            return;
        }

        this.adjustMouseEvent(e);
        this._lastPointerClient = [e.clientX, e.clientY];

        var ref_window = this.getCanvasWindow();
        LGraphCanvas.active_canvas = this;

        // processing mouseDown for all canvas ?

        var x = e.clientX;
        var y = e.clientY;
        LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "pointerId:"+e.pointerId+" which:"+e.which+" isPrimary:"+e.isPrimary+" :: x y "+x+" "+y,"previousClick",this.last_mouseclick,"diffTimeClick",(this.last_mouseclick?LiteGraph.getTime()-this.last_mouseclick:"notlast"),"userInput_isNotPrimary",this.userInput_isNotPrimary);
        LiteGraph.log_verbose("coordinates",x,y,this.viewport, "canvas coordinates", e.canvasX, e.canvasY);

        this.ds.viewport = this.viewport;
        var is_inside = !this.viewport || ( this.viewport && x >= this.viewport[0] && x < (this.viewport[0] + this.viewport[2]) && y >= this.viewport[1] && y < (this.viewport[1] + this.viewport[3]) );

        // move mouse move event to the window in case it drags outside of the canvas
        if(!this.options.skip_events) {
            this.canvas.removeEventListener("pointermove", this._mousemove_callback);
            ref_window.document.addEventListener("pointermove", this._mousemove_callback,true); // catch for the entire window
            ref_window.document.addEventListener("pointerup", this._mouseup_callback,true);
            ref_window.document.addEventListener("pointercancel", this._pointercancel_callback,true);
            this._pointer_document = ref_window.document;
        }

        if(!is_inside) {
            return;
        }

        // breadcrumb: a click on an outer level leaves the subgraphs down to it
        const crumb = this.getBreadcrumbAt(this.last_mouse_position[0], this.last_mouse_position[1]);
        if (crumb !== null && (e.isPrimary === undefined || e.isPrimary)) {
            this.closeSubgraphTo(crumb);
            return;
        }

        var node = this.graph.getNodeOnPos( e.canvasX, e.canvasY, this.visible_nodes, 5 );
        var skip_action = false;
        var now = LiteGraph.getTime();
        var is_primary = (e.isPrimary === undefined || e.isPrimary);
        // double click: two clicks (not drags) close in time and space
        if (is_primary) this._fixedPress = false;
        var is_double_click = is_primary && this.pointer.down(e, now).isDoubleClick;
        this.mouse[0] = e.clientX;
        this.mouse[1] = e.clientY;
        this.graph_mouse[0] = e.canvasX;
        this.graph_mouse[1] = e.canvasY;
        this.last_click_position = [this.mouse[0],this.mouse[1]];

        if (this.pointer_is_down && is_primary ) {
            this.pointer_is_double = true;
            LiteGraph.log_verbose("pointerevents: pointer_is_double start");
        }else{
            this.pointer_is_double = false;
        }
        this.pointer_is_down = true;
        this.canvas.focus();
        
        LiteGraph.ContextMenuClass.closeAll(ref_window);
        
        if (this._clickConnection && is_primary && e.button === 0 && !this._space_pan) {
            if (this._canCompleteClickConnection()) {
                this._pauseClickPreview?.();
                this._linkDragGesture();
                this.pointer.onClick = (event) => {
                    if (this._runClickConnectHandlers(event, false)) return;
                    this._dropLink(event);
                };
                this.pointer.onDoubleClick = (event) => {
                    if (this._runClickConnectHandlers(event, true)) return;
                    this._dropLink(event);
                };
                e.preventDefault();
                e.stopPropagation();
                return false;
            }
            this.cancelClickConnection();
        }

        // if (this.onMouse?.(e))
        //     return;

        // TAG callback graphrenderer event entrypoint
        var cbRet = this.processCallbackHandlers("onMouse",{
            def_cb: this.onMouse
        }, e );
        if(CallbackHandler.is(cbRet, false)){
            LiteGraph.log_info("lgraphcanvas", "processMouseDown", "callback prevents continue");
            return;
        }

        // zoomed out: a big overlaid group title, or a group's body (see getGroupFarDragTarget)
        const farGroup = e.which == 1 && !this.userInput_isNotPrimary && !this._space_pan && !e.ctrlKey && !this.read_only
            ? this.getGroupFarDragTarget(e.canvasX, e.canvasY, node) : null;

        // space held: a press pans the view, whatever is under the pointer
        if (e.which == 1 && !this.userInput_isNotPrimary && this._space_pan && this.allow_dragcanvas) {
            this.canvas.style.cursor = "grabbing";
            this._dragCanvasGesture(e, false);
        } else if (farGroup) {
            LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "zoomed-out group drag", farGroup);
            this.selectItem(farGroup, e.shiftKey);
            this._dragGroupGesture(farGroup, false);
        } else

        // left button mouse / single finger
        if (e.which == 1 && !this.userInput_isNotPrimary) {

            // Ctrl: a box selection, except on a group's title band, where it moves the group
            // without its nodes (the group drag reads Ctrl while moving)
            const ctrlGroup = e.ctrlKey && !node ? this.graph.getGroupOnPos(e.canvasX, e.canvasY) : null;
            const ctrlOnGroupTitle = ctrlGroup && this.isOverGroupTitle(ctrlGroup, e.canvasX, e.canvasY);
            if (e.ctrlKey && !ctrlOnGroupTitle) {
                LiteGraph.log_debug("lgraphcanvas", "processMouseDown","starting box selection");
                this.dragging_rectangle = new Float32Array(4);
                this.dragging_rectangle[0] = e.canvasX;
                this.dragging_rectangle[1] = e.canvasY;
                this.dragging_rectangle[2] = 1;
                this.dragging_rectangle[3] = 1;
                skip_action = true;
            }

            // clone node ALT dragging
            if (e.altKey && node && this.allow_interaction && !skip_action && !this.read_only &&
                (LiteGraph.alt_drag_do_clone_nodes ?? LiteGraph.settings?.get("LiteGraph.Canvas.AltDragClone") ?? true)) {
                LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "cloning node");
                let original_node = node;
                let cloned = node.clone();
                if (cloned) {
                    cloned.pos[0] += 5;
                    cloned.pos[1] += 5;
                }
                // the copy, its links and the drag are one undo step: the transaction ends with the gesture
                const cloneGraph = this.graph;
                let endsWithGesture = false;
                if (cloned) cloneGraph.beginTransaction("nodeClone");
                try {
                    if (cloned && this.graph.add(cloned,false,{doCalcSize: false})) {
                        node = cloned;

                        if (e.shiftKey && (LiteGraph.alt_shift_drag_connect_clone_with_input ?? LiteGraph.settings?.get("LiteGraph.Canvas.AltDragCloneKeepInputs") ?? true)) {
                            // process links
                            LiteGraph.log_verbose("lgraphcanvas", "processMouseDown", "altCloned",original_node,node);
                            if (original_node.inputs && original_node.inputs.length) {
                                // DBG("cycle original inputs",original_node.inputs);
                                for (var j = 0; j < original_node.inputs.length; ++j) {
                                    var input = original_node.inputs[j];
                                    if (!input || input.link == null) {
                                        // DBG EXCESS LiteGraph.log_verbose("lgraphcanvas", "processMouseDown", "alt drag cloning", "not input link",input);
                                        continue;
                                    }
                                    var ob_link = this.graph.links[input.link];
                                    if (!ob_link) {
                                        LiteGraph.log_warn("lgraphcanvas", "processMouseDown", "not graph link info for input",input,original_node);
                                        continue;
                                    }
                                    if (ob_link.type === LiteGraph.EVENT) {
                                        // TODO put a sequencer in the middle or implement multi input
                                        LiteGraph.log_info("lgraphcanvas", "processMouseDown", "alt drag cloning", "skip moving events",input);
                                        continue;
                                    }
                                    var source_node;
                                    if (ob_link.origin_id) {
                                        source_node = this.graph.getNodeById(ob_link.origin_id);
                                    }
                                    var target_node = node;
                                    if( source_node && target_node ) {
                                        LiteGraph.log_verbose("lgraphcanvas", "processMouseDown", "alt drag cloning", "connect newly created",source_node,target_node,ob_link);
                                        // DBG LiteGraph.log_info("connect cloned node",ob_link.origin_slot, target_node, ob_link.target_slot);
                                        source_node.connect(ob_link.origin_slot, target_node, ob_link.target_slot);
                                    }
                                }
                            }
                        }

                        skip_action = true;
                        if (!block_drag_node) {
                            if (this.allow_dragnodes) {
                                this._dragNodesGesture(node);
                                const endDrag = this.pointer.finally;
                                this.pointer.finally = (...args) => {
                                    try { endDrag?.(...args); } finally { if (cloneGraph.isInTransaction) cloneGraph.commitTransaction(); }
                                };
                                endsWithGesture = true;
                            }
                            if (!this.selected_nodes[node.id]) {
                                this.processNodeSelected(node, e);
                            }
                        }
                    }
                } finally {
                    if (cloned && !endsWithGesture) cloneGraph.commitTransaction();
                }
            }

            var clicking_canvas_bg = false;

            // when clicked on top of a node
            // and it is not interactive
            // or action skipped or read_only
            if (node && (this.allow_interaction || node.flags.allow_interaction) && !skip_action && !this.read_only) {
                LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "clicking on node");
                if (!this.live_mode && !LiteGraph.isPositionLocked(node)) {
                    this.bringToFront(node);
                } // if it wasn't selected?

                // not dragging mouse to connect two slots
                // interaction allowed, not collpased, not live_mode
                if ( this.allow_interaction && !this.connecting_node && !node.flags.collapsed && !this.live_mode ) {
                    const slotHit = node.getSlotInPosition(e.canvasX, e.canvasY, this._slotHitMargin(e));
                    // Search for corner for resize: a slot drawn over the corner comes first
                    if ( !skip_action && !slotHit &&
                        node.resizable !== false && !LiteGraph.isPositionLocked(node) &&
                        LiteGraph.isInsideRectangle(
                            e.canvasX,
                            e.canvasY,
                            node.pos[0] + node.size[0] - 9,
                            node.pos[1] + node.size[1] - 9,
                            18,
                            18,
                        )
                    ) {
                        LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "start resizing node");
                        this.graph.beforeChange();
                        this.resizing_node = node;
                        this.canvas.style.cursor = "se-resize";
                        skip_action = true;
                    } else {
                        // the slot under the pointer (LiteGraph.Canvas.SlotHitMargin around its drawing)
                        if (slotHit?.output) {
                            const i = slotHit.slot;
                            const output = slotHit.output;
                            this.linkConnector.startFromOutput(node, i);
                            LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "clicked on output slot", node, output);

                            if (LiteGraph.shift_click_do_break_link_from && !this._canClickConnect(e)) {
                                // break with shift
                                if (e.shiftKey) {
                                    node.disconnectOutput(i);
                                }
                            }else{
                                // move with shift: detach every link of this output and drag them together
                                if (e.shiftKey && this.linkConnector.moveOutputLinks(node, i, this._canClickConnect(e))) {
                                    LiteGraph.log_debug("lgraphcanvas","processMouseDown","moving links source slot",this.linkConnector.movingInputs);
                                    this.dirty_bgcanvas = true;
                                    skip_action = true;
                                }
                            }

                            if (is_double_click) {
                                // TAG callback node event entrypoint
                                node.processCallbackHandlers("onOutputDblClick",{
                                    def_cb: node.onOutputDblClick
                                }, i, e );
                            } else {
                                // TAG callback node event entrypoint
                                node.processCallbackHandlers("onOutputClick",{
                                    def_cb: node.onOutputClick
                                }, i, e );
                            }

                            skip_action = true;
                        }

                        if (slotHit?.input) {
                            const i = slotHit.slot;
                            const input = slotHit.input;
                            LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "clicked on input slot", node, input);
                            if (is_double_click) {
                                // TAG callback node event entrypoint
                                node.processCallbackHandlers("onInputDblClick",{
                                    def_cb: node.onInputDblClick
                                }, i, e );
                            } else {
                                // TAG callback node event entrypoint
                                node.processCallbackHandlers("onInputClick",{
                                    def_cb: node.onInputClick
                                }, i, e );
                            }

                            if (input.link !== null) {
                                var link_info = this.graph.links[
                                    input.link
                                ]; // before disconnecting
                                const breakOnClick = LiteGraph.click_do_break_link_to && !(e.shiftKey && this._canClickConnect(e));
                                if (breakOnClick) {
                                    node.disconnectInput(i);
                                    this.dirty_bgcanvas = true;
                                    skip_action = true;
                                }

                                if (
                                    // this.allow_reconnect_links ||
                                    // this.move_destination_link_without_shift ||
                                    e.shiftKey
                                ) {
                                    if (!breakOnClick) {
                                        // detach and drag it from its origin; cancelling restores it
                                        // a Shift move asks what to do when dropped (LiteGraph.Canvas.ReconnectChoice)
                                        if (this.linkConnector.moveInputLink(node, i, this._canClickConnect(e))) this.linkConnector.askOnDrop = true;
                                    } else if (this.graph._nodes_by_id[link_info.origin_id]) {
                                        this.linkConnector.startFromOutput(this.graph._nodes_by_id[link_info.origin_id], link_info.origin_slot);
                                    }
                                    LiteGraph.log_debug("lgraphcanvas","processMouseDown","moving link destination slot",this.connecting_node,this.connecting_slot,this.connecting_output,this.connecting_pos);
                                    this.dirty_bgcanvas = true;
                                    skip_action = true;
                                }
                            }

                            if (!skip_action) {
                                // connect from in to out, from to to from
                                this.linkConnector.startFromInput(node, i);

                                this.dirty_bgcanvas = true;
                                skip_action = true;
                            }
                        }

                        // a link drag started on a slot is a pointer gesture
                        if (this.linkConnector.isConnecting) this._linkDragGesture({ latchOnClick: this._canClickConnect(e) });
                    } // not resizing
                }

                // it wasn't clicked on the links boxes, nor on slots
                if (!skip_action) {
                    LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "check clicked on node", node);
                    var block_drag_node = false;
                    var pos = [e.canvasX - node.pos[0], e.canvasY - node.pos[1]];

                    // title buttons: a click runs the button, the press does not drag the node
                    const titleButton = !node.flags.collapsed && pos[1] < 0 ? this.getNodeTitleButtonAt(node, pos[0], pos[1]) : null;
                    if (titleButton) {
                        this.pointer.onClick = (ev) => this.clickNodeTitleButton(node, titleButton, ev);
                        block_drag_node = true;
                    }

                    // widgets: a whole widget gesture (click, or drag until pointer up) is one undo step
                    const widgetGraph = this.graph;
                    widgetGraph.beginTransaction("widgetChanged");
                    var widget;
                    try {
                        widget = this.processNodeWidgets( node, this.graph_mouse, e );
                    } catch (error) {
                        widgetGraph.commitTransaction();
                        throw error;
                    }
                    if (widget) {
                        block_drag_node = true;
                        this.node_widget = [node, widget];
                        this._widget_transaction = widgetGraph;
                    } else {
                        widgetGraph.commitTransaction();
                    }

                    let cbRet = null;

                    // double clicking
                    const titleMode = node.title_mode ?? node.constructor.title_mode;
                    const titleRight = node.subgraph && !node.skip_subgraph_button ? node.size[0] - LiteGraph.NODE_TITLE_HEIGHT : node.size[0];
                    const overTitle = !node.flags.collapsed && titleMode !== LiteGraph.NO_TITLE && !titleButton &&
                        pos[1] >= -LiteGraph.NODE_TITLE_HEIGHT && pos[1] < 0 &&
                        pos[0] >= LiteGraph.NODE_TITLE_HEIGHT && pos[0] < titleRight;
                    if (this.allow_interaction && is_double_click && overTitle && !widget && !this.live_mode) {
                        this.renameNodes([node], e);
                        block_drag_node = true;
                    } else if (this.allow_interaction && is_double_click && this.selected_nodes[node.id] && !widget && !titleButton) {
                        LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "double clicked on node", node);
                        // TAG callback node event entrypoint
                        cbRet = node.processCallbackHandlers("onDblClick",{
                            def_cb: node.onDblClick
                        }, e, pos, this );
                        if ( CallbackHandler.handledAt("onDblClick", cbRet) ) {
                            LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "dragging blocked by onDblClick", cbRet);
                        }else{
                            this.processNodeDblClicked(node);
                        }
                        block_drag_node = true;
                    }

                    // TAG callback node event entrypoint
                    cbRet = node.processCallbackHandlers("onMouseDown",{
                        def_cb: node.onMouseDown
                    }, e, pos, this );
                    
                    // if do not capture mouse
                    if ( CallbackHandler.handledAt("onMouseDown", cbRet) ) {
                        LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "dragging blocked by onMouseDownCbRet", cbRet);
                        block_drag_node = true;
                    } else {
                        // open subgraph button
                        if(node.subgraph && !node.skip_subgraph_button) {
                            LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "clicked on subgraph");
                            if ( !node.flags.collapsed && pos[0] > node.size[0] - LiteGraph.NODE_TITLE_HEIGHT && pos[1] < 0 ) {
                                setTimeout(() => {
                                    this.openSubgraph(node.subgraph);
                                }, 10);
                            }
                        }

                        if (this.live_mode) {
                            clicking_canvas_bg = true;
                            block_drag_node = true;
                        }
                    }

                    if (!block_drag_node) {
                        // a press on a selected node keeps the selection, so a drag moves all of it;
                        // a click (no drag) then applies the usual selection change
                        const keepSelection = this.allow_dragnodes && node.is_selected;
                        if (this.allow_dragnodes) {
                            LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "started dragging",node);
                            this._dragNodesGesture(node, keepSelection ? e : null);
                        }
                        if (!keepSelection) this.processNodeSelected(node, e);
                    } else {
                        /**
                         * Don't call the function if the block is already selected.
                         * Otherwise, it could cause the block to be unselected while its panel is open.
                         */
                        if (!node.is_selected){
                            LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "node selected",node);
                            this.processNodeSelected(node, e);
                        }
                    }

                    this.dirty_canvas = true;
                }
            } else { // clicked outside of nodes
                LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "clicked outside nodes");

                // Overlays are drawn above wires, but behind nodes.
                if (!skip_action && !this.read_only && this._hooks?.press?.some(h => h.kind === "overlay")) {
                    skip_action = this._runPressHandlers({ kind: "overlay", pos: [e.canvasX, e.canvasY] }, e, is_double_click);
                }

                // reroutes: extensions first (addPressHandler "reroute"), then the basic gesture
                const reroute = !skip_action && !this.read_only ? this.graph.getRerouteOnPos?.(e.canvasX, e.canvasY, this._rerouteHitRadius(), this._hiddenReroutes) : null;
                if (reroute) {
                    const hit = { kind: "reroute", reroute, pos: [e.canvasX, e.canvasY] };
                    if (!this._runPressHandlers(hit, e, is_double_click)) this._basicReroutePress(reroute, e, is_double_click);
                    skip_action = true;
                }

                if (!skip_action && !this.read_only) {

                    // a link's centre marker or the wire itself: extensions first, then the basic gesture
                    const hit = this.hitTest(e.canvasX, e.canvasY);
                    if ((hit.kind === "marker" || hit.kind === "wire") &&
                        (this._runPressHandlers(hit, e, is_double_click) || this._basicWirePress(hit, e, is_double_click))) {
                        LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "clicked on link", hit.link);
                        this.over_link_center = null; // clear tooltip
                        skip_action = true;
                    }
                }

                // empty canvas or a group body: extensions first (addPressHandler "canvas")
                if (!skip_action && !this.read_only && this._hooks?.press?.some(h => h.kind === "canvas")) {
                    const group = this.graph.getGroupOnPos(e.canvasX, e.canvasY) ?? null;
                    skip_action = this._runPressHandlers({ kind: "canvas", pos: [e.canvasX, e.canvasY], group }, e, is_double_click);
                }

                if (!skip_action) {

                    // search for mouseDown on GROUPS
                    this.selected_group = this.graph.getGroupOnPos( e.canvasX, e.canvasY );
                    this.selected_group_resizing = false;
                    if (this.selected_group && !this.read_only ) {
                        LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "clicked on group", this.selected_group);
                        if (e.ctrlKey) {
                            this.dragging_rectangle = null;
                        }

                        const toggleRect = this.getGroupToggleRect(this.selected_group);
                        if (toggleRect && LiteGraph.isInsideRectangle(e.canvasX, e.canvasY, ...toggleRect)) {
                            const group = this.selected_group;
                            this.selected_group = null;
                            this.pointer.onClick = () => {
                                this.selectItem(group);
                                LiteGraph.ContextMenu(this.getGroupMenuOptions(group), { title: "Group", extra: group, event: e });
                            };
                            skip_action = true;
                        } else {
                            const group = this.selected_group;
                            const onTitle = this.isOverGroupTitle(group, e.canvasX, e.canvasY);
                            // clicking the title band selects the group (shift/ctrl adds to the selection)
                            if (onTitle) {
                                this.selectItem(group, e.shiftKey || e.ctrlKey);
                            }
                            const dist = LiteGraph.distance( [e.canvasX, e.canvasY], [ group.pos[0] + group.size[0], group.pos[1] + group.size[1] ] );
                            const resizing = dist * this.ds.scale < (this.options.groups_triangle_handler_size ?? 15);
                            if (resizing || this.groupPressMoves(group, e, onTitle)) {
                                this._dragGroupGesture(group, resizing);
                            } else {
                                // the body pans the view (LiteGraph.Group.BodyDrag "pan"), as empty canvas does
                                this.selected_group = null;
                            }
                        }
                    }

                    if (!skip_action && is_double_click && !this.read_only && this.allow_searchbox) {
                        LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "showing search box");
                        this.showSearchBox(e);
                        e.preventDefault();
                        e.stopPropagation();
                    }

                    LiteGraph.log_debug("DEBUG canvas click is_double_click,this.allow_searchbox",is_double_click,this.allow_searchbox);
                    clicking_canvas_bg = true;
                }
            }

            if (!skip_action && clicking_canvas_bg && this.allow_dragcanvas) {
                LiteGraph.log_debug("lgraphcanvas", "processMouseDown", "dragging_canvas start");
                this._dragCanvasGesture(e, true);
            }

        } else if (e.which == 2) {
            // middle button

            if (LiteGraph.middle_click_slot_add_default_node) {
                if (node && this.allow_interaction && !skip_action && !this.read_only) {
                    // not dragging mouse to connect two slots
                    if (
                        !this.connecting_node &&
                        !node.flags.collapsed &&
                        !this.live_mode
                    ) {
                        var mClikSlot = false;
                        var mClikSlot_index = false;
                        var mClikSlot_isOut = false;
                        const slotHit = node.getSlotInPosition(e.canvasX, e.canvasY, this._slotHitMargin(e));
                        if (slotHit) {
                            mClikSlot = slotHit.output ?? slotHit.input;
                            mClikSlot_index = slotHit.slot;
                            mClikSlot_isOut = !!slotHit.output;
                        }
                        LiteGraph.log_verbose("middleClickSlots? "+mClikSlot+" & "+(mClikSlot_index!==false));
                        if (mClikSlot && mClikSlot_index!==false) {

                            var alphaPosY = 0.5-((mClikSlot_index+1)/((mClikSlot_isOut?node.outputs.length:node.inputs.length)));
                            var node_bounding = node.getBounding();
                            // estimate a position: this is a bad semi-bad-working mess .. REFACTOR with a correct autoplacement that knows about the others slots and nodes
                            var posRef = [
                                (!mClikSlot_isOut?node_bounding[0]:node_bounding[0]+node_bounding[2]),// + node_bounding[0]/this.canvas.width*150
                                e.canvasY-80,// + node_bounding[0]/this.canvas.width*66 // vertical "derive"
                            ];
                            const links = this._slotInsertionLinks(mClikSlot_isOut ? { output: mClikSlot } : { input: mClikSlot });
                            if (!this._showSlotInsertion(links, e)) this.createDefaultNodeForSlot({
                                nodeFrom: !mClikSlot_isOut?null:node,
                                slotFrom: !mClikSlot_isOut?null:mClikSlot_index,
                                nodeTo: !mClikSlot_isOut?node:null,
                                slotTo: !mClikSlot_isOut?mClikSlot_index:null,
                                position: posRef, // ,e: e
                                nodeType: "AUTO", // nodeNewType
                                posAdd: [!mClikSlot_isOut?-30:30, -alphaPosY*130], // -alphaPosY*30]
                                posSizeFix: [!mClikSlot_isOut?-1:0, 0], // -alphaPosY*2*/
                            });

                        }
                    }
                }
            } else if (!skip_action && this.allow_dragcanvas) {
                LiteGraph.log_verbose("pointerevents: dragging_canvas start from middle button");
                this._dragCanvasGesture(e, false);
            }


        } else if (e.which == 3 || (LiteGraph.two_fingers_opens_menu && this.userInput_isNotPrimary)) {

            // right button
            if (this.allow_interaction && !skip_action && !this.read_only) {

                this._openPointerContextMenu(node, e);
            }

        }

        // TODO
        // if(this.node_selected != prev_selected)
        //	this.onNodeSelectionChange(this.node_selected);

        this.last_mouse[0] = e.clientX;
        this.last_mouse[1] = e.clientY;
        this.last_mouseclick = LiteGraph.getTime();
        this.last_mouse_dragging = true;

        /*
        if( (this.dirty_canvas || this.dirty_bgcanvas) && this.rendering_timer_id == null)
            this.draw();
        */

        if (this._fixedPress) this.setDirty(true, true);
        else this.graph.change();

        // this is to ensure to defocus(blur) if a text input element is on focus
        if (
            !ref_window.document.activeElement ||
            (   ref_window.document.activeElement.nodeName.toLowerCase() != "input"
                && ref_window.document.activeElement.nodeName.toLowerCase() != "textarea"
            )
        ) {
            e.preventDefault();
        }
        e.stopPropagation();
        // TAG callback graphrenderer event entrypoint
        this.processCallbackHandlers("onMouseDown",{
            def_cb: this.onMouseDown
        }, e );
        return false;
    }

    /**
     * Called when a mouse move event has to be processed
     * @method processMouseMove
     **/
    processMouseMove(e) {
        if (this.autoresize) {
            this.resize(); // ? really ? every mouse move ? TODO move this
        }

        if( this.set_canvas_dirty_on_mouse_event ){
            this.dirty_canvas = true;
        }

        if (!this.graph) {
            LiteGraph.log_warn("lgraphcanvas", "processMouseMove", "no canvas ref");
            return;
        }

        LGraphCanvas.active_canvas = this;
        this.adjustMouseEvent(e);
        this._lastPointerClient = [e.clientX, e.clientY];
        if (this._clickConnection && !this._canCompleteClickConnection()) this.cancelClickConnection();
        if (e.isPrimary !== false) this.pointer.move(e);
        var mouse = [e.clientX, e.clientY];
        this.mouse[0] = mouse[0];
        this.mouse[1] = mouse[1];
        var delta = [
            mouse[0] - this.last_mouse[0],
            mouse[1] - this.last_mouse[1],
        ];
        this.last_mouse = mouse;
        this.graph_mouse[0] = e.canvasX;
        this.graph_mouse[1] = e.canvasY;

        // a gesture with handlers (see CanvasPointer) was handled by pointer.move above
        if (this.pointer.isDown && this.pointer.hasHandlers) {
            return;
        }
        if (this._clickConnection && e.isPrimary !== false) {
            if (this._space_pan && this.allow_dragcanvas) this.panViewport(delta[0], delta[1]);
            this._trackClickPreview(e);
            e.preventDefault();
            return;
        }

        // DBG EXCESS LiteGraph.log_verbose("pointerevents: processMouseMove "+e.pointerId+" "+e.isPrimary);

        // TODO CHECK ensure block_click should prevent all following 
        if(this.block_click) {
            LiteGraph.log_verbose("lgraphcanvas", "processMouseMove", "block_click");
            e.preventDefault();
            return false;
        }

        if (this.over_widget || this.over_slot) this.dirty_canvas = true;
        this.over_slot = null;
        this.over_widget = false; // will set again later on here

        e.dragging = this.last_mouse_dragging;

        // pass event to active widget (previously)clicked
        if (this.node_widget) {
            this.processNodeWidgets(
                this.node_widget[0],
                this.graph_mouse,
                e,
                this.node_widget[1],
            );
            this.dirty_canvas = true;
        }

        // get node over
        var node = this.graph.getNodeOnPos(e.canvasX,e.canvasY,this.visible_nodes);
        this.over_node = node;
        const group = !node && !e.buttons && this._groupSetting("TitleTooltip", true) && this.graph.getGroupOnPos(e.canvasX, e.canvasY);
        this.setGroupHoverTitle(group && this.isOverGroupTitle(group, e.canvasX, e.canvasY) ? group.title : null);
        
        if (this.dragging_rectangle) {
            LiteGraph.log_verbose("lgraphcanvas", "processMouseMove", "making rectangle");
            this.dragging_rectangle[2] = e.canvasX - this.dragging_rectangle[0];
            this.dragging_rectangle[3] = e.canvasY - this.dragging_rectangle[1];
            this.dirty_canvas = true;
        } else if (this.selected_group && !this.read_only) {
            // moving/resizing a group
            if (this.selected_group_resizing) {
                LiteGraph.log_verbose("lgraphcanvas", "processMouseMove", "resizing group");
                this.selected_group.size = [
                    e.canvasX - this.selected_group.pos[0],
                    e.canvasY - this.selected_group.pos[1],
                ];
            } else {
                LiteGraph.log_verbose("lgraphcanvas", "processMouseMove", "dragging group");
                var deltax = delta[0] / this.ds.scale;
                var deltay = delta[1] / this.ds.scale;
                this.selected_group.move(deltax, deltay, e.ctrlKey, true);
                if (this.selected_group._nodes.length) {
                    this.dirty_canvas = true;
                }
                if(deltax || deltay){
                    this.processCallbackHandlers("onGroupMoving",{
                        def_cb: this.onGroupMoving
                    }, this.selected_group, deltax, deltay );
                }
            }
            this.dirty_bgcanvas = true;
        } else if (this.dragging_canvas) {
            LiteGraph.log_verbose("lgraphcanvas", "processMouseMove", "dragging_canvas");
            this.ds.offset[0] += delta[0] / this.ds.scale;
            this.ds.offset[1] += delta[1] / this.ds.scale;
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        } else if ((this.allow_interaction || (node && node.flags.allow_interaction)) && !this.read_only) {
            if (this.connecting_node) {
                this.dirty_canvas = true;
            }

            // remove mouseover flag
            for (let i = 0, l = this.graph._nodes.length; i < l; ++i) {
                if (this.graph._nodes[i].mouseOver && node != this.graph._nodes[i] ) {
                    // mouse leave
                    this.graph._nodes[i].mouseOver = false;
                    if (this.node_over) {
                        // TAG callback node event entrypoint
                        this.node_over.processCallbackHandlers("onMouseLeave",{
                            def_cb: this.node_over.onMouseLeave
                        }, e );
                    }
                    this.node_over = null;
                    this.dirty_canvas = true;
                }
            }

            // mouse over a node
            if (node) {
                // a reroute's hover card ends when the pointer reaches a node
                if (this.over_link_reroute) { this.over_link_reroute = null; this.over_link_center = null; this.dirty_canvas = true; }
                if (this.over_reroute) { this.over_reroute = null; this.dirty_canvas = true; this.dirty_bgcanvas = true; }

                if(node.redraw_on_mouse)
                    this.dirty_canvas = true;

                // this.canvas.style.cursor = "move";
                if (!node.mouseOver) {
                    // mouse enter
                    node.mouseOver = true;
                    this.node_over = node;
                    this.dirty_canvas = true;
                    // TAG callback node event entrypoint
                    node.processCallbackHandlers("onMouseEnter",{
                        def_cb: node.onMouseEnter
                    }, e );
                }

                // in case the node wants to do something
                // TAG callback node event entrypoint
                node.processCallbackHandlers("onMouseMove",{
                    def_cb: node.onMouseMove
                }, e, [e.canvasX - node.pos[0], e.canvasY - node.pos[1]], this );

                // TODO replace processNodeWidgets for dedicated method to just checking overing: implement int processNodeWidgets too
                var widgetOver = this.processNodeWidgets(node, this.graph_mouse, null, null, true);
                if (widgetOver || this.widgetDetail() === "overview") this.dirty_canvas = true;
                if (widgetOver){
                    this.over_widget = widgetOver;
                }

                if (!node.flags?.collapsed && !this.connecting_node && !this.node_dragged && !this.node_widget && !this.live_mode) {
                    const hit = node.getSlotInPosition(e.canvasX, e.canvasY, this._slotHitMargin(e));
                    if (hit) {
                        this.over_slot = { node, ...hit };
                        this.dirty_canvas = true;
                    }
                }

                // if dragging a link: highlight the slot it would connect to
                if (this.connecting_node) {
                    this._updateLinkDragHighlight(node, e.canvasX, e.canvasY);
                }

                // Search for corner
                if (this.canvas) {
                    if (
                        LiteGraph.isInsideRectangle(
                            e.canvasX,
                            e.canvasY,
                            node.pos[0] + node.size[0] - 5,
                            node.pos[1] + node.size[1] - 5,
                            5,
                            5,
                        )
                    ) {
                        this.canvas.style.cursor = "se-resize";
                    } else {
                        this.canvas.style.cursor = "crosshair";
                    }
                }
            } else { // not over a node
                if (this.connecting_node && (this._highlight_input || this._highlight_output)) this.clearSlotHighlights();

                // search for link connector
                var over_link = null;
                for (let i = 0; i < this.visible_links.length; ++i) {
                    var link = this.visible_links[i];
                    var center = link._pos;
                    if (
                        !center || link._markerHidden ||
                        e.canvasX < center[0] - 4 ||
                        e.canvasX > center[0] + 4 ||
                        e.canvasY < center[1] - 4 ||
                        e.canvasY > center[1] + 4
                    ) {
                        continue;
                    }
                    over_link = link;
                    break;
                }
                // the reroute under the pointer (over_reroute: for renderers and overlays)
                const hovered = !over_link && this.graph?.reroutes?.size && !this.linkConnector?.isConnecting
                    ? this.graph.getRerouteOnPos(e.canvasX, e.canvasY, this._rerouteHitRadius(), this._hiddenReroutes) : null;
                if ((hovered || null) !== this.over_reroute) {
                    this.over_reroute = hovered || null;
                    this.dirty_canvas = true;
                    // reroutes and links are drawn on the background: redraw it when something draws the hover
                    if (this._hooks?.rerouteRenderer?.length || this._hooks?.overlay?.length) this.dirty_bgcanvas = true;
                }
                // a reroute shows the card of the link through it, as a link's centre marker does
                // (LiteGraph.Canvas.Reroute.HoverCard)
                let overReroute = null;
                if (hovered && LiteGraph.settings?.get?.("LiteGraph.Canvas.Reroute.HoverCard") !== false) {
                    overReroute = hovered;
                    const id = overReroute && this.graph.getRerouteLinkIds().get(overReroute.id)?.[0];
                    over_link = id !== undefined && id !== null ? this.graph.links[id] ?? null : null;
                    if (!over_link) overReroute = null;
                }
                if( over_link != this.over_link_center || overReroute != this.over_link_reroute ) {
                    this.over_link_center = over_link;
                    this.over_link_reroute = overReroute;
                    this.dirty_canvas = true;
                }

                if (this.canvas) {
                    this.canvas.style.cursor = "";
                }
            } // end

            // send event to node if capturing input (used with widgets that allow drag outside of the area of the node)
            if ( this.node_capturing_input && this.node_capturing_input != node ) {
                // TAG callback node event entrypoint
                this.node_capturing_input.processCallbackHandlers("onMouseMove",{
                    def_cb: this.node_capturing_input.onMouseMove
                }, e,[e.canvasX - this.node_capturing_input.pos[0],e.canvasY - this.node_capturing_input.pos[1]], this );
            }

            // node being dragged
            if (this.node_dragged && !this.live_mode) {
                LiteGraph.log_verbose("lgraphcanvas", "processMouseMove", "draggin!",this.selected_nodes);
                for (let i in this.selected_nodes) {
                    let n = this.selected_nodes[i];
                    if (LiteGraph.isPositionLocked(n)) continue; // pinned nodes keep their position
                    let off = [delta[0] / this.ds.scale, delta[1] / this.ds.scale];
                    n.pos[0] += off[0];
                    n.pos[1] += off[1];
                    if (!n.is_selected) this.processNodeSelected(n, e);
                    // Don't call the function if the block is already selected. Otherwise, it could cause the block to be unselected while dragging.
                    n.processCallbackHandlers("onDrag",{
                        def_cb: n.onDrag
                    }, off );
                }

                this.dirty_canvas = true;
                this.dirty_bgcanvas = true;
            }

            if (this.resizing_node && !this.live_mode) {
                // convert mouse to node space
                var desired_size = [ e.canvasX - this.resizing_node.pos[0], e.canvasY - this.resizing_node.pos[1] ];
                var min_size = this.free_resize?(this.node_min_size ?? LiteGraph.NODE_MIN_SIZE):this.resizing_node.computeSize(); //this.resizing_node.size_basic; // .computeSize();
                desired_size[0] = Math.max( min_size[0], desired_size[0] );
                desired_size[1] = Math.max( min_size[1], desired_size[1] );
                const limit = this.resizing_node.getMinResize?.();
                if (limit) {
                    desired_size[0] = Math.max(limit[0], desired_size[0]);
                    desired_size[1] = Math.max(limit[1], desired_size[1]);
                }
                this.resizing_node.setSize( desired_size );

                this.canvas.style.cursor = "se-resize";
                this.dirty_canvas = true;
                this.dirty_bgcanvas = true;
            }
        }else{
            if(this.read_only){
                LiteGraph.log_verbose("lgraphcanvas", "processMouseMove", "canvas is read only", this);
            }else{
                // interaction not allowed
                LiteGraph.log_verbose("lgraphcanvas", "processMouseMove", "interaction not allowed (nor canvas and node)", this.allow_interaction, node.flags);
            } 
        }

        e.preventDefault();
        return false;
    }

    /**
     * Called when a mouse up event has to be processed
     * @method processMouseUp
     **/
    processMouseUp(e) {

        var is_primary = ( e.isPrimary === undefined || e.isPrimary );

        // early exit for extra pointer
        if(!is_primary) {
            /* e.stopPropagation();
            e.preventDefault();*/
            LiteGraph.log_verbose("pointerevents: processMouseUp pointerN_stop "+e.pointerId+" "+e.isPrimary);
            return false;
        }

        LiteGraph.log_verbose("pointerevents: processMouseUp "+e.pointerId+" "+e.isPrimary+" :: "+e.clientX+" "+e.clientY);

        if( this.set_canvas_dirty_on_mouse_event )
            this.dirty_canvas = true;

        if (!this.graph){
            LiteGraph.log_warn("lgraphcanvas", "processMouseUp", "has not graph", this);
            return;
        }

        var window = this.getCanvasWindow();
        var document = window.document;
        LGraphCanvas.active_canvas = this;

        // restore the mousemove event back to the canvas
        if(!this.options.skip_events) {
            LiteGraph.log_verbose("pointerevents: processMouseUp restoreEventListener");
            this._restoreDocumentPointerListeners(document);
        }

        this.adjustMouseEvent(e);
        var now = LiteGraph.getTime();
        e.click_time = now - this.last_mouseclick;
        // a click must not have moved beyond the drift tolerance (time alone misreads quick drags)
        const gesture = is_primary ? this.pointer.up(e, now) : { isClick: false, dragged: false };
        e.is_click = gesture.isClick;
        this.last_mouse_dragging = false;
        this.last_click_position = null;

        if(this.block_click) {
            LiteGraph.log_verbose("pointerevents: processMouseUp block_clicks");
            this.block_click = false; // used to avoid sending twice a click in a immediate button
        }

        LiteGraph.log_debug("pointerevents: processMouseUp which: "+e.which);

        if (e.which == 1) {

            if( this.node_widget ) {
                try {
                    this.processNodeWidgets( this.node_widget[0], this.graph_mouse, e );
                } finally {
                    this._endWidgetTransaction();
                }
            }

            // left button
            this.node_widget = null;

            // reroute drags are pointer gestures (see _dragRerouteGesture)
            if (this.selected_group) {
                var diffx =
                    this.selected_group.pos[0] -
                    Math.round(this.selected_group.pos[0]);
                var diffy =
                    this.selected_group.pos[1] -
                    Math.round(this.selected_group.pos[1]);
                this.selected_group.move(diffx, diffy, e.ctrlKey, true);
                this.selected_group.pos[0] = Math.round(this.selected_group.pos[0]);
                this.selected_group.pos[1] = Math.round(this.selected_group.pos[1]);
                if (this.selected_group._nodes.length) {
                    this.dirty_canvas = true;
                }
                
                this.selected_group.recomputeInsideNodes();

                if(this.selected_group_resizing){
                    this.processCallbackHandlers("onGroupResized",{
                        def_cb: this.onGroupResized
                    }, this.selected_group );
                    this.graph.onGraphChanged({action: "groupResize", doSave: true});
                    this.graph.afterChange(); // this.selected_group
                }else{
                    // diffx/diffy is only the rounding of the final position: a drag is a move too
                    if(gesture.dragged || diffx || diffy){
                        this.processCallbackHandlers("onGroupMoved",{
                            def_cb: this.onGroupMoved
                        }, this.selected_group );
                        this.graph.onGraphChanged({action: "groupMove", doSave: true});
                        this.graph.afterChange(); // this.selected_group
                    }
                }
                this.selected_group = null;
            }
            this.selected_group_resizing = false;

            var node = this.graph.getNodeOnPos(
                e.canvasX,
                e.canvasY,
                this.visible_nodes,
            );

            if (this.dragging_rectangle) {
                if (this.graph) {
                    var nodes = this.graph._nodes;
                    var node_bounding = new Float32Array(4);

                    // compute bounding and flip if left to right
                    var w = Math.abs(this.dragging_rectangle[2]);
                    var h = Math.abs(this.dragging_rectangle[3]);
                    var startx =
                        this.dragging_rectangle[2] < 0
                            ? this.dragging_rectangle[0] - w
                            : this.dragging_rectangle[0];
                    var starty =
                        this.dragging_rectangle[3] < 0
                            ? this.dragging_rectangle[1] - h
                            : this.dragging_rectangle[1];
                    this.dragging_rectangle[0] = startx;
                    this.dragging_rectangle[1] = starty;
                    this.dragging_rectangle[2] = w;
                    this.dragging_rectangle[3] = h;

                    const handled = this._runHooks("boxSelection", h => h.handler(this.dragging_rectangle, e));
                    if (!handled && (!node || (w > 10 && h > 10 ))) {
                        LiteGraph.log_debug("lgraphcanvas", "processMouseUp", "computing box selection for nodes", this.dragging_rectangle);
                        // test against all nodes (not visible because the rectangle maybe start outside
                        var to_select = [];
                        for (let i = 0; i < nodes.length; ++i) {
                            var nodeX = nodes[i];
                            nodeX.getBounding(node_bounding);
                            if (
                                !LiteGraph.overlapBounding(
                                    this.dragging_rectangle,
                                    node_bounding,
                                )
                            ) {
                                continue;
                            } // out of the visible area
                            to_select.push(nodeX);
                        }
                        const other_items = this._itemsInRectangle(this.dragging_rectangle);
                        if (to_select.length || other_items.length) {
                            LiteGraph.log_debug("lgraphcanvas", "processMouseUp", "selecting nodes", to_select);
                            this.selectNodes(to_select,e.shiftKey); // add to selection with shift
                            for (const item of other_items) this.selectItem(item, true);
                        }
                    } else if (!handled) {
                        // will select of update selection
                        this.selectNodes([node],e.shiftKey||e.ctrlKey); // add to selection add to selection with ctrlKey or shiftKey
                    }

                }
                this.dragging_rectangle = null;
            } else if (this.connecting_node && !this._clickConnection) {
                // dropping a dragged link that was not started as a pointer gesture
                this._dropLink(e);
            } else if (this.resizing_node) { // not dragging connection
                this.dirty_canvas = true;
                this.dirty_bgcanvas = true;
                this.graph.afterChange(this.resizing_node);
                this.resizing_node = null;
            } else if (this.node_dragged) {
                // node being dragged?
                node = this.node_dragged;
                if (
                    node &&
                    e.click_time < 300 && !gesture.dragged &&
                    this.isOverNodePin(node, e.canvasX, e.canvasY)
                ) {
                    node.collapse();
                }

                this.dirty_canvas = true;
                this.dirty_bgcanvas = true;
                this.node_dragged.pos[0] = Math.round(this.node_dragged.pos[0]);
                this.node_dragged.pos[1] = Math.round(this.node_dragged.pos[1]);
                if (this.graph.config.align_to_grid || this.align_to_grid ) {
                    this.node_dragged.alignToGrid();
                }
                // TAG callback graphrenderer event entrypoint
                this.processCallbackHandlers("onNodeMoved",{
                    def_cb: this.onNodeMoved
                }, this.node_dragged, this.selected_nodes );
                // multi nodes dragged ?
                for (let i in this.selected_nodes) {
                    let ndrg = this.selected_nodes[i];
                    if (LiteGraph.isPositionLocked(ndrg)) continue;
                    ndrg.processCallbackHandlers("onMoved",{
                        def_cb: ndrg.onMoved
                    }, this.node_dragged, this.selected_nodes );
                }
                this.graph.onGraphChanged({action: "nodeDrag", doSave: true});
                this.graph.afterChange(this.node_dragged);
                this.node_dragged = null;
            } else { // no node being dragged
                // get node over
                node = this.graph.getNodeOnPos(
                    e.canvasX,
                    e.canvasY,
                    this.visible_nodes,
                );

                // a click on empty canvas clears the selection (not a click a gesture handler owned,
                // such as one on a reroute or a link center)
                if (!node && e.click_time < 300 && !gesture.dragged && !gesture.handled) {
                    this.deselectAllNodes();
                }

                this.dirty_canvas = true;
                this.dragging_canvas = false;

                if (this.node_over && !gesture.handled) {
                    // TAG callback node event entrypoint
                    this.node_over.processCallbackHandlers("onMouseUp",{
                        def_cb: this.node_over.onMouseUp
                    }, e, [ e.canvasX - this.node_over.pos[0], e.canvasY - this.node_over.pos[1] ], this );
                }
                if ( this.node_capturing_input ) {
                    // TAG callback node event entrypoint
                    this.node_capturing_input.processCallbackHandlers("onMouseUp",{
                        def_cb: this.node_capturing_input.onMouseUp
                    }, e, [ e.canvasX - this.node_capturing_input.pos[0], e.canvasY - this.node_capturing_input.pos[1], ] );
                }
            }
        } else if (e.which == 2) {
            // middle button
            // trace("middle");
            this.dirty_canvas = true;
            this.dragging_canvas = false;
        } else if (e.which == 3) {
            // right button
            // trace("right");
            this.dirty_canvas = true;
            this.dragging_canvas = false;
        }

        /*
        if((this.dirty_canvas || this.dirty_bgcanvas) && this.rendering_timer_id == null)
            this.draw();
        */

        if (is_primary) {
            this.pointer_is_down = false;
            this.pointer_is_double = false;
        }
        if (this._space_pan) {
            this.dragging_canvas = true; // space still held: moving keeps panning
            this.canvas.style.cursor = "grab";
        }

        if (this._fixedPress) this.setDirty(true, true);
        else this.graph.change();

        LiteGraph.log_verbose("pointerevents: processMouseUp stopPropagation");
        e.stopPropagation();
        e.preventDefault();
        return false;
    }

    /** moves pointermove back to the canvas and drops the document-level gesture listeners */
    _restoreDocumentPointerListeners(doc = this._pointer_document) {
        if (!doc) return;
        doc.removeEventListener("pointermove", this._mousemove_callback, true);
        doc.removeEventListener("pointerup", this._mouseup_callback, true);
        if (this._pointercancel_callback) doc.removeEventListener("pointercancel", this._pointercancel_callback, true);
        this._pointer_document = null;
        if (this.canvas && this._mousemove_callback) {
            this.canvas.removeEventListener("pointermove", this._mousemove_callback); // never twice
            this.canvas.addEventListener("pointermove", this._mousemove_callback);
        }
    }

    /**
     * The system cancelled the pointer (touch interrupted, palm rejection, lost capture...):
     * abandon the gesture without completing a click, drop or connection.
     * @method processPointerCancel
     **/
    processPointerCancel(e) {
        if (e && e.isPrimary === false) return;
        this.pointer.cancel();
        if (this._space_pan) this._endSpacePan();
        this._restoreDocumentPointerListeners();
        this._clearClickConnection();
        this.linkConnector?.cancel(); // moved links go back where they were
        if (this.node_dragged) {
            this.graph?.afterChange(this.node_dragged);
            this.node_dragged = null;
        }
        if (this.resizing_node) {
            this.graph?.afterChange(this.resizing_node);
            this.resizing_node = null;
        }
        this.dragging_canvas = false;
        this.dragging_rectangle = null;
        // a reroute drag ends through pointer.cancel() (its gesture `finally`)
        this.selected_group = null;
        this.selected_group_resizing = false;
        this._endWidgetTransaction();
        this.node_widget = null;
        this.node_capturing_input = null;
        this.pointer_is_down = false;
        this.pointer_is_double = false;
        this.last_mouse_dragging = false;
        this.dirty_canvas = true;
        this.dirty_bgcanvas = true;
    }

    /**
     * Called when a mouse wheel event has to be processed
     * @method processMouseWheel
     **/
    processMouseWheel = (e) => {
        if (!this.graph) {
            return;
        }

        const delta = e.deltaY ? -e.deltaY : e.wheelDeltaY ?? -e.detail;

        this.adjustMouseEvent(e);

        var x = e.clientX;
        var y = e.clientY;
        var is_inside = !this.viewport || ( this.viewport && x >= this.viewport[0] && x < (this.viewport[0] + this.viewport[2]) && y >= this.viewport[1] && y < (this.viewport[1] + this.viewport[3]) );
        if (!is_inside || !delta) return;

        if (!this.read_only && !this.node_widget && !this.connecting_node && !e.ctrlKey && !e.metaKey && !e.buttons) {
            const node = this.graph.getNodeOnPos(e.canvasX, e.canvasY, this.visible_nodes);
            const pos = [e.canvasX, e.canvasY];
            const widget = node && this.processNodeWidgets(node, pos);
            const control = widgetImplementation(widget);
            if (control?.onWheel && !widget.options?.read_only && !widget.options?.readonly) {
                this.graph.transact("widgetChanged", () => control.onWheel.call(widget, Math.sign(delta),
                    (value) => this.applyWidgetValue(node, widget, value, { pos, event: e })));
                this.setDirty(true);
                e.preventDefault();
                return false;
            }
        }

        if (!this.allow_dragcanvas) return;
        var scale = this.ds.scale;

        if (delta > 0) {
            scale *= 1.1;
        } else if (delta < 0) {
            scale *= 1 / 1.1;
        }

        // TODO check this, probably should use DragAndScale instead
        // should check too that target is always the correct element when getting buondingBox
        // this.ds.changeScale(scale, [e.clientX, e.clientY]);
        var rect = e.target.getBoundingClientRect();
        this.setZoom( scale, [ e.clientX - rect.left, e.clientY - rect.top ] );

        this.graph.change();

        e.preventDefault();
        return false; // prevent default
    }

    /** true when a graph-space position is on a node's pin (the title box; a click there collapses the node) */
    isOverNodePin(node, canvasx, canvasy) {
        const title = LiteGraph.NODE_TITLE_HEIGHT;
        return LiteGraph.isInsideRectangle(canvasx, canvasy, node.pos[0], node.pos[1] - title, title, title);
    }

    /**
     * The pin's look for the classic style: today's colour chain (execution status, `boxcolor`, the
     * mode colour with node_box_coloured_by_mode, the run flash with node_box_coloured_when_on) and a
     * circle or square after the node shape.
     */
    classicNodePinStyle(node, shape) {
        let fill = false;
        if (LiteGraph.node_box_coloured_by_mode && LiteGraph.NODE_MODES_COLORS[node.mode]) fill = LiteGraph.NODE_MODES_COLORS[node.mode];
        if (LiteGraph.node_box_coloured_when_on) fill = node.action_triggered ? "#FFF" : (node.execute_triggered ? "#AAA" : fill);
        const statusColor = this.executionOverlaysEnabled() ? LGraphCanvas.EXECUTION_STATUS_COLORS[node.execution_state?.status] : null;
        const round = shape == LiteGraph.ROUND_SHAPE || shape == LiteGraph.CIRCLE_SHAPE || shape == LiteGraph.CARD_SHAPE;
        return { shape: round ? "circle" : "square", fill: (statusColor || node.boxcolor || fill) || LiteGraph.NODE_DEFAULT_BOXCOLOR };
    }

    /**
     * The pin's look: the style named by the setting LiteGraph.Node.PinStyle (LiteGraph.registerNodePinStyle),
     * or classic. A style returns `{shape, fill, stroke, lineWidth, alpha, size, glow: {color, radius, alpha},
     * mark, markColor, redraw}` or null for classic.
     */
    resolveNodePinStyle(node, shape) {
        let name = "classic";
        try { name = LiteGraph.settings?.get("LiteGraph.Node.PinStyle") ?? "classic"; } catch { /* no platform */ }
        const style = name !== "classic" ? LiteGraph.nodePinStyles?.get(name) : null;
        if (style) {
            try {
                const spec = style(node, this, { shape });
                if (spec) return spec;
            } catch (error) {
                LiteGraph.log_warn?.("lgraphcanvas", "pin style failed", name, error);
            }
        }
        return this.classicNodePinStyle(node, shape);
    }

    /** Draws a node's pin centred in the title box (node space, title above y = 0). */
    drawNodePin(ctx, node, title_height, shape, low_quality) {
        const spec = this.resolveNodePinStyle(node, shape);
        const size = spec.size ?? 10;
        const half = size * 0.5;
        const cx = title_height * 0.5;
        const cy = title_height * -0.5;
        if (low_quality) {
            // a black backing and a square, whatever the style
            ctx.fillStyle = "black";
            ctx.fillRect(cx - half - 1, cy - half - 1, size + 2, size + 2);
            ctx.fillStyle = spec.fill || spec.stroke || LiteGraph.NODE_DEFAULT_BOXCOLOR;
            ctx.fillRect(cx - half, cy - half, size, size);
            return;
        }
        const alpha = ctx.globalAlpha;
        if (spec.glow?.color) {
            ctx.globalAlpha = alpha * (spec.glow.alpha ?? 0.5);
            ctx.fillStyle = spec.glow.color;
            ctx.beginPath();
            ctx.arc(cx, cy, half + (spec.glow.radius ?? 4), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = alpha * (spec.alpha ?? 1);
        ctx.beginPath();
        switch (spec.shape) {
            case "square": ctx.rect(cx - half, cy - half, size, size); break;
            case "diamond": ctx.moveTo(cx, cy - half - 1); ctx.lineTo(cx + half + 1, cy); ctx.lineTo(cx, cy + half + 1); ctx.lineTo(cx - half - 1, cy); ctx.closePath(); break;
            case "triangle": ctx.moveTo(cx + half + 1, cy); ctx.lineTo(cx - half + 1, cy - half); ctx.lineTo(cx - half + 1, cy + half); ctx.closePath(); break;
            default: ctx.arc(cx, cy, half, 0, Math.PI * 2);
        }
        if (spec.fill) {
            ctx.fillStyle = spec.fill;
            ctx.fill();
        }
        if (spec.stroke) {
            ctx.strokeStyle = spec.stroke;
            ctx.lineWidth = spec.lineWidth ?? 1.5;
            ctx.stroke();
        }
        if (spec.mark) {
            ctx.strokeStyle = spec.markColor ?? spec.stroke ?? "#000";
            ctx.fillStyle = spec.markColor ?? spec.stroke ?? "#000";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            if (spec.mark === "slash") { ctx.moveTo(cx - half, cy + half); ctx.lineTo(cx + half, cy - half); ctx.stroke(); }
            else if (spec.mark === "bar") { ctx.moveTo(cx - half - 2, cy); ctx.lineTo(cx + half + 2, cy); ctx.stroke(); }
            else if (spec.mark === "dot") { ctx.arc(cx, cy, Math.max(1.5, half * 0.4), 0, Math.PI * 2); ctx.fill(); }
        }
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 1;
        if (spec.redraw) this.dirty_canvas = true; // an animated pin (e.g. a fading run glow)
    }

    /**
     * The quick menu of the pin (right-click on the title box, or on the title with the setting
     * LiteGraph.Node.TitleQuickMenu): the items contributed to the "node-pin" menu location, then
     * "More…" for the full node menu.
     */
    getNodePinMenuOptions(node) {
        const items = LiteGraph.menus?.collect("node-pin", LiteGraph.commands.contextFor(this, { node })) ?? [];
        return [...items, null, { content: "More…", callback: (_value, _options, e) => this.processContextMenu(node, e, { full: true }) }];
    }

    /** true when a right-click at the event opens the pin's quick menu instead of the node menu */
    isNodePinMenuEvent(node, event) {
        if (!node || !LiteGraph.menus?.has?.("node-pin")) return false;
        if (this.isOverNodePin(node, event.canvasX, event.canvasY)) return true;
        let titleQuick = false;
        try { titleQuick = !!LiteGraph.settings?.get("LiteGraph.Node.TitleQuickMenu"); } catch { /* no platform */ }
        return titleQuick && event.canvasY < node.pos[1] && event.canvasY >= node.pos[1] - LiteGraph.NODE_TITLE_HEIGHT;
    }

    /**
     * returns true if a position (in graph space) is on top of a node little corner box
     * @method isOverNodeBox
     **/
    isOverNodeBox(node, canvasx, canvasy) {
        var title_height = LiteGraph.NODE_TITLE_HEIGHT;
        if (
            LiteGraph.isInsideRectangle(
                canvasx,
                canvasy,
                node.pos[0] + 2,
                node.pos[1] + 2 - title_height,
                title_height - 4,
                title_height - 4,
            )
        ) {
            return true;
        }
        return false;
    }

    /** how far around a drawn slot a pointer event still hits it, in graph units; a finger gets more room */
    _slotHitMargin(e) {
        const margin = LiteGraph.LGraphNode.slotHitMargin();
        if (e?.pointerType !== "touch") return margin;
        const touch = LiteGraph.settings?.get?.("LiteGraph.Canvas.SlotHitMarginTouch");
        return Math.max(margin, touch >= 0 ? touch : 6);
    }

    /**
     * returns the INDEX if a position (in graph space) is where a dragged link drops on a node input
     * slot: the slot, its label side, or its whole widget row (a press uses node.getSlotInPosition)
     * @method isOverNodeInput
     **/
    isOverNodeInput(node, canvasx, canvasy, slot_pos) {
        if (node.inputs) {
            for (let i = 0, l = node.inputs.length; i < l; ++i) {
                var link_pos = node.getConnectionPos(true, i);
                var is_inside = false;
                const widget = node.getWidgetFromSlot(node.inputs[i]);
                if (widget?.last_y != null && node.isSlotWidgetVisible(widget) && !node.horizontal) {
                    // a widget input accepts a link dropped anywhere on its widget row
                    is_inside = LiteGraph.isInsideRectangle(
                        canvasx,
                        canvasy,
                        node.pos[0] - 10,
                        node.pos[1] + widget.last_y,
                        node.size[0] + 10,
                        LiteGraph.NODE_WIDGET_HEIGHT,
                    );
                } else if (node.horizontal) {
                    is_inside = LiteGraph.isInsideRectangle(
                        canvasx,
                        canvasy,
                        link_pos[0] - 5,
                        link_pos[1] - 10,
                        10,
                        20,
                    );
                } else {
                    is_inside = LiteGraph.isInsideRectangle(
                        canvasx,
                        canvasy,
                        link_pos[0] - 10,
                        link_pos[1] - 5,
                        40,
                        10,
                    );
                }
                if (is_inside) {
                    if (slot_pos) {
                        slot_pos[0] = link_pos[0];
                        slot_pos[1] = link_pos[1];
                    }
                    return i;
                }
            }
        }
        return -1;
    }

    /**
     * The widget at a position that would get an input for the link being dragged from an output, or
     * null (setting `LiteGraph.Canvas.LinkDropOnWidget`).
     */
    _widgetForLink(node, x, y) {
        const output = this.connecting_output;
        if (!output || node === this.connecting_node || node.horizontal || node.flags?.collapsed ||
            !LiteGraph.settings?.get("LiteGraph.Canvas.LinkDropOnWidget")) return null;
        const widget = node.widgets?.find((w) => w?.last_y != null && LiteGraph.isInsideRectangle(x, y,
            node.pos[0] - 10, node.pos[1] + w.last_y, node.size[0] + 10,
            w.computeSize ? w.computeSize(w.width || node.size[0])[1] : w.height || LiteGraph.NODE_WIDGET_HEIGHT));
        return widget && node.canAddWidgetInput?.(widget, output.type) ? widget : null;
    }

    /**
     * returns the INDEX if a position (in graph space) is where a dragged link drops on a node output slot
     * @method isOverNodeOuput
     **/
    isOverNodeOutput(node, canvasx, canvasy, slot_pos) {
        if (node.outputs) {
            for (let i = 0, l = node.outputs.length; i < l; ++i) {
                var link_pos = node.getConnectionPos(false, i);
                var is_inside = false;
                if (node.horizontal) {
                    is_inside = LiteGraph.isInsideRectangle(
                        canvasx,
                        canvasy,
                        link_pos[0] - 5,
                        link_pos[1] - 10,
                        10,
                        20,
                    );
                } else {
                    is_inside = LiteGraph.isInsideRectangle(
                        canvasx,
                        canvasy,
                        link_pos[0] - 10,
                        link_pos[1] - 5,
                        40,
                        10,
                    );
                }
                if (is_inside) {
                    if (slot_pos) {
                        slot_pos[0] = link_pos[0];
                        slot_pos[1] = link_pos[1];
                    }
                    return i;
                }
            }
        }
        return -1;
    }

    /**
     * process a key event
     * @method processKey
     **/
    /**
     * TODO : processKey replace static keys for config values
     * TODO : processKey save keys being down, fire single first keyDown instead of constantly pressed (use new event and promote that), clean on up
     * NOTE should use event.repeat meanwhile
     */
    /** space released (or focus lost): stop panning; a pan gesture in progress clears the flag when it ends */
    _endSpacePan = () => {
        if (!this._space_pan) return;
        this._space_pan = false;
        this.canvas.style.cursor = this._cursorBeforePan;
        this.dirty_canvas = true;
        if (!(this.pointer?.isDown && this.pointer.hasHandlers)) this.dragging_canvas = false;
    };

    /**
     * Whether a key event is for a pan key (`LiteGraph.Canvas.PanKey`): Space, or a modifier it adds
     * (ctrl, shift, alt). Space pans without modifiers; a modifier pans held on its own.
     * @param {KeyboardEvent} e
     * @param {boolean} [press] a keydown: also require no other modifier
     */
    _isPanKey(e, press = false) {
        if (e.code === "Space" || e.key === " " || e.keyCode === 32) {
            return !press || (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey);
        }
        const modifier = { Control: "ctrl", Shift: "shift", Alt: "alt" }[e.key];
        if (!modifier) return false;
        const keys = String(LiteGraph.settings?.get("LiteGraph.Canvas.PanKey") ?? "space").split(",");
        if (!keys.includes(modifier)) return false;
        if (!press) return true;
        const others = { ctrl: e.shiftKey || e.altKey, shift: e.ctrlKey || e.altKey, alt: e.ctrlKey || e.shiftKey }[modifier];
        return !others && !e.metaKey;
    }

    processKey = (e) => {
        const space = this._isPanKey(e, e.type === "keydown");
        if (space && e.type === "keyup") this._endSpacePan();
        if (!this.graph) {
            return;
        }

        var block_default = false;
        let r = null;
        LiteGraph.log_verbose("lgraphcanvas","processKey",e);

        if (e.isComposing || KeybindingRegistry.isTextEntry(e)) {
            return;
        }

        // the canvas receiving key events is the active one (dialogs and the search box use it)
        if (e.type == "keydown") {
            LGraphCanvas.active_canvas = this;
        }

        if (e.type === "keydown" && e.key === "Escape" && this.linkConnector?.isConnecting) {
            this.cancelClickConnection();
            e.preventDefault();
            e.stopImmediatePropagation?.();
            return;
        }

        // keys while a link is dragged (addLinkDragKeyHandler: the reroute extension's waypoint key)
        if (e.type === "keydown" && this.linkConnector?.isConnecting && !this._pendingReconnect &&
            this._runHooks("linkDragKey", (h) => h.handler(e, this.linkConnector))) {
            e.preventDefault();
            e.stopImmediatePropagation?.();
            return;
        }

        // bound key combos run their command instead of the built-in handling below
        if (e.type === "keydown" && !this.linkConnector?.isConnecting && LiteGraph.keybindings?.handleKeyDown(e, LiteGraph.commands.contextFor(this))) {
            // a paste key handler waits for the browser's paste event, which only an unprevented key fires
            if (this._pasteKeyEvent !== e) e.preventDefault();
            this._pasteKeyEvent = null;
            e.stopImmediatePropagation?.();
            return;
        }

        if (e.type == "keydown") {
            
            if (space && !e.isComposing && this.allow_dragcanvas) {
                // space: moving the pointer pans (legacy flag), a press pans as a gesture (processMouseDown)
                if (!this._space_pan) this._cursorBeforePan = this.canvas.style.cursor;
                this._space_pan = true;
                this.canvas.style.cursor = this.pointer?.isDown ? "grabbing" : "grab";
                this.dirty_canvas = true;
                this.dragging_canvas = !this.linkConnector?.isConnecting;
                block_default = true;
            }

            if (e.keyCode == 27) {
                if (this.shortcuts_panel) this.shortcuts_panel.close();
                else this.node_panel?.close();
                block_default = true;
            }

            if (Object.keys(this.selected_nodes).length) {
                for (let i in this.selected_nodes) {
                    // TAG callback node event entrypoint
                    // SHOULD check return value (block canvasProcess? block_default?)
                    r = this.selected_nodes[i].processCallbackHandlers("onKeyDown",{
                        def_cb: this.selected_nodes[i].onKeyDown
                    }, e );
                    // could a node stop replicating to the others ?
                    if(CallbackHandler.is(r, true)){
                        LiteGraph.log_debug("lgraphcanvas","processKey","onKeyDown has been processed with result true, prevent event bubbling");
                        block_default = true;
                    }
                }
            }

            // TAG callback GRAPHCANVAS event entrypoint
            // SHOULD check return value (block_default?)
            r = this.processCallbackHandlers("onKeyDown",{
                def_cb: this.onKeyDown
            }, e );
            if(CallbackHandler.is(r, true)){
                LiteGraph.log_debug("lgraphcanvas","processKey","onKeyDown has been processed with result true, prevent event bubbling");
                block_default = true;
            }else{
                LiteGraph.log_verbose("lgraphcanvas","processKey","onKeyDown processed by CB handlers",r);
            }

        } else if (e.type == "keyup") {
            if (this.selected_nodes) {
                for (let i in this.selected_nodes) {
                    // TAG callback node event entrypoint
                    // SHOULD check return value (block_default?)
                    this.selected_nodes[i].processCallbackHandlers("onKeyUp",{
                        def_cb: this.selected_nodes[i].onKeyUp
                    }, e );
                }
            }
        }

        const fixedNudge = e.key?.startsWith("Arrow") && this.selectedItems.length &&
            this.selectedItems.every(item => LiteGraph.isPositionLocked(item));
        if (!fixedNudge) this.graph.change();

        if (block_default) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return false;
        }
    }

    /**
     * The selection as a portable fragment: selected nodes (copies), the links between them, links
     * coming into them from unselected nodes (for Ctrl+Shift+V), the reroutes on those links, and
     * the selected groups. Nodes with `clonable === false` are left out.
     * @returns {{litegraph_fragment: number, nodes: object[], links: Array, groups: object[]}}
     */
    serializeSelection() {
        const fragment = { litegraph_fragment: 1, nodes: [], links: [], groups: [] };
        const index = new Map(); // node id -> index in fragment.nodes
        for (const node of Object.values(this.selected_nodes ?? {})) {
            if (node.clonable === false) continue;
            const cloned = node.clone();
            if (!cloned) {
                LiteGraph.log_warn("node type not found: " + node.type);
                continue;
            }
            index.set(node.id, fragment.nodes.length);
            fragment.nodes.push(cloned.serialize());
        }
        for (const node of Object.values(this.selected_nodes ?? {})) {
            if (!index.has(node.id)) continue;
            node.inputs?.forEach((input) => {
                const link = input?.link != null ? this.graph.links[input.link] : null;
                if (!link || !this.graph.getNodeById(link.origin_id)) return;
                const chain = this.graph.getRerouteChain?.(link) ?? [];
                fragment.links.push([
                    index.has(link.origin_id) ? index.get(link.origin_id) : null, // null: from an unselected node
                    link.origin_slot,
                    index.get(node.id),
                    link.target_slot,
                    link.origin_id,
                    chain.map((reroute) => ({ id: reroute.id, pos: [reroute.pos[0], reroute.pos[1]] })),
                    ...(LiteGraph.LLink.presentation(link) ? [LiteGraph.LLink.presentation(link)] : []),
                ]);
            });
        }
        for (const item of this._selected_items ?? []) {
            if (item instanceof LiteGraph.LGraphGroup) fragment.groups.push(item.serialize());
        }
        if (fragment.groups.some(group => group.litegraphMembers || group.litegraphNodeModes)) fragment.nodeIds = [...index.keys()];
        return fragment;
    }

    /**
     * Inserts a fragment (from serializeSelection, the clipboard, or saved snippets) with fresh ids,
     * its top-left corner at `pos`, as one undo step.
     * @param {object} fragment
     * @param {number[]} [pos] - graph coordinates; default: the last pointer position
     * @param {{select?: boolean, connectUnselected?: boolean, references?: object}} [options] - connectUnselected keeps
     *   links that came from nodes outside the copied selection (the Ctrl+Shift+V behaviour); references: see LGraph.insertFragment
     * @returns {{nodes: object[], groups: object[], skipped: string[]}} skipped: types that are not
     *   registered, one entry per node left out
     */
    insertFragment(fragment, pos = this.graph_mouse, { select = true, connectUnselected = false, references = null } = {}) {
        if (!this.graph) return { nodes: [], groups: [], skipped: [] };
        const result = this.graph.insertFragment(fragment, pos, { connectUnselected, canvas: this, references });
        if (!result.nodes.length && !result.groups.length) return result;
        if (select) {
            this.selectNodes(result.nodes);
            for (const group of result.groups) this.selectItem(group, true);
        }
        this.setDirty(true, true);
        return result;
    }

    copyToClipboard() {
        const fragment = this.serializeSelection();
        LiteGraph.log_debug("lgraphcanvas","copyToClipboard",fragment);
        LGraphCanvas._clipboard = fragment; // also kept in memory when localStorage is unavailable
        try {
            localStorage.setItem("litegrapheditor_clipboard", JSON.stringify(fragment));
        } catch (error) {
            LiteGraph.log_warn("lgraphcanvas", "copyToClipboard", "localStorage unavailable", error);
        }
        this._emit("selection-copied", { fragment });
    }

    /** the paste command, run by a key: true when a handler (addPasteKeyHandler) takes the paste over */
    _offerPasteKey(event) {
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.canPerform("paste", { graph: this.graph, canvas: this }).allowed) return false; // pasteFromClipboard says why
        if (event?.type !== "keydown" || !this._runHooks("pasteKey", (h) => h.handler(event, this))) return false;
        this._pasteKeyEvent = event;
        return true;
    }

    /** pastes the clipboard as one undoable change (Ctrl+Shift+V also reconnects unselected sources) */
    pasteFromClipboard(isConnectUnselected = false) {
        return this._pasteFromClipboard(isConnectUnselected);
    }

    _pasteFromClipboard(isConnectUnselected = false) {
        // if ctrl + shift + v is off, return when isConnectUnselected is true (shift is pressed) to maintain old behavior
        if (!LiteGraph.ctrl_shift_v_paste_connect_unselected_outputs && isConnectUnselected) {
            return;
        }
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("paste", this.graph, { canvas: this })) return;
        let fragment = null;
        try {
            const data = localStorage.getItem("litegrapheditor_clipboard");
            fragment = data ? JSON.parse(data) : null;
        } catch (error) {
            LiteGraph.log_warn("lgraphcanvas", "pasteFromClipboard", "unreadable clipboard", error);
        }
        fragment ??= LGraphCanvas._clipboard ?? null;
        LiteGraph.log_debug("lgraphcanvas","pasteFromClipboard",fragment);
        if (!fragment) return;
        return this.insertFragment(fragment, this.graph_mouse, { connectUnselected: isConnectUnselected });
    }

    /**
     * process a item drop event on top the canvas
     * @method processDrop
     **/
    processDrop = (e) => {
        e.preventDefault();
        this.adjustMouseEvent(e);
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("drop", this.graph, { canvas: this })) return false;

        // a node type dragged from a palette (LGraphCanvas.NODE_DRAG_MIME)
        const nodeType = e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes(LGraphCanvas.NODE_DRAG_MIME)
            ? e.dataTransfer.getData(LGraphCanvas.NODE_DRAG_MIME) : null;
        if (nodeType && !this.read_only && this.graph) {
            LiteGraph.palette?.insert(this, nodeType, [e.canvasX, e.canvasY]);
            return true;
        }

        let r = null;

        var x = e.clientX;
        var y = e.clientY;
        var is_inside = !this.viewport || ( this.viewport && x >= this.viewport[0] && x < (this.viewport[0] + this.viewport[2]) && y >= this.viewport[1] && y < (this.viewport[1] + this.viewport[3]) );
        if(!is_inside) {
            LiteGraph.log_debug("graphcanvas processDrop","Outside viewport (client)",x,y);
            return;
        }

        x = e.localX;
        y = e.localY;
        is_inside = !this.viewport || ( this.viewport && x >= this.viewport[0] && x < (this.viewport[0] + this.viewport[2]) && y >= this.viewport[1] && y < (this.viewport[1] + this.viewport[3]) );
        if(!is_inside) {
            LiteGraph.log_debug("graphcanvas processDrop","Outside viewport (local)",x,y);
            return;
        }

        var pos = [e.canvasX, e.canvasY];
        var node = this.graph ? this.graph.getNodeOnPos(pos[0], pos[1]) : null;

        LiteGraph.log_verbose("graphcanvas processDrop","going to process",pos,node);

        if (!node) {

            LiteGraph.log_verbose("lgraphcanvas", "processDrop", "look for drop implemetation in CANVAS", e);
            
            r = this.processCallbackHandlers("onDropItem",{
                def_cb: this.onDropItem
            }, e);
            if(!CallbackHandler.handledAt("onDropItem", r, CallbackHandler.valueOf)){
                LiteGraph.log_verbose("lgraphcanvas", "processDrop", "running default implementation", e);
                this.checkDropItem(e);
                return CallbackHandler.valueOf(r); // this is probably ignored
            }else{
                return r; // this is probably ignored
            }

        }else{
            
            // has dropped on node

            // check for dropped files
            var files = e.dataTransfer.files;
            if (files && files.length) {
                for (let i = 0; i < files.length; i++) {
                    const file = files[i];
                    const filename = file.name;
                    
                    LiteGraph.log_debug("lgraphcanvas", "processDrop", "file on node", file);

                    // execute onDropFile on node
                    r = node.processCallbackHandlers("onDropFile",{
                        def_cb: node.onDropFile
                    }, file);

                    // if not getting a positive result, process file as data and call onDropData
                    if(!CallbackHandler.handledAt("onDropFile", r, CallbackHandler.valueOf)){
                            
                        // prepare reader
                        const reader = new FileReader();
                        reader.onload = function(event) {
                            var data = event.target.result;
                            LiteGraph.log_debug("lgraphcanvas", "processDrop", "data on node", data, filename, file);
                            // execute onDropData on node
                            node.processCallbackHandlers("onDropData",{
                                def_cb: node.onDropData
                            }, data, filename, file);
                        };

                        // read data
                        var type = file.type.split("/")[0];
                        if (type == "text" || type == "") {
                            reader.readAsText(file);
                        } else if (type == "image") {
                            reader.readAsDataURL(file);
                        } else {
                            reader.readAsArrayBuffer(file);
                        }
                        
                    }

                }
            }

            // execute onDropItem on NODE
            r = node.processCallbackHandlers("onDropItem",{
                def_cb: node.onDropItem
            }, e);
            // if getting a positive result, return
            if(CallbackHandler.handledAt("onDropItem", r)){
                return true;
            }

            // execute onDropItem on CANVAS
            r = this.processCallbackHandlers("onDropItem",{
                def_cb: this.onDropItem
            }, e);
            // if getting a positive result, return
            if(CallbackHandler.handledAt("onDropItem", r)){
                return true;
            }

            LiteGraph.log_info("lgraphcanvas", "processDrop", "neither node and canvas has processed the drop");

            return false;
        }
    }

    /**
     * Offers the text of a dropped file to `graph-text-dropped` listeners; when none of them takes it
     * (preventDefault), calls `otherwise` with the text. A file is read once per drop.
     * @param {File} file
     * @param {number[]} pos - graph coordinates of the drop
     * @param {(text: string) => void} [otherwise]
     */
    offerDroppedGraph(file, pos, otherwise = null) {
        const offered = (this._offeredFiles ??= new WeakSet());
        if (offered.has(file) || (!otherwise && !this._events?.has("graph-text-dropped"))) return;
        offered.add(file);
        const reader = new FileReader();
        reader.onload = () => {
            const event = this._emit("graph-text-dropped", { text: reader.result, name: file.name, pos }, { cancelable: true });
            if (!event?.defaultPrevented) otherwise?.(reader.result);
        };
        reader.readAsText(file);
    }

    // called if the graph doesn't have a default drop item behaviour
    checkDropItem(e) {
        for (const dropped of e.dataTransfer.files) {
            const extension = LGraphCanvas.getFileExtension(dropped.name);
            if (["json", "txt", "canvas", "gltf"].includes(extension) && !LiteGraph.node_types_by_file_extension[extension]) {
                this.offerDroppedGraph(dropped, [e.canvasX, e.canvasY]);
            }
        }
        if (e.dataTransfer.files.length) {
            var file = e.dataTransfer.files[0];
            var ext = LGraphCanvas.getFileExtension(file.name);
            var nodetype = LiteGraph.node_types_by_file_extension[ext];
            if (nodetype) {
                if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("create", this.graph, { canvas: this, type: nodetype.type })) return;
                this.graph.beforeChange();
                const node = LGraphCanvas._insertNode(this, "fileDrop", () => {
                    const added = LiteGraph.createNode(nodetype.type);
                    added.pos = [e.canvasX, e.canvasY];
                    if (!this.graph.add(added, false, {doProcessChange: false})) return null;
                    added.processCallbackHandlers("onDropFile", { def_cb: added.onDropFile }, file);
                    this.graph.onGraphChanged({ action: "fileDrop", doSave: true });
                    return added;
                });
                this.graph.afterChange();
                this.selectAddedNode(node);
            }
        }
    }

    processNodeDblClicked(n) {

        if (this.open_node_details_on_double_click !== false) this.openNodePanel(n);

        this.processCallbackHandlers("onNodeDblClicked",{
            def_cb: this.onNodeDblClicked
        }, n);
        this.setDirty(true);
    }

    processNodeSelected(node, e) {
        this.selectNode(node, e && (e.shiftKey || e.ctrlKey || this.multi_select));
        this.processCallbackHandlers("onNodeSelected",{
            def_cb: this.onNodeSelected
        }, node);
        // an open node panel follows the selection when its pin is on (setting LiteGraph.Panel.FollowSelection)
        // and one left empty by a removed node (LiteGraph.Panel.NodeRemoved) shows the next node selected
        if (node && this.node_panel && this.node_panel.node !== node &&
            (this.node_panel.node === null || LiteGraph.settings?.get?.("LiteGraph.Panel.FollowSelection"))) {
            this.openNodePanel(node);
        }
    }

    /**
     * selects a given node (or adds it to the current selection)
     * @method selectNode
     **/
    selectNode(node, add_to_current_selection) {
        if (node == null) {
            this.deselectAllNodes();
        } else {
            this.selectNodes([node], add_to_current_selection);
        }
    }

    // Place a single interactive insertion after all size, position and socket edits.
    // Only a bounded space can refuse it. Keep the existing rollback path for wire splices.
    static _insertNode(canvas, label, create) {
        const { graph } = canvas;
        const rollback = !!canvas._placeNewNode && !!graph._groups?.length && !graph.isInTransaction;
        const refused = new Error("No space for new node");
        try {
            return graph.transact(label, () => {
                const node = create();
                if (node && canvas._placeNewNode?.(node) === false && rollback) throw refused;
                return node;
            }, { rollback });
        } catch (error) {
            if (error !== refused) throw error;
            return null;
        }
    }

    /**
     * Selects a node the user just added by hand: menu, search, a socket's default node or a dropped
     * file (setting `LiteGraph.Canvas.SelectAddedNode`). Nodes added by code are not selected.
     * @param {object} node
     * @param {boolean} [keep] - keep the current selection too (several nodes added in a row)
     */
    selectAddedNode(node, keep = false) {
        if (!node?.graph || node.graph !== this.graph || (node.is_selected && keep) ||
            LiteGraph.settings?.get("LiteGraph.Canvas.SelectAddedNode") === false) return;
        this.selectNodes([node], keep);
    }

    /**
     * selects several nodes (or adds them to the current selection)
     * @method selectNodes
     **/
    selectNodes(nodes, add_to_current_selection) {
        if (!add_to_current_selection) {
            this.deselectAllNodes();
        }

        nodes = nodes || this.graph._nodes;
        if(typeof nodes === "string") nodes = [nodes];
        if(typeof nodes.length === "undefined") nodes = [nodes];
        Object.values(nodes).forEach((node) => {
            if (node.is_selected) {
                this.deselectNode(node);
                return;
            }

            node.is_selected = true;
            this.selected_nodes[node.id] = node;

            node.processCallbackHandlers("onSelected",{
                def_cb: node.onSelected
            });

            node.inputs?.forEach((input) => {
                this.highlighted_links[input.link] = true;
            });

            node.outputs?.forEach((out) => {
                out.links?.forEach((link) => {
                    this.highlighted_links[link] = true;
                });
            });
        });
        selectionChanged(this);
        this.setDirty(true);
    }

    /**
     * removes a node from the current selection
     * @method deselectNode
     **/
    deselectNode(node) {
        if (!node.is_selected) return;

        node.processCallbackHandlers("onDeselected",{
            def_cb: node.onDeselected
        });
        node.is_selected = false;
        delete this.selected_nodes[node.id];
        if (this.current_node === node) this.current_node = null;
        this.processCallbackHandlers("onNodeDeselected",{
            def_cb: this.onNodeDeselected
        }, node);
        selectionChanged(this);

        // Remove highlighted
        node.inputs?.forEach((input) => {
            delete this.highlighted_links?.[input.link]
        });
        node.outputs?.forEach((out) => {
            out.links?.forEach((link) => delete this.highlighted_links?.[link])
        });
    }


    /**
     * removes all nodes from the current selection
     * @method deselectAllNodes
     **/
    deselectAllNodes() {
        if (!this.graph) {
            return;
        }

        this.graph._nodes?.forEach((node) => {
            if (!node.is_selected) return;

            node.processCallbackHandlers("onDeselected",{
                def_cb: node.onDeselected
            });
            node.is_selected = false;
            this.processCallbackHandlers("onNodeDeselected",{
                def_cb: this.onNodeDeselected
            }, node);
        });

        this.selected_nodes = {};
        this.current_node = null;
        this.highlighted_links = {};
        // clicking empty canvas (or a fresh selection) also drops selected groups and reroutes
        for (const item of this._selected_items ?? []) if (!(item instanceof LiteGraph.LLink)) item.selected = false;
        this._selected_items?.clear();

        selectionChanged(this);
        this.setDirty(true);
    }


    /**
     * Everything selected on this canvas: nodes, groups, reroutes and links.
     * Nodes stay in `selected_nodes` for compatibility; other items are kept alongside.
     * @returns {Array<object>}
     */
    get selectedItems() {
        return [...Object.values(this.selected_nodes ?? {}), ...(this._selected_items ?? [])];
    }

    /**
     * True for a graph node. Registered node classes need not extend LGraphNode (registration
     * copies its methods), so this checks for node behaviour rather than the class.
     */
    static isNodeItem(item) {
        return !!item && (item instanceof LiteGraph.LGraphNode
            || (typeof item.getConnectionPos === "function" && typeof item.computeSize === "function"));
    }

    /** @returns {boolean} */
    isItemSelected(item) {
        if (!item) return false;
        if (this.selected_nodes?.[item.id] === item) return true;
        return !!this._selected_items?.has(item);
    }

    /**
     * Selects a node, group, reroute or link. Link selection is local to this canvas.
     * @param {object} item
     * @param {boolean} [add] - keep the current selection
     */
    selectItem(item, add = false) {
        if (!item) return;
        if (LGraphCanvas.isNodeItem(item)) {
            if (!(add && item.is_selected)) this.selectNodes([item], add);
            return;
        }
        if (!add) this.deselectAllNodes();
        if (!this._selected_items.has(item)) {
            this._selected_items.add(item);
            if (!(item instanceof LiteGraph.LLink)) item.selected = true;
            selectionChanged(this);
        }
        this.setDirty(true, true);
    }

    /** Removes one item from the selection. */
    deselectItem(item) {
        if (!item) return;
        if (LGraphCanvas.isNodeItem(item)) {
            if (item.is_selected) this.deselectNode(item);
            return;
        }
        if (this._selected_items.delete(item)) {
            if (!(item instanceof LiteGraph.LLink)) item.selected = false;
            selectionChanged(this);
            this.setDirty(true, true);
        }
    }

    /** Allow an extension to claim a normalized Ctrl-drag rectangle before normal selection. */
    addBoxSelectionHandler(handler, { order = 0 } = {}) {
        return this._addHook("boxSelection", { handler }, order);
    }

    /** Visible links intersecting a graph-space rectangle, in drawing order, once per link. */
    linksInRectangle(rect) {
        const [x, y, w, h] = rect;
        const found = new Set();
        for (const hit of this._wireHits) {
            if (found.has(hit.link) || this.graph?.links[hit.link.id] !== hit.link) continue;
            hit.samples ??= linkWirePoints(hit.router, hit.rl);
            hit.box ??= linkWireBox(hit.samples);
            const [bx, by, bw, bh] = hit.box;
            if (bx > x + w || bx + bw < x || by > y + h || by + bh < y) continue;
            for (let i = 1; i < hit.samples.length; i++) {
                if (wireSegmentInBox(hit.samples[i - 1], hit.samples[i], rect)) {
                    found.add(hit.link);
                    break;
                }
            }
        }
        return [...found];
    }

    /** reroutes inside a rectangle and groups fully inside it */
    _itemsInRectangle(rect) {
        const items = [];
        for (const reroute of this.graph?.reroutes?.values?.() ?? []) {
            if (LiteGraph.isInsideRectangle(reroute.pos[0], reroute.pos[1], rect[0], rect[1], rect[2], rect[3])) items.push(reroute);
        }
        for (const group of this.graph?._groups ?? []) {
            if (LiteGraph.isBoundingInsideRectangle(group._bounding, rect[0], rect[1], rect[2], rect[3])) items.push(group);
        }
        return items;
    }

    /**
     * Moves every selected item by (dx, dy) in graph units, as one undo step. A group moves the
     * items inside it, so those items are not moved a second time.
     */
    moveSelected(dx, dy) {
        if (!this.graph || this.read_only || (!dx && !dy)) return;
        const moving = new Set();
        for (const item of this.selectedItems) {
            if (item instanceof LiteGraph.LLink || LiteGraph.isPositionLocked(item)) continue;
            moving.add(item);
            if (!(item instanceof LiteGraph.LGraphGroup)) continue;
            item.recomputeInsideNodes();
            for (const member of [...item._nodes, ...item._groups, ...item._reroutes]) {
                if (!LiteGraph.isPositionLocked(member)) moving.add(member);
            }
        }
        if (!moving.size) return;
        this.graph.transact("moveSelected", () => {
            for (const item of moving) {
                if (LGraphCanvas.isNodeItem(item)) {
                    item.pos[0] += dx;
                    item.pos[1] += dy;
                    item.processCallbackHandlers?.("onMoved", { def_cb: item.onMoved });
                } else if (typeof item.move === "function") {
                    item.move(dx, dy, true);
                }
            }
            this.graph.onGraphChanged({ action: "moveSelected" });
        });
        this.setDirty(true, true);
    }

    /**
     * Deletes the selected nodes, groups and reroutes as one undo step.
     * @param {{withLinks?: boolean}} [options] - withLinks: also remove the links (and floating
     *   chains) that pass through the selected reroutes; otherwise they stay, rerouted around them
     */
    deleteSelected({ withLinks = false } = {}) {
        const graph = this.graph;
        if (!graph) return;
        const others = [...this._selected_items];
        if (!others.length) return this.deleteSelectedNodes();
        graph.transact("deleteSelected", () => {
            if (withLinks) {
                const ids = new Set(others.filter((item) => graph.reroutes?.get?.(item.id) === item).map((item) => item.id));
                const through = (link) => graph.getRerouteChain(link).some((r) => ids.has(r.id));
                // the removed links leave no floating chains behind
                graph._withoutFloatingLinks(() => {
                    for (const link of Object.values(graph.links ?? {})) if (link && through(link)) graph.removeLink(link.id);
                });
                for (const [id, floating] of graph.floating_links ?? []) if (through(floating)) graph.floating_links.delete(id);
            }
            graph._withoutFloatingLinks(() => {
                for (const item of others) if (graph.links[item.id] === item) graph.removeLink(item.id);
            });
            for (const item of others) {
                if (item instanceof LiteGraph.LGraphGroup) graph.remove(item);
                else if (graph.reroutes?.get?.(item.id) === item) graph.removeReroute(item.id);
            }
            this._selected_items.clear();
            this._deleteSelectedNodes();
        });
        this.setDirty(true, true);
    }

    /**
     * What to offer for a link released on empty space.
     * @param {"context-menu"|"search-box"|"none"} action - the search box (only with allow_searchbox)
     *   lists node types that accept the link; the context menu offers search, add node and the defaults
     * @param {{node, output?: object|null, input?: object|null}} dropped - from link-dropped-on-empty
     * @param {Event} e - the pointer event, for the position
     * @returns {boolean} true when something was shown
     */
    showLinkReleaseAction(action, dropped, e) {
        const shown = this._showLinkReleaseAction(action, dropped, e);
        if (shown) this._linkReleaseShown = true; // a held move waits for it (see _dropLink)
        return shown;
    }

    _showLinkReleaseAction(action, dropped, e) {
        if (!dropped?.node || (!dropped.output && !dropped.input)) return false;
        if (action === "search-box" && !this.allow_searchbox) return false;
        if (action !== "none") {
            const links = this._slotInsertionLinks(dropped);
            if (links.length && LiteGraph.settings?.get("LiteGraph.Canvas.LinkDropChoices") !== "insert") return this._showLinkDropChoices(links, action, dropped, e);
            if (this._showSlotInsertion(links, e)) return true;
        }
        return this._showNewNodeForLink(action, dropped, e);
    }

    /**
     * The menu for a link dropped from a slot that already has links: a new node for the dragged link,
     * or a node inserted into one of the existing links. Hovering an insert entry highlights the node
     * that link goes to (see drawLinkDropPreview).
     */
    _showLinkDropChoices(links, action, dropped, e) {
        const escape = (text) => String(text).replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]);
        const preview = (link) => (over) => { this._linkDropPreview = over ? link : null; this.setDirty(true, false); };
        // the new node goes where the link was dropped: pass the drop event (it has canvasX/Y), not the
        // menu click, and open the next menu after this one has closed (it would close it too)
        const entries = [{ content: "New node for this link…", callback: () => {
            this._linkDropPreview = null;
            setTimeout(() => this._showNewNodeForLink(action, dropped, e), 0);
        } }, ...this._releaseMenuContributions(dropped, e), null];
        for (const link of links) {
            const node = this.graph.getNodeById(link.target_id);
            const slot = node?.inputs?.[link.target_slot];
            entries.push({
                // the slot's name: a display node (Watch) shows its value in the label
                content: "Insert into link to " + escape([node?.title || node?.type, slot?.name || slot?.label].filter(Boolean).join(" · ")),
                onHover: preview(link),
                callback: (_v, _o, click) => { this._linkDropPreview = null; this._showLinkInsertionSearch(link, click ?? e); },
            });
        }
        LiteGraph.ContextMenu(entries, { event: e, title: "Link dropped", onClose: () => { this._linkDropPreview = null; this.setDirty(true, false); } });
        return true;
    }

    /** extension entries for the menus of a link released on empty space (location "link-release") */
    _releaseMenuContributions(dropped, e) {
        return LiteGraph.menus?.collect("link-release", LiteGraph.commands.contextFor(this, { dropped, event: e })) ?? [];
    }

    /** the release action for a new node (search box or connection menu) */
    _showNewNodeForLink(action, dropped, e) {
        if (action === "search-box") {
            if (dropped.output) this.showSearchBox(e, { node_from: dropped.node, slot_from: dropped.output, type_filter_in: dropped.output.type });
            else this.showSearchBox(e, { node_to: dropped.node, slot_from: dropped.input, type_filter_out: dropped.input.type });
            return true;
        }
        if (action === "context-menu") {
            if (dropped.output) this.showConnectionMenu({ nodeFrom: dropped.node, slotFrom: dropped.output, e, searchOnType: true, dropped });
            else this.showConnectionMenu({ nodeTo: dropped.node, slotTo: dropped.input, e, searchOnType: true, dropped });
            return true;
        }
        return false;
    }

    /** Claims an empty-space drop only when the requested action is available or is explicitly "none". */
    tryLinkReleaseAction(event, action) {
        if (event.target !== this || !event.cancelable || event.defaultPrevented) return false;
        const shown = this.showLinkReleaseAction(action, event.detail, event.detail.event);
        if (!shown && action !== "none") return false;
        event.preventDefault();
        return true;
    }

    /**
     * Starts a link drag from inside a pointer gesture: the gesture handlers are dropped so the
     * link-drag handling of pointer move and up takes over.
     * @param {() => *} start - starts the drag on this.linkConnector
     */
    _startLinkDrag(start) {
        this.pointer.clearHandlers();
        this.clearSlotHighlights();
        // no hover card stays up while a link is dragged
        this.over_link_reroute = null;
        this.over_link_center = null;
        if (this.over_reroute) this.dirty_bgcanvas = true;
        this.over_reroute = null;
        if (start() === false) return false;
        this._linkDragGesture();
        this.dirty_canvas = true;
        this.dirty_bgcanvas = true;
        return true;
    }

    /**
     * Pointer gesture for the link being dragged on this.linkConnector: moving highlights the slot it
     * would connect to, releasing drops it (see _dropLink). A press released without a drag cancels
     * it, so moved links go back.
     */
    /** set by the host or the canvas options; also true while the host policy does not allow editing (LiteGraph.profiles) */
    get read_only() {
        if (this._readOnly) return true;
        const profiles = LiteGraph.profiles;
        return !!profiles?.active && !!this.graph && !profiles.canPerform("edit", { canvas: this }).allowed;
    }
    set read_only(value) {
        this._readOnly = value;
        if (value && this._clickConnection) this.cancelClickConnection();
    }

    _canClickConnect(event) {
        return event.isPrimary !== false && event.button === 0 && LiteGraph.settings?.get("LiteGraph.Canvas.ClickToConnect") !== false;
    }

    _canCompleteClickConnection() {
        const connector = this.linkConnector;
        const node = connector?.node;
        return !this.read_only && this.allow_interaction && !this.live_mode &&
            LiteGraph.settings?.get("LiteGraph.Canvas.ClickToConnect") !== false && !!node && node.graph === this.graph && (connector.output ?
                node.outputs?.[connector.slot] === connector.output : node.inputs?.[connector.slot] === connector.input);
    }

    _clearClickConnection() {
        if (!this._clickConnection) return;
        const cleanup = this._clickConnection;
        this._clickConnection = null;
        cleanup();
    }

    cancelClickConnection() {
        this._clearClickConnection();
        // the reconnect menu owns the open move until a choice (or its own cancel)
        if (!this._pendingReconnect) this.linkConnector?.cancel();
        this.clearSlotHighlights();
        this.setDirty(true, true);
    }

    _holdClickConnection(track, stop) {
        if (!this._canCompleteClickConnection()) return;
        const view = this.getCanvasWindow();
        const document = this.canvas.ownerDocument;
        const cancel = () => this.cancelClickConnection();
        const outside = event => {
            if (event.button !== 0 || !event.composedPath().includes(this.canvas)) cancel();
        };
        const removal = this.graph.events.on("node-removed", ({ detail }) => {
            const connector = this.linkConnector;
            if (detail.node === connector.node || detail.node === connector.pendingMove?.node ||
                connector.movingInputs?.some(end => end.node === detail.node)) cancel();
        });
        const configure = this.graph.events.on("configuring", cancel);
        this._trackClickPreview = track;
        this._pauseClickPreview = stop;
        document.addEventListener("pointerdown", outside, true);
        view.addEventListener("blur", cancel);
        this._clickConnection = () => {
            stop();
            this._trackClickPreview = this._pauseClickPreview = null;
            document.removeEventListener("pointerdown", outside, true);
            view.removeEventListener("blur", cancel);
            removal();
            configure();
        };
    }

    /**
     * Edge auto-pan for a drag, shared by link drags (`LiteGraph.Canvas.LinkPan.*`) and item drags
     * (`LiteGraph.Canvas.DragPan.*`, see _addDragPan). With the pointer within the edge distance
     * of the canvas edge, or past the edge, the view pans that way on every animation frame: from
     * nothing at the inner side of the margin to the speed setting at the edge, growing past the
     * edge up to twice that one margin outside. The speed ramps up by the acceleration setting.
     * @param {object} options
     * @param {{enabled: string, distance: string, acceleration: string, speed: string}} options.keys - setting ids
     * @param {() => boolean} options.active - the drag still wants panning
     * @param {() => boolean} [options.suspended] - pause (the view is panned another way, Space)
     * @param {(dx: number, dy: number) => void} options.onPan - the view moved by (dx, dy) graph units
     * @returns {{track(clientX: number, clientY: number): void, stop(): void}}
     */
    _edgePan({ keys, active, suspended = () => false, onPan }) {
        const view = this.getCanvasWindow();
        const setting = (id) => Number(LiteGraph.settings.get(id));
        let frame = null;
        let time = null;
        let velocity = [0, 0];
        let client = null;

        const target = () => {
            if (!client || !this.allow_dragcanvas || !LiteGraph.settings?.get(keys.enabled)) return null;
            const rect = this.canvas.getBoundingClientRect();
            const [x, y, width, height] = this.viewport ?? [0, 0, rect.width, rect.height];
            const distance = Math.min(setting(keys.distance), width / 2, height / 2);
            const speed = setting(keys.speed);
            if (!(distance > 0) || !(speed > 0)) return null;
            // 0 at the inner side of the margin, 1 at the edge, up to 2 one margin past it
            const depth = (position) => Math.min(2, Math.max(0, 1 - position / distance));
            const pressure = (position, size) => depth(position) - depth(size - position);
            const dx = pressure(client[0] - rect.left - x, width);
            const dy = pressure(client[1] - rect.top - y, height);
            if (!dx && !dy) return null;
            const length = Math.hypot(dx, dy);
            const factor = speed * Math.min(length, Math.max(1, Math.abs(dx), Math.abs(dy))) / length;
            return [dx * factor, dy * factor];
        };

        const tick = (now) => {
            frame = null;
            const goal = active() && target();
            if (!goal) {
                time = null;
                velocity = [0, 0];
                return;
            }
            const paused = suspended();
            if (paused) {
                time = null;
                velocity = [0, 0];
            } else if (time != null) {
                const dt = Math.min(0.05, (now - time) / 1000);
                const dx = goal[0] - velocity[0];
                const dy = goal[1] - velocity[1];
                const acceleration = Math.max(0, setting(keys.acceleration) || 0);
                const change = Math.hypot(dx, dy);
                const fraction = change && acceleration ? Math.min(1, acceleration * dt / change) : 1;
                velocity = [velocity[0] + dx * fraction, velocity[1] + dy * fraction];
                const shift = [velocity[0] * dt / this.ds.scale, velocity[1] * dt / this.ds.scale];
                this.ds.offset[0] += shift[0];
                this.ds.offset[1] += shift[1];
                this.dirty_canvas = true;
                this.dirty_bgcanvas = true;
                onPan(-shift[0], -shift[1]);
            }
            if (!paused) time = now;
            frame = view.requestAnimationFrame(tick);
        };

        return {
            track: (x, y) => {
                client = [x, y];
                if (frame == null && view?.requestAnimationFrame && active() && target()) frame = view.requestAnimationFrame(tick);
            },
            stop: () => {
                if (frame != null) view?.cancelAnimationFrame?.(frame);
                frame = time = null;
                velocity = [0, 0];
            },
        };
    }

    /**
     * Lets an item drag (nodes, reroutes, a group) move the view, with the dragged items kept under
     * the pointer. Holding Space pans the view with the pointer (`LiteGraph.Canvas.DragPan.SpacePan`);
     * the pointer near or past the canvas edge pans on its own (`LiteGraph.Canvas.DragPan.Enabled`,
     * see _edgePan). Wraps the gesture's `onDrag` and `finally`: call it after assigning them.
     * `onDrag` then gets the graph position under the pointer after the view moved; during the
     * edge pan it is called on every frame with a copy of the last pointer event.
     */
    _addDragPan() {
        const pointer = this.pointer;
        const drag = pointer?.onDrag;
        if (typeof drag !== "function") return;
        const done = pointer.finally;
        let previous = pointer.downEvent ? [pointer.downEvent.x, pointer.downEvent.y] : null;
        let last = null;
        const spacePans = () => !!this._space_pan && this.allow_dragcanvas &&
            LiteGraph.settings?.get("LiteGraph.Canvas.DragPan.SpacePan") !== false;
        const wrapped = (e) => {
            if (previous && spacePans()) {
                // the view follows the pointer: the graph point under it stays, so do the items
                const dx = (e.clientX - previous[0]) / this.ds.scale;
                const dy = (e.clientY - previous[1]) / this.ds.scale;
                this.ds.offset[0] += dx;
                this.ds.offset[1] += dy;
                e.canvasX -= dx;
                e.canvasY -= dy;
                this.dirty_bgcanvas = true;
            }
            previous = [e.clientX, e.clientY];
            last = {
                type: "pointermove", clientX: e.clientX, clientY: e.clientY, canvasX: e.canvasX, canvasY: e.canvasY,
                button: e.button, buttons: e.buttons, which: e.which, isPrimary: e.isPrimary, pointerId: e.pointerId,
                pointerType: e.pointerType, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey,
                preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {},
            };
            drag(e, pointer);
            edge.track(e.clientX, e.clientY);
        };
        const edge = this._edgePan({
            keys: {
                enabled: "LiteGraph.Canvas.DragPan.Enabled", distance: "LiteGraph.Canvas.DragPan.Distance",
                acceleration: "LiteGraph.Canvas.DragPan.Acceleration", speed: "LiteGraph.Canvas.DragPan.Speed",
            },
            active: () => pointer.isDown && pointer.dragged && pointer.onDrag === wrapped,
            suspended: spacePans,
            onPan: (dx, dy) => {
                if (!last) return;
                last.canvasX += dx;
                last.canvasY += dy;
                this.graph_mouse[0] = last.canvasX;
                this.graph_mouse[1] = last.canvasY;
                drag({ ...last }, pointer);
            },
        });
        pointer.onDrag = wrapped;
        pointer.finally = (e, p) => {
            edge.stop();
            done?.(e, p);
        };
    }

    _linkDragGesture({ latchOnClick = false } = {}) {
        const pointer = this.pointer;
        let client;

        const updatePreview = () => {
            const rect = this.canvas.getBoundingClientRect();
            const x = (client[0] - rect.left) / this.ds.scale - this.ds.offset[0];
            const y = (client[1] - rect.top) / this.ds.scale - this.ds.offset[1];
            this.graph_mouse[0] = x;
            this.graph_mouse[1] = y;
            const node = this.graph?.getNodeOnPos(x, y);
            if (node && !this._space_pan) this._updateLinkDragHighlight(node, x, y);
            else this.clearSlotHighlights();
            if (!node && !this._space_pan) this._updateLinkDropTarget(x, y);
            else this._linkDropTarget = null;
            this.dirty_canvas = true;
        };

        const edge = this._edgePan({
            keys: {
                enabled: "LiteGraph.Canvas.LinkPan.Enabled", distance: "LiteGraph.Canvas.LinkPan.Distance",
                acceleration: "LiteGraph.Canvas.LinkPan.Acceleration", speed: "LiteGraph.Canvas.LinkPan.MaxSpeed",
            },
            active: () => !!this.linkConnector?.isConnecting,
            suspended: () => !!this._space_pan,
            onPan: updatePreview,
        });
        const track = (event) => {
            client = [event.clientX, event.clientY];
            updatePreview();
            edge.track(event.clientX, event.clientY);
        };
        const stop = () => edge.stop();
        if (latchOnClick) pointer.onClick = () => this._holdClickConnection(track, stop);
        pointer.onDragStart = () => {
            if (!this.linkConnector.activateMove()) this.cancelClickConnection();
        };
        pointer.onDrag = (e) => {
            if (!this.linkConnector?.isConnecting) return;
            if (this._space_pan && this.allow_dragcanvas) {
                this.ds.offset[0] += (e.clientX - this.last_mouse[0]) / this.ds.scale;
                this.ds.offset[1] += (e.clientY - this.last_mouse[1]) / this.ds.scale;
                e.canvasX = e.canvasX - (e.clientX - this.last_mouse[0]) / this.ds.scale;
                e.canvasY = e.canvasY - (e.clientY - this.last_mouse[1]) / this.ds.scale;
                this.dirty_bgcanvas = true;
            }
            track(e);
        };
        pointer.onDragEnd = (e) => this._dropLink(e);
        pointer.finally = (event) => {
            stop();
            if (!event || !this._clickConnection) this.cancelClickConnection();
            this.clearSlotHighlights();
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        };
    }

    /**
     * Drops a waypoint reroute while a link is dragged: the link goes on from it and is routed
     * through it when it connects (LinkConnector.addWaypoint). The reroute extension calls it for
     * its waypoint key and click.
     * @param {number[]} [pos] - graph space; the pointer by default
     * @returns {Reroute|null}
     */
    addLinkWaypoint(pos = this.graph_mouse) {
        const connector = this.linkConnector;
        if (!connector?.isConnecting || !this.graph || this.read_only || this.live_mode) return null;
        const refusal = connector.waypointRefusal(this.graph);
        if (refusal) {
            this.showExecutionNotice?.(refusal, 2000);
            return null;
        }
        const reroute = connector.addWaypoint([pos[0], pos[1]], this.graph);
        this._linkDropTarget = null;
        this.setDirty(true, true);
        return reroute;
    }

    /** click-to-connect: extensions may claim a click before it ends the link (addClickConnectHandler) */
    _runClickConnectHandlers(e, isDoubleClick) {
        if (!this._hooks?.clickConnect?.length || !this._clickConnection || !this._canCompleteClickConnection()) return false;
        const hit = this.hitTest(e.canvasX, e.canvasY);
        const claimed = !!this._runHooks("clickConnect", (h) => h.handler(e, hit, this.linkConnector, { isDoubleClick, canvas: this }));
        if (claimed) {
            this._trackClickPreview?.(e);
            this.setDirty(true, true);
        }
        return claimed;
    }

    /**
     * Drops the dragged link at the pointer: on the slot under it (or the one a drop on the node
     * body picks), or on empty space (link-dropped-on-empty, then the release action).
     */
    _dropLink(e) {
        if (this._pendingReconnect) return; // the reconnect menu already took this drop
        if (this._clickConnection && !this._canCompleteClickConnection()) return this.cancelClickConnection();
        this._clearClickConnection();
        this.dirty_canvas = true;
        this.dirty_bgcanvas = true;
        if (!this.linkConnector?.isConnecting) return;
        if (this.read_only || this.live_mode) return this.cancelClickConnection();
        const hit = this.hitTest(e.canvasX, e.canvasY);
        // a drop target an extension added (the reroute extension: drops on reroutes)
        if (this._runHooks("dropTarget", (h) => h.target.drop(hit, this.linkConnector, e, this))) {
            if (this.linkConnector.isConnecting) this.linkConnector.cancel();
            this.linkConnector.reset();
            this.clearSlotHighlights();
            return;
        }
        const node = this.graph.getNodeOnPos(e.canvasX, e.canvasY);
        if (node) {
            // slot below the pointer, or -1 to pick the first compatible one
            const slot = this.connecting_output
                ? this.isOverNodeInput(node, e.canvasX, e.canvasY)
                : this.isOverNodeOutput(node, e.canvasX, e.canvasY);
            LiteGraph.log_debug("lgraphcanvas", "_dropLink", "drop link on node", node, slot);
            const widget = slot === -1 ? this._widgetForLink(node, e.canvasX, e.canvasY) : null;
            if (this._askReconnect(node, slot, e, widget)) return; // the menu finishes (or cancels) the move
            this.linkConnector.dropOnNode(node, slot, { widget });
        } else {
            // a moved link stays one open move while the menu is up: dismissed, it goes back (setting)
            const menu = LiteGraph.release_link_on_empty_shows_menu;
            const restoreMoved = LiteGraph.settings?.get("LiteGraph.Canvas.MovedLinkOnDismiss") !== "remove";
            // waypoints are held too: a node picked from the menu is routed through them
            const hold = menu && (restoreMoved || this.linkConnector.waypoints.length > 0);
            const menusBefore = hold ? this._openMenus() : null;
            const dropped = this.linkConnector.dropOnEmpty({ hold });
            this._linkReleaseShown = false;
            const dropEvent = dropped && this._emit("link-dropped-on-empty",
                { ...dropped, canvasX: e.canvasX, canvasY: e.canvasY, event: e }, { cancelable: true });
            // add menu when releasing link in empty space (unless a listener handled it)
            if (dropped && !dropEvent?.defaultPrevented && menu) {
                this.showLinkReleaseAction(e.shiftKey ? "search-box" : "context-menu", dropped, e);
            }
            if (dropped?.held) {
                // a release menu is up (ours, or one a listener such as quick connect opened)
                if (this._linkReleaseShown || this._releaseUiOpen(menusBefore)) this._holdMovedLink(dropped, menusBefore, { restore: restoreMoved });
                else dropped.held.settle(false);
            }
            this._linkReleaseShown = false;
        }
        this.linkConnector.reset();
        this.clearSlotHighlights();
    }

    /** the context menus open in the canvas's document */
    _openMenus() {
        const doc = this.canvas?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
        return new Set(doc?.querySelectorAll?.(".litecontextmenu") ?? []);
    }

    /** true while the search box or a context menu opened since `menusBefore` is up */
    _releaseUiOpen(menusBefore) {
        return !!this.search_box?.isConnected || [...this._openMenus()].some((menu) => !menusBefore?.has(menu));
    }

    /**
     * Waits for the release menu (and the search box or menu it leads to) of a moved link dropped on
     * empty space. When they are all closed (or on the next pointer down on the canvas) the move ends:
     * kept when the dropped slot got a new link, otherwise the link is put back
     * (`LiteGraph.Canvas.MovedLinkOnDismiss` "restore").
     */
    _holdMovedLink(dropped, menusBefore, { restore = true } = {}) {
        this._heldMove?.finish();
        const slotLinks = () => (dropped.output
            ? [...(dropped.node.outputs?.[dropped.slot]?.links ?? [])]
            : [dropped.node.inputs?.[dropped.slot]?.link].filter((id) => id != null));
        const before = slotLinks();
        let closedTicks = 0;
        const finish = () => {
            if (this._heldMove !== held) return;
            clearInterval(timer);
            this._heldMove = null;
            const added = slotLinks().filter((id) => !before.includes(id)).map((id) => dropped.node.graph?.links[id]).filter(Boolean);
            // dismissed: a moved link goes back (and its waypoints go), unless "Add reroute here" kept the chain
            // extensions may route the new links (addReleaseSettler: the reroute extension routes them)
            const routed = [];
            this._runHooks("releaseSettler", (h) => {
                const links = h.handler(dropped, added);
                if (Array.isArray(links)) routed.push(...links.filter((link) => added.includes(link) && !routed.includes(link)));
                return false;
            });
            dropped.held.settle(!added.length && restore && !dropped.keep && !!dropped.held.detached.length, routed);
            this.setDirty(true, true);
        };
        // two quiet ticks: a menu entry may open the next menu or search box a moment later
        const timer = setInterval(() => {
            closedTicks = this._releaseUiOpen(menusBefore) ? 0 : closedTicks + 1;
            if (closedTicks >= 2) finish();
        }, 100);
        const held = { dropped, finish };
        this._heldMove = held;
    }

    /**
     * Shift-drag of a connected input dropped on another input (setting `LiteGraph.Canvas.ReconnectChoice`
     * "ask"): asks to move the link, keep both links or cancel. The move stays open (one undo step)
     * until a choice; closing the menu cancels it and restores the link.
     * @returns {boolean} true when the menu took over the drop
     */
    _askReconnect(node, slot, e, widget = null) {
        const connector = this.linkConnector;
        if (!connector.askOnDrop || LiteGraph.settings?.get("LiteGraph.Canvas.ReconnectChoice") === "move" || !connector.isMovingInputLink) return false;
        const original = connector.detached?.[0] ?? (connector.pendingMove && { target_id: connector.pendingMove.node.id, target_slot: connector.pendingMove.slot });
        const targetSlot = slot !== -1 || widget ? slot : connector.findTargetSlot(node);
        if ((targetSlot < 0 && !widget) || (original && original.target_id === node.id && original.target_slot === targetSlot)) return false;
        if (!connector.activateMove()) return false;
        let settled = false;
        const finish = (how) => {
            if (settled) return;
            settled = true;
            this._pendingReconnect = null;
            this._linkDropPreview = null;
            if (how === "cancel") connector.cancel();
            else connector.dropOnNode(node, targetSlot, { keepOriginal: how === "keep", widget });
            connector.reset();
            this.clearSlotHighlights();
            this.setDirty(true, true);
        };
        this._pendingReconnect = { node, slot: targetSlot, cancel: () => finish("cancel") };
        this._linkDropPreview = { target_id: node.id, target_slot: targetSlot };
        const input = node.inputs?.[targetSlot];
        LiteGraph.ContextMenu([
            { content: "Move the link here", callback: () => finish("move") },
            { content: "Keep both links", callback: () => finish("keep") },
            null,
            { content: "Cancel", callback: () => finish("cancel") },
        ], { event: e, title: "Reconnect to " + String(input?.label || input?.name || "input").replace(/[&<>]/g, ""), onClose: () => setTimeout(() => finish("cancel"), 0) });
        return true;
    }

    /** highlights the node (and input) a link choice would connect to, while a choice menu is open */
    drawLinkDropPreview(ctx) {
        const link = this._linkDropPreview;
        const node = link && this._contextMenuOpen() && this.graph?.getNodeById(link.target_id);
        if (!node) return;
        const title = node.flags?.collapsed ? 0 : LiteGraph.NODE_TITLE_HEIGHT;
        const width = node.flags?.collapsed ? (node._collapsed_width || LiteGraph.NODE_COLLAPSED_WIDTH) : node.size[0];
        const height = node.flags?.collapsed ? LiteGraph.NODE_TITLE_HEIGHT : node.size[1] + title;
        ctx.save();
        ctx.strokeStyle = "#7FD5FF";
        ctx.lineWidth = 2 / Math.max(this.ds.scale, 0.25);
        ctx.setLineDash?.([6, 4]);
        ctx.strokeRect(node.pos[0] - 4, node.pos[1] - (node.flags?.collapsed ? LiteGraph.NODE_TITLE_HEIGHT : title) - 4, width + 8, height + 8);
        ctx.setLineDash?.([]);
        if (!node.flags?.collapsed && link.target_slot != null && node.inputs?.[link.target_slot]) {
            const [x, y] = node.getConnectionPos(true, link.target_slot);
            ctx.fillStyle = "#7FD5FF";
            ctx.beginPath();
            ctx.arc(x, y, 6, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    /**
     * Pointer gesture for dragging nodes by one of them: every selected, unpinned node moves; the
     * drag is one undo step. A click on the collapse box (left of the title) collapses the node.
     * `node_dragged` is set for the whole gesture, for code that reads it.
     */
    /**
     * Pans the view as a CanvasPointer gesture (left drag on empty canvas, or middle drag).
     * A left click without a drag clears the selection, as before.
     * @param {PointerEvent} e - the pointer down
     * @param {boolean} clickDeselects
     */
    _dragCanvasGesture(e, clickDeselects) {
        const pointer = this.pointer;
        if (!pointer?.isDown || pointer.hasHandlers) {
            // no gesture tracked (not the primary pointer), or another gesture (a group) owns it: the flag as before
            this.dragging_canvas = true;
            return;
        }
        this.dragging_canvas = true;
        let last = [pointer.downEvent.x, pointer.downEvent.y]; // from the press: no movement is lost to the drift tolerance
        pointer.onDrag = (moveEvent) => {
            const x = moveEvent.clientX;
            const y = moveEvent.clientY;
            this.ds.offset[0] += (x - last[0]) / this.ds.scale;
            this.ds.offset[1] += (y - last[1]) / this.ds.scale;
            last = [x, y];
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        };
        if (clickDeselects) {
            pointer.onClick = () => this.deselectAllNodes(); // a click is short (CanvasPointer.click_time) and still
        }
        pointer.finally = () => {
            this.dragging_canvas = !!this._space_pan; // space still held: moving keeps panning
            this.dirty_canvas = true;
        };
    }

    // Collect stationary bounds once per drag, in a uniform grid so each move only looks at nearby
    // items. Compare the unsnapped pointer position on every move, so even slow movement can leave a guide.
    _alignmentTargets(excluded) {
        if (LiteGraph.settings?.get("LiteGraph.Canvas.SnapToItems") === false) return [];
        const targets = [];
        const { isLocked } = LiteGraph.LGraphGroup.resolveMembership(this.graph);
        for (const item of [...this.graph._nodes, ...this.graph._groups]) {
            if (excluded.has(item) || isLocked(item)) continue;
            const box = item.getBounding();
            if (this.visible_area?.[2] && !LiteGraph.overlapBounding(this.visible_area, box)) continue;
            targets.push(Array.from(box));
        }
        // the grid: cells of the snap range, each listing the boxes that overlap it
        const range = this._snapRange();
        const cell = Math.max(range, 64);
        const grid = new Map();
        for (const box of targets) {
            for (let cx = Math.floor(box[0] / cell); cx <= Math.floor((box[0] + box[2]) / cell); cx++) {
                for (let cy = Math.floor(box[1] / cell); cy <= Math.floor((box[1] + box[3]) / cell); cy++) {
                    const key = cx + "," + cy;
                    if (!grid.has(key)) grid.set(key, []);
                    grid.get(key).push(box);
                }
            }
        }
        targets.grid = grid;
        targets.cell = cell;
        return targets;
    }

    /** the snap range in graph units: `LiteGraph.Canvas.SnapRange` screen px at the current zoom */
    _snapRange() {
        const px = Number(LiteGraph.settings?.get("LiteGraph.Canvas.SnapRange") ?? 300);
        return (Number.isFinite(px) && px > 0 ? px : 300) / (this.ds?.scale || 1);
    }

    /**
     * The targets worth comparing for a dragged box: those within the snap range (from the grid),
     * and of those only the `LiteGraph.Canvas.SnapMaxItems` nearest (0: no cap).
     */
    _nearbyTargets(targets, bounds) {
        if (!targets.grid) return targets;
        const range = this._snapRange();
        const { grid, cell } = targets;
        const x0 = bounds[0] - range, y0 = bounds[1] - range, x1 = bounds[0] + bounds[2] + range, y1 = bounds[1] + bounds[3] + range;
        const found = new Set();
        for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
            for (let cy = Math.floor(y0 / cell); cy <= Math.floor(y1 / cell); cy++) {
                for (const box of grid.get(cx + "," + cy) ?? []) found.add(box);
            }
        }
        // the gap between two boxes (0 when they overlap); far boxes are dropped
        const gap = (box) => Math.hypot(
            Math.max(0, box[0] - (bounds[0] + bounds[2]), bounds[0] - (box[0] + box[2])),
            Math.max(0, box[1] - (bounds[1] + bounds[3]), bounds[1] - (box[1] + box[3])));
        const near = [];
        for (const box of found) {
            const distance = gap(box);
            if (distance <= range) near.push({ box, distance });
        }
        const cap = Number(LiteGraph.settings?.get("LiteGraph.Canvas.SnapMaxItems") ?? 12);
        if (cap > 0 && near.length > cap) near.sort((a, b) => a.distance - b.distance).length = cap;
        return near.map((entry) => entry.box);
    }

    _alignDrag(item, targets, e, dx, dy, resize = false) {
        this._guides = null;
        const delta = [dx, dy];
        if (!targets.length || e.shiftKey || LiteGraph.isPositionLocked(item)) return delta;
        const bounds = item.getBounding();
        const tolerance = 5 / this.ds.scale;
        const guides = [];
        // where the item would be without snapping: compare only the targets near that
        targets = this._nearbyTargets(targets, [bounds[0] + dx, bounds[1] + dy, bounds[2], bounds[3]]);
        for (let axis = 0; axis < 2; axis++) {
            let best = tolerance, guide;
            const length = bounds[axis + 2];
            const start = bounds[axis] + delta[axis];
            for (const box of targets) {
                for (const edge of resize ? [1] : [0, 1, 0.5]) {
                    const value = box[axis] + edge * box[axis + 2];
                    const distance = value - (start + edge * length);
                    if (Math.abs(distance) < best) {
                        best = Math.abs(distance);
                        guide = { axis, value, distance, box };
                    }
                }
            }
            if (guide) {
                delta[axis] += guide.distance;
                guides.push(guide);
            }
        }
        if (guides.length) this._guides = { item, guides };
        return delta;
    }

    _drawAlignmentGuides(ctx) {
        const { item, guides } = this._guides;
        const bounds = item.getBounding();
        ctx.save();
        ctx.strokeStyle = "#69d5ff";
        ctx.lineWidth = 1 / this.ds.scale;
        ctx.setLineDash([5 / this.ds.scale, 3 / this.ds.scale]);
        ctx.beginPath();
        for (const { axis, value, box } of guides) {
            const other = 1 - axis;
            const start = Math.min(bounds[other], box[other]);
            const end = Math.max(bounds[other] + bounds[other + 2], box[other] + box[other + 2]);
            ctx.moveTo(axis ? start : value, axis ? value : start);
            ctx.lineTo(axis ? end : value, axis ? value : end);
        }
        ctx.stroke();
        ctx.restore();
    }

    _dragNodesGesture(node, deferredSelect = null) {
        const graph = this.graph;
        const pointer = this.pointer;
        let transactionOpen = false;
        let ended = false;
        let targets;
        const last = [this.graph_mouse[0], this.graph_mouse[1]]; // from the press: no movement is lost to the drift tolerance
        // Keep click selection and collapse, but never start a move from a fixed node,
        // even when other, movable nodes are also selected.
        if (LiteGraph.isPositionLocked(node)) {
            this._fixedPress = true;
            this._guides = null;
            pointer.onClick = (e) => {
                if (deferredSelect) this.processNodeSelected(node, deferredSelect);
                if (this.isOverNodePin(node, e.canvasX, e.canvasY)) node.collapse();
            };
            return;
        }
        this.node_dragged = node;
        pointer.onDragStart = () => {
            targets = this._alignmentTargets(new Set(Object.values(this.selected_nodes)));
            graph.beforeChange();
            graph.beginTransaction("nodeDrag");
            transactionOpen = true;
        };
        pointer.onDrag = (e) => {
            const off = this._alignDrag(node, targets, e, e.canvasX - last[0], e.canvasY - last[1]);
            last[0] += off[0];
            last[1] += off[1];
            if (this.live_mode) return;
            for (const n of Object.values(this.selected_nodes)) {
                if (LiteGraph.isPositionLocked(n)) continue; // pinned nodes keep their position
                n.pos[0] += off[0];
                n.pos[1] += off[1];
                if (!n.is_selected) this.processNodeSelected(n, e);
                n.processCallbackHandlers("onDrag", { def_cb: n.onDrag }, off);
            }
            for (const reroute of this._movingReroutes()) reroute.move(off[0], off[1]); // selected reroutes come along
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        };
        pointer.onClick = (e) => {
            if (this.isOverNodePin(node, e.canvasX, e.canvasY)) {
                node.collapse();
                this.setDirty(true, true);
            }
        };
        pointer.onDragEnd = (e) => {
            for (const n of Object.values(this.selected_nodes)) {
                if (LiteGraph.isPositionLocked(n)) continue;
                n.pos[0] = Math.round(n.pos[0]);
                n.pos[1] = Math.round(n.pos[1]);
                if (graph.config.align_to_grid || this.align_to_grid) {
                    const [x, y] = n.pos;
                    n.alignToGrid();
                    // A visible guide takes priority over grid rounding along its axis.
                    for (const { axis } of this._guides?.guides ?? []) n.pos[axis] = axis === 0 ? x : y;
                }
            }
            for (const reroute of this._movingReroutes()) {
                reroute.pos[0] = Math.round(reroute.pos[0]);
                reroute.pos[1] = Math.round(reroute.pos[1]);
            }
            // TAG callback graphrenderer event entrypoint
            this.processCallbackHandlers("onNodeMoved", { def_cb: this.onNodeMoved }, node, this.selected_nodes);
            for (const n of Object.values(this.selected_nodes)) {
                if (!LiteGraph.isPositionLocked(n)) n.processCallbackHandlers("onMoved", { def_cb: n.onMoved }, node, this.selected_nodes);
            }
            if (e && !this.live_mode) this._runHooks("nodeDragEnd", (h) => h.handler(node, e)); // in the move's undo step
            graph.onGraphChanged({ action: "nodeDrag", doSave: true });
            graph.afterChange(node);
            ended = true;
        };
        pointer.finally = (e) => {
            if (deferredSelect && e && !transactionOpen && graph === this.graph) this.processNodeSelected(node, deferredSelect);
            if (transactionOpen && !ended) graph.afterChange(node); // cancelled: the hooks stay paired
            this._guides = null;
            if (transactionOpen && graph.isInTransaction) graph.commitTransaction();
            if (this.node_dragged === node) this.node_dragged = null;
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        };
        this._addDragPan(); // Space and the canvas edge pan the view during the drag
    }

    /**
     * Pointer gesture for moving a group (with the nodes and groups inside it; Ctrl moves the group
     * alone) or resizing it from its corner handle. One undo step per drag.
     */
    _dragGroupGesture(group, resizing) {
        const graph = this.graph;
        const pointer = this.pointer;
        let transactionOpen = false;
        let targets;
        const last = [this.graph_mouse[0], this.graph_mouse[1]];
        if (LiteGraph.isPositionLocked(group)) {
            this.selected_group = null;
            this._fixedPress = true;
            this._guides = null;
            pointer.onDrag = () => {}; // consume the press without starting a pan
            return;
        }
        this.selected_group = group;
        this.selected_group_resizing = resizing;
        if (!resizing) group.recomputeInsideNodes();
        pointer.onDragStart = () => {
            targets = this._alignmentTargets(new Set([group, ...group._nodes, ...group._groups]));
            graph.beginTransaction(resizing ? "groupResize" : "groupMove");
            transactionOpen = true;
        };
        pointer.onDrag = (e) => {
            if (resizing) {
                const [dx, dy] = this._alignDrag(group, targets, e,
                    e.canvasX - group.pos[0] - group.size[0], e.canvasY - group.pos[1] - group.size[1], true);
                group.size = [group.size[0] + dx, group.size[1] + dy];
            } else {
                const [dx, dy] = this._alignDrag(group, targets, e, e.canvasX - last[0], e.canvasY - last[1]);
                last[0] += dx;
                last[1] += dy;
                group.move(dx, dy, e.ctrlKey, true);
                if (dx || dy) this.processCallbackHandlers("onGroupMoving", { def_cb: this.onGroupMoving }, group, dx, dy);
            }
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        };
        pointer.onDragEnd = (e) => {
            group.move(Math.round(group.pos[0]) - group.pos[0], Math.round(group.pos[1]) - group.pos[1], e?.ctrlKey, true);
            group.pos[0] = Math.round(group.pos[0]);
            group.pos[1] = Math.round(group.pos[1]);
            group.recomputeInsideNodes();
            if (resizing) {
                this.processCallbackHandlers("onGroupResized", { def_cb: this.onGroupResized }, group);
                graph.onGraphChanged({ action: "groupResize", doSave: true });
            } else {
                this.processCallbackHandlers("onGroupMoved", { def_cb: this.onGroupMoved }, group);
                graph.onGraphChanged({ action: "groupMove", doSave: true });
            }
            graph.afterChange();
        };
        pointer.finally = () => {
            this._guides = null;
            if (transactionOpen && graph.isInTransaction) graph.commitTransaction();
            if (this.selected_group === group) this.selected_group = null;
            this.selected_group_resizing = false;
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        };
        this._addDragPan(); // Space and the canvas edge pan the view during the drag
    }

    /** Pointer gesture on a link's center marker: a click opens the link menu, a drag moves the link's target end. */
    _linkCenterGesture(link, downEvent) {
        this.pointer.onClick = () => this.showLinkMenu(link, downEvent);
        this.pointer.onDragStart = () => this._moveLinkInputGesture(link);
    }

    /** starts moving a link's target end (dragged from its origin output) */
    _moveLinkInputGesture(link) {
        this._startLinkDrag(() => {
            const target = this.graph.getNodeById(link.target_id);
            return !!target && this.linkConnector.moveInputLink(target, link.target_slot);
        });
    }

    /**
     * The basic press on a reroute, with no extension claiming it: a click selects (Shift/Ctrl adds),
     * a drag moves it with the selection, Shift-drag starts a new link from the output feeding it.
     * A double click only selects, so a misclick never removes a reroute.
     */
    _basicReroutePress(reroute, e, isDoubleClick) {
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        if (isDoubleClick) {
            this.pointer.onDoubleClick = () => this.selectItem(reroute, additive);
            return;
        }
        if (e.shiftKey && this._rerouteLinkPress(reroute, e)) return;
        this._rerouteMovePress(reroute, e);
    }

    /** a press that moves the reroute (and the selection it belongs to) */
    _rerouteMovePress(reroute, e) {
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        // a press on a selected reroute keeps the selection, so a drag moves all of it;
        // a click then applies the usual selection change
        const keepSelection = !!reroute.selected;
        if (!keepSelection) this.selectItem(reroute, additive);
        this._dragRerouteGesture(reroute);
        if (keepSelection) this.pointer.onClick = () => this.selectItem(reroute, additive);
    }

    /**
     * a press whose drag starts a new link from the reroute; a click selects it
     * @returns {boolean} false when nothing feeds the reroute
     */
    _rerouteLinkPress(reroute, e) {
        if (!LinkConnector.rerouteEnd(reroute, this.graph)) return false;
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        this.pointer.onClick = () => this.selectItem(reroute, additive);
        this.pointer.onDragStart = () => this._startLinkDrag(() => this.linkConnector.startFromReroute(reroute, this.graph));
        return true;
    }

    /**
     * The basic press on a link's centre marker, with no extension claiming it: a click opens the
     * link menu, a drag moves the link's target end. The wire body is left to the canvas.
     * @returns {boolean} true when the press is taken
     */
    _basicWirePress(hit, e, isDoubleClick) {
        const link = hit.link;
        if (hit.kind !== "marker" || isDoubleClick || this.graph?.links[link?.id] !== link) return false;
        this.pointer.onClick = () => this.showLinkMenu(link, e);
        this.pointer.onDragStart = () => this._moveLinkInputGesture(link);
        return true;
    }

    // ---- canvas interaction hooks: extensions take part in presses, link drags, drops and menus ----

    /** @returns {() => void} disposer */
    _addHook(name, entry, order = 0) {
        if (typeof entry.handler !== "function" && typeof entry.target !== "object") throw new TypeError(`canvas hook ${name}: handler must be a function`);
        const hooks = (this._hooks ??= {});
        const item = { ...entry, order: Number(order) || 0, seq: (this._hookSeq = (this._hookSeq ?? 0) + 1) };
        // copy on write: a run iterates the list it started with, so adding or removing a hook
        // during a run is safe without copying on every run (draw hooks run per link)
        hooks[name] = [...(hooks[name] ?? []), item].sort((x, y) => x.order - y.order || x.seq - y.seq);
        return () => {
            const list = hooks[name];
            if (list?.includes(item)) hooks[name] = list.filter((other) => other !== item);
        };
    }

    /** calls fn(entry) for each hook in order until one returns true; a throwing hook is logged and skipped */
    _runHooks(name, fn) {
        const list = this._hooks?.[name];
        if (!list) return null;
        for (const entry of list) {
            try {
                if (fn(entry) === true) return entry;
            } catch (error) {
                console.error?.(`canvas hook ${name} failed`, error);
            }
        }
        return null;
    }

    /**
     * Lets an extension take a press on what `hitTest` found, before the core's basic gesture.
     * The handler claims the press by returning true, after setting `canvas.pointer` handlers
     * (onClick, onDoubleClick, onDragStart, …).
     * `"canvas"` is a press on empty canvas or a group's body, before the group and pan gestures;
     * its hit carries `pos` and the `group` under it (or null).
     * @param {"reroute"|"wire"|"marker"|"overlay"|"canvas"} kind
     * @param {(hit: object, e: PointerEvent, info: {isDoubleClick: boolean, canvas: LGraphCanvas}) => boolean} handler
     * @param {{order?: number}} [options] - lower runs first (default 0, then registration order)
     * @returns {() => void} disposer
     */
    addPressHandler(kind, handler, { order = 0 } = {}) {
        if (!["reroute", "wire", "marker", "overlay", "canvas"].includes(kind)) throw new Error(`unknown press kind ${kind}`);
        return this._addHook("press", { kind, handler }, order);
    }

    _runPressHandlers(hit, e, isDoubleClick) {
        return !!this._runHooks("press", (h) => h.kind === hit.kind && h.handler(hit, e, { isDoubleClick: !!isDoubleClick, canvas: this }));
    }

    /**
     * A key pressed while a link is dragged (after Escape, which always cancels). Return true to
     * consume it. Keybindings are paused during a link drag, so this is the way to add keys there.
     * @param {(e: KeyboardEvent, connector: LinkConnector) => boolean} handler
     */
    addLinkDragKeyHandler(handler, { order = 0 } = {}) {
        return this._addHook("linkDragKey", { handler }, order);
    }

    /**
     * The Paste command, run by a key, before LiteGraph's own clipboard is pasted. Return true to take
     * the paste over: the key then keeps its browser default, so the document gets a `paste` event
     * with the system clipboard. The handler does the pasting (`pasteFromClipboard()` for our own).
     * @param {(e: KeyboardEvent, canvas: LGraphCanvas) => boolean} handler
     */
    addPasteKeyHandler(handler, { order = 0 } = {}) {
        return this._addHook("pasteKey", { handler }, order);
    }

    /**
     * A click (or double click) while click-to-connect holds a wire, before the click ends the link.
     * Return true to claim it (the wire stays held).
     * @param {(e: PointerEvent, hit: object, connector: LinkConnector, info: {isDoubleClick: boolean, canvas: LGraphCanvas}) => boolean} handler
     */
    addClickConnectHandler(handler, { order = 0 } = {}) {
        return this._addHook("clickConnect", { handler }, order);
    }

    /**
     * Something a dragged link can be dropped on, other than a node: `hover(hit, connector, canvas)`
     * returns a state (or null) while the pointer is over it, `drop(hit, connector, e, canvas)`
     * returns true when it took the drop (it ends the drag: connect, or cancel), and
     * `draw(ctx, state, canvas)` draws the hover state in graph space.
     * @param {{hover: Function, drop: Function, draw?: Function}} target
     */
    addLinkDropTarget(target, { order = 0 } = {}) {
        if (typeof target?.hover !== "function" || typeof target?.drop !== "function") throw new TypeError("a link drop target needs hover and drop");
        return this._addHook("dropTarget", { target }, order);
    }

    /**
     * A right click on the canvas outside nodes, before the canvas menu: `handler(hit, event)`
     * (hit from `hitTest`) returns true when it opened its own menu.
     */
    addContextMenuHandler(handler, { order = 0 } = {}) {
        return this._addHook("contextMenu", { handler }, order);
    }

    /**
     * The directions each segment of a path through reroutes leaves and enters with:
     * `handler(points, {link, start_dir, end_dir, router, canvas})` returns `[{start, end}]`, one
     * per segment (a direction is LiteGraph.RIGHT… or, for routers with `vectorDirs`, a vector
     * [x, y]), or null for the classic directions. See getLinkPathDirections.
     */
    addLinkPathDirections(handler, { order = 0 } = {}) {
        return this._addHook("linkPathDirections", { handler }, order);
    }

    /**
     * Draws reroutes another way: `draw(ctx, reroute, {color, alpha, active, floating, hovered,
     * canvas})` returns true when it drew the reroute (in graph space, ctx saved and restored
     * around it); otherwise the core's dot is drawn.
     */
    addRerouteRenderer(draw, { order = 0 } = {}) {
        return this._addHook("rerouteRenderer", { handler: draw }, order);
    }

    /** draws over the links and reroutes, in graph space: `draw(ctx, canvas)` */
    addOverlay(draw, { order = 0 } = {}) {
        return this._addHook("overlay", { handler: draw }, order);
    }

    /**
     * When the menus of a link released on empty space are closed: `handler(dropped, addedLinks)`
     * may return links (from `addedLinks`) to route through the dropped slot's route
     * (`dropped.route`: its waypoints, or a moved link's reroutes).
     */
    addReleaseSettler(handler, { order = 0 } = {}) {
        return this._addHook("releaseSettler", { handler }, order);
    }

    /**
     * At the end of a node drag, inside its undo step: `handler(node, e)`; return true to stop the
     * handlers after it. `node` is the node that was pressed; the selection moved with it.
     */
    addNodeDragEndHandler(handler, { order = 0 } = {}) {
        return this._addHook("nodeDragEnd", { handler }, order);
    }

    /** while a link is dragged: the drop target under the pointer, if any (see addLinkDropTarget) */
    _updateLinkDropTarget(x, y) {
        const connector = this.linkConnector;
        if (!connector?.isConnecting || !this._hooks?.dropTarget?.length) {
            this._linkDropTarget = null;
            return;
        }
        const hit = this.hitTest(x, y);
        let found = null;
        this._runHooks("dropTarget", (h) => {
            const state = h.target.hover(hit, connector, this);
            if (state) found = { target: h.target, state };
            return !!state;
        });
        this._linkDropTarget = found;
    }

    /** the hover state of drop targets, then the overlays */
    _drawOverlays(ctx) {
        const drop = this._linkDropTarget;
        if (drop && this.linkConnector?.isConnecting) {
            try { drop.target.draw?.(ctx, drop.state, this); } catch (error) { console.error?.("canvas link drop target draw failed", error); }
        }
        this._runHooks("overlay", (h) => { h.handler(ctx, this); return false; });
    }

    /**
     * Adds a reroute to a link at a position, in a segment of its path (see LGraph.addReroute), as
     * one undo step, and selects it.
     * @returns {Reroute|null}
     */
    insertRerouteOnWire(link, segment, pos) {
        const graph = this.graph;
        if (!graph || graph.links[link?.id] !== link) return null;
        const reroute = graph.transact("rerouteInsert", () => graph.addReroute([Math.round(pos[0]), Math.round(pos[1])], link, { segment }));
        if (reroute) this.selectItem(reroute);
        this.setDirty(true, true);
        return reroute ?? null;
    }

    /**
     * What is at a graph-space point, in the order the pointer resolves it: a slot, a node, a
     * reroute, a wire's centre marker, the wire itself, a group, or empty canvas. Nodes come before
     * reroutes and wires because they are drawn over them. Grab sizes are screen pixels (settings
     * `LiteGraph.Canvas.Reroute.HitRadius` and `WireHitRadius`), never smaller than what is drawn.
     * Wires are those of the last frame drawn.
     * @param {number} x - graph space
     * @param {number} y
     * @returns {{kind: "slot", node, slot: number, isInput: boolean}
     *   | {kind: "node", node} | {kind: "reroute", reroute} | {kind: "marker", link}
     *   | {kind: "wire", link, segment: number, pos: number[], t: number, distance: number}
     *   | {kind: "group", group} | {kind: "canvas"}}
     *   `segment` counts the link's pieces from its origin (0 = origin to the first reroute) and
     *   `t` is the fraction along that piece.
     */
    hitTest(x, y) {
        const graph = this.graph;
        if (!graph) return { kind: "canvas" };
        const scale = this.ds?.scale || 1;
        const px = (id, fallback) => {
            const value = LiteGraph.settings?.get?.(id);
            return (typeof value === "number" && value > 0 ? value : fallback) / scale;
        };
        const nodes = this.visible_nodes?.length ? this.visible_nodes : graph._nodes;

        // slots sit on the node's edge: look a little outside it
        const near = graph.getNodeOnPos(x, y, nodes, 10);
        if (near) {
            // a dragged link may land beside a slot or on its label; anything else needs the slot itself
            const dropping = !!this.linkConnector?.isConnecting;
            const pressed = dropping ? null : near.getSlotInPosition(x, y);
            if (pressed) return { kind: "slot", node: near, slot: pressed.slot, isInput: !!pressed.input };
            const input = dropping ? this.isOverNodeInput(near, x, y) : -1;
            if (input !== -1) return { kind: "slot", node: near, slot: input, isInput: true };
            const output = dropping ? this.isOverNodeOutput(near, x, y) : -1;
            if (output !== -1) return { kind: "slot", node: near, slot: output, isInput: false };
        }
        const node = graph.getNodeOnPos(x, y, nodes);
        if (node) return { kind: "node", node };

        const reroute = graph.getRerouteOnPos?.(x, y, this._rerouteHitRadius(), this._hiddenReroutes);
        if (reroute) return { kind: "reroute", reroute };

        const wireRadius = px("LiteGraph.Canvas.Reroute.WireHitRadius", 6);
        const markerHalf = Math.max(wireRadius, 4);
        for (const link of this.visible_links) {
            const center = !link._markerHidden && link._pos;
            if (center && Math.abs(x - center[0]) <= markerHalf && Math.abs(y - center[1]) <= markerHalf) return { kind: "marker", link };
        }

        const best = this.wireAt(x, y);
        if (best) return best;

        const group = graph.getGroupOnPos?.(x, y);
        if (group) return { kind: "group", group };
        return { kind: "canvas" };
    }

    /**
     * The wire nearest a graph-space point within the grab distance, whatever is drawn over it
     * (hitTest gives nodes and reroutes first).
     * @returns {{kind: "wire", link, segment: number, pos: number[], t: number, distance: number}|null}
     */
    wireAt(x, y) {
        const scale = this.ds?.scale || 1;
        const setting = LiteGraph.settings?.get?.("LiteGraph.Canvas.Reroute.WireHitRadius");
        const wireRadius = (typeof setting === "number" && setting > 0 ? setting : 6) / scale;
        const tolerance = Math.max(wireRadius, (this.connections_width ?? 3) / 2 + 1);
        let best = null;
        for (const hit of this._wireHits) {
            hit.samples ??= linkWirePoints(hit.router, hit.rl);
            hit.box ??= linkWireBox(hit.samples);
            const [bx, by, bw, bh] = hit.box;
            if (x < bx - tolerance || x > bx + bw + tolerance || y < by - tolerance || y > by + bh + tolerance) continue;
            hit.chunks ??= linkWireChunks(hit.samples);
            const nearest = linkNearestOnPolyline(hit.samples, x, y, { chunks: hit.chunks, within: tolerance });
            if (nearest.distance <= tolerance && (!best || nearest.distance < best.distance)) {
                best = { kind: "wire", link: hit.link, segment: hit.segment, pos: nearest.pos, t: nearest.t, distance: nearest.distance };
            }
        }
        return best;
    }

    /**
     * Selects a reroute's chain: every reroute on the links (and floating links) that pass through it.
     * @param {Reroute} reroute
     * @param {boolean} [additive] - keep the current selection
     * @returns {Reroute[]} the chain, origin side first
     */
    selectRerouteChain(reroute, additive = false) {
        const graph = this.graph;
        if (!graph || !reroute) return [];
        const chain = new Set();
        const linkIds = graph.getRerouteLinkIds().get(reroute.id) ?? [];
        for (const id of linkIds) for (const r of graph.getRerouteChain(graph.links[id])) chain.add(r);
        for (const floating of graph.getFloatingLinksThrough(reroute.id)) for (const r of graph.getRerouteChain(floating)) chain.add(r);
        chain.add(reroute);
        let first = !additive;
        for (const r of chain) {
            this.selectItem(r, !first);
            first = false;
        }
        this.setDirty(true, true);
        return [...chain];
    }

    /** the reroutes a drag moves: the selected ones, plus `extra` */
    _movingReroutes(extra = null) {
        const reroutes = new Set();
        for (const item of this._selected_items ?? []) {
            if (this.graph?.reroutes?.get?.(item.id) === item && !LiteGraph.isPositionLocked(item)) reroutes.add(item);
        }
        if (extra && !LiteGraph.isPositionLocked(extra)) reroutes.add(extra);
        return reroutes;
    }

    /**
     * Pointer gesture for dragging a reroute, with the other selected reroutes and nodes (handlers
     * on this.pointer; one undo step per drag).
     */
    _dragRerouteGesture(reroute) {
        if (LiteGraph.isPositionLocked(reroute)) return;
        const graph = this.graph;
        const pointer = this.pointer;
        let transactionOpen = false;
        let last = [this.graph_mouse[0], this.graph_mouse[1]]; // from the press: no movement is lost to the drift tolerance
        this.dragging_reroute = reroute;
        pointer.onDragStart = () => {
            graph.beginTransaction("rerouteMove");
            transactionOpen = true;
        };
        pointer.onDrag = (e) => {
            if (!last) return;
            const dx = e.canvasX - last[0];
            const dy = e.canvasY - last[1];
            for (const item of this._movingReroutes(reroute)) item.move(dx, dy);
            for (const node of Object.values(this.selected_nodes)) {
                if (LiteGraph.isPositionLocked(node)) continue;
                node.pos[0] += dx;
                node.pos[1] += dy;
            }
            last = [e.canvasX, e.canvasY];
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        };
        pointer.onDragEnd = () => {
            const grid = graph.config.align_to_grid || this.align_to_grid ? LiteGraph.CANVAS_GRID_SIZE : 0;
            for (const item of this._movingReroutes(reroute)) {
                item.pos[0] = grid ? grid * Math.round(item.pos[0] / grid) : Math.round(item.pos[0]);
                item.pos[1] = grid ? grid * Math.round(item.pos[1] / grid) : Math.round(item.pos[1]);
            }
            for (const node of Object.values(this.selected_nodes)) {
                if (LiteGraph.isPositionLocked(node)) continue;
                node.pos[0] = Math.round(node.pos[0]);
                node.pos[1] = Math.round(node.pos[1]);
                if (grid) node.alignToGrid();
            }
            graph.onGraphChanged({ action: "rerouteMove" });
        };
        pointer.finally = () => {
            if (transactionOpen && graph.isInTransaction) graph.commitTransaction();
            this.dragging_reroute = null;
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
        };
        this._addDragPan(); // Space and the canvas edge pan the view during the drag
    }

    /**
     * deletes all nodes in the current selection from the graph
     * @method deleteSelectedNodes
     **/
    /** deletes the selected nodes as one undoable change */
    deleteSelectedNodes() {
        if (!this.graph?.transact) return this._deleteSelectedNodes();
        return this.graph.transact("deleteSelectedNodes", () => this._deleteSelectedNodes());
    }

    _deleteSelectedNodes() {

        this.graph.beforeChange();

        for (let i in this.selected_nodes) {
            var node = this.selected_nodes[i];

            if(node.block_delete)
                continue;

            // TODO make a better version
            // TODO should be an option default off
            // should use auto connect
            // autoconnect when possible (very basic, only takes into account first input-output)
            if(node.inputs && node.inputs.length && node.outputs && node.outputs.length && LiteGraph.isValidConnection( node.inputs[0].type, node.outputs[0].type ) && node.inputs[0].link && node.outputs[0].links && node.outputs[0].links.length ) {
                var input_link = node.graph.links[node.inputs[0].link];
                var output_link = node.graph.links[node.outputs[0].links[0]];
                var input_node = node.getInputNode(0);
                var output_node = node.getOutputNodes(0)[0];
                if(input_node && output_node)
                    input_node.connect( input_link.origin_slot, output_node, output_link.target_slot );
            }

            this.graph.remove(node);
            this.processCallbackHandlers("onNodeDeselected",{
                def_cb: this.onNodeDeselected
            }, node);
        }
        this.selected_nodes = {};
        this.current_node = null;
        this.highlighted_links = {};
        this.setDirty(true);
        this.graph.afterChange();
    }

    _forgetKeyboardPointer = (event) => {
        this._lastPointerClient = null;
        this._pauseClickPreview?.();
        if (event && this.nodeLabelMode() === "hover" && this.node_over?.mouseOver) {
            const node = this.node_over;
            this.node_over = null;
            node.mouseOver = false;
            node.processCallbackHandlers("onMouseLeave", { def_cb: node.onMouseLeave }, event);
            this.setDirty(true, true);
        }
    };

    _keyboardViewport() {
        const rect = this.canvas?.getBoundingClientRect();
        return this.viewport ?? [0, 0, rect?.width ?? 0, rect?.height ?? 0];
    }

    _keyboardPointer() {
        const rect = this.canvas.getBoundingClientRect();
        const [left, top, width, height] = this._keyboardViewport();
        const [x, y] = this._lastPointerClient ?? [];
        if (x >= rect.left + left && x < rect.left + left + width && y >= rect.top + top && y < rect.top + top + height) {
            return [x, y];
        }
        return [rect.left + left + width / 2, rect.top + top + height / 2];
    }

    _keyboardMenuEvent() {
        const [clientX, clientY] = this._keyboardPointer();
        const rect = this.canvas.getBoundingClientRect();
        const event = new (this.getCanvasWindow().MouseEvent)("contextmenu", { clientX, clientY, button: 2 });
        [event.canvasX, event.canvasY] = this.ds.convertCanvasToOffset([clientX - rect.left, clientY - rect.top]);
        return event;
    }

    nodeAtKeyboardPointer() {
        if (!this._lastPointerClient || !this.canvas || !this.graph) return null;
        const [x, y] = this._keyboardPointer();
        if (x !== this._lastPointerClient[0] || y !== this._lastPointerClient[1]) return null;
        const event = this._keyboardMenuEvent();
        return this.graph.getNodeOnPos(event.canvasX, event.canvasY, this.visible_nodes, 5);
    }

    _openPointerContextMenu(node, event) {
        if (node) {
            this.withSelectionReason("context-menu", () => {
                if (Object.keys(this.selected_nodes).length && (this.selected_nodes[node.id] || event.shiftKey || event.ctrlKey || event.metaKey)) {
                    if (!this.selected_nodes[node.id]) this.selectNodes([node], true);
                } else this.selectNodes([node]);
            });
        }
        return this.processContextMenu(node, event);
    }

    /**
     * Runs fn with selection changes labelled by reason (the `reason` of selection-changed and the
     * second argument of onSelectionChange). Nested calls use the innermost reason.
     * @param {"pointer"|"keyboard"|"context-menu"|"api"} reason
     * @param {Function} fn
     * @returns {*} what fn returns
     */
    withSelectionReason(reason, fn) {
        const previous = this._selectionReason;
        this._selectionReason = reason;
        try { return fn(); } finally { this._selectionReason = previous; }
    }

    openContextMenuAtPointer() {
        LGraphCanvas.active_canvas = this;
        const event = this._keyboardMenuEvent();
        const node = this.graph.getNodeOnPos(event.canvasX, event.canvasY, this.visible_nodes, 5);
        return this._openPointerContextMenu(node, event);
    }

    panViewport(dx, dy) {
        this.ds.offset[0] += dx / this.ds.scale;
        this.ds.offset[1] += dy / this.ds.scale;
        this.setDirty(true, true);
    }

    zoomBy(factor) {
        const [x, y, width, height] = this._keyboardViewport();
        this.ds.changeDeltaScale(factor, [x + width / 2, y + height / 2]);
    }

    fitGraph() {
        if (!this.graph) return;
        const [x, y, width, height] = this._keyboardViewport();
        if (width <= 0 || height <= 0) return;
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        const bounds = new Float32Array(4);
        const include = (x, y, w, h) => {
            if (![x, y, w, h].every(Number.isFinite)) return;
            left = Math.min(left, x); top = Math.min(top, y);
            right = Math.max(right, x + w); bottom = Math.max(bottom, y + h);
        };
        for (const node of this.graph._nodes) include(...node.getBounding(bounds, true));
        for (const group of this.graph._groups) include(...group.getBounding(bounds));
        for (const reroute of this.graph.reroutes.values()) include(reroute.pos[0] - 6, reroute.pos[1] - 6, 12, 12);
        const scale = this.ds.scale = LiteGraph.clamp(Number.isFinite(left) ? Math.min(
            Math.max(width - 96, width * 0.5) / Math.max(1, right - left),
            Math.max(height - 96, height * 0.5) / Math.max(1, bottom - top), 1,
        ) : 1, this.ds.min_scale, this.ds.max_scale);
        if (Number.isFinite(left)) {
            this.ds.offset[0] = (x + width / 2) / scale - (left + right) / 2;
            this.ds.offset[1] = (y + height / 2) / scale - (top + bottom) / 2;
        } else this.ds.offset.fill(0);
        this.setDirty(true, true);
    }

    /** Fit a set of nodes and groups in the current viewport without enlarging small items. */
    frameItems(items, area = null) {
        const [vx, vy, width, height] = area ?? this.viewport ?? [0, 0, this.cssWidth, this.cssHeight];
        if (!items.length || width <= 96 || height <= 96) return;
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        const bounds = new Float32Array(4);
        for (const item of items) {
            const [x, y, w, h] = item.getBounding(bounds);
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x + w);
            bottom = Math.max(bottom, y + h);
        }
        const ds = this.ds;
        ds.scale = Math.max(ds.min_scale, Math.min(1, ds.max_scale, (width - 96) / (right - left), (height - 96) / (bottom - top)));
        ds.offset[0] = (vx + width / 2) / ds.scale - (left + right) / 2;
        ds.offset[1] = (vy + height / 2) / ds.scale - (top + bottom) / 2;
        this.setDirty(true, true);
    }

    /**
     * Highlights nodes without selecting them, for a host or an extension (for example: the
     * nodes bound to the object selected elsewhere). Each owner holds one highlight; setting it
     * again replaces it. Highlights are drawn as an outline around the node, are not saved, and
     * leave the selection alone.
     * @param {*} owner any key, such as a string or the caller itself
     * @param {Array<LGraphNode|number|string>} nodes nodes, or ids in the graph shown now
     * @param {{color?: string}} [style]
     * @returns {Function} clears this highlight (same as clearHighlight(owner))
     */
    setHighlight(owner, nodes, { color = LGraphCanvas.HIGHLIGHT_COLOR } = {}) {
        this._highlights ??= new Map();
        const resolved = new Set();
        for (const entry of nodes ?? []) {
            const node = typeof entry === "object" ? entry : this.graph?.getNodeById(entry);
            if (node) resolved.add(node);
        }
        if (resolved.size) this._highlights.set(owner, { nodes: resolved, color });
        else this._highlights.delete(owner);
        this.setDirty(true, false);
        return () => this.clearHighlight(owner);
    }

    /** Removes an owner's highlight (setHighlight); other owners keep theirs. */
    clearHighlight(owner) {
        if (this._highlights?.delete(owner)) this.setDirty(true, false);
    }

    /** The highlight colours of a node, one per owner that highlights it, in the order they were set. */
    getNodeHighlights(node) {
        if (!this._highlights?.size) return [];
        const colors = [];
        for (const { nodes, color } of this._highlights.values()) if (nodes.has(node)) colors.push(color);
        return colors;
    }

    /**
     * Brings nodes into view: frames them (as Jump does) when they are in the graph shown now.
     * @param {Array<LGraphNode|number|string>} nodes nodes or ids
     * @param {{area?: number[]}} [options] `area`: the part of the canvas to use, [x, y, width, height] in
     *   CSS pixels, when something covers the rest (default: all of it)
     * @returns {boolean} whether any node was in the shown graph
     */
    revealNodes(nodes, { area = null } = {}) {
        const shown = (nodes ?? []).map((entry) => typeof entry === "object" ? entry : this.graph?.getNodeById(entry))
            .filter((node) => node && node.graph === this.graph);
        if (!shown.length) return false;
        this.frameItems(shown, area);
        return true;
    }

    /** Search the displayed graph, prioritizing groups and annotations over other nodes. */
    showJumpMenu(anchor) {
        this._closeJump?.();
        const doc = this.canvas.ownerDocument;
        const graph = this.graph;
        const panel = doc.createElement("div");
        panel.className = "lg-jump";
        const input = doc.createElement("input");
        input.type = "search";
        input.placeholder = "Find a group, note or node…";
        input.setAttribute("aria-label", "Jump to graph element");
        const list = doc.createElement("div");
        panel.append(input, list);
        (doc.fullscreenElement || doc.body).append(panel);
        const box = (anchor || this.canvas).getBoundingClientRect();
        panel.style.left = Math.max(4, Math.min(anchor ? box.left : box.left + (box.width - panel.offsetWidth) / 2,
            doc.documentElement.clientWidth - panel.offsetWidth - 4)) + "px";
        panel.style.top = Math.max(4, Math.min((anchor ? box.bottom : box.top) + 6, doc.documentElement.clientHeight / 2)) + "px";
        const close = () => {
            doc.removeEventListener("pointerdown", outside, true);
            panel.remove();
            this._closeJump = null;
        };
        const outside = e => { if (!panel.contains(e.target) && !anchor?.contains(e.target)) close(); };
        doc.addEventListener("pointerdown", outside, true);
        this._closeJump = close;
        // the group a node sits in tells apart nodes that share a title
        const groupOf = new Map();
        for (const group of graph._groups) {
            for (const member of group._nodes ?? []) if (!groupOf.has(member)) groupOf.set(member, group.title || "Group");
        }
        const entry = (item, kind, label, rank) => {
            const title = String(label).toLowerCase();
            return { item, kind, label, rank, title, haystack: title + " " + kind.toLowerCase() };
        };
        const entries = graph._groups.map(item => entry(item, "Group", item.title || "Group", 0));
        for (const item of graph._nodes) {
            const type = item.type || "";
            const annotation = /(?:note|label|sticker|sticky|comment|annotation|^widget\/text$)/i.test(type);
            const props = item.properties ?? {};
            const text = annotation && [props.text, props.label, props.note, props.value, item.widgets?.[0]?.value]
                .find(value => typeof value === "string" && value.trim());
            const title = item.title || type;
            const label = annotation && text ? title + " · " + text.slice(0, 240) : title;
            const group = groupOf.get(item);
            entries.push(entry(item, type + " #" + item.id + (group ? " · " + group : ""), label, annotation ? 1 : 2));
        }
        const LIMIT = 100;
        // whole title, then title start, then a word start, then anywhere; groups and notes first within each
        const score = (candidate, terms, query) => {
            if (!terms.every(term => candidate.haystack.includes(term))) return -1;
            const title = candidate.title;
            const place = !query ? 3 : title === query ? 0 : title.startsWith(query) ? 1 :
                terms.every(term => title.startsWith(term) || title.includes(" " + term)) ? 2 : 3;
            return place * 4 + candidate.rank;
        };
        let index = 0;
        const activate = next => {
            const rows = list.querySelectorAll("button");
            if (!rows.length) return;
            rows[index]?.classList.remove("active");
            index = (next + rows.length) % rows.length;
            rows[index].classList.add("active");
            rows[index].scrollIntoView?.({ block: "nearest" });
        };
        const render = () => {
            list.replaceChildren();
            const query = input.value.toLowerCase().trim();
            const terms = query ? query.split(/\s+/) : [];
            const matches = [];
            for (const candidate of entries) {
                const value = score(candidate, terms, query);
                if (value >= 0) matches.push([value, candidate]);
            }
            // a stable sort keeps graph order within a score
            matches.sort((a, b) => a[0] - b[0]);
            for (const [, { item, kind, label }] of matches.slice(0, LIMIT)) {
                const row = doc.createElement("button");
                row.type = "button";
                row.tabIndex = -1;
                row.title = row.textContent = label;
                const tag = doc.createElement("small");
                tag.textContent = kind;
                row.append(tag);
                row.onclick = () => {
                    close();
                    if (this.graph === graph && item.graph === graph) {
                        this.selectItem(item);
                        this.frameItems([item]);
                    }
                    this.canvas.focus();
                };
                list.append(row);
            }
            if (!matches.length) list.textContent = "No matches";
            else if (matches.length > LIMIT) {
                const more = doc.createElement("div");
                more.className = "lg-jump-more";
                more.textContent = `${matches.length - LIMIT} more of ${matches.length}; type to narrow`;
                list.append(more);
            }
            activate(0);
        };
        input.oninput = render;
        input.onkeydown = e => {
            e.stopPropagation();
            if (e.key === "ArrowDown" || e.key === "ArrowUp") activate(index + (e.key === "ArrowDown" ? 1 : -1));
            else if (e.key === "Enter") list.querySelectorAll("button")[index]?.click();
            else if (e.key === "Escape") { close(); this.canvas.focus(); }
            else if (e.key === "Tab") { close(); return; }
            else return;
            e.preventDefault();
        };
        render();
        input.focus();
    }

    /**
     * centers the camera on a given node
     * @method centerOnNode
     **/
    centerOnNode(node) {
        this.ds.offset[0] =
            -node.pos[0] -
            node.size[0] * 0.5 +
            (this.cssWidth * 0.5) / this.ds.scale;
        this.ds.offset[1] =
            -node.pos[1] -
            node.size[1] * 0.5 +
            (this.cssHeight * 0.5) / this.ds.scale;
        this.setDirty(true, true);
    }

    recenter(){
        this.ds.offset[0] = 0;
        this.ds.offset[1] = 0;
        this.setDirty(true, true);
    }
    
    // BAD WIP
    // TODO check right scaling and positioning
    /*centerOnSelection(){
        // const canvas = LGraphCanvas.active_canvas;
        const bounds = this.getBoundaryForSelection();
        if(bounds){
            const boundPos = [bounds[0], bounds[1]];
            var canvasPos = this.convertCanvasToOffset(boundPos);
            this.ds.offset[0] = canvasPos[0]; // - (this.canvas.width * 0.5) / this.ds.scale;
            this.ds.offset[1] = canvasPos[1]; // - (this.canvas.height * 0.5) / this.ds.scale;
            this.ds.changeScale(this.cssWidth/bounds[2]*2, [canvasPos[0]+bounds[2]/2,canvasPos[1]+bounds[3]/2]);
            this.setDirty(true, true);
            return true;
        }else{
            return false;
        }
    }*/

    getMouseCoordinates(){
        return this.graph_mouse;
    }

    // getAdjustedMouseCoordinates(pos){
    //     var clientX_rel = 0;
    //     var clientY_rel = 0;

    //     if (this.canvas) {
    //         var b = this.canvas.getBoundingClientRect();
    //         clientX_rel = pos[0] - b.left;
    //         clientY_rel = pos[1] - b.top;
    //     } else {
    //         clientX_rel = pos[0];
    //         clientY_rel = pos[1];
    //     }
        
    //     return [clientX_rel / this.ds.scale - this.ds.offset[0]
    //             ,clientY_rel / this.ds.scale - this.ds.offset[1]
    //         ];
    // }

    /**
     * adds some useful properties to a mouse event, like the position in graph coordinates
     * @method adjustMouseEvent
     **/
    adjustMouseEvent(e) {
        let clientX_rel = 0;
        let clientX = 0;
        let clientY_rel = 0;
        let clientY = 0;

        if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) {
            // simulate position via event (little hack)
            const mouseCoord = this.getMouseCoordinates();
            const gloCoord = this.convertOffsetToEditorArea(mouseCoord);
            
            // need prompt to be absolute positioned relative to editor-area that needs relative positioning
            
            // prevent error for some read-only events: setting getter-only property
            try{
                e.clientX = gloCoord[0];
                e.clientY = gloCoord[1];
            }catch(error){
                LiteGraph.log_debug("lgraphcanvas","adjustMouseEvent","failed set custom prop on event",e);
            }
            clientX = gloCoord[0];
            clientY = gloCoord[1];
        }else{
            clientX = e.clientX;
            clientY = e.clientY;
        }

        if (this.canvas) {
            var b = this.canvas.getBoundingClientRect();
            clientX_rel = clientX - b.left;
            clientY_rel = clientY - b.top;
        } else {
            clientX_rel = clientX;
            clientY_rel = clientY;
        }

        // e.deltaX = clientX_rel - this.last_mouse_position[0];
        // e.deltaY = clientY_rel- this.last_mouse_position[1];

        this.last_mouse_position[0] = clientX_rel;
        this.last_mouse_position[1] = clientY_rel;

        e.canvasX = clientX_rel / this.ds.scale - this.ds.offset[0];
        e.canvasY = clientY_rel / this.ds.scale - this.ds.offset[1];

        // DBG EXCESS LiteGraph.log_verbose("pointerevents: adjustMouseEvent "+e.clientX+":"+e.clientY+" "+clientX_rel+":"+clientY_rel+" "+e.canvasX+":"+e.canvasY);
    }

    /**
     * changes the zoom level of the graph (default is 1), you can pass also a place used to pivot the zoom
     * @method setZoom
     **/
    setZoom(value, zooming_center) {
        this.ds.changeScale(value, zooming_center);
        
        /*
        if(!zooming_center && this.canvas)
            zooming_center = [this.canvas.width * 0.5,this.canvas.height * 0.5];

        var center = this.convertOffsetToCanvas( zooming_center );

        this.ds.scale = value;

        if(this.scale > this.max_zoom)
            this.scale = this.max_zoom;
        else if(this.scale < this.min_zoom)
            this.scale = this.min_zoom;

        var new_center = this.convertOffsetToCanvas( zooming_center );
        var delta_offset = [new_center[0] - center[0], new_center[1] - center[1]];

        this.offset[0] += delta_offset[0];
        this.offset[1] += delta_offset[1];
        */

        this.dirty_canvas = true;
        this.dirty_bgcanvas = true;
    }

    /**
     * converts a coordinate from graph coordinates to canvas2D coordinates
     * @method convertOffsetToCanvas
     **/
    convertOffsetToCanvas(pos, out) {
        return this.ds.convertOffsetToCanvas(pos, out);
    }

    /**
     * converts a coordinate from Canvas2D coordinates to graph space
     * @method convertCanvasToOffset
     **/
    convertCanvasToOffset(pos, out) {
        return this.ds.convertCanvasToOffset(pos, out);
    }
    
    /**
     * converts a coordinate from Canvas2D coordinates to global space
     * @method convertCanvasToOffset
     **/
    convertOffsetToEditorArea(pos) {
        // working actually for absolute positioning to editor-area eg. prompt with class graphdialog
        const rect = this.canvas.getBoundingClientRect();
        const canvasPos = this.convertOffsetToCanvas(pos);
        // return [canvasPos[0]+rect.left, canvasPos[1]+rect.top];
        return [canvasPos[0]+rect.left, canvasPos[1]+rect.top];
        // not working
        // const canvasAbsPos = this.cumulativeOffset(this.canvas);
        // const canvasPos = this.convertOffsetToCanvas(pos);
        // return [canvasPos[0]+canvasAbsPos[0], pos[1]+canvasAbsPos[1]];
    }

    // converts event coordinates from canvas2D to graph coordinates
    convertEventToCanvasOffset(e) {
        const rect = this.canvas.getBoundingClientRect();
        return this.convertCanvasToOffset([
            e.clientX - rect.left,
            e.clientY - rect.top,
        ]);
    }

    cumulativeOffset(element) {
        var top = 0, left = 0;
        do {
            top += element.offsetTop  || 0;
            left += element.offsetLeft || 0;
            element = element.offsetParent;
        } while(element);
        // return {top: top, left: left};
        return [left, top];
    }

    /**
     * brings a node to front (above all other nodes)
     * @method bringToFront
     **/
    bringToFront(node) {
        var i = this.graph._nodes.indexOf(node);
        if (i == -1) {
            return;
        }

        this.graph._nodes.splice(i, 1);
        this.graph._nodes.push(node);
    }

    /**
     * sends a node to the back (below all other nodes)
     * @method sendToBack
     **/
    sendToBack(node) {
        var i = this.graph._nodes.indexOf(node);
        if (i == -1) {
            return;
        }

        this.graph._nodes.splice(i, 1);
        this.graph._nodes.unshift(node);
    }

    /**
     * checks which nodes are visible (inside the camera area)
     * @method computeVisibleNodes
     **/
    computeVisibleNodes(nodes, out) {
        var visible_nodes = out || [];
        visible_nodes.length = 0;
        nodes = nodes || this.graph._nodes;
        for (var i = 0, l = nodes.length; i < l; ++i) {
            var n = nodes[i];

            // skip rendering nodes in live mode (all show while editing Live visibility)
            if (this.live_mode && !this.live_edit_visibility && !this.isNodeShownLive(n)) {
                continue;
            }

            if (!LiteGraph.overlapBounding(this.visible_area, n.getBounding(temp, true))) {
                continue;
            } // out of the visible area

            visible_nodes.push(n);
        }
        return visible_nodes;
    }

    /**
     * renders the whole canvas content, by rendering in two separated canvas, one containing the background grid and the connections, and one containing the nodes)
     * @method draw
     **/
    /**
     * Emits `viewport-changed {offset, scale, visible_area}` once when the view moved or zoomed
     * since the last frame (checked when drawing, so no timer is needed).
     */
    _checkViewportChanged() {
        const ds = this.ds;
        if (!ds) return;
        const last = this._last_viewport;
        if (last && last[0] === ds.offset[0] && last[1] === ds.offset[1] && last[2] === ds.scale) return;
        this._last_viewport = [ds.offset[0], ds.offset[1], ds.scale];
        if (!last) return; // the first frame is not a change
        this._emit("viewport-changed", { offset: [ds.offset[0], ds.offset[1]], scale: ds.scale, visible_area: Array.from(ds.visible_area ?? []) });
    }

    draw(force_canvas, force_bgcanvas) {
        if (!this.canvas || this.canvas.width == 0 || this.canvas.height == 0) {
            return;
        }

        // fps counting
        var now = LiteGraph.getTime();
        this.render_time = (now - this.last_draw_time) * 0.001;
        this.last_draw_time = now;

        if (this.graph) {
            this.ds.computeVisibleArea(this.viewport);
        }
        this._checkViewportChanged();

        if (
            this.dirty_bgcanvas ||
            force_bgcanvas ||
            this.always_render_background ||
            (this.graph &&
                this.graph._last_trigger_time &&
                now - this.graph._last_trigger_time < 1000) ||
            this._link_activity_until > now // a link activity highlight is fading
        ) {
            this.drawBackCanvas();
        }

        var draw_front_canvas = this.dirty_canvas || force_canvas;
        if (draw_front_canvas) {
            this.drawFrontCanvas();
        }

        this.fps = this.render_time ? 1.0 / this.render_time : 0;
        this.frame += 1;

        // update low qualty counter
        if (this.ds.scale < 0.7) {
            if (draw_front_canvas) {
                // count only slow frames with havy rendering
                var threshold = this.low_quality_rendering_threshold;
                const acceptable_fps = 45;
                if (this.fps < acceptable_fps) {
                    this.low_quality_rendering_counter += acceptable_fps / this.fps;
                    this.low_quality_rendering_counter = Math.min(this.low_quality_rendering_counter, 2 * threshold); // clamp counter
                } else {
                    // make 100 slower the recovery as there are a lot of cahced rendering calls
                    this.low_quality_rendering_counter -= this.fps / acceptable_fps * 0.01;
                    this.low_quality_rendering_counter = Math.max(this.low_quality_rendering_counter, 0); // clamp counter
                }
            }
        } else {
            // force reset to high quality when zoomed in
            this.low_quality_rendering_counter = 0;
        }
    }

    /**
     * draws the front canvas (the one containing all the nodes)
     * @method drawFrontCanvas
     **/
    drawFrontCanvas() {
        this.dirty_canvas = false;

        if (!this.ctx) {
            this.ctx = this.bgcanvas.getContext("2d");
        }
        var ctx = this.ctx;
        if (!ctx) {
            // maybe is using webgl...
            LiteGraph.log_warn("lgraphcanvas", "drawFrontCanvas", "no ctx", this);
            return;
        }

        var canvas = this.canvas;
        if ( ctx.start2D && !this.viewport ) {
            ctx.start2D();
            ctx.restore();
        }
        // base transform: draw in CSS pixels on a (possibly) high-DPI backing store
        ctx.setTransform(this.pixel_ratio, 0, 0, this.pixel_ratio, 0, 0);

        // clip dirty area if there is one, otherwise work in full canvas
        var area = this.viewport || this.dirty_area;
        if (area) {
            ctx.save();
            ctx.beginPath();
            ctx.rect( area[0],area[1],area[2],area[3] );
            ctx.clip();
        }

        // clear
        // canvas.width = canvas.width;
        if (this.clear_background) {
            if(area)
                ctx.clearRect( area[0],area[1],area[2],area[3] );
            else
                ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
        }

        // draw bg canvas
        if (this.bgcanvas == this.canvas) {
            this.drawBackCanvas();
        } else {
            ctx.drawImage( this.bgcanvas, 0, 0, this.cssWidth, this.cssHeight );
        }

        // rendering
        this.processCallbackHandlers("onRender",{
            def_cb: this.onRender
        }, canvas, ctx);

        // info widget
        if (this.show_info) {
            this.renderInfo(ctx, area ? area[0] : 0, area ? area[1] : 0 );
        }

        if (this.graph) {
            // apply transformations
            ctx.save();
            this.ds.toCanvasContext(ctx);

            var visible_nodes = this.computeVisibleNodes(
                null,
                this.visible_nodes,
            );

            for (let i = 0; i < visible_nodes.length; ++i) {
                let node = visible_nodes[i];

                // transform coords system
                ctx.save();
                ctx.translate(node.pos[0], node.pos[1]);

                // Draw
                this.drawNode(node, ctx);

                // Restore
                ctx.restore();
            }

            if (this._guides) this._drawAlignmentGuides(ctx);
            this.drawGroupTitleOverlays(ctx);

            // on top (debug)
            if (this.render_execution_order) {
                this.drawExecutionOrder(ctx);
            }

            // connections ontop?
            if (this.graph.config.links_ontop) {
                if (!this.live_mode) {
                    this.drawConnections(ctx);
                }
            }

            // a node that left the graph under a still pointer shows no card
            const tipNode = this.node_over?.graph === this.graph && !this._space_pan && !this.connecting_node && !this.node_dragged && !this.node_widget && !this.live_mode && !this._contextMenuOpen()
                && this.tooltipWanted(this.node_over) ? this.node_over : null;
            // the interactive card (LiteGraph.Node.TooltipInteractive) replaces the drawn node card; sockets and widgets stay drawn
            const interactive = tipNode && LiteGraph.settings?.get("LiteGraph.Node.TooltipInteractive") === true && !(this.over_slot?.node === tipNode) && !this.over_widget;
            if (interactive) this.showInteractiveTooltip(tipNode);
            else {
                if (this._tipCard) this.hideInteractiveTooltip();
                if (tipNode) this.drawNodeTooltip(ctx, tipNode);
            }

            // current connection (the one being dragged by the mouse); not while the reconnect menu asks
            if (this.connecting_pos != null && !this._pendingReconnect) {
                ctx.lineWidth = this.connections_width;
                var link_color = null;

                var connInOrOut = this.connecting_output || this.connecting_input;

                var connType = connInOrOut.type;
                var connDir = this.connecting_node?.getExecSlotPlacement?.(!this.connecting_output, connInOrOut)?.dir ?? connInOrOut.dir;
                if(connDir == null) {
                    if (this.connecting_output)
                        connDir = this.connecting_node.horizontal ? LiteGraph.DOWN : LiteGraph.RIGHT;
                    else
                        connDir = this.connecting_node.horizontal ? LiteGraph.UP : LiteGraph.LEFT;
                }
                var connShape = connInOrOut.shape;

                switch (connType) {
                    case LiteGraph.EVENT:
                    case LiteGraph.ACTION:
                        link_color = LiteGraph.EVENT_LINK_COLOR;
                        break;
                    default:
                        link_color = LiteGraph.CONNECTING_LINK_COLOR;
                }

                // the route so far through waypoints placed during this drag (slot first)
                const waypoints = this.linkConnector?.waypoints ?? [];
                if (waypoints.length && this.linkConnector.anchor) {
                    let from = this.linkConnector.anchor;
                    let dir = connDir;
                    for (const waypoint of waypoints) {
                        this.renderLink(ctx, from, waypoint.pos, null, false, null, link_color, dir, LiteGraph.CENTER);
                        from = waypoint.pos;
                        dir = LiteGraph.CENTER;
                    }
                }

                // the connection being dragged by the mouse
                this.renderLink(
                    ctx,
                    this.connecting_pos,
                    [this.graph_mouse[0], this.graph_mouse[1]],
                    null,
                    false,
                    null,
                    link_color,
                    waypoints.length ? LiteGraph.CENTER : connDir,
                    LiteGraph.CENTER,
                );

                ctx.beginPath();
                if (
                    connType === LiteGraph.EVENT ||
                    connType === LiteGraph.ACTION ||
                    connShape === LiteGraph.BOX_SHAPE
                ) {
                    ctx.rect(
                        this.connecting_pos[0] - 6 + 0.5,
                        this.connecting_pos[1] - 5 + 0.5,
                        14,
                        10,
                    );
                    ctx.fill();
                    ctx.beginPath();
                    ctx.rect(
                        this.graph_mouse[0] - 6 + 0.5,
                        this.graph_mouse[1] - 5 + 0.5,
                        14,
                        10,
                    );
                } else if (connShape === LiteGraph.ARROW_SHAPE) {
                    ctx.moveTo(this.connecting_pos[0] + 8, this.connecting_pos[1] + 0.5);
                    ctx.lineTo(this.connecting_pos[0] - 4, this.connecting_pos[1] + 6 + 0.5);
                    ctx.lineTo(this.connecting_pos[0] - 4, this.connecting_pos[1] - 6 + 0.5);
                    ctx.closePath();
                } else {
                    ctx.arc(
                        this.connecting_pos[0],
                        this.connecting_pos[1],
                        4,
                        0,
                        Math.PI * 2,
                    );
                    ctx.fill();
                    ctx.beginPath();
                    ctx.arc(
                        this.graph_mouse[0],
                        this.graph_mouse[1],
                        4,
                        0,
                        Math.PI * 2,
                    );
                }
                ctx.fill();

                ctx.fillStyle = "#ffcc00";
                if (this._highlight_input) {
                    ctx.beginPath();
                    if (this._highlight_input_slot?.shape === LiteGraph.ARROW_SHAPE) {
                        ctx.moveTo(this._highlight_input[0] + 8, this._highlight_input[1] + 0.5);
                        ctx.lineTo(this._highlight_input[0] - 4, this._highlight_input[1] + 6 + 0.5);
                        ctx.lineTo(this._highlight_input[0] - 4, this._highlight_input[1] - 6 + 0.5);
                        ctx.closePath();
                    } else {
                        ctx.arc(
                            this._highlight_input[0],
                            this._highlight_input[1],
                            6,
                            0,
                            Math.PI * 2,
                        );
                    }
                    ctx.fill();
                }
                if (this._highlight_output) {
                    ctx.beginPath();
                    if (this._highlight_output_slot?.shape === LiteGraph.ARROW_SHAPE) {
                        ctx.moveTo(this._highlight_output[0] + 8, this._highlight_output[1] + 0.5);
                        ctx.lineTo(this._highlight_output[0] - 4, this._highlight_output[1] + 6 + 0.5);
                        ctx.lineTo(this._highlight_output[0] - 4, this._highlight_output[1] - 6 + 0.5);
                        ctx.closePath();
                    } else {
                        ctx.arc(
                            this._highlight_output[0],
                            this._highlight_output[1],
                            6,
                            0,
                            Math.PI * 2,
                        );
                    }
                    ctx.fill();
                }
            }

            // the selection rectangle
            if (this.dragging_rectangle) {
                ctx.strokeStyle = "#FFF";
                ctx.strokeRect(
                    this.dragging_rectangle[0],
                    this.dragging_rectangle[1],
                    this.dragging_rectangle[2],
                    this.dragging_rectangle[3],
                );
            }

            this.drawLinkDropPreview(ctx);

            // on top of link center
            if(this.over_link_center && this.render_link_tooltip && LiteGraph.settings?.get("LiteGraph.Canvas.LinkTooltip") !== "off" && !this._contextMenuOpen()){
                this.drawLinkTooltip( ctx, this.over_link_center );
            }else{
                // are we sure to call this here (?) should check for over_link
                this.processCallbackHandlers("onDrawLinkTooltip",{
                    def_cb: this.onDrawLinkTooltip
                }, ctx, null);
            }

            // custom info
            this.processCallbackHandlers("onDrawForeground",{
                def_cb: this.onDrawForeground
            }, ctx, this.visible_rect);
            ctx.restore();
        }else{
            LiteGraph.log_warn("lgraphcanvas", "drawFrontCanvas", "no graph", this);
        }

        // draws panel in the corner, and the subgraph path (breadcrumb) on top
        if (this._graph_stack && this._graph_stack.length) {
            this.drawSubgraphPanel( ctx );
            ctx.save();
            this.drawBreadcrumb(ctx, this.graph._subgraph_node?.bgcolor || "#AAA");
            ctx.restore();
        }
        this.processCallbackHandlers("onDrawOverlay",{
            def_cb: this.onDrawOverlay
        }, ctx);
        if (area) {
            ctx.restore();
        }
        ctx.finish2D?.(); // this is a function original developer (Javi tamat) use in webgl renderer
    }

    /**
     * draws the panel in the corner that shows subgraph properties
     * @method drawSubgraphPanel
     **/
    drawSubgraphPanel(ctx) {
        var subgraph = this.graph;
        if( !subgraph)
            return;
        var subnode = subgraph._subgraph_node;
        if (!subnode) {
            LiteGraph.log_warn("subgraph without subnode");
            return;
        }
        this.drawSubgraphPanelLeft(subgraph, subnode, ctx)
        this.drawSubgraphPanelRight(subgraph, subnode, ctx)
    }

    drawSubgraphPanelLeft(subgraph, subnode, ctx) {
        var num = subnode.inputs ? subnode.inputs.length : 0;
        var w = 200;
        var h = Math.floor(LiteGraph.NODE_SLOT_HEIGHT * 1.6);

        ctx.fillStyle = "#111";
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.roundRect(10, 10, w, (num + 1) * h + 50, [8]);
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.fillStyle = "#888";
        ctx.font = "14px Arial";
        ctx.textAlign = "left";
        ctx.fillText("Graph Inputs", 20, 34);
        // var pos = this.mouse;

        if (this.drawButton(w - 20, 20, 20, 20, "X", "#151515")) {
            this.closeSubgraph();
            return;
        }

        var y = 50;
        ctx.font = "14px Arial";
        if (subnode.inputs)
            for (var i = 0; i < subnode.inputs.length; ++i) {
                var input = subnode.inputs[i];
                if (input.not_subgraph_input)
                    continue;

                // input button clicked
                if (this.drawButton(20, y + 2, w - 20, h - 2)) {
                    var type = subnode.constructor.input_node_type || "graph/input";
                    this.graph.beforeChange();
                    var newnode = LiteGraph.createNode(type);
                    if (newnode) {
                        subgraph.add(newnode, false, {doProcessChange: false} );
                        this.block_click = false;
                        this.last_click_position = null;
                        this.selectNodes([newnode]);
                        this.node_dragged = newnode;
                        this.dragging_canvas = false;
                        newnode.setProperty("name", input.name);
                        newnode.setProperty("type", input.type);
                        this.node_dragged.pos[0] = this.graph_mouse[0] - 5;
                        this.node_dragged.pos[1] = this.graph_mouse[1] - 5;
                        this.graph.afterChange();
                    } else {
                        LiteGraph.log_error("graph input node not found:", type);
                    }
                }
                ctx.fillStyle = "#9C9";
                ctx.beginPath();
                ctx.arc(w - 16, y + h * 0.5, 5, 0, 2 * Math.PI);
                ctx.fill();
                ctx.fillStyle = "#AAA";
                ctx.fillText(input.name, 30, y + h * 0.75);
                // var tw = ctx.measureText(input.name);
                ctx.fillStyle = "#777";
                ctx.fillText(input.type, 130, y + h * 0.75);
                y += h;
            }
        // add + button
        if (this.drawButton(20, y + 2, w - 20, h - 2, "+", "#151515", "#222")) {
            this.showSubgraphPropertiesDialog(subnode);
        }
    }

    drawSubgraphPanelRight(subgraph, subnode, ctx) {
        var num = subnode.outputs ? subnode.outputs.length : 0;
        var canvas_w = this.cssWidth;
        var w = 200;
        var h = Math.floor(LiteGraph.NODE_SLOT_HEIGHT * 1.6);

        ctx.fillStyle = "#111";
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.roundRect(canvas_w - w - 10, 10, w, (num + 1) * h + 50, [8]);
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.fillStyle = "#888";
        ctx.font = "14px Arial";
        ctx.textAlign = "left";
        const title_text = "Graph Outputs";
        var tw = ctx.measureText(title_text).width
        ctx.fillText(title_text, (canvas_w - tw) - 20, 34);
        // var pos = this.mouse;
        if (this.drawButton(canvas_w - w, 20, 20, 20, "X", "#151515")) {
            this.closeSubgraph();
            return;
        }

        var y = 50;
        ctx.font = "14px Arial";
        if (subnode.outputs)
            for (var i = 0; i < subnode.outputs.length; ++i) {
                var output = subnode.outputs[i];
                if (output.not_subgraph_input)
                    continue;

                // output button clicked
                if (this.drawButton(canvas_w - w, y + 2, w - 20, h - 2)) {
                    var type = subnode.constructor.output_node_type || "graph/output";
                    this.graph.beforeChange();
                    var newnode = LiteGraph.createNode(type);
                    if (newnode) {
                        subgraph.add(newnode, false, {doProcessChange: false} );
                        this.block_click = false;
                        this.last_click_position = null;
                        this.selectNodes([newnode]);
                        this.node_dragged = newnode;
                        this.dragging_canvas = false;
                        newnode.setProperty("name", output.name);
                        newnode.setProperty("type", output.type);
                        this.node_dragged.pos[0] = this.graph_mouse[0] - 5;
                        this.node_dragged.pos[1] = this.graph_mouse[1] - 5;
                        this.graph.afterChange();
                    } else {
                        LiteGraph.log_error("graph input node not found:", type);
                    }
                }
                ctx.fillStyle = "#9C9";
                ctx.beginPath();
                ctx.arc(canvas_w - w + 16, y + h * 0.5, 5, 0, 2 * Math.PI);
                ctx.fill();
                ctx.fillStyle = "#AAA";
                ctx.fillText(output.name, canvas_w - w + 30, y + h * 0.75);
                // var tw = ctx.measureText(input.name);
                ctx.fillStyle = "#777";
                ctx.fillText(output.type, canvas_w - w + 130, y + h * 0.75);
                y += h;
            }
        // add + button
        if (this.drawButton(canvas_w - w, y + 2, w - 20, h - 2, "+", "#151515", "#222")) {
            this.showSubgraphPropertiesDialogRight(subnode);
        }
    }

    // Draws a button into the canvas overlay and computes if it was clicked using the immediate gui paradigm
    drawButton(x, y, w, h, text, bgcolor, hovercolor, textcolor) {
        var ctx = this.ctx;
        bgcolor = bgcolor || LiteGraph.NODE_DEFAULT_COLOR;
        hovercolor = hovercolor || "#555";
        textcolor = textcolor || LiteGraph.NODE_TEXT_COLOR;
        var pos = this.ds.convertOffsetToCanvas(this.graph_mouse);
        var hover = LiteGraph.isInsideRectangle( pos[0], pos[1], x,y,w,h );
        pos = this.last_click_position ? [this.last_click_position[0], this.last_click_position[1]] : null;
        if(pos) {
            var rect = this.canvas.getBoundingClientRect();
            pos[0] -= rect.left;
            pos[1] -= rect.top;
        }
        var clicked = pos && LiteGraph.isInsideRectangle( pos[0], pos[1], x,y,w,h );

        ctx.fillStyle = hover ? hovercolor : bgcolor;
        if(clicked)
            ctx.fillStyle = "#AAA";
        ctx.beginPath();
        ctx.roundRect(x,y,w,h,[4] );
        ctx.fill();

        if(text != null) {
            if(text.constructor == String) {
                ctx.fillStyle = textcolor;
                ctx.textAlign = "center";
                ctx.font = ((h * 0.65)|0) + "px Arial";
                ctx.fillText( text, x + w * 0.5,y + h * 0.75 );
                ctx.textAlign = "left";
            }
        }

        var was_clicked = clicked && !this.block_click;
        if(clicked)
            this.blockClick();
        return was_clicked;
    }

    isAreaClicked(x, y, w, h, hold_click) {
        var pos = this.last_click_position;
        var clicked = pos && LiteGraph.isInsideRectangle( pos[0], pos[1], x,y,w,h );
        var was_clicked = clicked && !this.block_click;
        if(clicked && hold_click)
            this.blockClick();
        return was_clicked;
    }

    /**
     * draws some useful stats in the corner of the canvas
     * @method renderInfo
     **/
    renderInfo(ctx, x, y) {
        x = x || 10;
        y = y || this.cssHeight - 80;

        ctx.save();
        ctx.translate(x, y);

        ctx.font = "10px Arial";
        ctx.fillStyle = "#888";
        ctx.textAlign = "left";
        if (this.graph) {
            ctx.fillText( "T: " + this.graph.globaltime.toFixed(2) + "s", 5, 13 * 1 );
            ctx.fillText("I: " + this.graph.iteration, 5, 13 * 2 );
            ctx.fillText("N: " + this.graph._nodes.length + " [" + this.visible_nodes.length + "]", 5, 13 * 3 );
            ctx.fillText("V: " + this.graph._version, 5, 13 * 4);
            ctx.fillText("FPS:" + this.fps.toFixed(2), 5, 13 * 5);
        } else {
            ctx.fillText("No graph selected", 5, 13 * 1);
        }
        ctx.restore();
    }

    /**
     * draws the back canvas (the one containing the background and the connections)
     * @method drawBackCanvas
     **/
    drawBackCanvas() {
        var canvas = this.bgcanvas;

        // ComfyUI compatibility
        // ensure correct sizing
        this.bgcanvas.width = this.canvas.width;
        this.bgcanvas.height = this.canvas.height;

        if (!this.bgctx) {
            this.bgctx = this.bgcanvas.getContext("2d");
        }
        var ctx = this.bgctx;
        if (ctx.start) {
            ctx.start();
        }

        ctx.setTransform(this.pixel_ratio, 0, 0, this.pixel_ratio, 0, 0); // CSS-pixel drawing space
        var viewport = this.viewport || [0,0,this.cssWidth,this.cssHeight];

        // clear
        if (this.clear_background) {
            ctx.clearRect( viewport[0], viewport[1], viewport[2], viewport[3] );
        }

        // show subgraph stack header
        if (this._graph_stack && this._graph_stack.length) {
            ctx.save();
            var subgraph_node = this.graph._subgraph_node;
            ctx.strokeStyle = subgraph_node.bgcolor;
            ctx.lineWidth = 10;
            ctx.strokeRect(1, 1, this.cssWidth - 2, this.cssHeight - 2);
            ctx.lineWidth = 1;
            ctx.restore();
        }

        var bg_already_painted = false;
        let r = this.processCallbackHandlers("onRenderBackground",{
            def_cb: this.onRenderBackground
        }, canvas, ctx);
        if(CallbackHandler.is(r, true)){
            bg_already_painted = true;
        }

        // reset in case of error
        if ( !this.viewport ) {
            ctx.restore();
            ctx.setTransform(this.pixel_ratio, 0, 0, this.pixel_ratio, 0, 0);
        }
        this.visible_links.length = 0;
        this._wireHits.length = 0;

        if (this.graph) {
            // apply transformations
            ctx.save();
            this.ds.toCanvasContext(ctx);

            // render BG
            if ( this.ds.scale < 1.5 && !bg_already_painted && this.clear_background_color ) {
                ctx.fillStyle = this.clear_background_color;
                ctx.fillRect(
                    this.visible_area[0],
                    this.visible_area[1],
                    this.visible_area[2],
                    this.visible_area[3],
                );
            }

            if (
                this.background_image &&
                this.ds.scale > 0.5 &&
                !bg_already_painted
            ) {
                if (this.zoom_modify_alpha) {
                    ctx.globalAlpha =
                        (1.0 - 0.5 / this.ds.scale) * this.editor_alpha;
                } else {
                    ctx.globalAlpha = this.editor_alpha;
                }
                ctx.imageSmoothingEnabled = ctx.imageSmoothingEnabled = false; // ctx.mozImageSmoothingEnabled =
                if (
                    !this._bg_img ||
                    this._bg_img.name != this.background_image
                ) {
                    this._bg_img = new Image();
                    this._bg_img.name = this.background_image;
                    this._bg_img.src = this.background_image;
                    var that = this;
                    this._bg_img.onload = function() {
                        that.draw(true, true);
                    };
                }

                var pattern = null;
                if (this._pattern == null && this._bg_img.width > 0) {
                    pattern = ctx.createPattern(this._bg_img, "repeat");
                    this._pattern_img = this._bg_img;
                    this._pattern = pattern;
                } else {
                    pattern = this._pattern;
                }
                if (pattern) {
                    ctx.fillStyle = pattern;
                    ctx.fillRect(
                        this.visible_area[0],
                        this.visible_area[1],
                        this.visible_area[2],
                        this.visible_area[3],
                    );
                    ctx.fillStyle = "transparent";
                }

                ctx.globalAlpha = 1.0;
                ctx.imageSmoothingEnabled = ctx.imageSmoothingEnabled = true; // = ctx.mozImageSmoothingEnabled
            }

            // groups
            if (this.graph._groups.length && !this.live_mode) {
                this.drawGroups(canvas, ctx);
            }

            this.processCallbackHandlers("onDrawBackground",{
                def_cb: this.onDrawBackground
            }, ctx, this.visible_area);

            if (this.onBackgroundRender) {
                // LEGACY
                LiteGraph.log_error("WARNING! onBackgroundRender deprecated, now is named onDrawBackground ");
                this.onBackgroundRender = null;
            }

            // DEBUG: show clipping area
            // ctx.fillStyle = "red";
            // ctx.fillRect( this.visible_area[0] + 10, this.visible_area[1] + 10, this.visible_area[2] - 20, this.visible_area[3] - 20);

            // bg
            if (this.render_canvas_border) {
                ctx.strokeStyle = "#235";
                ctx.strokeRect(0, 0, canvas.width, canvas.height);
            }

            if (this.render_connections_shadows) {
                ctx.shadowColor = "#000";
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 0;
                ctx.shadowBlur = 6;
            } else {
                ctx.shadowColor = "rgba(0,0,0,0)";
            }

            // draw connections
            if (!this.live_mode) {
                this.drawConnections(ctx);
            }

            ctx.shadowColor = "rgba(0,0,0,0)";

            // restore state
            ctx.restore();
        }

        ctx.finish?.();
        this.dirty_bgcanvas = false;
        this.dirty_canvas = true; // to force to repaint the front canvas with the bgcanvas
    }

    /**
     * draws the given node inside the canvas
     * @method drawNode
     **/
    drawNode(node, ctx) {

        this.current_node = node;

        var color = node.color || node.constructor.color || LiteGraph.NODE_DEFAULT_COLOR;
        var bgcolor = node.bgcolor || node.constructor.bgcolor || LiteGraph.NODE_DEFAULT_BGCOLOR;
        var low_quality = this.ds.scale < 0.6; // zoomed out

        // only render if it forces it to do it; a node shown on purpose (flags.live or the class's
        // `live`) is drawn whole, and a hidden one is drawn faint while editing Live visibility
        const fullLive = this.live_mode && (this.liveDrawsWholeNode(node) || (this.live_edit_visibility && !this.isNodeShownLive(node)));
        if (this.live_mode && !fullLive) {
            if (!node.flags.collapsed) {
                ctx.shadowColor = "transparent";
                node.processCallbackHandlers("onDrawForeground",{
                    def_cb: node.onDrawForeground
                }, ctx, this, this.canvas);
            }
            return;
        }

        var editor_alpha = fullLive ? (this.isNodeShownLive(node) ? 1 : 0.3) : this.editor_alpha;
        ctx.globalAlpha = editor_alpha;

        if (this.render_shadows && !low_quality) {
            ctx.shadowColor = LiteGraph.DEFAULT_SHADOW_COLOR;
            ctx.shadowOffsetX = 2 * this.ds.scale;
            ctx.shadowOffsetY = 2 * this.ds.scale;
            ctx.shadowBlur = 3 * this.ds.scale;
        } else {
            ctx.shadowColor = "transparent";
        }

        // custom draw collapsed method (draw after shadows because they are affected)
        if (node.flags.collapsed) {
            let r = node.processCallbackHandlers("onDrawCollapsed",{
                def_cb: node.onDrawCollapsed
            }, ctx, this);
            if(CallbackHandler.is(r, true)){
                return;
            }
        }

        // clip if required (mask)
        var shape = node._shape || node.constructor.shape || LGraphCanvas.resolveShape(LiteGraph.NODE_DEFAULT_SHAPE, LiteGraph.BOX_SHAPE);
        var size = temp_vec2;
        temp_vec2.set(node.size);
        var horizontal = node.horizontal; // || node.flags.horizontal;

        if (node.flags.collapsed) {
            ctx.font = this.title_text_font;
            const widget = this.getCollapsedWidget(node);
            const title = this.getCollapsedNodeText(node);
            node._collapsed_width = widget
                ? Math.max(120, Math.min(165, node.size[0]))
                : Math.max(56, Math.min(200, ctx.measureText(title).width + LiteGraph.NODE_TITLE_HEIGHT + 14));
            size[0] = node._collapsed_width;
            size[1] = 0;
        }

        if (node.clip_area || this.clip_all_nodes) {
            // Start clipping
            ctx.save();
            ctx.beginPath();
            if (shape == LiteGraph.BOX_SHAPE) {
                ctx.rect(0, 0, size[0], size[1]);
            } else if (shape == LiteGraph.ROUND_SHAPE) {
                ctx.roundRect(0, 0, size[0], size[1], [10]);
            } else if (shape == LiteGraph.CIRCLE_SHAPE) {
                ctx.arc(
                    size[0] * 0.5,
                    size[1] * 0.5,
                    size[0] * 0.5,
                    0,
                    Math.PI * 2,
                );
            }
            ctx.clip();
        }

        // draw shape
        if (node.loading_lib) {
            bgcolor = LiteGraph.NODE_BGCOLOR_LOADINGLIB;
        }
        if (node.wrong_environment) {
            bgcolor = LiteGraph.NODE_BGCOLOR_WRONGENV;
        }
        if (node.has_errors) {
            bgcolor = LiteGraph.NODE_BGCOLOR_ERROR;
        }
        this.drawNodeShape(
            node,
            ctx,
            size,
            color,
            bgcolor,
            node.is_selected,
            node.mouseOver,
        );
        ctx.shadowColor = "transparent";

        const detail = this.widgetDetail();
        const showLabels = this.nodeLabelsVisible(node, detail);
        if (detail === "overview" && !node.flags.collapsed) {
            if (!showLabels && LiteGraph.settings.get("LiteGraph.Canvas.OverviewNodeType") && node.type) {
                ctx.save();
                ctx.font = `${Math.min(17, Math.max(11, size[1] * 0.32))}px sans-serif`;
                ctx.globalAlpha *= 0.75;
                ctx.fillStyle = LiteGraph.NODE_TEXT_COLOR;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(LGraphCanvas.fitText(ctx, node.type, size[0] - 16), size[0] / 2, size[1] / 2);
                ctx.restore();
            }
        } else node.processCallbackHandlers("onDrawForeground",{
            def_cb: node.onDrawForeground
        }, ctx, this, this.canvas);

        // connection slots
        ctx.textAlign = horizontal ? "center" : "left";
        ctx.font = this.inner_text_font;

        const render_text = this.nodeContentVisible(node) && (detail !== "overview" || showLabels);

        var out_slot = this.connecting_output;
        var in_slot = this.connecting_input;
        ctx.lineWidth = 1;

        var max_y = 0;
        var slot_pos = new Float32Array(2); // to reuse
        var doStroke;
        const slotTypeColors = this.slotTypeColors();

        // render inputs and outputs
        if (!node.flags.collapsed) {
            // input connection slots
            if (node.inputs) {
                for (let i = 0; i < node.inputs.length; i++) {
                    let slot = node.inputs[i];
                    let slot_type = slot.type;
                    let slot_shape = slot.shape;

                    ctx.globalAlpha = editor_alpha;
                    // change opacity of incompatible slots when dragging a connection
                    if ( this.connecting_output && !LiteGraph.isValidConnection( slot.type , out_slot.type) ) {
                        ctx.globalAlpha = 0.4 * editor_alpha;
                    }

                    // kept in a variable: reading ctx.fillStyle back makes the browser serialize the colour
                    const slot_color = this.slotFillColor(node, slot, true, slotTypeColors);

                    ctx.fillStyle = slot_color;
                    if (slot.link != null) {
                        const value_color = this.valueTextColor(slot, slot_type, node.graph?.links[slot.link]?.data, slot_color, false);
                        if (value_color !== slot_color) ctx.fillStyle = value_color;
                    }
                    let pos = node.getConnectionPos(true, i, slot_pos);
                    pos[0] -= node.pos[0];
                    pos[1] -= node.pos[1];
                    // widget inputs sit on their widget rows and placed exec slots on the edges: they must not push the widgets down
                    const widget = node.getWidgetFromSlot(slot);
                    const is_widget_input = widget && node.isSlotWidgetVisible(widget);
                    const exec_place = node.getExecSlotPlacement?.(true, slot);
                    const is_exec = !!LiteGraph.LGraphNode.isExecSlot(slot) || slot.name == "onTrigger";
                    if (!is_widget_input && !exec_place && max_y < pos[1] + LiteGraph.NODE_SLOT_HEIGHT * 0.5) {
                        max_y = pos[1] + LiteGraph.NODE_SLOT_HEIGHT * 0.5;
                    }

                    ctx.beginPath();

                    if (slot_type == "array") {
                        slot_shape = LiteGraph.GRID_SHAPE; // place in addInput? addOutput instead?
                    } else if (is_exec) {
                        slot_shape = LiteGraph.ARROW_SHAPE;
                    } else if(slot_type === LiteGraph.EVENT || slot_type === LiteGraph.ACTION) {
                        slot_shape = LiteGraph.BOX_SHAPE;
                    }

                    doStroke = true;

                    if (slot_shape === LiteGraph.BOX_SHAPE) {
                        if (slot_type === LiteGraph.EVENT || slot_type === LiteGraph.ACTION) {
                            ctx.rect(pos[0] - 4, pos[1] - 4, 8, 8);
                        } else if (horizontal) {
                            ctx.rect(
                                pos[0] - 5 + 0.5,
                                pos[1] - 8 + 0.5,
                                10,
                                14,
                            );
                        } else {
                            ctx.rect(
                                pos[0] - 6 + 0.5,
                                pos[1] - 5 + 0.5,
                                14,
                                10,
                            );
                        }
                    } else if (slot_shape === LiteGraph.ARROW_SHAPE) {
                        LGraphCanvas.pathSlotArrow(ctx, pos, LGraphCanvas.slotFlow(true, exec_place?.dir));
                    } else if (slot_shape === LiteGraph.GRID_SHAPE) {
                        ctx.rect(pos[0] - 4, pos[1] - 4, 2, 2);
                        ctx.rect(pos[0] - 1, pos[1] - 4, 2, 2);
                        ctx.rect(pos[0] + 2, pos[1] - 4, 2, 2);
                        ctx.rect(pos[0] - 4, pos[1] - 1, 2, 2);
                        ctx.rect(pos[0] - 1, pos[1] - 1, 2, 2);
                        ctx.rect(pos[0] + 2, pos[1] - 1, 2, 2);
                        ctx.rect(pos[0] - 4, pos[1] + 2, 2, 2);
                        ctx.rect(pos[0] - 1, pos[1] + 2, 2, 2);
                        ctx.rect(pos[0] + 2, pos[1] + 2, 2, 2);
                        doStroke = false;
                    } else {
                        if(low_quality)
                            ctx.rect(pos[0] - 4, pos[1] - 4, 8, 8 ); // faster
                        else
                            ctx.arc(pos[0], pos[1], 4, 0, Math.PI * 2);
                    }
                    if (is_exec) {
                        ctx.strokeStyle = ctx.fillStyle;
                        ctx.lineWidth = 1.5;
                        ctx.stroke();
                        ctx.lineWidth = 1;
                    } else {
                        ctx.fill();
                    }

                    // Automatic input editors use the existing socket row and keep its anchor fixed.
                    const autoWidget = render_text && pos[1] >= 0 && pos[1] <= size[1] && !horizontal && slot.dir !== LiteGraph.UP && node.getAutoInputWidget?.(slot);
                    if (autoWidget && (slot.link == null || this.showsInlineSocketValue(node, slot))) this.drawAutoInputWidget(ctx, node, slot, autoWidget, pos, i);
                    else if (render_text && pos[1] >= 0 && pos[1] <= size[1] && !is_widget_input && !is_exec) {
                        const sharedRow = !horizontal && !!node.outputs?.[i];
                        const labelWidth = Math.max(0, (horizontal || sharedRow ? size[0] * 0.5 : size[0]) - 20);
                        const text = showLabels ? LGraphCanvas.fitText(ctx, LiteGraph.getSlotLabel(node, slot, this.slot_label_mode) || "", labelWidth) : "";
                        const preview = !horizontal && slot.dir !== LiteGraph.UP && this.drawConnectedSlotValue(ctx, node, slot, true, i, pos, text);
                        if (text && !preview) {
                            ctx.fillStyle = LiteGraph.NODE_TEXT_COLOR;
                            if (horizontal || slot.dir == LiteGraph.UP) {
                                ctx.fillText(text, pos[0], pos[1] - 10);
                            } else {
                                ctx.fillText(LGraphCanvas.fitText(ctx, text, slotTextWidth(node, true, i, pos)), pos[0] + 10, pos[1] + 5);
                            }
                        }
                    }
                }
            }

            // output connection slots

            ctx.textAlign = horizontal ? "center" : "right";
            ctx.strokeStyle = "black";
            if (node.outputs) {
                for (let i = 0; i < node.outputs.length; i++) {
                    let slot = node.outputs[i];
                    let slot_type = slot.type;
                    let slot_shape = slot.shape;

                    // change opacity of incompatible slots when dragging a connection
                    if (this.connecting_input && !LiteGraph.isValidConnection( slot_type , in_slot.type) ) {
                        ctx.globalAlpha = 0.4 * editor_alpha;
                    }

                    let pos = node.getConnectionPos(false, i, slot_pos);
                    pos[0] -= node.pos[0];
                    pos[1] -= node.pos[1];
                    const widget = node.getWidgetFromSlot(slot);
                    const widgetOutput = widget && node.isSlotWidgetVisible(widget);
                    const exec_place = node.getExecSlotPlacement?.(false, slot);
                    const is_exec = !!LiteGraph.LGraphNode.isExecSlot(slot) || slot.name == "onExecuted";
                    if (!widgetOutput && !exec_place && max_y < pos[1] + LiteGraph.NODE_SLOT_HEIGHT * 0.5) {
                        max_y = pos[1] + LiteGraph.NODE_SLOT_HEIGHT * 0.5;
                    }

                    // kept in a variable: reading ctx.fillStyle back makes the browser serialize the colour
                    const slot_color = this.slotFillColor(node, slot, false, slotTypeColors);
                    ctx.fillStyle = slot_color;
                    if (slot.links?.length) {
                        const value_color = this.valueTextColor(slot, slot_type, slot._data, slot_color, false);
                        if (value_color !== slot_color) ctx.fillStyle = value_color;
                    }
                    ctx.beginPath();
                    // ctx.rect( node.size[0] - 14,i*14,10,10);

                    if (slot_type == "array") {
                        slot_shape = LiteGraph.GRID_SHAPE;
                    } else if (is_exec) {
                        slot_shape = LiteGraph.ARROW_SHAPE;
                    } else if(slot_type === LiteGraph.EVENT || slot_type === LiteGraph.ACTION) {
                        slot_shape = LiteGraph.BOX_SHAPE;
                    }

                    doStroke = true;

                    if (slot_shape === LiteGraph.BOX_SHAPE) {
                        if (slot_type === LiteGraph.EVENT || slot_type === LiteGraph.ACTION) {
                            ctx.rect(pos[0] - 4, pos[1] - 4, 8, 8);
                        } else if (horizontal) {
                            ctx.rect(
                                pos[0] - 5 + 0.5,
                                pos[1] - 8 + 0.5,
                                10,
                                14,
                            );
                        } else {
                            ctx.rect(
                                pos[0] - 6 + 0.5,
                                pos[1] - 5 + 0.5,
                                14,
                                10,
                            );
                        }
                    } else if (slot_shape === LiteGraph.ARROW_SHAPE) {
                        LGraphCanvas.pathSlotArrow(ctx, pos, LGraphCanvas.slotFlow(false, exec_place?.dir));
                    } else if (slot_shape === LiteGraph.GRID_SHAPE) {
                        ctx.rect(pos[0] - 4, pos[1] - 4, 2, 2);
                        ctx.rect(pos[0] - 1, pos[1] - 4, 2, 2);
                        ctx.rect(pos[0] + 2, pos[1] - 4, 2, 2);
                        ctx.rect(pos[0] - 4, pos[1] - 1, 2, 2);
                        ctx.rect(pos[0] - 1, pos[1] - 1, 2, 2);
                        ctx.rect(pos[0] + 2, pos[1] - 1, 2, 2);
                        ctx.rect(pos[0] - 4, pos[1] + 2, 2, 2);
                        ctx.rect(pos[0] - 1, pos[1] + 2, 2, 2);
                        ctx.rect(pos[0] + 2, pos[1] + 2, 2, 2);
                        doStroke = false;
                    } else {
                        if(low_quality)
                            ctx.rect(pos[0] - 4, pos[1] - 4, 8, 8 );
                        else
                            ctx.arc(pos[0], pos[1], 4, 0, Math.PI * 2);
                    }

                    // trigger
                    // if(slot.node_id != null && slot.slot == -1)
                    //	ctx.fillStyle = "#F85";

                    // if(slot.links != null && slot.links.length)
                    ctx.fill();
                    if(!low_quality && doStroke)
                        ctx.stroke();

                    // render output name
                    if (render_text && pos[1] >= 0 && pos[1] <= size[1] && !widgetOutput && !is_exec) {
                        const sharedRow = !horizontal && !!node.inputs?.[i];
                        const labelWidth = Math.max(0, (horizontal || sharedRow ? size[0] * 0.5 : size[0]) - 20);
                        const text = showLabels ? LGraphCanvas.fitText(ctx, LiteGraph.getSlotLabel(node, slot, this.slot_label_mode) || "", labelWidth) : "";
                        const preview = !horizontal && slot.dir !== LiteGraph.DOWN && this.drawConnectedSlotValue(ctx, node, slot, false, i, pos, text);
                        if (text && !preview) {
                            ctx.fillStyle = LiteGraph.NODE_TEXT_COLOR;
                            if (horizontal || slot.dir == LiteGraph.DOWN) {
                                ctx.fillText(text, pos[0], pos[1] - 8);
                            } else {
                                ctx.fillText(LGraphCanvas.fitText(ctx, text, slotTextWidth(node, false, i, pos)), pos[0] - 10, pos[1] + 5);
                            }
                        }
                    }
                }
            }

            ctx.textAlign = "left";
            ctx.globalAlpha = 1;

            if (node.widgets) {
                var widgets_y = max_y;
                if (horizontal || node.widgets_up) {
                    widgets_y = 2;
                }
                if( node.widgets_start_y != null )
                    widgets_y = node.widgets_start_y;
                this._drawNodeWidgetsWithAlpha(
                    editor_alpha,
                    node,
                    widgets_y,
                    ctx,
                    this.node_widget && this.node_widget[0] == node
                        ? this.node_widget[1]
                        : null,
                );
            }
        } else if (this.render_collapsed_slots) {
            // if collapsed
            var input_slot = null;
            var output_slot = null;

            // get first connected slot to render
            if (node.inputs) {
                for (let i = 0; i < node.inputs.length; i++) {
                    var slot_i = node.inputs[i];
                    if (slot_i.link == null) {
                        continue;
                    }
                    input_slot = slot_i;
                    break;
                }
            }
            if (node.outputs) {
                for (let i = 0; i < node.outputs.length; i++) {
                    var slot_o = node.outputs[i];
                    if (!slot_o.links || !slot_o.links.length) {
                        continue;
                    }
                    output_slot = slot_o;
                }
            }

            if (input_slot) {
                let x = 0;
                let y = LiteGraph.NODE_TITLE_HEIGHT * -0.5; // center
                if (horizontal) {
                    x = node._collapsed_width * 0.5;
                    y = -LiteGraph.NODE_TITLE_HEIGHT;
                }
                ctx.fillStyle = "#686";
                ctx.beginPath();
                if (
                    input_slot.type === LiteGraph.EVENT || input_slot.type === LiteGraph.ACTION ||
                    input_slot.shape === LiteGraph.BOX_SHAPE
                ) {
                    ctx.rect(x - 7 + 0.5, y - 4, 14, 8);
                } else if (input_slot.shape === LiteGraph.ARROW_SHAPE) {
                    ctx.moveTo(x + 8, y);
                    ctx.lineTo(x + -4, y - 4);
                    ctx.lineTo(x + -4, y + 4);
                    ctx.closePath();
                } else {
                    ctx.arc(x, y, 4, 0, Math.PI * 2);
                }
                ctx.fill();
            }

            if (output_slot) {
                let x = node._collapsed_width;
                let y = LiteGraph.NODE_TITLE_HEIGHT * -0.5; // center
                if (horizontal) {
                    x = node._collapsed_width * 0.5;
                    y = 0;
                }
                ctx.fillStyle = "#686";
                ctx.strokeStyle = "black";
                ctx.beginPath();
                if (
                    output_slot.type === LiteGraph.EVENT || output_slot.type === LiteGraph.ACTION ||
                    output_slot.shape === LiteGraph.BOX_SHAPE
                ) {
                    ctx.rect(x - 7 + 0.5, y - 4, 14, 8);
                } else if (output_slot.shape === LiteGraph.ARROW_SHAPE) {
                    ctx.moveTo(x + 6, y);
                    ctx.lineTo(x - 6, y - 4);
                    ctx.lineTo(x - 6, y + 4);
                    ctx.closePath();
                } else {
                    ctx.arc(x, y, 4, 0, Math.PI * 2);
                }
                ctx.fill();
                // ctx.stroke();
            }
        }

        if (node.clip_area || this.clip_all_nodes) {
            ctx.restore();
        }

        if (node.flags.collapsed) {
            const widget = this.getCollapsedWidget(node);
            if (widget) {
                ctx.save();
                ctx.translate(LiteGraph.NODE_TITLE_HEIGHT - 3, 0);
                this._drawNodeWidgetsWithAlpha(editor_alpha, node, -LiteGraph.NODE_TITLE_HEIGHT + 3, ctx, this.node_widget?.[1],
                    { widget, width: node._collapsed_width - LiteGraph.NODE_TITLE_HEIGHT + 2, label: this._collapsedLabel(node) });
                ctx.restore();
            }
        }

        ctx.globalAlpha = 1.0;
    }

    /** what a collapsed node shows: `flags.collapsed_show`, else the setting `LiteGraph.Node.CollapsedShow` */
    collapsedShows(node) {
        return node.flags?.collapsed_show ?? LiteGraph.settings?.get("LiteGraph.Node.CollapsedShow") ?? "auto";
    }

    getCollapsedWidget(node) {
        if (!node.flags?.collapsed || !node.widgets?.length) return null;
        const shows = this.collapsedShows(node);
        if (shows !== "editor" && (shows !== "auto" || typeof node.getCollapsedText === "function" || !(node.type?.startsWith("basic/") || node.type?.startsWith("widget/")))) return null;
        const widgets = node.widgets.filter((widget) => widget && node.isSlotWidgetVisible(widget) &&
            ["number", "toggle", "boolean", "combo", "slider", "text", "string", "button"].includes(widget.type) &&
            !widget.options?.multiline);
        return widgets.find((widget) => widget.options?.collapsedOnly) ??
            (widgets.includes(node.widget) ? node.widget : widgets.length === 1 || shows === "editor" ? widgets[0] ?? null : null);
    }

    /** the title beside the editor of a collapsed node, once the user gave the node one */
    _collapsedLabel(node) {
        const title = node.title;
        return title && title !== node.constructor.title && title !== LiteGraph.getNodeDefinition?.(node.type)?.title ? String(title) : "";
    }

    getCollapsedNodeText(node) {
        const shows = this.collapsedShows(node);
        const ownText = typeof node.getCollapsedText === "function";
        const simple = node.type?.startsWith("basic/") || node.type?.startsWith("widget/");
        const automatic = shows === "auto" || shows === "editor";
        if (ownText && automatic) return node.getCollapsedText();
        const value = shows !== "title" && (simple || !automatic) ? this._collapsedValue(node) : null;
        if (value !== null && shows !== "title-value") return value;
        const shown = String(node.getTitle?.() ?? node.title ?? "");
        if (automatic) return shown;
        // some nodes answer their value as the title while collapsed
        const title = node.title && shown === String(node.properties?.value) ? String(node.title) : shown;
        return value === null || value === title ? title : `${title}: ${value}`;
    }

    /** the main value of a node as a short text, or null */
    _collapsedValue(node) {
        if (typeof node.getCollapsedText === "function") return node.getCollapsedText();
        const value = node.value ?? node.properties?.value ??
            node.outputs?.filter((slot) => slot.type !== LiteGraph.EVENT).find((slot) => slot._data != null)?._data;
        if (["number", "boolean", "string"].includes(typeof value)) {
            // 7 digits: 0.30000000000000004 reads 0.3
            const text = String(typeof value === "number" && !Number.isInteger(value) ? Number(value.toPrecision(7)) : value).replace(/\s+/g, " ").trim();
            return text.length > 36 ? text.slice(0, 35) + "…" : text || "(empty)";
        }
        if (Array.isArray(value) || ArrayBuffer.isView(value)) return `[${value.length} items]`;
        return value && typeof value === "object" ? "{…}" : null;
    }

    /**
     * Whether the hovered node shows a card now, by kind: the help "?" always does; a socket or a
     * widget follows `LiteGraph.Node.TooltipSockets` / `TooltipWidgets` ("node": like the node card);
     * the node card follows `LiteGraph.Node.TooltipMode` (hover, title, selected, selected-title, off).
     */
    tooltipWanted(node) {
        const settings = LiteGraph.settings;
        if (this._overNodeHelp(node)) return true;
        const mode = settings?.get("LiteGraph.Node.TooltipMode") ?? (LiteGraph.show_node_tooltip ? "selected" : "off");
        const socket = this.over_slot?.node === node;
        const kind = socket ? settings?.get("LiteGraph.Node.TooltipSockets") : this.over_widget ? settings?.get("LiteGraph.Node.TooltipWidgets") : null;
        if (kind === "off") return false;
        if (kind === "hover") return true;
        if (mode === "off") return false;
        const selectedOnly = mode === "selected" || mode === "selected-title";
        if (selectedOnly && !node.is_selected) return false;
        // a socket or widget under the pointer is not the title: title modes act as hover for them
        if ((mode === "title" || mode === "selected-title") && !socket && !this.over_widget) return this._overNodeTitle(node);
        return true;
    }

    /**
     * The interactive node card (setting `LiteGraph.Node.TooltipInteractive`): a DOM card beside the
     * node that the pointer can move into, with selectable text, and **Edit** for the title and the
     * description (`node.tooltip`), each saved as one undo step. Escape, blur or leaving it closes it.
     */
    showInteractiveTooltip(node) {
        const doc = this.canvas?.ownerDocument;
        if (!doc?.body) return null;
        let card = this._tipCard;
        if (card?._node === node && card.isConnected) {
            this._placeInteractiveTooltip(card, node);
            return card;
        }
        if (card?._editing || card?._pinned) return card; // being used: do not swap it for another node
        this.hideInteractiveTooltip();
        card = this._tipCard = doc.createElement("div");
        card.className = "litegraph lg-tooltip-card";
        card.tabIndex = -1;
        card._node = node;
        const render = () => {
            card.textContent = "";
            const title = doc.createElement("div");
            title.className = "lg-tooltip-title";
            title.textContent = String(node.getTitle?.() ?? node.title ?? "");
            const type = doc.createElement("div");
            type.className = "lg-tooltip-type";
            type.textContent = [node.type, LiteGraph.settings?.get("LiteGraph.Node.TooltipShowMode") === true ? LiteGraph.NODE_MODES?.[node.mode ?? 0] : ""].filter(Boolean).join(" · ");
            const body = doc.createElement("div");
            body.className = "lg-tooltip-body";
            body.textContent = this.getNodeTooltipText(node) || "No description.";
            const edit = doc.createElement("button");
            edit.type = "button";
            edit.className = "lg-tooltip-edit";
            edit.textContent = "Edit";
            edit.addEventListener("click", () => editMode());
            card.append(title, type, body, edit);
        };
        const editMode = () => {
            card._editing = true;
            card.textContent = "";
            const title = doc.createElement("input");
            title.className = "lg-tooltip-input";
            title.value = node.getEditableTitle();
            title.setAttribute("aria-label", "Title");
            const text = doc.createElement("textarea");
            text.className = "lg-tooltip-input";
            text.rows = 4;
            text.value = String(node.tooltip ?? node.properties?.tooltip ?? "");
            text.placeholder = this.getNodeTooltipText(node) || "Description";
            text.setAttribute("aria-label", "Description");
            const save = doc.createElement("button");
            save.type = "button";
            save.textContent = "Save";
            save.addEventListener("click", () => {
                const graph = node.graph;
                const newTitle = title.value.trim(), newText = text.value.trim();
                const oldText = String(node.tooltip ?? node.properties?.tooltip ?? "").trim();
                if (graph && newTitle && newTitle !== node.getEditableTitle()) graph.transact("Rename node", () => { node.setEditableTitle(newTitle); graph.onGraphChanged?.({ action: "nodeTitle" }); });
                if (graph && newText !== oldText) graph.transact("Edit node tooltip", () => { node.tooltip = newText; graph.onGraphChanged?.({ action: "nodeTooltip" }); });
                card._editing = false;
                node.setDirtyCanvas?.(true, true);
                render();
            });
            const cancel = doc.createElement("button");
            cancel.type = "button";
            cancel.textContent = "Cancel";
            cancel.addEventListener("click", () => { card._editing = false; render(); });
            card.append(title, text, save, cancel);
            title.focus();
        };
        card.addEventListener("pointerenter", () => { card._pinned = true; });
        card.addEventListener("pointerleave", () => { card._pinned = false; if (!card._editing) this._scheduleTooltipHide(); });
        card.addEventListener("keydown", (e) => {
            if (e.key === "Escape") { e.stopPropagation(); this.hideInteractiveTooltip(true); }
            else e.stopPropagation(); // typing in the card is not a canvas shortcut
        });
        card.addEventListener("focusout", (e) => { if (!card.contains(e.relatedTarget) && !card.matches(":hover")) this.hideInteractiveTooltip(true); });
        render();
        doc.body.appendChild(card);
        this._placeInteractiveTooltip(card, node);
        return card;
    }

    _placeInteractiveTooltip(card, node) {
        clearTimeout(this._tipHideTimer);
        card._hideAsked = false;
        const rect = this.canvas.getBoundingClientRect?.() ?? { left: 0, top: 0, right: 0 };
        const [x, y] = this.ds.convertCanvasToOffset([node.pos[0] + node.size[0], node.pos[1] - LiteGraph.NODE_TITLE_HEIGHT]);
        const view = this.canvas.ownerDocument.defaultView;
        const width = card.offsetWidth || 260;
        let left = rect.left + x + 10;
        if (left + width > (view?.innerWidth ?? Infinity) - 8) {
            const [nodeLeft] = this.ds.convertCanvasToOffset([node.pos[0], 0]);
            left = Math.max(8, rect.left + nodeLeft - 10 - width);
        }
        card.style.left = Math.round(left) + "px";
        card.style.top = Math.round(Math.max(8, rect.top + y)) + "px";
    }

    _scheduleTooltipHide() {
        clearTimeout(this._tipHideTimer);
        this._tipHideTimer = setTimeout(() => {
            const card = this._tipCard;
            if (card && !card._pinned && !card._editing && card._node !== this.node_over) this.hideInteractiveTooltip(true);
        }, 250);
    }

    /** hides the interactive card; without `force` a card in use (hovered or editing) stays, and closes shortly after */
    hideInteractiveTooltip(force = false) {
        const card = this._tipCard;
        if (!card) return;
        if (!force && (card._pinned || card._editing)) return;
        if (!force) {
            if (!card._hideAsked) { card._hideAsked = true; this._scheduleTooltipHide(); }
            return;
        }
        clearTimeout(this._tipHideTimer);
        this._tipHideTimer = null;
        card.remove();
        this._tipCard = null;
    }

    /** true when the pointer is on the node's title bar */
    _overNodeTitle(node) {
        if (!node || node.flags?.collapsed) return !!node;
        const [x, y] = this.graph_mouse;
        return x >= node.pos[0] && x <= node.pos[0] + node.size[0] && y >= node.pos[1] - LiteGraph.NODE_TITLE_HEIGHT && y < node.pos[1];
    }

    /** true when the pointer is on the node's "?" (setting `LiteGraph.Node.TooltipHelpButton`) */
    _overNodeHelp(node) {
        const rect = node?._title_decorations?.help;
        if (!rect || !this.nodeHelpButtonShown(node)) return false;
        const x = this.graph_mouse[0] - node.pos[0], y = this.graph_mouse[1] - node.pos[1];
        return LiteGraph.isInsideRectangle(x, y, rect[0], rect[1], rect[2], rect[3]);
    }

    /** the "?" shows on titles when the setting is on and the node has a description or usage */
    nodeHelpButtonShown(node) {
        return LiteGraph.settings?.get("LiteGraph.Node.TooltipHelpButton") === true && !node.flags?.collapsed && !!this.getNodeTooltipText(node);
    }

    /**
     * The node card's text by `LiteGraph.Node.TooltipContent`: "full" (the description and usage, or
     * the node's own tooltip), "short" (title, type and category, and the mode with
     * `TooltipShowMode`), or "short-full". `full: true` forces the description (the "?" hover).
     */
    getNodeCardText(node, { full = false } = {}) {
        const settings = LiteGraph.settings;
        const content = full ? "full" : settings?.get("LiteGraph.Node.TooltipContent") ?? "full";
        const long = this.getNodeTooltipText(node);
        if (content === "full") return long;
        const definition = LiteGraph.getNodeDefinition(node.type);
        const category = definition?.category || (node.type?.includes("/") ? node.type.slice(0, node.type.lastIndexOf("/")) : "");
        const lines = [String(node.getTitle?.() ?? node.title ?? ""), [node.type, category && !node.type?.startsWith(category + "/") ? category : ""].filter(Boolean).join(" · ")];
        if (settings?.get("LiteGraph.Node.TooltipShowMode") === true) lines.push("mode: " + (LiteGraph.NODE_MODES?.[node.mode ?? 0] ?? node.mode));
        if (content === "short-full" && long) lines.push(long);
        return lines.filter(Boolean).join("\n");
    }

    getNodeTooltipText(node) {
        const definition = LiteGraph.getNodeDefinition(node.type);
        const custom = String(node.tooltip ?? node.properties?.tooltip ?? "").trim();
        if (custom) return custom;
        const description = definition?.description ?? node.constructor.desc ?? "";
        const usage = LiteGraph.settings?.get("LiteGraph.Node.TooltipUsage") !== false ? definition?.usage ?? node.constructor.usage : "";
        return [...new Set([description, usage].filter(Boolean))].join("\n");
    }

    _declaredProperty(node, name) {
        const properties = LiteGraph.getNodeDefinition(node.type)?.properties;
        return properties && Object.hasOwn(properties, name) ? properties[name] : null;
    }

    editNodeTooltip(node, event) {
        this.prompt("Node tooltip", node.tooltip ?? node.properties?.tooltip ?? "", (text) => {
            this.editSlotBinding(node, () => { node.tooltip = text.trim(); return true; });
        }, event, true);
    }

    /**
     * The vertical span (graph units) a hover card must not cover: the hovered socket row or widget row.
     * @returns {number[]|null} [top, bottom], or null to anchor at the pointer
     */
    _tooltipBand(node, socket, widget) {
        if (node.flags?.collapsed) return null;
        if (socket) {
            const y = node.getConnectionPos(!!socket.input, socket.slot)[1];
            const half = LiteGraph.NODE_SLOT_HEIGHT / 2;
            return [y - half, y + half];
        }
        if (widget?._autoInputSlot && widget._rowBounds) {
            const [, rowTop, , rowHeight] = widget._rowBounds;
            return [node.pos[1] + rowTop, node.pos[1] + rowTop + rowHeight];
        }
        if (widget && widget.last_y != null) {
            const height = widget.computeSize?.(node.size[0])?.[1] ?? LiteGraph.NODE_WIDGET_HEIGHT;
            return [node.pos[1] + widget.last_y, node.pos[1] + widget.last_y + height];
        }
        return null;
    }

    /** true while a context menu (such as the link insertion menu) is open over this canvas */
    _contextMenuOpen() {
        return !!this.canvas?.ownerDocument?.querySelector(".litecontextmenu");
    }

    /**
     * The value card for a hovered socket (setting `LiteGraph.Node.SocketCard` "value", the default):
     * the link centre's card, beside the socket. Returns false when the plain tooltip should draw.
     */
    drawSocketValueCard(ctx, node, socket) {
        if (LiteGraph.settings?.get("LiteGraph.Node.SocketCard") === "tooltip" || node.flags?.collapsed) return false;
        const slot = socket.input ?? socket.output;
        if (!slot) return false;
        const index = socket.slot;
        // a label that shows the value (Watch's value display) is not a name: use the slot's name
        const valueLabel = node._valueLabel !== undefined && slot.label === node._valueLabel;
        const title = (!valueLabel && slot.label) || slot.localized_name || slot.name || (socket.input ? "Input" : "Output");
        const anchor = node.getConnectionPos(!!socket.input, index);
        const info = { title, type: slot.type, side: socket.input ? "left" : "right", largeTitle: true };
        if (slot.type !== LiteGraph.EVENT && this.socketValueDisplay() !== "off") {
            const widget = socket.input && node.getWidgetFromSlot(slot);
            const value = socket.input ? (slot.link != null ? node.getConnectedValue(index) : widget ? node.getSlotWidgetValue(widget) : undefined) : node.getOutputData(index);
            // no value yet: only the name (and the slot's help), no placeholder
            if (value !== undefined) info.value = value;
        }
        const about = this.getSlotDescription(node, !!socket.input, index);
        if (about) info.help = info.help ? `${info.help}\n${about}` : about;
        drawHoverCard(this, ctx, anchor, info);
        return true;
    }

    drawNodeTooltip(ctx, node) {
        const socket = this.over_slot?.node === node ? this.over_slot : null;
        if (socket && !this._overNodeHelp(node) && this.drawSocketValueCard(ctx, node, socket)) return;
        const widget = this.over_widget;
        const slotText = socket ? this.getSlotTooltipText(socket) : null;
        const input = widget && node.isWidgetLinked(widget) ? node.inputs.indexOf(node._effectiveWidgetInput(widget)) : -1;
        const shown = input >= 0 ? node.getConnectedValue(input) : widget && node.getSlotWidgetValue(widget);
        const help = this._overNodeHelp(node);
        const text = help ? this.getNodeCardText(node, { full: true }) : slotText ?? (widget ? [widget.label || widget.name, input >= 0 && shown === undefined ? null : this.valuePreview(shown), widget.options?.tooltip ?? this._declaredProperty(node, widget.options?.property ?? widget.name)?.description].filter(Boolean).join(" · ") :
            [this.widgetDetail() === "overview" && (LiteGraph.settings?.get("LiteGraph.Node.TooltipContent") ?? "full") === "full" ? node.type : "", this.getNodeCardText(node)].filter(Boolean).join("\n"));
        if (!text) return;
        const scale = this.ds.scale;
        const [left, top, width, viewportHeight] = Array.from(this.visible_area, v => v * scale);
        const nodeWidth = (node.flags?.collapsed ? (node._collapsed_width || LiteGraph.NODE_COLLAPSED_WIDTH) : node.size[0]) * scale;
        const settings = LiteGraph.settings;
        const maxWidth = settings?.get("LiteGraph.Node.TooltipMaxWidth") ?? 310;
        let cardWidth = Math.min(maxWidth, width - 16);
        if (!(cardWidth > 64)) return;
        const padding = 10;
        const fontSize = settings?.get("LiteGraph.Node.TooltipFontSize") ?? 12;
        const lineHeight = fontSize + 3;
        ctx.save();
        ctx.scale(1 / scale, 1 / scale);
        ctx.font = `${fontSize}px "Courier New", monospace`;
        const lines = [];
        for (const paragraph of text.split("\n")) {
            let line = "";
            for (const word of paragraph.trim().split(/\s+/)) {
                const next = line ? line + " " + word : word;
                if (line && ctx.measureText(next).width > cardWidth - padding * 2) {
                    lines.push(line);
                    line = word;
                } else line = next;
            }
            if (line) lines.push(line);
        }
        if (lines.length > 9) lines.splice(8, lines.length - 8, "…");
        // short text gets a narrower card (lines were wrapped at the full width, so they still fit)
        const widest = Math.max(...lines.map((line) => Number(ctx.measureText(line)?.width) || 0));
        if (widest > 0) cardWidth = Math.min(cardWidth, Math.max(120, Math.ceil(widest) + padding * 2 + 4));
        const height = lines.length * lineHeight + padding * 2;
        const atPointer = socket || widget || this.widgetDetail() === "overview";
        const nodeCenter = atPointer ? this.graph_mouse[0] * scale : node.pos[0] * scale + nodeWidth / 2;
        let x = Math.max(left + 8, Math.min(nodeCenter - cardWidth / 2, left + width - cardWidth - 8));
        // keep the card off what is hovered: the socket row or the widget row, else the pointer
        const band = this._tooltipBand(node, socket, widget);
        const anchorY = this.graph_mouse[1] * scale;
        const above = (band ? band[0] * scale : atPointer ? anchorY : (node.pos[1] - LiteGraph.NODE_TITLE_HEIGHT) * scale) - height - 15;
        const below = (band ? band[1] * scale : atPointer ? anchorY : (node.pos[1] + (node.flags?.collapsed ? 0 : node.size[1])) * scale) + 15;
        let fitsAbove = above >= top + 8;
        let y = fitsAbove ? above : Math.max(top + 8, Math.min(below, top + viewportHeight - height - 8));
        // a socket card goes beside the socket, outside the node, when there is room
        let beside = false;
        if (socket && !node.flags?.collapsed) {
            const [sx, sy] = node.getConnectionPos(!!socket.input, socket.slot).map(v => v * scale);
            const sideX = socket.input ? sx - 14 - cardWidth : sx + 14;
            if (sideX >= left + 8 && sideX + cardWidth <= left + width - 8) {
                beside = true;
                fitsAbove = false;
                x = sideX;
                y = Math.max(top + 8, Math.min(sy - height / 2, top + viewportHeight - height - 8));
            }
        }
        const style = settings?.get("LiteGraph.Node.TooltipStyle");
        const styles = LGraphCanvas.tooltipStyles;
        const [background, foreground, opacity] = styles[Object.hasOwn(styles, style) ? style : "classic"];
        ctx.globalAlpha = opacity * this.editor_alpha;
        ctx.shadowColor = "black";
        ctx.shadowOffsetX = 2;
        ctx.shadowOffsetY = 2;
        ctx.shadowBlur = 3;
        ctx.fillStyle = background;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, cardWidth, height, 3);
        else ctx.rect(x, y, cardWidth, height);
        if (beside) {
            const sy = node.getConnectionPos(!!socket.input, socket.slot)[1] * scale;
            const arrowY = Math.max(y + 10, Math.min(sy, y + height - 10));
            const edge = socket.input ? x + cardWidth : x;
            const tip = socket.input ? edge + 8 : edge - 8;
            ctx.moveTo(edge, arrowY - 8);
            ctx.lineTo(tip, arrowY);
            ctx.lineTo(edge, arrowY + 8);
            ctx.closePath();
        } else if (fitsAbove || y === below) {
            const arrowX = Math.max(x + 13, Math.min(nodeCenter, x + cardWidth - 13));
            const arrowY = fitsAbove ? y + height : y;
            const arrowTip = arrowY + (fitsAbove ? 10 : -10);
            ctx.moveTo(arrowX - 10, arrowY);
            ctx.lineTo(arrowX + 10, arrowY);
            ctx.lineTo(arrowX, arrowTip);
            ctx.closePath();
        }
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.globalAlpha = this.editor_alpha;
        ctx.fillStyle = foreground;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        lines.forEach((line, index) => ctx.fillText(line, x + cardWidth / 2, y + padding + index * lineHeight, cardWidth - padding * 2));
        ctx.restore();
    }

    // used by this.over_link_center
    drawLinkTooltip(ctx, link) {
        // over a reroute (LiteGraph.Canvas.Reroute.HoverCard) the card sits on the reroute
        const reroute = this.over_link_reroute && this.over_link_center === link ? this.over_link_reroute : null;
        var pos = reroute ? reroute.pos : link._pos;
        if (!reroute) {
            ctx.fillStyle = "black";
            ctx.beginPath();
            ctx.arc( pos[0], pos[1], 3, 0, Math.PI * 2 );
            ctx.fill();
        }

        if(link.data == null)
            return;

        let r = this.processCallbackHandlers("onDrawLinkTooltip",{
            def_cb: this.onDrawLinkTooltip
        }, ctx, link, this);
        if(CallbackHandler.is(r, true)){
            return;
        }

        const output = this.graph?.getNodeById(link.origin_id)?.outputs?.[link.origin_slot];
        const value = typeof link.data.toToolTip === "function" ? link.data.toToolTip() : link.data;
        if (value != null) drawHoverCard(this, ctx, pos, {
            title: output?.label || output?.name || "Link", type: link.type || typeof link.data, value,
        });
    }

    drawNodeShape(node, ctx, size, fgcolor, bgcolor, selected, mouse_over) {
        // bg rect
        ctx.strokeStyle = fgcolor;
        ctx.fillStyle = bgcolor;

        let r = null;
        var title_height = LiteGraph.NODE_TITLE_HEIGHT;
        var low_quality = this.lowQualityRenderingRequired(0.5);

        // render node area depending on shape
        var shape = node._shape || node.constructor.shape || LGraphCanvas.resolveShape(LiteGraph.NODE_DEFAULT_SHAPE, LiteGraph.ROUND_SHAPE); // Comfy 11ce8e0

        var title_mode = node.flags.collapsed ? LiteGraph.NORMAL_TITLE : (node.title_mode ?? node.constructor.title_mode);

        var render_title = true;
        if (title_mode == LiteGraph.TRANSPARENT_TITLE || title_mode == LiteGraph.NO_TITLE) {
            render_title = false;
        } else if (title_mode == LiteGraph.AUTOHIDE_TITLE && mouse_over) {
            render_title = true;
        }

        var area = tmp_area;
        area[0] = 0; // x
        area[1] = render_title ? -title_height : 0; // y
        area[2] = size[0] + 1; // w
        area[3] = render_title ? size[1] + title_height : size[1]; // h

        var old_alpha = ctx.globalAlpha;

        // full node shape
        // if(node.flags.collapsed)
        {
            ctx.beginPath();
            if (shape == LiteGraph.BOX_SHAPE || low_quality) {
                ctx.fillRect(area[0], area[1], area[2], area[3]);
            } else if (
                shape == LiteGraph.ROUND_SHAPE ||
                shape == LiteGraph.CARD_SHAPE
            ) {
                ctx.roundRect(
                    area[0],
                    area[1],
                    area[2],
                    area[3],
                    shape == LiteGraph.CARD_SHAPE ? [this.round_radius,this.round_radius,0,0] : [this.round_radius],
                );
            } else if (shape == LiteGraph.CIRCLE_SHAPE) {
                ctx.arc(
                    size[0] * 0.5,
                    size[1] * 0.5,
                    size[0] * 0.5,
                    0,
                    Math.PI * 2,
                );
            }
            ctx.fill();

            // separator
            if(!node.flags.collapsed && render_title) {
                ctx.shadowColor = "transparent";
                ctx.fillStyle = "rgba(0,0,0,0.2)";
                ctx.fillRect(0, -1, area[2], 2);
            }
        }
        ctx.shadowColor = "transparent";
        
        if (this.widgetDetail() !== "overview" || (node.draw_background_in_overview && !node.flags.collapsed)) {
            node.processCallbackHandlers("onDrawBackground", {
                def_cb: node.onDrawBackground
            }, ctx, this, this.canvas, this.graph_mouse);
        }

        // title bg (remember, it is rendered ABOVE the node)
        if (render_title || title_mode == LiteGraph.TRANSPARENT_TITLE) {
            // title bar
            r = node.processCallbackHandlers("onDrawTitleBar",{
                def_cb: node.onDrawTitleBar
            }, ctx, title_height, size, this.ds.scale, fgcolor);
            if(CallbackHandler.is(r, true)){
                // managed
            } else if (
                title_mode != LiteGraph.TRANSPARENT_TITLE &&
                (node.constructor.title_color || this.render_title_colored)
            ) {
                var title_color = node.constructor.title_color || fgcolor;

                if (node.flags.collapsed) {
                    ctx.shadowColor = LiteGraph.DEFAULT_SHADOW_COLOR;
                }

                //* gradient test
                if (this.use_gradients) {
                    var grad = LGraphCanvas.gradients[title_color];
                    if (!grad) {
                        grad = LGraphCanvas.gradients[title_color] = ctx.createLinearGradient(0, 0, 400, 0);
                        grad.addColorStop(0, title_color); // TODO refactor: validate color !! prevent DOMException
                        grad.addColorStop(1, "#000");
                    }
                    ctx.fillStyle = grad;
                } else {
                    ctx.fillStyle = title_color;
                }

                // ctx.globalAlpha = 0.5 * old_alpha;
                ctx.beginPath();
                if (shape == LiteGraph.BOX_SHAPE || low_quality) {
                    ctx.rect(0, -title_height, size[0] + 1, title_height);
                } else if ( shape == LiteGraph.ROUND_SHAPE || shape == LiteGraph.CARD_SHAPE ) {
                    ctx.roundRect(
                        0,
                        -title_height,
                        size[0] + 1,
                        title_height,
                        node.flags.collapsed ? [this.round_radius] : [this.round_radius,this.round_radius,0,0],
                    );
                }
                ctx.fill();
                ctx.shadowColor = "transparent";
            }

            // title box (the pin): the onDrawTitleBox hook, else the pin style (LiteGraph.Node.PinStyle)
            r = node.processCallbackHandlers("onDrawTitleBox",{
                def_cb: node.onDrawTitleBox
            }, ctx, title_height, size, this.ds.scale);
            if (!CallbackHandler.is(r, true)) this.drawNodePin(ctx, node, title_height, shape, low_quality);
            ctx.globalAlpha = old_alpha;

            // title text
            node.processCallbackHandlers("onDrawTitleText",{
                    def_cb: node.onDrawTitleText
                },
                ctx,
                title_height,
                size,
                this.ds.scale,
                this.title_text_font,
                selected,
            );
            if (!low_quality) this.drawNodeTitleText(node, ctx, title_height, selected);

            // subgraph box
            if (!node.flags.collapsed && node.subgraph && !node.skip_subgraph_button) {
                var w = LiteGraph.NODE_TITLE_HEIGHT;
                var x = node.size[0] - w;
                var over = LiteGraph.isInsideRectangle( this.graph_mouse[0] - node.pos[0], this.graph_mouse[1] - node.pos[1], x+2, -w+2, w-4, w-4 );
                ctx.fillStyle = over ? "#888" : "#555";
                if( shape == LiteGraph.BOX_SHAPE || low_quality)
                    ctx.fillRect(x+2, -w+2, w-4, w-4);
                else {
                    ctx.beginPath();
                    ctx.roundRect(x+2, -w+2, w-4, w-4,[4]);
                    ctx.fill();
                }
                ctx.fillStyle = "#333";
                ctx.beginPath();
                ctx.moveTo(x + w * 0.2, -w * 0.6);
                ctx.lineTo(x + w * 0.8, -w * 0.6);
                ctx.lineTo(x + w * 0.5, -w * 0.3);
                ctx.fill();
            }

            // badges and title buttons (right-aligned)
            if (!node.flags.collapsed && !low_quality) this.drawNodeTitleDecorations(node, ctx, title_height);

            // custom title render
            node.processCallbackHandlers("onDrawTitle",{
                def_cb: node.onDrawTitle
            }, ctx);
        }

        // highlights set by hosts and extensions (setHighlight), outside the selection marker
        const highlights = this.getNodeHighlights(node);
        if (highlights.length) {
            ctx.save();
            ctx.lineWidth = 2.5;
            highlights.slice(0, 3).forEach((color, index) => {
                const pad = 10 + index * 4;
                ctx.beginPath();
                ctx.roundRect(area[0] - pad, area[1] - pad, area[2] + pad * 2, area[3] + pad * 2, [this.round_radius + pad / 2]);
                ctx.strokeStyle = color;
                ctx.globalAlpha = 0.9;
                ctx.stroke();
            });
            ctx.restore();
        }

        // render selection marker
        if (selected) {
            node.processCallbackHandlers("onBounding",{
                def_cb: node.onBounding
            }, area);

            if (title_mode == LiteGraph.TRANSPARENT_TITLE) {
                area[1] -= title_height;
                area[3] += title_height;
            }
            ctx.lineWidth = 1;
            ctx.globalAlpha = 0.8;
            ctx.beginPath();
            if (shape == LiteGraph.BOX_SHAPE) {
                ctx.rect(
                    -6 + area[0],
                    -6 + area[1],
                    12 + area[2],
                    12 + area[3],
                );
            } else if (
                shape == LiteGraph.ROUND_SHAPE ||
                (shape == LiteGraph.CARD_SHAPE && node.flags.collapsed)
            ) {
                ctx.roundRect(
                    -6 + area[0],
                    -6 + area[1],
                    12 + area[2],
                    12 + area[3],
                    [this.round_radius * 2],
                );
            } else if (shape == LiteGraph.CARD_SHAPE) {
                ctx.roundRect(
                    -6 + area[0],
                    -6 + area[1],
                    12 + area[2],
                    12 + area[3],
                    [this.round_radius * 2,2,this.round_radius * 2,2],
                );
            } else if (shape == LiteGraph.CIRCLE_SHAPE) {
                ctx.arc(
                    size[0] * 0.5,
                    size[1] * 0.5,
                    size[0] * 0.5 + 6,
                    0,
                    Math.PI * 2,
                );
            }
            ctx.strokeStyle = LiteGraph.NODE_BOX_OUTLINE_COLOR;
            ctx.stroke();
            ctx.strokeStyle = fgcolor;
            ctx.globalAlpha = 1;
        }

        if (node.execution_state && this.executionOverlaysEnabled()) {
            this.drawNodeExecutionOverlay(node, ctx, size, render_title ? title_height : 0, shape, low_quality);
        }

        // these counter helps in conditioning drawing based on if the node has been executed or an action occurred
        if (node.execute_triggered>0) node.execute_triggered--;
        if (node.action_triggered>0) node.action_triggered--;
    }

    // TODO should implement correct getBounding to do it
    // drawNodeOutsideBorder(title_mode, fgcolor) {
    //     var shape = node._shape || node.constructor.shape || LiteGraph.ROUND_SHAPE;
    //     if (title_mode == LiteGraph.TRANSPARENT_TITLE) {
    //         area[1] -= LiteGraph.NODE_TITLE_HEIGHT;
    //         area[3] += LiteGraph.NODE_TITLE_HEIGHT;
    //     }
    //     ctx.lineWidth = 1;
    //     ctx.globalAlpha = 0.8;
    //     ctx.beginPath();
    //     if (shape == LiteGraph.BOX_SHAPE) {
    //         ctx.rect(
    //             -6 + area[0],
    //             -6 + area[1],
    //             12 + area[2],
    //             12 + area[3],
    //         );
    //     } else if (
    //         shape == LiteGraph.ROUND_SHAPE ||
    //         (shape == LiteGraph.CARD_SHAPE && node.flags.collapsed)
    //     ) {
    //         ctx.roundRect(
    //             -6 + area[0],
    //             -6 + area[1],
    //             12 + area[2],
    //             12 + area[3],
    //             [this.round_radius * 2],
    //         );
    //     } else if (shape == LiteGraph.CARD_SHAPE) {
    //         ctx.roundRect(
    //             -6 + area[0],
    //             -6 + area[1],
    //             12 + area[2],
    //             12 + area[3],
    //             [this.round_radius * 2,2,this.round_radius * 2,2],
    //         );
    //     } else if (shape == LiteGraph.CIRCLE_SHAPE) {
    //         ctx.arc(
    //             size[0] * 0.5,
    //             size[1] * 0.5,
    //             size[0] * 0.5 + 6,
    //             0,
    //             Math.PI * 2,
    //         );
    //     }
    //     ctx.strokeStyle = LiteGraph.NODE_BOX_OUTLINE_COLOR;
    //     ctx.stroke();
    //     ctx.strokeStyle = fgcolor;
    //     ctx.globalAlpha = 1;
    // }

    /**
     * draws every connection visible in the canvas
     * OPTIMIZE THIS: pre-catch connections position instead of recomputing them every time
     * @method drawConnections
     **/
    drawConnections(ctx) {
        this._hiddenRouteLinks?.clear();
        this._hiddenReroutes?.clear();
        var now = LiteGraph.getTime();
        const activityOn = this._linkActivityOn();
        var visible_area = this.visible_area;
        margin_area[0] = visible_area[0] - 20;
        margin_area[1] = visible_area[1] - 20;
        margin_area[2] = visible_area[2] + 40;
        margin_area[3] = visible_area[3] + 40;

        // draw connections
        ctx.lineWidth = this.connections_width;

        ctx.fillStyle = "#AAA";
        ctx.strokeStyle = "#AAA";
        ctx.globalAlpha = this.editor_alpha;
        // for every node
        var nodes = this.graph._nodes;
        for (var n = 0, l = nodes.length; n < l; ++n) {
            var node = nodes[n];
            // for every input (we render just inputs because it is easier as every slot can only have one input)
            if (!node.inputs || !node.inputs.length) {
                continue;
            }

            for (let i = 0; i < node.inputs.length; ++i) {
                var input = node.inputs[i];
                if (!input || input.link == null) {
                    continue;
                }
                var link_id = input.link;
                var link = this.graph.links[link_id];
                if (!link) {
                    continue;
                }

                // find link info
                var start_node = this.graph.getNodeById(link.origin_id);
                if (start_node == null) {
                    continue;
                }
                if (link.parentId === undefined && linkIsFarOff(start_node, link.origin_slot, node, i, margin_area)) {
                    continue;
                }
                var start_node_slot = link.origin_slot;
                var start_node_slotpos = null;
                if (start_node_slot == -1) {
                    start_node_slotpos = [
                        start_node.pos[0] + 10,
                        start_node.pos[1] + 10,
                    ];
                } else {
                    start_node_slotpos = start_node.getConnectionPos(
                        false,
                        start_node_slot,
                        tempA,
                    );
                }
                var end_node_slotpos = node.getConnectionPos(true, i, tempB);
                const reroutes = link.parentId !== undefined ? this.graph.getRerouteChain?.(link) ?? [] : [];

                // compute link bounding (through its reroutes)
                let minX = Math.min(start_node_slotpos[0], end_node_slotpos[0]);
                let minY = Math.min(start_node_slotpos[1], end_node_slotpos[1]);
                let maxX = Math.max(start_node_slotpos[0], end_node_slotpos[0]);
                let maxY = Math.max(start_node_slotpos[1], end_node_slotpos[1]);
                for (const reroute of reroutes) {
                    minX = Math.min(minX, reroute.pos[0]);
                    minY = Math.min(minY, reroute.pos[1]);
                    maxX = Math.max(maxX, reroute.pos[0]);
                    maxY = Math.max(maxY, reroute.pos[1]);
                }
                link_bounding[0] = minX;
                link_bounding[1] = minY;
                link_bounding[2] = maxX - minX;
                link_bounding[3] = maxY - minY;

                // skip links outside of the visible area of the canvas
                if (!LiteGraph.overlapBounding(link_bounding, margin_area)) {
                    continue;
                }

                var start_slot = start_node.outputs[start_node_slot];
                var end_slot = node.inputs[i];
                if (!start_slot || !end_slot) {
                    continue;
                }
                var start_dir = start_node.getSlotDir ? start_node.getSlotDir(false, start_node_slot)
                    : start_slot.dir || (start_node.horizontal ? LiteGraph.DOWN : LiteGraph.RIGHT);
                var end_dir = node.getSlotDir ? node.getSlotDir(true, i)
                    : end_slot.dir || (node.horizontal ? LiteGraph.UP : LiteGraph.LEFT);

                const points = [start_node_slotpos, ...reroutes.map((reroute) => reroute.pos), end_node_slotpos];
                this.renderLinkPath(ctx, points, link, false, 0, null, start_dir, end_dir);

                // event triggered rendered on top (the "activity" link style replaces it)
                if (link && link._last_time && now - link._last_time < 1000 && !activityOn) {
                    var f = 2.0 - (now - link._last_time) * 0.002;
                    var tmp = ctx.globalAlpha;
                    ctx.globalAlpha = tmp * f;
                    this.renderLinkPath(ctx, points, link, true, f, "white", start_dir, end_dir);
                    ctx.globalAlpha = tmp;
                }
            }
        }
        this.drawFloatingLinks(ctx);
        this.drawReroutes(ctx);
        this._drawOverlays(ctx);
        ctx.globalAlpha = 1;
    }

    /**
     * Draws a link through intermediate points (reroutes). The last segment carries the link
     * (center marker, hit testing); the others are drawn in the link's colour.
     * @method renderLinkPath
     **/
    renderLinkPath(ctx, points, link, skip_border, flow, color, start_dir, end_dir) {
        // one style for the whole path (its segments are one link)
        const style = link ? this.resolveLinkStyle(new RenderLink({ a: points[0], b: points[points.length - 1], startDir: start_dir, endDir: end_dir, link })) : null;
        if (style?.visible === false) {
            if (link?.parentId != null) (this._hiddenRouteLinks ??= new Set()).add(link.id);
            return;
        }
        // centre circles on a rerouted link or a floating chain (LiteGraph.Canvas.Reroute.LinkMarkers):
        // none by default, its reroutes take the marker's role; "last": the link's marker on its last
        // segment; "all": legacy, every segment
        const markers = LiteGraph.settings?.get?.("LiteGraph.Canvas.Reroute.LinkMarkers") ?? "reroutes";
        if (points.length <= 2) {
            // a floating chain of one reroute draws no marker either
            const marker = link || markers === "all" ? undefined : false;
            this.renderLink(ctx, points[0], points[points.length - 1], link, skip_border, flow, color, start_dir, end_dir, undefined, { style, marker });
            return;
        }
        let segmentColor = color;
        if (!segmentColor && link) {
            segmentColor = this.highlighted_links[link.id] ? "#FFF" : (link.color || LGraphCanvas.link_type_colors[link.type]);
        }
        segmentColor ||= this.default_link_color;
        const dirs = this.getLinkPathDirections(points, { link, start_dir, end_dir });
        for (let k = 0; k < points.length - 1; k++) {
            const last = k === points.length - 2;
            const marker = markers === "all" || (!!link && last && markers === "last");
            this.renderLink(
                ctx, points[k], points[k + 1],
                last ? link : null, skip_border, flow,
                last ? color : segmentColor,
                dirs[k].start,
                dirs[k].end,
                undefined,
                { style: style && !last ? { ...style, label: undefined } : style, source: link, segment: k, marker },
            );
        }
    }

    /**
     * The direction each segment of a path through reroutes leaves and enters with:
     * `[{start, end}]`, one per segment. Classic: every segment leaves rightwards and arrives
     * leftwards, the first and last keep the slots' directions. A path-directions hook
     * (`addLinkPathDirections`) may return its own, such as tangents through each reroute.
     * @param {number[][]} points - slot, reroutes…, slot
     * @param {{link?: object|null, start_dir?: number, end_dir?: number}} [info]
     * @returns {{start: number|number[], end: number|number[]}[]}
     */
    getLinkPathDirections(points, { link = null, start_dir = LiteGraph.RIGHT, end_dir = LiteGraph.LEFT } = {}) {
        const segments = points.length - 1;
        if (segments > 1 && this._hooks?.linkPathDirections?.length) {
            const info = { link, start_dir, end_dir, router: this.getLinkRouter(), canvas: this };
            let found = null;
            this._runHooks("linkPathDirections", (h) => {
                const dirs = h.handler(points, info);
                if (Array.isArray(dirs) && dirs.length === segments) found = dirs;
                return !!found;
            });
            if (found) return found;
        }
        const dirs = [];
        for (let k = 0; k < segments; k++) {
            dirs.push({ start: k === 0 ? start_dir : LiteGraph.RIGHT, end: k === segments - 1 ? end_dir : LiteGraph.LEFT });
        }
        return dirs;
    }

    /**
     * Unit tangents at the inner points of a path (the reroutes): from the point before each to
     * the point after it, so a curve passes through smoothly. `[1, 0]` where both neighbours
     * coincide.
     * @param {number[][]} points
     * @returns {number[][]} one per inner point (points.length - 2)
     */
    static pathTangents(points) {
        const tangents = [];
        for (let i = 1; i < points.length - 1; i++) {
            const dx = points[i + 1][0] - points[i - 1][0];
            const dy = points[i + 1][1] - points[i - 1][1];
            const len = Math.hypot(dx, dy);
            tangents.push(len ? [dx / len, dy / len] : [1, 0]);
        }
        return tangents;
    }

    /**
     * Where a reroute's route comes from and goes to: the previous and next points of the first
     * link through it (a slot or a reroute), or of its floating chain, and the unit flow
     * direction. Null when it carries nothing.
     * @param {Reroute} reroute
     * @returns {{prev: number[]|null, next: number[]|null, dir: number[], floating: boolean}|null}
     */
    getRerouteFlow(reroute) {
        const graph = this.graph;
        if (!graph || !reroute) return null;
        let chain = null, start = null, end = null, floating = false;
        // while reroutes are drawn the map is built once for all of them (drawReroutes)
        const used = this._drawRerouteLinkIds ?? graph.getRerouteLinkIds();
        const linkId = used.get(reroute.id)?.[0];
        const link = linkId !== undefined ? graph.links[linkId] : null;
        if (link) {
            chain = graph.getRerouteChain(link);
            start = graph.getNodeById(link.origin_id)?.getConnectionPos(false, link.origin_slot) ?? null;
            end = graph.getNodeById(link.target_id)?.getConnectionPos(true, link.target_slot) ?? null;
        } else {
            const fl = graph.getFloatingLinksThrough?.(reroute.id)?.[0];
            if (!fl) return null;
            const slot = graph.getFloatingLinkEnd(fl);
            floating = true;
            chain = graph.getRerouteChain(fl);
            const pos = slot ? slot.node.getConnectionPos(!slot.isOutput, slot.slot) : null;
            if (slot?.isOutput) start = pos; else end = pos;
        }
        const index = chain.findIndex((r) => r.id === reroute.id);
        if (index < 0) return null;
        const prev = index > 0 ? chain[index - 1].pos : start;
        const next = index < chain.length - 1 ? chain[index + 1].pos : end;
        const from = prev ?? reroute.pos;
        const to = next ?? reroute.pos;
        const dx = to[0] - from[0], dy = to[1] - from[1];
        const len = Math.hypot(dx, dy);
        return { prev, next, dir: len ? [dx / len, dy / len] : [1, 0], floating };
    }

    /**
     * Draws the reroutes that links pass through.
     * @method drawReroutes
     **/
    drawReroutes(ctx) {
        if (!this.graph?.reroutes?.size) return;
        const used = this.graph.getRerouteLinkIds();
        const floating = this.graph._floatingRerouteSlots?.(used) ?? new Map();
        this._drawRerouteLinkIds = used; // renderers ask for each reroute's flow: one map, not one per reroute
        try {
            this._drawReroutesWith(ctx, used, floating);
        } finally {
            this._drawRerouteLinkIds = null;
        }
    }

    _drawReroutesWith(ctx, used, floating) {
        ctx.save();
        const renderers = this._hooks?.rerouteRenderer?.length ? this._hooks.rerouteRenderer : null;
        // off-screen reroutes are skipped (the margin covers rings, handles and selection)
        const area = this.visible_area;
        const margin = 40;
        const onScreen = (pos) => !area || !(area[2] > 0) ||
            (pos[0] >= area[0] - margin && pos[0] <= area[0] + area[2] + margin &&
             pos[1] >= area[1] - margin && pos[1] <= area[1] + area[3] + margin);
        const draw = (reroute, color, alpha, floatingReroute = false) => {
            if (!reroute || !onScreen(reroute.pos)) return;
            // an extension may draw it its own way (addRerouteRenderer)
            if (renderers) {
                const active = this.dragging_reroute === reroute || !!reroute.selected;
                const info = { color, alpha, active, floating: floatingReroute, hovered: this.over_reroute === reroute, canvas: this };
                ctx.save();
                const drawn = this._runHooks("rerouteRenderer", (h) => h.handler(ctx, reroute, info) === true);
                ctx.restore();
                if (drawn) return;
            }
            ctx.globalAlpha = alpha;
            ctx.fillStyle = color;
            ctx.beginPath();
            const reroute_active = this.dragging_reroute === reroute || reroute.selected;
            ctx.arc(reroute.pos[0], reroute.pos[1], reroute_active ? 7 : 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = reroute_active ? "#FFF" : "rgba(0,0,0,0.6)";
            ctx.stroke();
        };
        for (const [id, linkIds] of used) {
            // Keep a shared handle while any branch is visible.
            const visible = linkIds.find(linkId => !this._hiddenRouteLinks?.has(linkId));
            if (visible === undefined) {
                (this._hiddenReroutes ??= new Set()).add(this.graph.reroutes.get(id));
                continue;
            }
            const link = this.graph.links[visible];
            draw(this.graph.reroutes.get(id), link?.color || LGraphCanvas.link_type_colors[link?.type] || this.default_link_color, 1);
        }
        for (const id of floating.keys()) draw(this.graph.reroutes.get(id), this.default_link_color, 0.6, true); // floating: dimmed
        ctx.restore();
    }

    /**
     * Draws floating links: a reroute chain attached to one end only, dashed and dimmed, from the
     * slot it is attached to through its reroutes.
     */
    drawFloatingLinks(ctx) {
        const graph = this.graph;
        if (!graph?.floating_links?.size) return;
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.setLineDash?.([6, 4]);
        for (const floating of graph.floating_links.values()) {
            const end = graph.getFloatingLinkEnd(floating);
            const chain = graph.getRerouteChain(floating).map((reroute) => reroute.pos);
            if (!end || !chain.length) continue;
            const slotPos = end.node.getConnectionPos(!end.isOutput, end.slot);
            const points = end.isOutput ? [slotPos, ...chain] : [...chain, slotPos];
            const color = LGraphCanvas.link_type_colors[floating.type] || this.default_link_color;
            this.renderLinkPath(ctx, points, null, true, 0, color, LiteGraph.RIGHT, LiteGraph.LEFT);
        }
        ctx.restore();
    }

    /**
     * draws a link between two points
     * @method renderLink
     * @param {vec2} a start pos
     * @param {vec2} b end pos
     * @param {Object} link the link object with all the link info
     * @param {boolean} skip_border ignore the shadow of the link
     * @param {boolean} flow show flow animation (for events)
     * @param {string} color the color for the link
     * @param {number} start_dir the direction enum
     * @param {number} end_dir the direction enum
     * @param {number} num_sublines number of sublines (useful to represent vec3 or rgb)
     **/
    renderLink(
        ctx,
        a,
        b,
        link,
        skip_border,
        flow,
        color,
        start_dir,
        end_dir,
        num_sublines,
        options = {},
    ) {
        start_dir = start_dir || LiteGraph.RIGHT;
        end_dir = end_dir || LiteGraph.LEFT;
        const rl = new RenderLink({ a, b, startDir: start_dir, endDir: end_dir, link: link ?? null, color, type: (link ?? options.source)?.type, kind: link ? "link" : (options.source ? "segment" : "drag") });
        // style: given by renderLinkPath, else resolved here for a link
        const style = options.style !== undefined ? options.style : (link ? this.resolveLinkStyle(rl) : null);
        if (style?.visible === false) return; // not drawn, not hit-testable
        const router = this.getLinkRouter();
        if (!router) return; // unknown

        if (link) {
            this.visible_links.push(link);
        }
        // hit testing (hitTest): the link this segment belongs to and its index along the link
        const hitLink = link ?? options.source ?? null;
        if (hitLink) {
            const hitRl = new RenderLink({ a: [a[0], a[1]], b: [b[0], b[1]], startDir: start_dir, endDir: end_dir, link: hitLink });
            this._wireHits.push({ link: hitLink, segment: options.segment ?? 0, rl: hitRl, router, samples: null, box: null, chunks: null });
        }

        // choose color
        if (!color && link) {
            color = link.color || LGraphCanvas.link_type_colors[link.type];
        }
        if (!color) {
            color = this.default_link_color;
        }
        if (style?.color) color = style.color;
        if (link != null && this.highlighted_links[link.id]) {
            color = "#FFF";
        }
        const restoreAlpha = ctx.globalAlpha;
        if (style && style.alpha !== 1) ctx.globalAlpha = restoreAlpha * style.alpha;
        const lineWidth = style?.width ?? this.connections_width;
        if (style?.dash) ctx.setLineDash?.(style.dash);

        if (this.render_connections_border && this.ds.scale > 0.6) {
            ctx.lineWidth = lineWidth + 4;
        }
        ctx.lineJoin = "round";
        num_sublines = num_sublines || 1;
        if (num_sublines > 1) {
            ctx.lineWidth = 0.5;
        }

        // begin line shape: the router adds the path (LiteGraph.linkRouters)
        ctx.beginPath();
        for (let i = 0; i < num_sublines; i += 1) {
            var offsety = (i - (num_sublines - 1) * 0.5) * 5;
            router.path(ctx, rl, offsety);
        }

        // rendering the outline of the connection can be a little bit slow
        if (
            this.render_connections_border &&
            this.ds.scale > 0.6 &&
            !skip_border
        ) {
            ctx.strokeStyle = "rgba(0,0,0,0.5)";
            ctx.stroke();
        }

        ctx.lineWidth = lineWidth;
        ctx.fillStyle = ctx.strokeStyle = color;
        ctx.stroke();
        if (style?.dash) ctx.setLineDash?.([]);
        // end line shape

        var pos = router.point(rl, 0.5);
        if (link && link._pos) {
            link._pos[0] = pos[0];
            link._pos[1] = pos[1];
        }
        // no centre marker (a rerouted link, see renderLinkPath): nothing to hover, click or grab there
        if (link) link._markerHidden = options.marker === false;

        // render arrow in the middle
        if (
            this.ds.scale >= 0.6 &&
            this.highquality_render &&
            end_dir != LiteGraph.CENTER
        ) {
            // render arrow
            if (this.render_connection_arrows) {
                // compute two points in the connection
                var posA = router.point(rl, 0.25);
                var posB = router.point(rl, 0.26);
                var posC = router.point(rl, 0.75);
                var posD = router.point(rl, 0.76);

                // compute the angle between them so the arrow points in the right direction
                var angleA = 0;
                var angleB = 0;
                if (this.render_curved_connections) {
                    angleA = -Math.atan2(posB[0] - posA[0], posB[1] - posA[1]);
                    angleB = -Math.atan2(posD[0] - posC[0], posD[1] - posC[1]);
                } else {
                    angleB = angleA = b[1] > a[1] ? 0 : Math.PI;
                }

                // render arrow
                ctx.save();
                ctx.translate(posA[0], posA[1]);
                ctx.rotate(angleA);
                ctx.beginPath();
                ctx.moveTo(-5, -3);
                ctx.lineTo(0, +7);
                ctx.lineTo(+5, -3);
                ctx.fill();
                ctx.restore();
                ctx.save();
                ctx.translate(posC[0], posC[1]);
                ctx.rotate(angleB);
                ctx.beginPath();
                ctx.moveTo(-5, -3);
                ctx.lineTo(0, +7);
                ctx.lineTo(+5, -3);
                ctx.fill();
                ctx.restore();
            }

            // circle
            if (options.marker !== false) {
                ctx.beginPath();
                ctx.arc(pos[0], pos[1], 5, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // render flowing points
        if (flow) {
            ctx.fillStyle = color;
            for (let i = 0; i < 5; ++i) {
                var f = (LiteGraph.getTime() * 0.001 + i * 0.2) % 1;
                pos = router.point(rl, f);
                ctx.beginPath();
                ctx.arc(pos[0], pos[1], 5, 0, 2 * Math.PI);
                ctx.fill();
            }
        }

        // a label (link style) at the centre
        if (style?.label && this.ds.scale >= 0.6 && typeof ctx.fillText === "function") {
            const center = router.point(rl, 0.5);
            ctx.save();
            ctx.font = "11px Arial";
            ctx.textAlign = "center";
            const width = (ctx.measureText?.(style.label)?.width ?? 0) + 8;
            ctx.fillStyle = "rgba(20,20,20,0.85)";
            ctx.fillRect(center[0] - width / 2, center[1] - 20, width, 14);
            ctx.fillStyle = color;
            ctx.fillText(style.label, center[0], center[1] - 9);
            ctx.restore();
        }
        ctx.globalAlpha = restoreAlpha;
    }

    /**
     * Shows a minimap over this canvas (bottom right of its parent element); see MiniMap.
     * @returns {MiniMap|null} null without a DOM
     */
    showMinimap(options) {
        if (this.minimap) return this.minimap;
        if (!this.canvas?.ownerDocument) return null;
        this.minimap = new MiniMap(this, options);
        return this.minimap;
    }

    hideMinimap() {
        this.minimap?.dispose();
        this.minimap = null;
    }

    /** @returns {boolean} true when the minimap is now shown */
    toggleMinimap(options) {
        if (this.minimap) {
            this.hideMinimap();
            return false;
        }
        return !!this.showMinimap(options);
    }

    /** The link router this canvas draws with: `link_router` by name, else the one for `links_render_mode`. */
    getLinkRouter() {
        const routers = LiteGraph.linkRouters;
        const byMode = LinkRouterRegistry.nameForMode(this.links_render_mode);
        return (this.link_router ? routers?.get(this.link_router) : null) ?? routers?.get(byMode) ?? null;
    }

    /** Active link style names: `link_styles`, else the setting `LiteGraph.Canvas.LinkStyles`. */
    getActiveLinkStyles() {
        if (Array.isArray(this.link_styles)) return this.link_styles;
        const settings = LiteGraph.settings;
        const value = settings?.has?.("LiteGraph.Canvas.LinkStyles") ? settings.get("LiteGraph.Canvas.LinkStyles") : null;
        return Array.isArray(value) ? value : [];
    }

    /**
     * Add a view-local style after the user's styles without modifying saved preferences.
     * `active(ctx)`, when given, is asked once per frame: while it returns false the handler is not
     * called for any link, so a style with nothing to show costs nothing per link.
     * @param {(rl: RenderLink, ctx: object) => object|null} handler
     * @param {{order?: number, active?: (ctx: object) => boolean}} [options]
     */
    addLinkStyle(handler, { order = 0, active = null } = {}) {
        return this._addHook("linkStyle", { handler, active: typeof active === "function" ? active : null }, order);
    }

    /**
     * true when the "activity" link style applies on this canvas this frame: the setting
     * `LiteGraph.Canvas.LinkActivity`, or "activity" among the active link styles.
     */
    _linkActivityOn() {
        if (this._link_activity_frame !== this.frame) {
            this._link_activity_frame = this.frame;
            const settings = LiteGraph.settings;
            this._link_activity_setting = !!settings?.has?.("LiteGraph.Canvas.LinkActivity") && settings.get("LiteGraph.Canvas.LinkActivity") === true;
        }
        return this._link_activity_setting || this.getActiveLinkStyles().includes("activity");
    }

    /**
     * The value the "activity" link style compares between redraws to notice a change: `link.data`.
     * A host whose values are objects changed in place can return a comparable key instead.
     */
    getLinkActivityValue(link) {
        return link.data;
    }

    /** Composes the active link styles for a RenderLink (null when none applies). */
    resolveLinkStyle(rl) {
        const active = this.getActiveLinkStyles();
        if (this._link_activity_frame !== this.frame) this._linkActivityOn();
        // the activity setting adds the style after the listed ones (unless it is listed)
        const activity = this._link_activity_setting && !active.includes("activity");
        if (!active.length && !this._hooks?.linkStyle?.length && !activity) return null;
        // the context, and which style hooks have anything to show, are computed once per frame
        if (this._link_style_ctx_frame !== this.frame || !this._link_style_ctx || this._link_style_hooks_src !== this._hooks?.linkStyle) {
            const settings = LiteGraph.settings;
            const hidden = settings?.has?.("LiteGraph.Canvas.HiddenLinkTypes") ? settings.get("LiteGraph.Canvas.HiddenLinkTypes") : null;
            this._link_style_ctx = {
                canvas: this,
                selectedIds: new Set(Object.values(this.selected_nodes ?? {}).map((node) => node?.id)),
                focusType: this.link_type_focus ?? this.connecting_output?.type ?? this.connecting_input?.type ?? null,
                hiddenTypes: Array.isArray(hidden) ? hidden.map(String) : [],
            };
            this._link_style_ctx_frame = this.frame;
            this._link_style_hooks_src = this._hooks?.linkStyle;
            this._link_style_hooks = (this._hooks?.linkStyle ?? []).filter((hook) => {
                if (!hook.active) return true;
                try {
                    return hook.active(this._link_style_ctx) !== false;
                } catch (error) {
                    console.error?.("canvas hook linkStyle failed", error);
                    return false;
                }
            });
        }
        let style = active.length ? LiteGraph.linkStyles?.resolve(rl, this._link_style_ctx, active) ?? null : null;
        if (activity) {
            const part = LiteGraph.linkStyles?.get("activity")?.(rl, this._link_style_ctx);
            if (part) style = LinkStyleRegistry.compose(style, part);
        }
        for (const { handler } of this._link_style_hooks) {
            try {
                const part = handler(rl, this._link_style_ctx);
                if (part) style = LinkStyleRegistry.compose(style, part);
            } catch (error) {
                console.error?.("canvas hook linkStyle failed", error);
            }
        }
        return style;
    }

    // returns the link center point based on curvature
    computeConnectionPoint(a, b, t, start_dir, end_dir) {
        start_dir = start_dir || LiteGraph.RIGHT;
        end_dir = end_dir || LiteGraph.LEFT;
        // (also called with a plain object as `this`: fall back to the router of its render mode)
        const router = typeof this.getLinkRouter === "function" ? this.getLinkRouter() : LiteGraph.linkRouters?.get(LinkRouterRegistry.nameForMode(this.links_render_mode));
        if (router) return router.point(new RenderLink({ a, b, startDir: start_dir, endDir: end_dir }), t);

        var dist = LiteGraph.distance(a, b);
        var p0 = a;
        var p1 = [a[0], a[1]];
        var p2 = [b[0], b[1]];
        var p3 = b;

        switch (start_dir) {
            case LiteGraph.LEFT:
                p1[0] += dist * -0.25;
                break;
            case LiteGraph.RIGHT:
                p1[0] += dist * 0.25;
                break;
            case LiteGraph.UP:
                p1[1] += dist * -0.25;
                break;
            case LiteGraph.DOWN:
                p1[1] += dist * 0.25;
                break;
        }
        switch (end_dir) {
            case LiteGraph.LEFT:
                p2[0] += dist * -0.25;
                break;
            case LiteGraph.RIGHT:
                p2[0] += dist * 0.25;
                break;
            case LiteGraph.UP:
                p2[1] += dist * -0.25;
                break;
            case LiteGraph.DOWN:
                p2[1] += dist * 0.25;
                break;
        }

        var c1 = (1 - t) * (1 - t) * (1 - t);
        var c2 = 3 * ((1 - t) * (1 - t)) * t;
        var c3 = 3 * (1 - t) * (t * t);
        var c4 = t * t * t;

        var x = c1 * p0[0] + c2 * p1[0] + c3 * p2[0] + c4 * p3[0];
        var y = c1 * p0[1] + c2 * p1[1] + c3 * p2[1] + c4 * p3[1];
        return [x, y];
    }

    /** The drawn width of a text in the context's current font, measured once per font. */
    static textWidth(ctx, text) {
        return textWidth(ctx, textWidths(ctx), text);
    }

    // text cut with an ellipsis to fit max_width as measured by ctx
    static fitText(ctx, text, max_width) {
        if (max_width <= 0) return "";
        const widths = textWidths(ctx);
        if (textWidth(ctx, widths, text) <= max_width) return text;
        var lo = 0;
        var hi = text.length;
        while (lo < hi) { // longest prefix that fits with the ellipsis
            var mid = (lo + hi + 1) >> 1;
            if (textWidth(ctx, widths, text.slice(0, mid) + "…") <= max_width) lo = mid;
            else hi = mid - 1;
        }
        return lo ? text.slice(0, lo) + "…" : "";
    }

    /**
     * While a link is dragged over `node`: highlights the slot under the pointer when it accepts the
     * link, else (over the node body, with LiteGraph.snap_link_to_slot) the slot a drop would pick.
     */
    _updateLinkDragHighlight(node, x, y) {
        const fromOutput = !!this.connecting_output;
        const dragged = this.connecting_output || this.connecting_input;
        if (!dragged) return;
        const slots = fromOutput ? node.inputs : node.outputs;
        let pos = [0, 0];
        let slot = -1;
        if (!this.isOverNodeBox(node, x, y)) {
            slot = fromOutput ? this.isOverNodeInput(node, x, y, pos) : this.isOverNodeOutput(node, x, y, pos);
        }
        let valid = slot !== -1 && !!slots?.[slot] &&
            LiteGraph.isValidConnection(dragged.type, slots[slot].type);
        const widget = slot === -1 ? this._widgetForLink(node, x, y) : null;
        if (widget) {
            // where the input a drop adds will sit
            pos = [node.pos[0], node.pos[1] + widget.last_y + LiteGraph.NODE_WIDGET_HEIGHT * 0.5];
            valid = true;
        } else if (!valid && slot === -1 && LiteGraph.snap_link_to_slot && node !== this.connecting_node) {
            slot = this.linkConnector.findTargetSlot(node);
            if (slot !== -1 && slots?.[slot]) {
                pos = node.getConnectionPos(fromOutput, slot);
                valid = true;
            }
        }
        this.clearSlotHighlights();
        if (!valid) return;
        if (fromOutput) {
            this._highlight_input = pos;
            this._highlight_input_slot = slots?.[slot] ?? null;
        } else {
            this._highlight_output = pos;
            this._highlight_output_slot = slots[slot];
        }
    }

    /**
     * Layout of a node's badges and title buttons, in node space: from the right end of the title
     * bar (left of the subgraph button), buttons first, then the badges that fit without covering
     * the title text.
     * @param {LGraphNode} node
     * @param {CanvasRenderingContext2D} [ctx] - measures text; without it widths are estimated
     * @returns {{buttons: Array<{button: object, rect: number[]}>, badges: Array<{badge: object, rect: number[]}>}}
     */
    getNodeTitleDecorations(node, ctx = null) {
        const title_height = node.constructor.title_height ?? LiteGraph.NODE_TITLE_HEIGHT;
        const fontSize = Math.max(8, Math.round(title_height * 0.45));
        const font = `${fontSize}px Arial`;
        const measure = (text) => {
            if (ctx?.measureText) {
                const previous = ctx.font;
                ctx.font = font;
                const width = ctx.measureText(text)?.width;
                ctx.font = previous;
                if (typeof width === "number" && width > 0) return width;
            }
            return String(text).length * fontSize * 0.6;
        };
        let right = node.size[0] - 4 - (node.subgraph && !node.skip_subgraph_button ? title_height : 0);
        const h = title_height - 8;
        const y = -title_height + 4;
        const place = (text) => {
            const w = Math.ceil(measure(String(text))) + 10;
            right -= w;
            const rect = [right, y, w, h];
            right -= 4;
            return rect;
        };
        // the "?" (LiteGraph.Node.TooltipHelpButton) sits rightmost, before the title buttons
        const help = this.nodeHelpButtonShown(node) ? place("?") : null;
        const buttons = (node.title_buttons ?? []).map((button) => ({ button, rect: place(button.text ?? button.name) }));
        // badges only where they do not cover the title text (measured only when there is a badge)
        const collected = LiteGraph.nodeBadges?.collect(node) ?? [];
        let titleEnd = title_height;
        const title = collected.length ? String(node.getTitle?.() ?? node.title ?? "") : "";
        if (title) {
            let width = 0;
            if (ctx?.measureText) {
                const previous = ctx.font;
                ctx.font = this.title_text_font;
                width = ctx.measureText(title)?.width ?? 0;
                ctx.font = previous;
            }
            titleEnd += (typeof width === "number" && width > 0 ? width : title.length * LiteGraph.NODE_TEXT_SIZE * 0.6) + 6;
        }
        const badges = [];
        for (const badge of collected) {
            const rect = place(badge.text);
            if (rect[0] < titleEnd) break;
            badges.push({ badge, rect });
        }
        return { buttons, badges, font, help };
    }

    /** Draws a node's badges and title buttons (see getNodeTitleDecorations). */
    /** drag data type for a node type dragged onto the canvas (the value is the type) */
    static NODE_DRAG_MIME = "application/x-litegraph-node-type";
    /** The refusal shown while custom outputs are off; it names the setting that lifts it. */
    static CUSTOM_OUTPUTS_OFF = "Custom outputs and output widgets are off. Turn on \"Allow custom outputs and output widgets\" (LiteGraph.Node.CustomOutputs) in Options.";

    /** title-box colours for execution states (setting LiteGraph.Canvas.ExecutionOverlays) */
    static EXECUTION_STATUS_COLORS = { queued: "#888", running: "#FC3", done: "#5C5", error: "#E44", skipped: "#666" };
    /** default colour of setHighlight outlines */
    static HIGHLIGHT_COLOR = "#4CF";

    /** true when execution overlays are drawn (setting `LiteGraph.Canvas.ExecutionOverlays`) */
    executionOverlaysEnabled() {
        const settings = LiteGraph.settings;
        return !settings?.has?.("LiteGraph.Canvas.ExecutionOverlays") || settings.get("LiteGraph.Canvas.ExecutionOverlays") !== false;
    }

    slot_label_mode = "icon+text";

    /** The icon of a node: `node.icon`, else the definition's `icon` (a short text glyph or an image). */
    getNodeIcon(node) {
        return node.icon ?? LiteGraph.getNodeDefinition?.(node.type)?.icon ?? null;
    }

    /**
     * Draws the title text, after the node's icon when it has one (`node.icon` or `def.icon`: a
     * short string such as an emoji, or a loaded image).
     */
    drawNodeTitleText(node, ctx, title_height, selected) {
        ctx.font = this.title_text_font;
        ctx.textAlign = "left";
        const y = LiteGraph.NODE_TITLE_TEXT_Y - title_height;
        let x = title_height;
        const icon = this.getNodeIcon(node);
        const textColor = selected ? LiteGraph.NODE_SELECTED_TITLE_COLOR : (node.constructor.title_text_color || this.node_title_color);
        if (typeof icon === "string" && icon) {
            ctx.fillStyle = textColor;
            ctx.fillText(icon, x, y);
            x += ctx.measureText(icon).width + 4;
        } else if (icon && typeof icon === "object" && (icon.complete || icon.width) && typeof ctx.drawImage === "function") {
            const side = Math.round(title_height * 0.6);
            try {
                ctx.drawImage(icon, x, -title_height + (title_height - side) / 2, side, side);
                x += side + 4;
            } catch {
                // an image that cannot be drawn is skipped
            }
        }
        const overview = node.flags?.collapsed && this.widgetDetail() === "overview";
        if (node.flags?.collapsed && !overview && this.getCollapsedWidget(node)) return;
        const title = overview ? (LiteGraph.settings.get("LiteGraph.Canvas.OverviewNodeType") ? node.type : node.title) : node.flags?.collapsed ? this.getCollapsedNodeText(node) : String(node.getTitle() ?? "");
        if (!title) return;
        ctx.fillStyle = textColor;
        if (node.flags?.collapsed) ctx.fillText(LGraphCanvas.fitText(ctx, title, Math.max(0, node._collapsed_width - x - 8)), x, y);
        else {
            const mode = this.node_title_overflow ?? "selected";
            const reveal = mode === "always" || this.nodeDetailRevealed(node, mode);
            ctx.fillText(reveal ? title : LGraphCanvas.fitText(ctx, title, Math.max(0, node.size[0] - x - 8)), x, y);
        }
    }

    /**
     * Draws the execution state of a node (`node.execution_state`, see ExecutionState): an
     * outline for running and error, a progress bar under the title, and the error message
     * under the node.
     */
    drawNodeExecutionOverlay(node, ctx, size, title_height, shape, low_quality) {
        const state = node.execution_state;
        const color = LGraphCanvas.EXECUTION_STATUS_COLORS[state.status];
        const collapsed = !!node.flags?.collapsed;
        const width = collapsed ? (node._collapsed_width || LiteGraph.NODE_COLLAPSED_WIDTH) : size[0];
        const height = collapsed ? 0 : size[1];
        if (state.status === "running" || state.status === "error") {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = state.status === "error" ? 3 : 2;
            ctx.beginPath();
            if (shape == LiteGraph.BOX_SHAPE || low_quality || typeof ctx.roundRect !== "function") ctx.rect(-2, -title_height - 2, width + 4, height + title_height + 4);
            else ctx.roundRect(-2, -title_height - 2, width + 4, height + title_height + 4, [this.round_radius + 2]);
            ctx.stroke();
            ctx.restore();
        }
        if (Number.isFinite(state.value) && Number.isFinite(state.max) && state.max > 0 && state.status !== "done") {
            const fraction = Math.max(0, Math.min(1, state.value / state.max));
            ctx.save();
            ctx.fillStyle = "rgba(0,0,0,0.35)";
            ctx.fillRect(0, -3, width, 3);
            ctx.fillStyle = LGraphCanvas.EXECUTION_STATUS_COLORS.running;
            ctx.fillRect(0, -3, width * fraction, 3);
            ctx.restore();
        }
        if (state.status === "error" && state.message && !low_quality && !collapsed) {
            ctx.save();
            ctx.font = "11px Arial";
            ctx.textAlign = "left";
            ctx.fillStyle = color;
            const text = state.message.length > 80 ? state.message.slice(0, 79) + "…" : state.message;
            ctx.fillText(text, 0, height + 16);
            ctx.restore();
        }
    }

    drawNodeTitleDecorations(node, ctx, title_height) {
        const layout = this.getNodeTitleDecorations(node, ctx);
        node._title_decorations = layout; // used for hit testing until the next draw
        if (!layout.buttons.length && !layout.badges.length && !layout.help) return;
        ctx.save();
        ctx.font = layout.font;
        ctx.textAlign = "center";
        const mouse = [this.graph_mouse[0] - node.pos[0], this.graph_mouse[1] - node.pos[1]];
        const box = (rect, fill) => {
            ctx.fillStyle = fill;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(rect[0], rect[1], rect[2], rect[3], [4]);
            else ctx.rect(rect[0], rect[1], rect[2], rect[3]);
            ctx.fill();
        };
        const label = (text, rect, color) => {
            ctx.fillStyle = color;
            ctx.fillText(String(text), rect[0] + rect[2] / 2, rect[1] + rect[3] / 2 + title_height * 0.15);
        };
        for (const { badge, rect } of layout.badges) {
            box(rect, badge.bgColor ?? "rgba(0,0,0,0.35)");
            label(badge.text, rect, badge.fgColor ?? "#CCC");
        }
        if (layout.help) {
            const rect = layout.help;
            const over = LiteGraph.isInsideRectangle(mouse[0], mouse[1], rect[0], rect[1], rect[2], rect[3]);
            box(rect, over ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.3)");
            label("?", rect, over ? "#FFF" : "#BBB");
        }
        for (const { button, rect } of layout.buttons) {
            const over = LiteGraph.isInsideRectangle(mouse[0], mouse[1], rect[0], rect[1], rect[2], rect[3]);
            box(rect, over ? "#777" : button.bgColor ?? "#555");
            label(button.text ?? button.name, rect, button.fgColor ?? "#EEE");
        }
        ctx.restore();
    }

    /** the title button at a node-space position, or null */
    getNodeTitleButtonAt(node, x, y) {
        if (!node.title_buttons?.length) return null;
        const layout = node._title_decorations ?? this.getNodeTitleDecorations(node);
        for (const { button, rect } of layout.buttons) {
            if (node.title_buttons.includes(button) && LiteGraph.isInsideRectangle(x, y, rect[0], rect[1], rect[2], rect[3])) return button;
        }
        return null;
    }

    /** runs a title button: its onClick, then the node's onTitleButtonClick */
    clickNodeTitleButton(node, button, e) {
        try {
            button.onClick?.(node, this, e);
        } catch (error) {
            LiteGraph.log_error("lgraphcanvas", "title button failed", button.name, error);
        }
        node.processCallbackHandlers("onTitleButtonClick", { def_cb: node.onTitleButtonClick }, button, this, e);
        this.setDirty(true, true);
    }

    // the slot under the mouse while dragging a link; a new drag must not start with
    // the previous one's highlight
    clearSlotHighlights() {
        this._highlight_input = null;
        this._highlight_input_slot = null;
        this._highlight_output = null;
        this._highlight_output_slot = null;
        this._linkDropTarget = null;
    }

    // corner points of a LINEAR_LINK / STRAIGHT_LINK path, as drawn by renderLink
    getLinkPolyline(a, b, start_dir, end_dir) {
        const fromRouter = LiteGraph.linkRouters?.polyline(this.link_router ?? LinkRouterRegistry.nameForMode(this.links_render_mode), new RenderLink({ a, b, startDir: start_dir, endDir: end_dir }));
        if (fromRouter) return fromRouter;
        if (this.links_render_mode == LiteGraph.STRAIGHT_LINK) {
            var start_x = a[0] + (start_dir == LiteGraph.RIGHT ? 10 : 0);
            var start_y = a[1] + (start_dir == LiteGraph.RIGHT ? 0 : 10);
            var end_x = b[0] - (end_dir == LiteGraph.LEFT ? 10 : 0);
            var end_y = b[1] - (end_dir == LiteGraph.LEFT ? 0 : 10);
            var mid_x = (start_x + end_x) * 0.5;
            return [a, [start_x, start_y], [mid_x, start_y], [mid_x, end_y], [end_x, end_y], b];
        }
        var dir = (d) => [
            d == LiteGraph.LEFT ? -1 : d == LiteGraph.RIGHT ? 1 : 0,
            d == LiteGraph.UP ? -1 : d == LiteGraph.DOWN ? 1 : 0,
        ];
        var l = 15;
        var s = dir(start_dir);
        var e = dir(end_dir);
        return [a, [a[0] + s[0] * l, a[1] + s[1] * l], [b[0] + e[0] * l, b[1] + e[1] * l], b];
    }

    // point at fraction t (0..1) of the total length of a polyline
    static pointAlongPolyline(points, t) {
        var lengths = [];
        var total = 0;
        for (let i = 1; i < points.length; ++i) {
            var len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
            lengths.push(len);
            total += len;
        }
        if (!total) return [points[0][0], points[0][1]];
        var target = LiteGraph.clamp(t, 0, 1) * total;
        for (let i = 0; i < lengths.length; ++i) {
            if (target <= lengths[i] || i == lengths.length - 1) {
                var f = lengths[i] ? Math.min(target / lengths[i], 1) : 0;
                var p = points[i];
                var q = points[i + 1];
                return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
            }
            target -= lengths[i];
        }
    }

    drawExecutionOrder(ctx) {
        ctx.shadowColor = "transparent";
        ctx.globalAlpha = 0.25;

        ctx.textAlign = "center";
        ctx.strokeStyle = "white";
        ctx.globalAlpha = 0.75;

        var visible_nodes = this.visible_nodes;
        for (let i = 0; i < visible_nodes.length; ++i) {
            var node = visible_nodes[i];
            ctx.fillStyle = "black";
            ctx.fillRect(
                node.pos[0] - LiteGraph.NODE_TITLE_HEIGHT,
                node.pos[1] - LiteGraph.NODE_TITLE_HEIGHT,
                LiteGraph.NODE_TITLE_HEIGHT,
                LiteGraph.NODE_TITLE_HEIGHT,
            );
            if (node.order == 0) {
                ctx.strokeRect(
                    node.pos[0] - LiteGraph.NODE_TITLE_HEIGHT + 0.5,
                    node.pos[1] - LiteGraph.NODE_TITLE_HEIGHT + 0.5,
                    LiteGraph.NODE_TITLE_HEIGHT,
                    LiteGraph.NODE_TITLE_HEIGHT,
                );
            }
            ctx.fillStyle = "#FFF";
            ctx.fillText(
                node.order,
                node.pos[0] + LiteGraph.NODE_TITLE_HEIGHT * -0.5,
                node.pos[1] - 6,
            );
        }
        ctx.globalAlpha = 1;
    }

    /**
     * Draws a node's widgets with the node's own opacity. Widgets read `editor_alpha`, which
     * Live mode leaves near zero, while a node drawn whole in Live mode stays opaque.
     */
    _drawNodeWidgetsWithAlpha(alpha, ...args) {
        const editorAlpha = this.editor_alpha;
        this.editor_alpha = alpha;
        try {
            this.drawNodeWidgets(...args);
        } finally {
            this.editor_alpha = editorAlpha;
        }
    }

    /**
     * draws the widgets stored inside a node
     * @method drawNodeWidgets
     **/
    drawNodeWidgets(node, posY, ctx, active_widget, compact) {
        const detail = this.widgetDetail();
        const showLabels = this.nodeLabelsVisible(node, detail);
        if (!node.widgets?.length || (detail === "overview" && (compact || !showLabels))) return 0;
        var width = compact?.width ?? node.size[0];
        var widgets = compact ? [compact.widget] : node.widgets;
        posY += 2;
        var H = LiteGraph.NODE_WIDGET_HEIGHT;
        var show_text = !this.lowQualityRenderingRequired(0.5);
        ctx.save();
        ctx.globalAlpha = this.editor_alpha;
        var outline_color = LiteGraph.WIDGET_OUTLINE_COLOR;
        var background_color = LiteGraph.WIDGET_BGCOLOR;
        var text_color = LiteGraph.WIDGET_TEXT_COLOR;
        var secondary_text_color = LiteGraph.WIDGET_SECONDARY_TEXT_COLOR;
        var margin = 15;
        const legacyThreshold = this.options?.hide_widget_label_when_small;

        for (let i = 0; i < widgets.length; ++i) {
            var w = widgets[i];
            if (!isCanvasWidgetVisible(node, w) || (!compact && w.options?.collapsedOnly)) {
                if (w) w.last_y = undefined;
                continue;
            }
            var y = posY;
            if (w.y && !compact) {
                y = w.y;
            }
            const rowHeight = w.computeSize ? w.computeSize(w.width || width)[1] : (w.height || H);
            if (!compact && (!this.nodeContentVisible(node) || !this.nodeWidgetFits(node, w.width || width, y, rowHeight))) {
                w.last_y = undefined;
                posY += rowHeight + 4;
                continue;
            }
            w.last_y = y;
            ctx.strokeStyle = outline_color;
            ctx.fillStyle = "#222";
            ctx.textAlign = "left";
            // ctx.lineWidth = 2;
            // a widget whose input is linked is driven by the link: shown disabled
            const linked = node.isWidgetLinked(w);
            // a widget on a computed output only shows the output's value
            const outputView = !linked && node.isOutputWidgetReadOnly?.(w) ? node.getOutputFromWidget(w) : null;
            if (w.disabled || linked || outputView) ctx.globalAlpha *= 0.65;
            var widget_width = compact ? width : w.width || width;

            const showLabel = showLabels && (this.over_widget === w || typeof legacyThreshold !== "number" || legacyThreshold < widget_width);
            // is this widget active(clicked)?
            if(active_widget == w){
                //
            }
            
            // per-type drawing lives in the widget classes (src/widgets.js)
            const localValue = w.value, localLabel = w.label;
            if (compact?.label && w.type !== "button") w.label = compact.label;
            if (linked) w.value = node.getConnectedValue(node.inputs.indexOf(node._effectiveWidgetInput(w)));
            else if (outputView && outputView._data !== undefined) w.value = outputView._data;
            try {
                const impl = widgetImplementation(w);
                const slot = node._effectiveWidgetInput(w) ?? node.getOutputFromWidget(w);
                const valueColor = this.valueTextColor(slot, slot?.type ?? w._valueType ?? w.type, w.value, text_color);
                const structured = linked && typeof w.value === "object" && w.value !== null &&
                    /[,|]/.test(node._effectiveWidgetInput(w)?.type);
                // nothing came through the link yet: only the name
                const waiting = linked && w.value === undefined && w.type !== "button";
                if (waiting && detail !== "overview") {
                    ctx.fillStyle = secondary_text_color;
                    ctx.textAlign = "left";
                    if (show_text && showLabel) ctx.fillText(LGraphCanvas.fitText(ctx, String((compact ? compact.label : w.label || w.name) ?? ""), widget_width - 2 * margin - 12), margin + 4, y + H * 0.7);
                } else if (detail === "overview" || (detail === "values" && (!linked || this.showsConnectedValues()))) {
                    const text = w.type === "button" ? w.label || w.name : this.valuePreview(w.value);
                    this.drawCompactWidget(ctx, compact ? compact.label ?? "" : showLabel ? w.label || w.name : "", text, margin, y + 1, widget_width - 2 * margin, H - 2, valueColor, !linked && !w.disabled, ToggleWidget.isToggle(w) ? w.value : undefined);
                } else if (linked && !this.showsConnectedValues()) {
                    ctx.fillStyle = secondary_text_color;
                    ctx.textAlign = "center";
                    if (show_text && showLabel) ctx.fillText(w.label || w.name, widget_width / 2, y + H * 0.7, Math.max(1, widget_width - 16));
                } else if (linked && (w.value == null || structured)) {
                    ctx.fillStyle = valueColor;
                    ctx.textAlign = "center";
                    const liveText = structured ? LiteGraph.valueTypes.format(null, w.value) : String(w.value);
                    ctx.fillText(LGraphCanvas.fitText(ctx, liveText, widget_width - 16), widget_width / 2, y + H * 0.7);
                } else if (impl) {
                    impl.draw.call(w, ctx, node, widget_width, y, H, {
                        canvas: this,
                        show_text,
                        show_label: w.type === "button" || (compact ? !!compact.label : showLabel),
                        active: active_widget == w,
                        linked,
                        margin,
                        colors: { outline: outline_color, background: background_color, text: valueColor, secondary: secondary_text_color },
                    });
                } else if (w.draw) {
                    w.draw(ctx, node, widget_width, y, H); // legacy custom widget
                }
            } finally {
                if (linked || outputView) w.value = localValue;
                if (compact?.label) w.label = localLabel;
            }
            posY += (w.computeSize ? w.computeSize(widget_width)[1] : H) + 4;
            ctx.globalAlpha = this.editor_alpha;

        }
        ctx.restore();
        ctx.textAlign = "left";
    }

    /**
     * process an event on widgets, or check overed widget if no event 
     * @method processNodeWidgets
     **/
    nodeDetailRevealed(node, mode) {
        return !!((mode === "selected" || mode === "both") && node.is_selected ||
            (mode === "hover" || mode === "both") && node.mouseOver);
    }

    nodeContentVisible(node) {
        return node.size[0] >= (this.node_content_min_width ?? 0) ||
            this.nodeDetailRevealed(node, this.node_content_reveal ?? "hover");
    }

    nodeLabelMode(detail = this.widgetDetail()) {
        const override = detail === "controls" ? this.node_label_visibility_near :
            detail === "values" ? this.node_label_visibility_mid : this.node_label_visibility_overview;
        if (override && override !== "inherit") return override;
        return detail === "overview" ? "hide" : this.node_label_visibility === "hover" ? "hover" : "show";
    }

    nodeLabelsVisible(node, detail) {
        const mode = this.nodeLabelMode(detail);
        return mode === "show" || (mode === "hover" && !!node.mouseOver);
    }

    nodeWidgetFits(node, width, y, height) {
        return this.node_bound_widgets === false ||
            (width >= (this.node_widget_min_width ?? 60) && width <= node.size[0] && y >= 0 && y + height <= node.size[1]);
    }

    widgetDetail() {
        const scale = this.ds?.scale ?? 1;
        if (scale >= (LiteGraph.settings?.get("LiteGraph.Canvas.ValueDetailZoom") ?? 1)) return "controls";
        return scale >= (LiteGraph.settings?.get("LiteGraph.Canvas.ValuePreviewZoom") ?? 0.45) ? "values" : "overview";
    }

    valuePreview(value) {
        if (Array.isArray(value)) return "Array[" + value.length + "]";
        if (value !== null && typeof value === "object") return "object";
        if (typeof value === "function") return "function";
        return typeof value === "number" ? LiteGraph.formatNumber(value, 3) : String(value).slice(0, 80);
    }

    showsConnectedValues() {
        return this.widgetDetail() !== "overview" && LiteGraph.settings?.get("LiteGraph.Canvas.ConnectedValues");
    }

    /** whether slots are filled with the colour of their type (`LiteGraph.Canvas.SlotTypeColors`) */
    slotTypeColors() {
        return LiteGraph.settings?.get("LiteGraph.Canvas.SlotTypeColors") ?? true;
    }

    /**
     * The fill colour of a slot. A slot's own `color_on` / `color_off` and the canvas palettes by type
     * (`default_connection_color_byType`, `...byTypeOff`) come first, as before. With `typeColors`
     * (`LiteGraph.Canvas.SlotTypeColors`), a slot is then filled with its link colour by type
     * (`LGraphCanvas.link_type_colors`): of its declared type, or for a slot of any type (a
     * Variable set to "any", a Watch...) of its link's type, else of the value it holds. Unconnected
     * slots are a darker shade. Event and exec slots keep their look.
     */
    slotFillColor(node, slot, isInput, typeColors = this.slotTypeColors()) {
        const type = slot.type;
        const linked = isInput ? slot.link != null : !!slot.links?.length;
        const fixed = linked
            ? slot.color_on || this.default_connection_color_byType[type]
            : slot.color_off || this.default_connection_color_byTypeOff[type] || this.default_connection_color_byType[type];
        if (fixed) return fixed;
        const color = typeColors ? this.slotTypeColor(node, slot, isInput) : null;
        const defaults = this.default_connection_color;
        if (!color) return isInput ? (linked ? defaults.input_on : defaults.input_off) : (linked ? defaults.output_on : defaults.output_off);
        return linked ? color : LGraphCanvas.dimColor(color);
    }

    /** the colour of a slot's declared or resolved type, or null (see `slotFillColor`) */
    slotTypeColor(node, slot, isInput) {
        let type = slot.type;
        if (type === LiteGraph.EVENT || type === LiteGraph.ACTION || LiteGraph.LGraphNode.isExecSlot?.(slot)) return null;
        const colors = LGraphCanvas.link_type_colors;
        if (type !== 0 && type !== "" && type !== "*" && type != null) {
            return colors[type] ?? colors[LiteGraph.valueTypes?.get(type)?.name] ?? colors[String(type).toLowerCase()] ?? null;
        }
        const links = node.graph?.links;
        const link = isInput ? (slot.link != null ? links?.[slot.link] : null)
            : (slot.links?.length ? links?.[slot.links[0]] : null);
        type = link?.type;
        if (type && type !== "*" && type !== LiteGraph.EVENT && colors[type]) return colors[type];
        const value = isInput ? link?.data : slot._data;
        if (value == null) return null;
        return colors[Array.isArray(value) ? "array" : typeof value] ?? null;
    }

    /** a darker shade of a hex colour (#RGB or #RRGGBB), for unconnected slots; other colours as they are; cached */
    static dimColor(color) {
        let dim = LGraphCanvas._dimColors.get(color);
        if (dim === undefined) {
            const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
            const full = hex?.length === 3 ? hex.replace(/./g, "$&$&") : hex;
            dim = full ? "#" + [0, 2, 4].map((i) => Math.round(parseInt(full.slice(i, i + 2), 16) * 0.55 + 0x22 * 0.45).toString(16).padStart(2, "0")).join("") : color;
            if (LGraphCanvas._dimColors.size > 256) LGraphCanvas._dimColors.clear();
            LGraphCanvas._dimColors.set(color, dim);
        }
        return dim;
    }

    static _dimColors = new Map();

    valueTextColor(slot, type, value, fallback, forText = true) {
        if (this.widgetDetail() !== "controls" || !LiteGraph.settings?.get("LiteGraph.Canvas.ValueTypeColors")) return fallback;
        const palette = this.default_connection_color_byType;
        const colors = LGraphCanvas.link_type_colors;
        const name = LiteGraph.valueTypes?.get(type)?.name ?? String(type).toLowerCase();
        const actual = Array.isArray(value) ? "array" : typeof value;
        const color = slot?.color_on ?? palette?.[type] ?? colors[type] ?? palette?.[name] ?? colors[name] ??
            palette?.[actual] ?? colors[actual];
        if (!color) return fallback;
        const tone = forText && LiteGraph.settings.get("LiteGraph.Canvas.ValueTextTone");
        return tone ? `color-mix(in srgb, ${color}, ${tone > 0 ? "white" : "black"} ${Math.min(1, Math.abs(tone)) * 100}%)` : color;
    }

    socketValueDisplay() {
        return LiteGraph.settings?.get("LiteGraph.Canvas.SocketValueDisplay") ?? "hover";
    }

    showsInlineSocketValue(node, slot) {
        if (this.widgetDetail() === "overview" || this.connecting_node || this.node_dragged || this.node_widget) return false;
        const mode = this.socketValueDisplay();
        const hit = this.over_slot;
        return mode === "always" || (mode === "hover" && hit?.node === node && (hit.input ?? hit.output) === slot);
    }

    getSlotTooltipText({ node, input, output, slot: index }) {
        const about = this.getSlotDescription(node, !!input, index);
        return this._slotValueText({ node, input, output, slot: index }) + (about ? `\n${about}` : "");
    }

    /**
     * What a socket is for: its own `tooltip`, else the one its node type declares for that name.
     * Empty with the setting `LiteGraph.Node.TooltipSlotHelp` off.
     */
    getSlotDescription(node, isInput, index) {
        if (LiteGraph.settings?.get("LiteGraph.Node.TooltipSlotHelp") === false) return "";
        const slot = (isInput ? node.inputs : node.outputs)?.[index];
        const def = LiteGraph.getNodeDefinition(node.type);
        return slot?.tooltip || (slot && (isInput ? def?.inputs : def?.outputs)?.find((declared) => declared.name === slot.name)?.tooltip) || "";
    }

    _slotValueText({ node, input, output, slot: index }) {
        const slot = input ?? output;
        const label = slot.label || slot.localized_name || slot.name || (input ? "Input" : "Output");
        if (slot.type === LiteGraph.EVENT) return `${label} · ${input ? "action" : "event"}`;
        const heading = `${label} · ${slot.type || "*"}`;
        if (this.socketValueDisplay() === "off") return heading;
        const widget = input && node.getWidgetFromSlot(slot);
        if (input && slot.link == null && !widget) return heading;
        const value = input ? (slot.link != null ? node.getInputData(index) : node.getSlotWidgetValue(widget)) : node.getOutputData(index);
        return value === undefined ? heading : `${heading}\n${this.valuePreview(value)}`;
    }

    drawConnectedSlotValue(ctx, node, slot, input, index, pos, label) {
        if (slot.showValue === false || slot.type === LiteGraph.EVENT || !this.showsInlineSocketValue(node, slot)) return false;
        const link = node.graph?.links[input ? slot.link : slot.links?.[0]];
        if (!link) return false;
        const value = link.data;
        // nothing has flowed yet (or a null): keep the socket's name rather than showing "undefined"/"null"
        if (value == null) return false;
        const preview = this.valuePreview(value);
        const width = slotTextWidth(node, input, index, pos);
        if (width < 24) return false;
        const text = label && label !== preview && LGraphCanvas.textWidth(ctx, label) + LGraphCanvas.textWidth(ctx, preview) + 4 <= width ? label : "";
        const labelWidth = text ? LGraphCanvas.textWidth(ctx, text) + 4 : 0;
        const shown = LGraphCanvas.fitText(ctx, preview, width - labelWidth);
        if (!shown) return false;
        const anchor = pos[0] + (input ? 10 : -10);
        ctx.fillStyle = LiteGraph.NODE_TEXT_COLOR;
        if (text) ctx.fillText(text, anchor, pos[1] + 5);
        ctx.fillStyle = this.valueTextColor(slot, slot.type, value, LiteGraph.WIDGET_SECONDARY_TEXT_COLOR);
        ctx.fillText(shown, anchor + (input ? labelWidth : -labelWidth), pos[1] + 5);
        return true;
    }

    /** `toggle`: the value of an on/off widget, drawn as a switch instead of text */
    drawCompactWidget(ctx, label, value, left, top, width, height, color, editable, toggle) {
        if (width <= 8) return;
        const size = height * 0.7;
        if (typeof toggle === "boolean" && ToggleWidget.asSwitch && width >= size * 1.875 + 4) {
            const x = left + width - 4 - size * 1.875;
            ToggleWidget.drawSwitch(ctx, x, top + (height - size) * 0.5, size, toggle);
            const room = x - left - 8;
            if (label && room > 0) {
                ctx.textAlign = "left";
                ctx.fillStyle = LiteGraph.WIDGET_SECONDARY_TEXT_COLOR;
                ctx.fillText(LGraphCanvas.fitText(ctx, label, room), left + 4, top + height * 0.72);
            }
            return;
        }
        if (editable) {
            ctx.fillStyle = LiteGraph.WIDGET_BGCOLOR;
            ctx.fillRect(left, top, width, height);
        }
        const text = LGraphCanvas.fitText(ctx, String(value).replace(/\s+/g, " "), width - 8);
        const remaining = width - 14 - LGraphCanvas.textWidth(ctx, text);
        const baseline = top + height * 0.72;
        if (label && label !== text && LGraphCanvas.textWidth(ctx, label) <= remaining) {
            ctx.textAlign = "left";
            ctx.fillStyle = LiteGraph.WIDGET_SECONDARY_TEXT_COLOR;
            ctx.fillText(label, left + 4, baseline);
        }
        ctx.fillStyle = color;
        ctx.textAlign = "right";
        ctx.fillText(text, left + width - 4, baseline);
    }

    drawAutoInputWidget(ctx, node, slot, widget, pos, index) {
        const left = pos[0] + 10;
        const available = slotTextWidth(node, true, index, pos);
        if (available < 12) {
            delete widget._rowBounds;
            return;
        }
        const height = Math.min(LiteGraph.NODE_WIDGET_HEIGHT, LiteGraph.NODE_SLOT_HEIGHT - 2);
        const top = pos[1] - height * 0.5;
        if (!this.nodeWidgetFits(node, left + available, top, height)) {
            delete widget._rowBounds;
            return;
        }
        const linked = slot.link != null;
        const label = this.nodeLabelsVisible(node) ? LiteGraph.getSlotLabel(node, slot, this.slot_label_mode) : "";
        const labelWidth = LGraphCanvas.textWidth(ctx, label);
        const value = linked ? node.getConnectedValue(index) : widget.value;
        const editing = !linked && (this.over_widget === widget || this.node_widget?.[1] === widget);
        // A type default is only the starting point for an edit. Leave the node's drawing
        // exposed until the input has content, and limit hit testing to the label.
        if (isUnsetAutoInput(widget) || value == null || value === "") {
            const width = Math.min(available, Math.max(32, Math.ceil(labelWidth) + 22));
            widget._rowBounds = [left, top, width, height];
            widget._compactRow = true;
            ctx.save();
            ctx.textAlign = "left";
            if (editing) {
                ctx.fillStyle = LiteGraph.WIDGET_BGCOLOR;
                ctx.fillRect(left, top, width, height);
                ctx.fillStyle = LiteGraph.WIDGET_TEXT_COLOR;
                ctx.fillText("+", left + width - 12, pos[1] + 5);
            }
            ctx.fillStyle = LiteGraph.NODE_TEXT_COLOR;
            ctx.fillText(LGraphCanvas.fitText(ctx, label, width - (editing ? 16 : 0)), left, pos[1] + 5);
            ctx.restore();
            return;
        }
        const valueType = linked && typeof value === "object" && /[,|]/.test(slot.type) ? null : widget._valueType;
        const shown = LiteGraph.valueTypes.format(valueType, value, widget.options);
        const contentWidth = Math.ceil(labelWidth + LGraphCanvas.textWidth(ctx, shown));
        // Keep standalone input values over a plot or preview readable without painting over it.
        const overlay = !widget.options.property && (node.onDrawBackground || node.onDrawForeground);
        const full = !linked && !overlay && available >= 80 && this.widgetDetail() === "controls" && widgetImplementation(widget);
        const width = Math.min(available, full ? Math.max(96, contentWidth + 60) : Math.max(overlay ? 32 : 56, contentWidth + 16));
        widget._rowBounds = [left, top, width, height];
        widget._compactRow = !full;
        ctx.save();
        if (linked) ctx.globalAlpha *= 0.65;
        const color = this.valueTextColor(slot, slot.type, value, LiteGraph.WIDGET_TEXT_COLOR);
        if (full) {
            ctx.translate(left, top);
            ctx.beginPath();
            ctx.rect(0, 0, width, height);
            ctx.clip();
            full.draw.call(widget, ctx, node, width, 0, height, {
                canvas: this, margin: 2, show_text: true, show_label: !!label, active: this.node_widget?.[1] === widget,
                colors: { background: LiteGraph.WIDGET_BGCOLOR, outline: LiteGraph.WIDGET_OUTLINE_COLOR, text: color, secondary: LiteGraph.WIDGET_SECONDARY_TEXT_COLOR }
            });
        } else {
            this.drawCompactWidget(ctx, label, shown, left, top, width, height, color, !linked && (!overlay || editing), ToggleWidget.isToggle(widget) ? value : undefined);
        }
        ctx.restore();
    }

    processNodeWidgets(node, pos, event, active_widget, hoverOnly = false) {
        if (this.widgetDetail?.() === "overview" && !active_widget) return null;
        // if node has no widgets or not allowed interaction, return null
        const compact = node.flags?.collapsed ? this.getCollapsedWidget(node) : null;
        if (node.flags?.collapsed && !compact) return null;
        const autoWidgets = !node.flags?.collapsed && !node.horizontal && node.getAutoInputWidgetsVisible?.()
            ? (node.inputs ?? []).map((slot) => slot.dir !== LiteGraph.UP && node.getAutoInputWidget(slot)).filter((w) => w?._rowBounds) : [];
        const widgets = autoWidgets.length ? [...(node.widgets ?? []), ...autoWidgets] : node.widgets;
        if (!widgets?.length || (!this.allow_interaction && !node.flags.allow_interaction)) {
            if(!node.widgets || !node.widgets.length) LiteGraph.log_verbose("graph processNodeWidgets","no widgets for node", node);
            if(!this.allow_interaction && !node.flags.allow_interaction) LiteGraph.log_verbose("graph processNodeWidgets","interaction not allowed on graph and not overridden on node", node);
            return null;
        }

        var x = pos[0] - node.pos[0] - (compact ? LiteGraph.NODE_TITLE_HEIGHT - 3 : 0);
        var y = pos[1] - node.pos[1];
        var width = compact ? (node._collapsed_width || 120) - LiteGraph.NODE_TITLE_HEIGHT + 2 : node.size[0];
        var height = LiteGraph.NODE_WIDGET_HEIGHT;
        var deltaX = event?.deltaX || event?.deltax || 0;
        var that = this;
        var ref_window = this.getCanvasWindow();
        var widget_width = width;
        var widget_height = height;

        for (const w of widgets) {
            if (!isCanvasWidgetVisible(node, w) || (compact ? compact !== w : w.options?.collapsedOnly) || (!hoverOnly && (w.disabled || node.isWidgetLinked?.(w) || node.isOutputWidgetReadOnly?.(w))))
                continue;
            let pointerX = x;
            if (w._autoInputSlot) {
                const [left, top, rowWidth, rowHeight] = w._rowBounds;
                if (w !== active_widget && (x < left || x > left + rowWidth || y < top || y > top + rowHeight)) continue;
                widget_width = rowWidth;
                pointerX = x - left;
                w.last_y = top;
                widget_height = rowHeight;
            } else if (compact) {
                widget_width = width;
                widget_height = height;
                w.last_y = -LiteGraph.NODE_TITLE_HEIGHT + 5;
            } else if(typeof(w.computeSize)=="function"){
                const wSize = w.computeSize(node.size[0], node.size[1]);
                widget_width = wSize[0];
                widget_height = wSize[1];
            }else{
                widget_width = w.width || width;
                widget_height = w.height || height;
            }
            // automatic input rows were fitted when drawn (drawAutoInputWidget drops _rowBounds otherwise);
            // an empty row is only as wide as its label, below the minimum width of a full widget
            if (!compact && w !== active_widget && (!this.nodeContentVisible(node) ||
                (!w._autoInputSlot && !this.nodeWidgetFits(node, widget_width, w.last_y, widget_height)))) continue;
            // outside
            if ( !w._autoInputSlot && w != active_widget &&
                (x < 6 || x > widget_width - 12 || y < w.last_y || y > w.last_y + widget_height || w.last_y === undefined) ){
                continue;
            }

            var old_value = w.value;

            LiteGraph.log_verbose("graph processNodeWidgets","has widget", w);

            // if ( w == active_widget || (x > 6 && x < widget_width - 12 && y > w.last_y && y < w.last_y + widget_height) ) {
            // inside widget
            if(event){
                // per-type behaviour lives in the widget classes (src/widgets.js)
                const impl = widgetImplementation(w);
                if (impl) {
                    impl.onPointer.call(w, event, {
                        canvas: this,
                        node,
                        x: pointerX,
                        y,
                        pos,
                        widget_width,
                        compactRow: w._autoInputSlot ? w._compactRow : this.widgetDetail?.() === "values" || widget_width < 96,
                        old_value,
                        ref_window,
                        changed: inner_value_change,
                    });
                } else if (w.mouse) {
                    this.dirty_canvas = w.mouse(event, [x, y], node); // legacy custom widget
                }
            }

            return w;
        }// end for

        function inner_value_change(widget, value, old_value) {
            (that.applyWidgetValue ?? LGraphCanvas.prototype.applyWidgetValue).call(that, node, widget, value, { old_value, pos, event });
        }

        return null;
    }

    /**
     * Writes a value into a node widget the way a canvas edit does: the value is normalized by the
     * widget's value type (LiteGraph.valueTypes), `onWidgetChanged` runs, a bound property
     * (`options.property`) is written, the change is recorded and `widget-changed` is emitted, then
     * the widget callback runs. The canvas pointer handling and the node panel both use it.
     * @param {object} node
     * @param {object} widget
     * @param {*} value
     * @param {{old_value?: *, pos?: number[], event?: Event}} [context] - old_value defaults to the widget's current value
     * @returns {boolean} true when the value changed
     */
    applyWidgetValue(node, widget, value, context = {}) {
        const input = widget._autoInputSlot;
        if ((input && !node.inputs?.includes(input)) || node.isWidgetLinked?.(widget)) return false;
        const old_value = Object.hasOwn(context, "old_value") ? context.old_value : widget.value;
        LiteGraph.log_debug("lgraphcanvas", "applyWidgetValue", widget, value);
        const value_original = value;
        const valueType = widget._valueType ?? widget.type;
        if (!input && widget.type == "number") {
            value = Number(value);
        } else if (LiteGraph.valueTypes?.has(valueType)) {
            try {
                value = LiteGraph.valueTypes.coerce(valueType, value, widget.options);
            } catch (error) {
                this.showExecutionNotice?.(`${widget.label || widget.name}: ${error.message}`);
                return false;
            }
        }
        widget.value = value;
        const firstLocalValue = input && !Object.hasOwn(input, "localValue");
        let changed = firstLocalValue || !LGraphCanvas.sameValue(old_value, value);
        if (input) input.localValue = value;
        // value changed: notify with the new value (text widgets used to report the old one)
        if (changed) {
            node.processCallbackHandlers("onWidgetChanged", {
                def_cb: node.onWidgetChanged,
            }, widget.name, value, old_value, widget);
        }
        // a bound property is written before the change is recorded, so the history entry includes it
        if (widget.options && widget.options.property && Object.hasOwn(node.properties ?? {}, widget.options.property)) {
            const property = widget.options.property;
            const previous = node.properties[property];
            node.setProperty(property, value);
            const accepted = node.properties[property];
            if (!Object.is(accepted, value) && Object.is(accepted, previous)) {
                widget.value = accepted;
                if (firstLocalValue) delete input.localValue;
                else if (input) input.localValue = old_value;
                return false;
            }
            widget.value = value = accepted;
            if (input) input.localValue = accepted;
            changed = firstLocalValue || !LGraphCanvas.sameValue(old_value, accepted);
        }
        if (changed && !widget.options?.property) ExecutionEngine.touch(node);
        if (changed && node.getOutputFromWidget?.(widget)) node.doUpdateBindedOutputProperties();
        if (changed && node.graph) {
            node.graph._markChange?.("widget");
            node.graph.onGraphChanged({ action: "widgetChanged", doSave: true }); // tag: graph event entrypoint
            node.graph._emit?.("widget-changed", { node, widget, value, previous: old_value }, { recorded: true });
        }
        if (widget.callback) {
            widget.callback(widget.value, this, node, context.pos, context.event, value_original);
        }
        this.dirty_canvas = true;
        return changed;
    }

    /** Loose equality for widget and property values; arrays and objects compare by content. */
    static sameValue(a, b) {
        if (a == b) return true;
        if (a && b && typeof a === "object" && typeof b === "object") {
            try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
        }
        return false;
    }

    /**
     * draws every group area in the background
     * @method drawGroups
     **/
    drawGroups(canvas, ctx) {
        if (!this.graph) {
            return;
        }

        var groups = this.graph._groups;

        ctx.save();

        for (let i = 0; i < groups.length; ++i) {
            var group = groups[i];

            if (!LiteGraph.overlapBounding(this.visible_area, group._bounding)) {
                continue;
            } // out of the visible area

            ctx.fillStyle = group.color || "#335";
            ctx.strokeStyle = group.color || "#335";
            if(this.options.groups_border_alpha>=0){
                if(ctx.setStrokeColor){ // only webkit
                    ctx.setStrokeColor(ctx.strokeStyle, this.options.groups_border_alpha);
                }
            }
            var pos = group._pos;
            var size = group._size;
            ctx.globalAlpha = this.options.groups_alpha * this.editor_alpha; // check, not affecting
            ctx.beginPath();
            ctx.rect(pos[0] + 0.5, pos[1] + 0.5, size[0], size[1]);
            ctx.fill();
            ctx.globalAlpha = this.editor_alpha;
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(pos[0] + size[0], pos[1] + size[1]);
            ctx.lineTo(pos[0] + size[0] - this.options.groups_triangle_handler_size, pos[1] + size[1]);
            ctx.lineTo(pos[0] + size[0], pos[1] + size[1] - this.options.groups_triangle_handler_size);
            ctx.fill();

            // the title, kept left of the header toggle (clipped there, so it never runs under it)
            var font_size = this.getGroupTitleFontSize(group);
            const toggleRect = this.getGroupToggleRect(group);
            const textWidth = Math.max(0, (toggleRect ? toggleRect[0] - 4 / this.ds.scale : pos[0] + size[0]) - pos[0] - 4);
            ctx.save();
            const overflow = this._groupSetting("TitleOverflow", false);
            if (!overflow) {
                ctx.beginPath();
                ctx.rect(pos[0], pos[1], textWidth + 4, size[1]);
                ctx.clip();
            }
            ctx.font = font_size + "px "+this.options.groups_title_font;
            ctx.textAlign = this.options.groups_title_alignment;
            const maxLines = this.getGroupTitleMaxLines();
            if (this.options.groups_title_wrap && !overflow) {
                LiteGraph.canvasFillTextMultiline(ctx, group.title, pos[0] + 4, pos[1] + font_size, textWidth, font_size, maxLines);
            } else {
                LiteGraph.canvasFillTextMultiline(ctx, group.title, pos[0] + 4, pos[1] + font_size, Infinity, font_size, maxLines);
            }
            ctx.restore();
            this.drawGroupToggle(group, ctx, toggleRect);
        }

        ctx.restore();
    }

    setGroupHoverTitle(title) {
        if (!this.canvas) return;
        if (title) {
            this._previousCanvasTitle ??= this.canvas.title;
            if (this.canvas.title !== title) this.canvas.title = title;
        } else if (this._previousCanvasTitle !== undefined) {
            this.canvas.title = this._previousCanvasTitle;
            delete this._previousCanvasTitle;
        }
    }

    /** a LiteGraph.Group.* setting, or the fallback when there is no settings registry */
    _groupSetting(name, fallback) {
        try {
            const value = LiteGraph.settings?.get?.("LiteGraph.Group." + name);
            return value ?? fallback;
        } catch {
            return fallback;
        }
    }

    /**
     * The font size a group's title is drawn with, in graph units. With LiteGraph.Group.TitleScale
     * (default on) its on-screen size is kept between LiteGraph.Group.TitleMinPx and TitleMaxPx;
     * off, it is the group's font_size at every zoom (legacy).
     */
    getGroupTitleFontSize(group) {
        const base = group.font_size || this.options.groups_title_font_size || LiteGraph.DEFAULT_GROUP_FONT_SIZE || LiteGraph.DEFAULT_GROUP_FONT || 24;
        const scale = this.ds?.scale || 1;
        if (!this._groupSetting("TitleScale", true)) return base;
        const min = Number(this._groupSetting("TitleMinPx", 12)) || 0;
        const max = Number(this._groupSetting("TitleMaxPx", 48)) || Infinity;
        const px = Math.min(Math.max(base * scale, min), Math.max(min, max));
        return px / scale;
    }

    /**
     * Group titles drawn over their member nodes (setting `LiteGraph.Group.TitleOverlay`), only
     * between `TitleOverlayMinZoom` and `TitleOverlayMaxZoom`, so a zoomed-out graph stays readable.
     * Sized by the group title settings (getGroupTitleFontSize), twice as large. With
     * LiteGraph.Group.TitleOverlayDrag a press on one moves its group (getGroupFarDragTarget).
     * @returns {number} how many titles were drawn
     */
    drawGroupTitleOverlays(ctx) {
        this._groupOverlayRects = null;
        if (this._groupSetting("TitleOverlay", false) !== true || !this.graph?._groups?.length) return 0;
        const scale = this.ds.scale;
        const min = Number(this._groupSetting("TitleOverlayMinZoom", 0)) || 0;
        const max = Number(this._groupSetting("TitleOverlayMaxZoom", 0.6));
        if (scale < min || !(scale <= max)) return 0;
        const [vx, vy, vw, vh] = this.visible_area;
        let drawn = 0;
        const rects = this._groupOverlayRects = [];
        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const group of this.graph._groups) {
            // the first line of a multi-line title
            const title = String(group.title ?? "").trim().split("\n")[0].trim();
            if (!title) continue;
            // the members' bounds, else the group's body
            let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
            for (const node of group._nodes ?? []) {
                if (!node?.pos || node.graph !== this.graph) continue;
                x0 = Math.min(x0, node.pos[0]); y0 = Math.min(y0, node.pos[1] - LiteGraph.NODE_TITLE_HEIGHT);
                x1 = Math.max(x1, node.pos[0] + node.size[0]); y1 = Math.max(y1, node.pos[1] + node.size[1]);
            }
            if (!(x1 > x0)) [x0, y0, x1, y1] = [group.pos[0], group.pos[1], group.pos[0] + group.size[0], group.pos[1] + group.size[1]];
            if (x1 < vx || y1 < vy || x0 > vx + vw || y0 > vy + vh) continue;
            const size = this.getGroupTitleFontSize(group) * 2;
            ctx.font = `600 ${size}px ${this.options?.groups_title_font_family ?? "Arial"}`;
            const text = LGraphCanvas.fitText(ctx, title, Math.max(x1 - x0, size * 4));
            if (!text) continue;
            const width = (ctx.measureText(text)?.width || text.length * size * 0.6) + size;
            const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
            ctx.globalAlpha = 0.75 * this.editor_alpha;
            ctx.fillStyle = group.color || "#335";
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(cx - width / 2, cy - size * 0.75, width, size * 1.5, size * 0.3);
            else ctx.rect(cx - width / 2, cy - size * 0.75, width, size * 1.5);
            ctx.fill();
            ctx.globalAlpha = this.editor_alpha;
            ctx.fillStyle = "#FFF";
            ctx.fillText(text, cx, cy);
            rects.push({ group, rect: [cx - width / 2, cy - size * 0.75, width, size * 1.5] });
            drawn++;
        }
        ctx.restore();
        return drawn;
    }

    /**
     * The group a left press moves when zoomed out, or null for the usual handling:
     * - a big title drawn by LiteGraph.Group.TitleOverlay, when LiteGraph.Group.TitleOverlayDrag is on
     *   (default), even over a node;
     * - a group's body (not a node, its header toggle or resize corner) below the zoom
     *   LiteGraph.Group.FarZoom, when LiteGraph.Group.FarBodyDrag is on (default off).
     * @param {number} x graph space
     * @param {number} y graph space
     * @param {object} [node] the node under the pointer, if any
     */
    getGroupFarDragTarget(x, y, node = null) {
        if (!this.graph) return null;
        if (this._groupOverlayRects?.length && this._groupSetting("TitleOverlayDrag", true) && this._groupSetting("TitleOverlay", false) === true) {
            for (let i = this._groupOverlayRects.length - 1; i >= 0; i--) {
                const { group, rect } = this._groupOverlayRects[i];
                if (group.graph === this.graph && LiteGraph.isInsideRectangle(x, y, ...rect)) return group;
            }
        }
        if (node || this._groupSetting("FarBodyDrag", false) !== true) return null;
        const farZoom = Number(this._groupSetting("FarZoom", 0.5));
        if (!(this.ds.scale < farZoom)) return null;
        const group = this.graph.getGroupOnPos(x, y);
        if (!group) return null;
        const toggleRect = this.getGroupToggleRect(group);
        if (toggleRect && LiteGraph.isInsideRectangle(x, y, ...toggleRect)) return null;
        const corner = LiteGraph.distance([x, y], [group.pos[0] + group.size[0], group.pos[1] + group.size[1]]);
        if (corner * this.ds.scale < (this.options.groups_triangle_handler_size ?? 15)) return null;
        return group;
    }

    /**
     * Height of a group's title band in graph units: one line per line break in the title
     * (at most getGroupTitleMaxLines), each 1.4 font sizes. A one-line title is one line.
     */
    getGroupTitleHeight(group) {
        const font = this.getGroupTitleFontSize(group);
        const breaks = String(group?.title ?? "").split("\n").length;
        const lines = Math.max(1, Math.min(breaks, this.getGroupTitleMaxLines() || Infinity));
        return font * (0.4 + lines);
    }

    /** LiteGraph.Group.TitleMaxLines: how many title lines are drawn; 0 means no limit */
    getGroupTitleMaxLines() {
        const value = Number(this._groupSetting("TitleMaxLines", 0));
        return value > 0 ? Math.floor(value) : 0;
    }

    /** true when a graph-space position is on the group's title band */
    isOverGroupTitle(group, canvasx, canvasy) {
        return canvasx >= group.pos[0] && canvasx <= group.pos[0] + group.size[0]
            && canvasy >= group.pos[1] && canvasy < group.pos[1] + Math.min(this.getGroupTitleHeight(group), group.size[1]);
    }

    /**
     * Whether a press on a group (not its toggle or resize corner) moves it. The title band always
     * does (Ctrl there moves the group alone); the body does with Alt, or always when
     * LiteGraph.Group.BodyDrag is "move" (legacy). Otherwise a body drag pans the view.
     */
    groupPressMoves(group, e, onTitle = this.isOverGroupTitle(group, e.canvasX, e.canvasY)) {
        if (onTitle || e.altKey) return true;
        return this._groupSetting("BodyDrag", "pan") === "move";
    }

    /**
     * The header toggle of a group (right end of its title band), in graph space, or null when
     * LiteGraph.Group.HeaderToggle is off or it would be too small to see. Node-pin sized
     * (LGraphGroup.opts.toggle_size), at most toggle_max_px on screen, hidden below toggle_min_px.
     * @returns {number[]|null} [x, y, w, h]
     */
    getGroupToggleRect(group) {
        if (!this._groupSetting("HeaderToggle", true)) return null;
        const opts = LiteGraph.LGraphGroup?.opts ?? {};
        const scale = this.ds?.scale || 1;
        const px = Math.min((opts.toggle_size ?? 10) * scale, opts.toggle_max_px ?? 14);
        if (px < (opts.toggle_min_px ?? 6)) return null;
        const side = px / scale;
        const pad = 6 / scale;
        if (group.size[0] < side * 3 + pad * 2) return null;
        const band = Math.min(this.getGroupTitleHeight(group), group.size[1]);
        return [group.pos[0] + group.size[0] - side - pad, group.pos[1] + (band - side) / 2, side, side];
    }

    /** true when the group has nodes and all of them are muted (mode NEVER) */
    isGroupMuted(group) {
        group.recomputeInsideNodes();
        const nodes = group._nodes ?? [];
        return nodes.length > 0 && nodes.every((node) => node.mode === LiteGraph.NEVER);
    }

    // Keep the original mode across successive group actions. Only restore nodes
    // still inside this group whose mode has not since been edited individually.
    _applyGroupMode(group, mode) {
        if (this.read_only || !group?.graph || group.graph !== this.graph) return;
        const saved = group.extra_fields?.litegraphNodeModes;
        const previous = new Map(Array.isArray(saved) ? saved.filter(Boolean).map(row => [row.id, row]) : []);
        const restore = mode === undefined;
        let skipped;
        group.graph.transact("groupNodesMode", () => {
            const originals = new Map();
            const changed = group._changeNodeModes(node => {
                const prior = previous.get(node.id);
                const tracked = prior && prior.type === node.type && prior.applied === node.mode;
                if (restore && !tracked) return node.mode;
                const original = tracked ? prior.original : node.mode;
                originals.set(node, original);
                return restore ? original : mode;
            });
            skipped = changed.skipped;
            const pending = [];
            for (const [node, original] of originals) {
                if (node.mode !== original) pending.push({ id: node.id, type: node.type, original, applied: node.mode });
            }
            if (!changed.length && !restore) return;
            if (pending.length) (group.extra_fields ??= {}).litegraphNodeModes = pending;
            else if (group.extra_fields) delete group.extra_fields.litegraphNodeModes;
            group.graph.onGraphChanged({ action: "groupNodesMode" });
        });
        if (skipped.length) this.showExecutionNotice(`${skipped.length} node(s) kept their mode (${skipped.map(n => n.title || n.type).join(", ")}). Their type restricts execution modes. See LiteGraph.Execution.AllowAnyMode.`);
        this.setDirty(true, true);
    }

    /** Compatibility helper. The header opens a menu and never calls this directly. */
    toggleGroupMuted(group) {
        const restore = this.isGroupMuted(group) && group.extra_fields?.litegraphNodeModes?.length;
        this._applyGroupMode(group, restore ? undefined : LiteGraph.NEVER);
        return group._nodes[0]?.mode ?? LiteGraph.NEVER;
    }

    /** Group actions use an ellipsis in the title band. */
    drawGroupToggle(group, ctx, rect = this.getGroupToggleRect(group)) {
        if (!rect) return;
        const [x, y, w] = rect;
        ctx.save();
        ctx.globalAlpha = this.editor_alpha;
        ctx.fillStyle = LiteGraph.NODE_GROUP_FONT_COLOR || "#ddd";
        for (const fraction of [0.1, 0.5, 0.9]) {
            ctx.beginPath();
            ctx.arc(x + w * fraction, y + w / 2, w * 0.13, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    adjustNodesSize() {
        var nodes = this.graph._nodes;
        for (let i = 0; i < nodes.length; ++i) {
            nodes[i].size = nodes[i].computeSize();
        }
        this.setDirty(true, true);
    }

    /**
     * resizes the canvas to a given size, if no size is passed, then it tries to fill the parentNode
     * @method resize
     **/
    resize(width, height) {
        if (!width && !height) {
            var parent = this.canvas.parentNode;
            width = parent.offsetWidth;
            height = parent.offsetHeight;
            LiteGraph.log_debug("lgraphcanvas","resize","not passed: AUTO",parent,width,height);
        }else{
            LiteGraph.log_debug("lgraphcanvas","resize","passed",width,height,parent);
        }
        // high-DPI: backing store in device pixels, layout and drawing in CSS pixels (ported idea, Comfy 49944a0)
        const ratio = LiteGraph.canvas_high_dpi !== false && typeof window !== "undefined" && window.devicePixelRatio > 0
            ? window.devicePixelRatio : 1;
        const backingWidth = Math.round(width * ratio);
        const backingHeight = Math.round(height * ratio);
        if (this.canvas.width == backingWidth && this.canvas.height == backingHeight && this.pixel_ratio == ratio) {
            return;
        }
        this.canvas.width = backingWidth;
        this.canvas.height = backingHeight;
        if (ratio !== 1 || this.pixel_ratio !== 1) {
            this.canvas.style.width = width + "px";
            this.canvas.style.height = height + "px";
        }
        this.pixel_ratio = ratio;
        this.ds.pixel_ratio = ratio;
        this.bgcanvas.width = this.canvas.width;
        this.bgcanvas.height = this.canvas.height;
        this.setDirty(true, true);
    }

    /** canvas width in CSS pixels (the drawing and pointer coordinate space) */
    get cssWidth() {
        return this.canvas ? this.canvas.width / (this.pixel_ratio || 1) : 0;
    }

    /** canvas height in CSS pixels (the drawing and pointer coordinate space) */
    get cssHeight() {
        return this.canvas ? this.canvas.height / (this.pixel_ratio || 1) : 0;
    }

    /**
     * switches to live mode (node shapes are not rendered, only the content)
     * this feature was designed when graphs where meant to create user interfaces
     * @method switchLiveMode
     **/
    switchLiveMode(transition) {
        if (this._clickConnection) this.cancelClickConnection();
        this.live_edit_visibility = false;
        if (!transition) {
            this.live_mode = !this.live_mode;
            this.dirty_canvas = true;
            this.dirty_bgcanvas = true;
            return;
        }

        var self = this;
        var delta = this.live_mode ? 1.1 : 0.9;
        if (this.live_mode) {
            this.live_mode = false;
            this.editor_alpha = 0.1;
        }

        var t = setInterval(function() {
            self.editor_alpha *= delta;
            self.dirty_canvas = true;
            self.dirty_bgcanvas = true;

            if (delta < 1 && self.editor_alpha < 0.01) {
                clearInterval(t);
                if (delta < 1) {
                    self.live_mode = true;
                }
            }
            if (delta > 1 && self.editor_alpha > 0.99) {
                clearInterval(t);
                self.editor_alpha = 1;
            }
        }, 1);
    }

    /* @TODO: Validate this is never called
    onNodeSelectionChange() {
        return; // disabled
    }
    */

    /* this is an implementation for touch not in production and not ready
        */
    /* LGraphCanvas.prototype.touchHandler = function(event) {
        //alert("foo");
        var touches = event.changedTouches,
            first = touches[0],
            type = "";

        switch (event.type) {
            case "touchstart":
                type = "pointerdown";
                break;
            case "touchmove":
                type = "pointermove";
                break;
            case "touchend":
                type = "pointerup";
                break;
            default:
                return;
        }

        //initMouseEvent(type, canBubble, cancelable, view, clickCount,
        //           screenX, screenY, clientX, clientY, ctrlKey,
        //           altKey, shiftKey, metaKey, button, relatedTarget);

        // this is eventually a Dom object, get the LGraphCanvas back
        if(typeof this.getCanvasWindow == "undefined"){
            var window = this.lgraphcanvas.getCanvasWindow();
        }else{
            var window = this.getCanvasWindow();
        }

        var document = window.document;

        var simulatedEvent = document.createEvent("MouseEvent");
        simulatedEvent.initMouseEvent(
            type,
            true,
            true,
            window,
            1,
            first.screenX,
            first.screenY,
            first.clientX,
            first.clientY,
            false,
            false,
            false,
            false,
            0, //left
            null
        );
        first.target.dispatchEvent(simulatedEvent);
        event.preventDefault();
    };*/

    /* CONTEXT MENU ********************/

    static onGroupAdd(info, entry, mouse_event) {
        const canvas = LGraphCanvas.active_canvas;
        var group = new LiteGraph.LGraphGroup();
        if(canvas.options.groups_add_around_selected && Object.keys(canvas.selected_nodes).length){
            const bounds = canvas.getBoundaryForSelection();
            if(bounds){ 
                const spacing = canvas.options.groups_add_default_spacing;
                const titleSpace = canvas.options.groups_title_font_size*1.5;
                group.pos = [   bounds[0] - spacing
                                ,bounds[1] - titleSpace - spacing
                            ];
                group.size = [  bounds[2] + (spacing*2)
                                ,bounds[3]+ titleSpace + (spacing*2)
                            ];
                LiteGraph.log_debug("lgraphcanvas","onGroupAdd","groups_add_around_selected",bounds,group);
            }else{
                group.pos = canvas.convertEventToCanvasOffset(mouse_event); // as default
            }
        }else{
            group.pos = canvas.convertEventToCanvasOffset(mouse_event);
        }
        canvas.graph.transact("groupAdd", () => canvas.graph.add(group));
    }

    /**
     * Wraps the whole selection (nodes, groups, reroutes) in a new group, as one undo step.
     * @param {string} [title]
     * @returns {object|null} the group
     */
    groupSelected(title = "Group") {
        const items = this.selectedItems.filter(item => !(item instanceof LiteGraph.LLink));
        if (!this.graph || !items.length) return null;
        const group = new LiteGraph.LGraphGroup(title);
        this.graph.transact("groupSelected", () => {
            group.resizeTo(items, this.options.groups_add_default_spacing ?? 10);
            this.graph.add(group);
        });
        this.setDirty(true, true);
        return group;
    }

    /**
     * Determines the furthest nodes in each direction
     * @param nodes {LGraphNode[]} the nodes to from which boundary nodes will be extracted
     * @return {{left: LGraphNode, top: LGraphNode, right: LGraphNode, bottom: LGraphNode}}
     */
    static getBoundaryNodes(nodes) {
        let top = null;
        let right = null;
        let bottom = null;
        let left = null;
        for (const nID in nodes) {
            const node = nodes[nID];
            const [x, y] = node.pos;
            const [width, height] = node.size;

            if (top === null || y < top.pos[1]) {
                top = node;
            }
            if (right === null || x + width > right.pos[0] + right.size[0]) {
                right = node;
            }
            if (bottom === null || y + height > bottom.pos[1] + bottom.size[1]) {
                bottom = node;
            }
            if (left === null || x < left.pos[0]) {
                left = node;
            }
        }

        return {
            "top": top,
            "right": right,
            "bottom": bottom,
            "left": left,
        };
    }

    /**
     * Determines the furthest nodes in each direction for the currently selected nodes
     * @return {{left: LGraphNode, top: LGraphNode, right: LGraphNode, bottom: LGraphNode}}
     */
    boundaryNodesForSelection() {
        return LGraphCanvas.getBoundaryNodes(Object.values(this.selected_nodes));
    }

    // returns x, y, w, h
    getBoundaryForSelection(){
        const nodesBounds = this.boundaryNodesForSelection();
        if(!nodesBounds || nodesBounds.left===null) return false;
        const ln = nodesBounds.left.getBounding();
        const tn = nodesBounds.top.getBounding();
        const rn = nodesBounds.right.getBounding();
        const bn = nodesBounds.bottom.getBounding();
        return [ ln[0]
                ,tn[1]
                ,rn[0]+rn[2] - ln[0]
                ,bn[1]+bn[3] - tn[1]
            ];
    }

    getCoordinateCenter(ob4v){
        return [ ob4v[0]+(ob4v[2]/2), ob4v[1]+(ob4v[3]/2) ];
    }

    /** Deltas from visible bounds. Fixed items are neither targets nor references. */
    static _alignmentMoves(nodes, direction, anchor) {
        const moves = new Map();
        const items = Object.values(nodes ?? {}).filter(node => node && !LiteGraph.isPositionLocked(node));
        const gaps = direction === "gapX" || direction === "gapY";
        if (items.length < (gaps ? 3 : 2) || LiteGraph.isPositionLocked(anchor)) return moves;
        const axis = ["left", "right", "centerX", "gapX"].includes(direction) ? 0 : 1;
        const measure = node => {
            const box = node.getBounding?.() ?? [...node.pos, ...node.size];
            return { node, start: box[axis], length: box[axis + 2] };
        };
        const boxes = items.map(measure).sort((a, b) => a.start - b.start);
        const first = boxes[0].start;
        const last = Math.max(...boxes.map(b => b.start + b.length));
        const gap = (boxes.at(-1).start + boxes.at(-1).length - first -
            boxes.reduce((sum, b) => sum + b.length, 0)) / (boxes.length - 1);
        const reference = anchor ? measure(anchor) : { start: first, length: last - first };
        let cursor = first;
        for (const { node, start, length } of boxes) {
            let target;
            switch (direction) {
                case "left": case "top": target = reference.start; break;
                case "right": case "bottom": target = reference.start + reference.length - length; break;
                case "centerX": case "centerY": target = reference.start + (reference.length - length) / 2; break;
                case "gapX": case "gapY": target = cursor; cursor += length + gap; break;
                default: return moves;
            }
            const delta = Math.fround(node.pos[axis] + target - start) - node.pos[axis];
            moves.set(node, axis ? [0, delta] : [delta, 0]);
        }
        return moves;
    }

    /** Align the supplied nodes in one undo step, optionally to another node. */
    static alignNodes(nodes, direction, align_to) {
        const moves = LGraphCanvas._alignmentMoves(nodes, direction, align_to);
        if (![...moves.values()].some(([dx, dy]) => dx || dy)) return;
        const graph = [...moves.keys()].find(node => node.graph)?.graph;
        const apply = () => {
            for (const [node, [dx, dy]] of moves) {
                node.pos[0] += dx;
                node.pos[1] += dy;
            }
            graph?.onGraphChanged({ action: "alignNodes" });
            graph?.setDirtyCanvas(true, true);
        };
        if (graph?.transact && !graph.isInTransaction) graph.transact("alignNodes", apply);
        else apply();
    }

    static onNodeAlign(value, options, event, prev_menu, node, canvas = LGraphCanvas.active_canvas) {
        if (!canvas || canvas.read_only || LiteGraph.isPositionLocked(node)) return;
        const ctx = LiteGraph.commands.contextFor(canvas, { anchor: node });
        const items = LiteGraph.menus?.collect("alignment", ctx);
        LiteGraph.ContextMenu(items?.length ? items : ["Top", "Bottom", "Left", "Right"], {
            event, parentMenu: prev_menu,
            callback: items?.length ? undefined : value => LGraphCanvas.alignNodes(canvas.selected_nodes, value.toLowerCase(), node),
        });
    }

    /** submenu: a blueprint file, and the document's subgraph definitions (linked or as a copy) */
    static onMenuInsertSubgraph(value, options, event, prev_menu) {
        const canvas = LGraphCanvas.active_canvas;
        const graph = canvas?.graph;
        if (!graph) return;
        const entries = [{ content: "From file…", file: true }];
        if (graph.rootGraph.subgraphs.size) entries.push(null);
        for (const definition of graph.rootGraph.subgraphs.values()) {
            const name = definition.name ?? "Subgraph";
            entries.push({ content: name, id: definition.id, linked: true });
            entries.push({ content: `${name} (copy)`, id: definition.id, linked: false });
        }
        const pos = [canvas.graph_mouse[0], canvas.graph_mouse[1]];
        LiteGraph.ContextMenu(entries, {
            event,
            parentMenu: prev_menu,
            callback: (entry) => {
                if (entry?.file) {
                    canvas.pickBlueprintFile(pos);
                    return;
                }
                const node = graph.insertDefinition(entry.id, { pos, linked: entry.linked });
                canvas.selectNodes([node]);
                canvas.setDirty(true, true);
            },
        });
    }

    /**
     * Inserts a blueprint (a subgraph definition, or a document with definitions.subgraphs) from a
     * JSON file as a copy at `pos`; a file input is opened unless a File is given.
     * @param {number[]} [pos] - graph coordinates
     * @param {File|Blob} [file]
     * @returns {Promise<object|null>} the inserted node
     */
    async pickBlueprintFile(pos = this.graph_mouse, file = null) {
        if (!file) {
            const doc = this.canvas?.ownerDocument ?? globalThis.document;
            if (!doc) return null;
            file = await new Promise((resolve) => {
                const input = doc.createElement("input");
                input.type = "file";
                input.accept = ".json,application/json";
                input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
                input.click();
            });
            if (!file) return null;
        }
        let node = null;
        try {
            const json = JSON.parse(await file.text());
            node = this.graph.insertBlueprint(json, { pos: [pos[0], pos[1]] });
            this.selectNodes([node]);
            this.setDirty(true, true);
        } catch (error) {
            LiteGraph.log_warn("lgraphcanvas", "pickBlueprintFile", `not a subgraph blueprint: ${error.message}`);
            this._emit?.("blueprint-error", { error, file });
        }
        return node;
    }

    static onGroupAlign(value, options, event, prev_menu, canvas = LGraphCanvas.active_canvas) {
        LGraphCanvas.onNodeAlign(value, options, event, prev_menu, null, canvas);
    }

    static onMenuAdd(node, options, e, prev_menu, callback) {

        var canvas = LGraphCanvas.active_canvas;
        var ref_window = canvas.getCanvasWindow();
        var graph = canvas.graph;
        if (!graph)
            return;

        // the same rule as the search box, the palette and the wire suggestions; types left out still load
        var filter = canvas.filter || graph.filter;
        var offers = LiteGraph.nodeSearch?.offering({ graph: graph, canvas: canvas });
        var offered = function(ctor) {
            return !ctor.skip_list && (offers?.(ctor.type) ?? true);
        };
        var offeredCategories = new Set();
        for (const ctor of Object.values(LiteGraph.registered_node_types)) {
            if (ctor.filter === filter && ctor.category && offered(ctor)) offeredCategories.add(ctor.category);
        }

        function inner_onMenuAdded(base_category, prev_menu) {

            var categories = LiteGraph.getNodeTypesCategories(filter).filter(function(category) {
                return category.startsWith(base_category)
                    && [...offeredCategories].some((name) => name === category || name.startsWith(category + "/"));
            });
            var entries = [];

            categories.map(function(category) {

                if (!category)
                    return;

                var base_category_regex = new RegExp('^(' + base_category + ')');
                var category_name = category.replace(base_category_regex,"").split('/')[0];
                var category_path = base_category === '' ? category_name + '/' : base_category + category_name + '/';

                var name = category_name;
                if(name.indexOf("::") != -1) // in case it has a namespace like "shader::math/rand" it hides the namespace
                    name = name.split("::")[1];

                var index = entries.findIndex(function(entry) {
                    return entry.value === category_path
                });
                if (index === -1) {
                    entries.push({
                        value: category_path,
                        content: name,
                        has_submenu: true,
                        callback: function(value, event, mouseEvent, contextMenu) {
                            LiteGraph.log_debug("onMenuAdd","inner_onMenuAdded","categories callback",...arguments);
                            inner_onMenuAdded(value.value, contextMenu);
                        },
                    });
                }

            });

            var nodes = LiteGraph.getNodeTypesInCategory(base_category.slice(0, -1), filter);
            nodes.map(function(node) {

                if (!offered(node))
                    return;

                var def = LiteGraph.getNodeDefinition(node.type);
                var entry = {
                    value: node.type,
                    content: LGraphCanvas.escapeHTML(def?.title ?? node.title),
                    tooltip: def?.description || undefined,
                    has_submenu: false ,
                    callback: function(value, event, mouseEvent, contextMenu) {
                        var first_event = contextMenu.getFirstEvent();
                        canvas.graph.beforeChange();
                        var node = LiteGraph.createNode(value.value);
                        LiteGraph.log_debug("onMenuAdd","inner_onMenuAdded","node entry callback",first_event,...arguments);
                        node = LGraphCanvas._insertNode(canvas, "insertNode", () => {
                            if (node) {
                                node.pos = canvas.convertEventToCanvasOffset(first_event);
                                if (!canvas.graph.add(node)) node = null;
                            }
                            callback?.(node);
                            return node;
                        });
                        canvas.graph.afterChange();
                        canvas.selectAddedNode(node);
                    },
                };

                entries.push(entry);

            });

            const e_check = e ? e : options.event;
            // LiteGraph.log_debug("lgraphcanvas", "onMenuAdd", "inner_onMenuAdded", "opening ContextMenu", e, options);
            LiteGraph.log_debug("lgraphcanvas", "onMenuAdd", "inner_onMenuAdded", "opening ContextMenu", entries, { event: e_check, parentMenu: prev_menu }, ref_window);

            LiteGraph.ContextMenu( entries, { event: e_check, parentMenu: prev_menu }, ref_window );

        }

        inner_onMenuAdded('',prev_menu);
        return false;

    }

    static onMenuCollapseAll() {}
    static onMenuNodeEdit() {}

    static showMenuNodeOptionalInputs(v, options, e, prev_menu, node) {
        if (!node) {
            return;
        }

        var that = this;
        let r = null;
        var canvas = LGraphCanvas.active_canvas;
        var ref_window = canvas.getCanvasWindow();

        options = node.optional_inputs;
        r = node.processCallbackHandlers("onGetInputs",{
            def_cb: node.onGetInputs
        });
        options = CallbackHandler.objectOf(r, options, true);

        var entries = [];
        if (options) {
            for (let i=0; i < options.length; i++) {
                var entry = options[i];
                if (!entry) {
                    entries.push(null);
                    continue;
                }
                var label = entry[0];
                if(!entry[2])
                    entry[2] = {};

                if (entry[2].label) {
                    label = entry[2].label;
                }

                entry[2].removable = true;
                entry[2].optional = true;
                var data = { content: label, value: entry };
                if (entry[1] == LiteGraph.ACTION) {
                    data.className = "event";
                }
                entries.push(data);
            }
        }

        // add callback for modifing the menu elements onMenuNodeInputs
        r = node.processCallbackHandlers("onMenuNodeInputs",{
            def_cb: node.onMenuNodeInputs
        }, entries);
        entries = CallbackHandler.objectOf(r, entries);

        if (ExecutionEngine.execSlotsFor(node.graph)) { // LiteGraph.Node.ExecSlots, the flag or the model
            if (node.findInputSlot("onTrigger") == -1) {
                entries.push({content: "On Trigger", value: ["onTrigger", LiteGraph.EVENT, {nameLocked: true, removable: true, optional: true, exec: "trigger"}], className: "event"}); // , opts: {}
            }
        }
        // an ON_REQUEST node can be regenerated by an event (FLW-03); not under legacy
        if (ExecutionEngine.offersRefresh(node)) {
            entries.push({content: "Refresh", value: ["refresh", LiteGraph.ACTION, {refresh: true, nameLocked: true, removable: true, optional: true}], className: "event"});
        }

        if (!entries.length) {
            LiteGraph.log_debug("lgraphcanvas","showMenuNodeOptionalInputs","no input entries");
            return;
        }

        LiteGraph.ContextMenu(
            entries,
            {
                event: e,
                callback: inner_clicked,
                parentMenu: prev_menu,
                node: node,
            },
            ref_window,
        );

        function inner_clicked(v, e, prev) {
            if (!node) {
                return;
            }

            if (v.callback) {
                v.callback.call(that, node, v, e, prev);
            }

            if (v.value) {
                node.graph.beforeChange();
                var slotOpts = {}; // TODO CHECK THIS :: can be removed: removabled:true? .. optional: true?
                if (v.value[2]) slotOpts = Object.assign(slotOpts, v.value[2]);

                node.addInput(v.value[0], v.value[1], slotOpts);
                // a callback to the node when adding a slot
                node.processCallbackHandlers("onNodeInputAdd",{
                    def_cb: node.onNodeInputAdd
                }, v.value);
                node.setDirtyCanvas(true, true);
                node.graph.afterChange();
            }
        }

        return false;
    }

    static showMenuNodeOptionalOutputs(v, options, e, prev_menu, node) {
        if (!node) {
            return;
        }

        var that = this;
        var canvas = LGraphCanvas.active_canvas;
        var ref_window = canvas.getCanvasWindow();

        options = node.optional_outputs;
        let r = node.processCallbackHandlers("onGetOutputs",{
            def_cb: node.onGetOutputs
        });
        options = CallbackHandler.objectOf(r, options, true);

        var entries = [];
        if (options) {
            for (let i=0; i < options.length; i++) {
                var entry = options[i];
                if (!entry) {
                    // separator?
                    entries.push(null);
                    continue;
                }

                if (
                    node.flags &&
                    node.flags.skip_repeated_outputs &&
                    node.findOutputSlot(entry[0]) != -1
                ) {
                    continue;
                } // skip the ones already on
                var label = entry[0];
                if(!entry[2])
                    entry[2] = {};
                if (entry[2].label) {
                    label = entry[2].label;
                }
                entry[2].removable = true;
                entry[2].optional = true;
                var data = { content: label, value: entry };
                if (entry[1] == LiteGraph.EVENT) {
                    data.className = "event";
                }
                entries.push(data);
            }
        }

        // add callback for modifing the menu elements onMenuNodeOutputs
        r = node.processCallbackHandlers("onMenuNodeOutputs",{
            def_cb: node.onMenuNodeOutputs
        }, entries);
        entries = CallbackHandler.objectOf(r, entries);

        if (ExecutionEngine.execSlotsFor(node.graph)) { // LiteGraph.Node.ExecSlots, the flag or the model
            if (node.findOutputSlot("onExecuted") == -1) {
                entries.push({
                    content: "On Executed",
                    value: [
                        "onExecuted",
                        LiteGraph.EVENT,
                        {
                            nameLocked: true,
                            removable: true,
                            optional: true,
                            exec: "executed",
                        },
                    ],
                    className: "event",
                });
            }
        }

        if (!entries.length) {
            return;
        }

        LiteGraph.ContextMenu(
            entries,
            {
                event: e,
                callback: inner_clicked,
                parentMenu: prev_menu,
                node: node,
            },
            ref_window,
        );

        function inner_clicked(v, e, prev) {
            if (!node) {
                return;
            }

            if (v.callback) {
                v.callback.call(that, node, v, e, prev);
            }

            if (!v.value) {
                return;
            }

            var value = v.value[1];

            if (
                value &&
                (value.constructor === Object || value.constructor === Array)
            ) {
                // submenu why?
                var entries = [];
                for (let i in value) {
                    entries.push({ content: i, value: value[i] });
                }
                LiteGraph.ContextMenu(entries, {
                    event: e,
                    callback: inner_clicked,
                    parentMenu: prev_menu,
                    node: node,
                });
                return false;
            } else {
                node.graph.beforeChange();
                var slotOpts = {}; // TODO CHECK THIS :: can be removed: removabled:true? .. optional: true?
                if (v.value[2]) slotOpts = Object.assign(slotOpts, v.value[2]);
                // if(v.opts) slotOpts = Object.assign(slotOpts, v.opts);

                node.addOutput(v.value[0], v.value[1], slotOpts);
                // a callback to the node when adding a slot
                node.processCallbackHandlers("onNodeOutputAdd",{
                    def_cb: node.onNodeOutputAdd
                }, v.value);
                node.setDirtyCanvas(true, true);
                node.graph.afterChange();
            }
        }

        return false;
    }

    doShowMenuNodeProperties(element, options, e, prev_menu, node) {
        LGraphCanvas.onShowMenuNodeProperties(element, options, e, prev_menu, node);
    }

    static onShowMenuNodeProperties(element, options, e, prev_menu, node) {
        if (!node || !node.properties) {
            return;
        }

        var canvas = LGraphCanvas.active_canvas;
        var ref_window = canvas.getCanvasWindow();

        let entries = [];
        for (let i in node.properties) {
            let value = node.properties[i] !== undefined ? node.properties[i] : " ";
            if( typeof value == "object" )
                value = JSON.stringify(value);
            let info = node.getPropertyInfo(i);
            let info_type = info && info!==null ? info.type : "string";
            let readonly = info && info!==null ? (info.readonly?true:false) : false;
            let propName = info && info!==null && info.label ? info.label : i;

            // parse combo (and parse single number and number in string)
            if( info_type == "enum" || info_type == "combo"
                || info_type == "number"
            ){
                value = LGraphCanvas.getPropertyPrintableValue( value, info.values );
            // TODO add option to format numbers in string
            // }else if((info_type == "string" && !isNaN(value) && !isNaN(parseFloat(value)))){
            //     value = LGraphCanvas.getPropertyPrintableValue( value, info.values );
            }

            // value could contain invalid html characters, clean that
            value = LGraphCanvas.decodeHTML(value);
            let htmlEntry = "<span class='property_name'>"
                                + propName
                            + "</span>"
                            + "<span class='property_value'>"
                                + value
                            + "</span>";
            
            let callbacks_on_element_created = []; // can pass in element construction function

            callbacks_on_element_created.push((element, menu) => {
                const actions = canvas.getValueExposureOptions(node, i);
                for (const action of actions) {
                    if (action.disabled) continue;
                    const button = element.ownerDocument.createElement("button");
                    button.type = "button";
                    button.textContent = action.content;
                    button.title = action.tooltip ?? action.title ?? action.content;
                    button.addEventListener("click", (event) => {
                        event.stopPropagation();
                        action.callback();
                        menu.close();
                    });
                    element.appendChild(button);
                }
            });

            entries.push({
                content: htmlEntry,
                value: i,
                callbacks_on_element_created: callbacks_on_element_created,
                readonly: readonly
            });
        }
        if (!entries.length) {
            return;
        }

        LiteGraph.ContextMenu(
            entries,
            {
                event: e,
                callback: inner_clicked,
                parentMenu: prev_menu,
                allow_html: true,
                node: node,
            },
            ref_window,
        );

        function inner_clicked(v, options, event, parent_menu, rel_node) {
            LiteGraph.log_debug("lgraphcanvas", "onShowMenuNodeProperties", "inner_clicked", this, ...arguments);
            if (!node) {
                return;
            }
            if( !this.disabled && !v.disabled ){
                if( !v.readonly ){
                    var rect = this.getBoundingClientRect();
                    canvas.showEditPropertyValue(node, v.value, { position: [rect.left, rect.top] });
                }
            }
        }

        return false;
    }

    static escapeHTML(value) {
        return String(value).replace(/[&<>]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]);
    }

    static decodeHTML(str) {
        var e = document.createElement("div");
        e.innerText = str;
        return e.innerHTML;
    }

    static onMenuResizeNode(value, options, e, menu, node) {
        if (!node) {
            return;
        }

        var canvas = LGraphCanvas.active_canvas;
        var ref_window = canvas.getCanvasWindow();
        var graph = canvas.graph;
        graph?.onGraphChanged({action: "resize", doSave: true});
        
        const fApplyMultiNode = (node) => {
            node.size = node.computeSize();
            node.processCallbackHandlers("onResize",{
                def_cb: node.onResize
            }, node.size);
        }

        var graphcanvas = LGraphCanvas.active_canvas;
        if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1) {
            fApplyMultiNode(node);
        }else{
            for (let i in graphcanvas.selected_nodes) {
                fApplyMultiNode(graphcanvas.selected_nodes[i]);
            }
        }

        node.setDirtyCanvas(true, true);
    }

    _slotInsertionLinks(slot) {
        if (!this.graph) return [];
        const ids = slot.output ? slot.output.links ?? [] : [slot.input?.link];
        return ids.map((id) => this.graph.links[id]).filter(Boolean);
    }

    _showSlotInsertion(links, event) {
        if (!links.length) return false;
        if (links.length === 1) {
            this._showLinkInsertionSearch(links[0], event);
        } else {
            const entries = links.map((link) => {
                const node = this.graph.getNodeById(link.target_id);
                const slot = node?.inputs?.[link.target_slot];
                const text = [node?.title || node?.type, slot?.name].filter(Boolean).join(" · ");
                const content = text.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]);
                return { content, callback: (_value, _options, click) => this._showLinkInsertionSearch(link, click) };
            });
            LiteGraph.ContextMenu(entries, { event, title: "Insert node on connection" });
        }
        return true;
    }

    _showLinkInsertionSearch(link, event) {
        if (this.graph?.links[link.id] !== link) return;
        const origin = this.graph.getNodeById(link.origin_id);
        const target = this.graph.getNodeById(link.target_id);
        this.showSearchBox(event, {
            splice_link: link,
            type_filter_in: origin?.outputs?.[link.origin_slot]?.type ?? false,
            type_filter_out: target?.inputs?.[link.target_slot]?.type ?? false,
        });
    }

    _insertNodeOnLink(link, node) {
        const graph = this.graph;
        // a node already in the graph (dropped on a wire) keeps its place; it must be unlinked
        const existing = !!node.graph && node.graph === graph;
        if (!graph || graph.links[link.id] !== link || (node.graph && !existing)) return false;
        if (existing && [...(node.inputs ?? []), ...(node.outputs ?? [])].some((slot) => slot.link != null || slot.links?.length)) return false;
        const origin = graph.getNodeById(link.origin_id);
        const target = graph.getNodeById(link.target_id);
        const originSlot = origin?.outputs?.[link.origin_slot];
        const targetSlot = target?.inputs?.[link.target_slot];
        if (!originSlot || !targetSlot) return false;
        const isEvent = originSlot.type === LiteGraph.EVENT && targetSlot.type === LiteGraph.ACTION;
        let input = node.findInputSlotByType(originSlot.type);
        let output = node.findOutputSlotByType(targetSlot.type);
        if (isEvent && ExecutionEngine.execSlotsFor(graph)) {
            if (input < 0 && typeof node.onExecute === "function") input = node.addOnTriggerInput();
            if (output < 0 && (typeof node.onExecute === "function" || typeof node.onAction === "function")) output = node.addOnExecutedOutput();
        }
        if (input < 0 || output < 0 ||
            !LiteGraph.isValidConnection(originSlot.type, node.inputs[input].type) ||
            !LiteGraph.isValidConnection(node.outputs[output].type, targetSlot.type)) return false;

        const start = graph.reroutes?.get(link.parentId)?.pos ?? origin.getConnectionPos(false, link.origin_slot);
        const end = target.getConnectionPos(true, link.target_slot);
        if (!existing) node.pos = [(start[0] + end[0] - node.size[0]) / 2, (start[1] + end[1] - node.size[1]) / 2];
        const declined = new Error("Insertion connection was declined");
        graph.beforeChange();
        try {
            return graph.transact("insertNodeOnLink", () => {
                if (!existing && !graph.add(node, false, { doProcessChange: false })) throw declined;
                // Saved event graphs can already have multiple branches on an outlet.
                const first = origin.connect(link.origin_slot, node, input, { keepEventLinks: true });
                const second = first && node.connect(output, target, link.target_slot);
                if (!second) throw declined;
                graph.routeLink(first, link.parentId);
                for (const property of ["label", "color", "hidden"]) {
                    if (link[property] !== undefined) second[property] = link[property];
                }
                if (!existing && this._placeNewNode?.(node) === false) throw declined;
                graph.onGraphChanged({ action: "insertNodeOnLink" });
                return true;
            }, { rollback: true });
        } catch (error) {
            if (error !== declined) throw error;
            return false;
        } finally {
            graph.afterChange();
        }
    }

    /** The visible link whose centre marker is at a canvas position, or null. */
    getLinkCenterOnPos(x, y, radius = 4) {
        for (const link of this.visible_links ?? []) {
            const center = !link._markerHidden && link._pos;
            if (center && Math.abs(x - center[0]) <= radius && Math.abs(y - center[1]) <= radius) return link;
        }
        return null;
    }

    /** Menu entries for a link: insert, reroutes, its two ends and delete. */
    getLinkMenuOptions(link, at = null) {
        const graph = this.graph;
        const origin = graph.getNodeById(link.origin_id);
        const target = graph.getNodeById(link.target_id);
        const slotName = (node, slots, index) => node ? `${node.title || node.type}.${slots?.[index]?.label || slots?.[index]?.name || index}` : "?";
        const goTo = (node) => () => {
            if (!node || node.graph !== this.graph) return;
            this.selectNode(node);
            this.frameItems([node]);
        };
        const escape = LGraphCanvas.escapeHTML;
        const options = [
            { content: "Insert node…", tooltip: "Search for a node to place on this link", callback: (_v, _o, event) => this._showLinkInsertionSearch(link, event) },
            { content: "Add reroute", tooltip: "Add a reroute at the link's centre", callback: () => {
                graph.addReroute(link._pos ? [link._pos[0], link._pos[1]] : this.graph_mouse.slice(0, 2), link);
            } },
        ];
        if (link.parentId !== undefined) {
            options.push({ content: "Remove reroutes", callback: () => graph.transact("removeReroutes", () => {
                for (const reroute of graph.getRerouteChain(link)) graph.removeReroute(reroute.id);
            }) });
        }
        options.push(
            null,
            { content: `Go to source · ${escape(slotName(origin, origin?.outputs, link.origin_slot))}`, disabled: !origin, callback: goTo(origin) },
            { content: `Go to target · ${escape(slotName(target, target?.inputs, link.target_slot))}`, disabled: !target, callback: goTo(target) },
            null,
            { content: "Delete link", callback: () => {
                LiteGraph.log_debug("lgraphcanvas", "showLinkMenu", "remove link");
                graph.removeLink(link.id);
            } },
        );
        // extension contributions (LiteGraph.menus.register("link", ...)): after "Add reroute"
        const contributed = LiteGraph.menus?.collect("link", LiteGraph.commands.contextFor(this, { link, at })) ?? [];
        if (contributed.length) options.splice(2, 0, ...contributed);
        return options;
    }

    /**
     * Menu entries for a reroute: the menu of the link through it (a submenu per link when several
     * share it), then Select chain and Remove reroute.
     */
    getRerouteMenuOptions(reroute) {
        const graph = this.graph;
        const links = (graph.getRerouteLinkIds().get(reroute.id) ?? []).map((id) => graph.links[id]).filter(Boolean);
        const at = { reroute, pos: [reroute.pos[0], reroute.pos[1]] };
        const own = [
            { content: "Select chain", tooltip: "Every reroute on the links through this one", callback: () => this.selectRerouteChain(reroute) },
            { content: "Remove reroute", tooltip: "Its links stay, routed through the rest of the chain", callback: () => graph.transact("removeReroute", () => graph.removeReroute(reroute.id)) },
            // entries for the reroute itself (menu location "reroute"), once even when it is shared
            ...(LiteGraph.menus?.collect("reroute", LiteGraph.commands.contextFor(this, { reroute, links })) ?? []),
        ];
        if (links.length === 1) return [...this.getLinkMenuOptions(links[0], at), null, ...own];
        const perLink = links.map((link) => {
            const target = graph.getNodeById(link.target_id);
            const name = target ? `${target.title || target.type}.${target.inputs?.[link.target_slot]?.label || target.inputs?.[link.target_slot]?.name || link.target_slot}` : String(link.id);
            return { content: `Link to ${LGraphCanvas.escapeHTML(name)}`, has_submenu: true, submenu: { options: this.getLinkMenuOptions(link, at) } };
        });
        return perLink.length ? [...perLink, null, ...own] : own;
    }

    showRerouteMenu(reroute, e) {
        const count = this.graph.getRerouteLinkIds().get(reroute.id)?.length ?? 0;
        LiteGraph.ContextMenu(this.getRerouteMenuOptions(reroute), {
            event: e,
            title: count === 1 ? "Reroute · link" : count ? `Reroute · ${count} links` : "Reroute",
        }, this.getCanvasWindow());
        return false;
    }

    /** graph-space radius that counts as on a reroute (LiteGraph.Canvas.Reroute.HitRadius, screen px) */
    _rerouteHitRadius() {
        const px = Number(LiteGraph.settings?.get?.("LiteGraph.Canvas.Reroute.HitRadius") ?? 9) || 9;
        // reroute_draw_radius: how far a renderer draws a reroute (graph units), so it can all be grabbed
        return Math.max(px / (this.ds?.scale || 1), Reroute.radius ?? 5, Number(this.reroute_draw_radius) || 0);
    }

    showLinkMenu(link, e, at = null) {
        const type = link.type === LiteGraph.EVENT || link.type === LiteGraph.ACTION ? "event" : String(link.type || "*");
        LiteGraph.ContextMenu(this.getLinkMenuOptions(link, at), {
            event: e,
            title: `Link · ${LGraphCanvas.escapeHTML(type)}`,
        }, this.getCanvasWindow());
        return false;
    }

    /**
     * Gives a node just connected to an input the value that input had, so adding it changes no
     * result (setting `LiteGraph.Canvas.NewNodeTakesValue`). Only for an output that gives out a
     * property (LGraphNode.getOutputProperty) of the same kind of value.
     * @param {object} node - the new node
     * @param {object} target - the node it feeds
     * @param {number} index - the input
     * @param {object} [preset] - properties the new node was created with, which stay
     * @returns {boolean} true when the value was set
     */
    passInputValue(node, target, index, preset) {
        if (!LiteGraph.settings?.get("LiteGraph.Canvas.NewNodeTakesValue")) return false;
        const link = target?.graph?.links?.[target.inputs?.[index]?.link];
        const property = link?.origin_id === node?.id ? node.getOutputProperty?.(link.origin_slot) : null;
        if (property == null || Object.hasOwn(preset ?? {}, property)) return false;
        const value = target.getInputLocalValue(index);
        if (value == null || value === "") return false;
        const current = node.properties[property];
        if (current != null && (typeof current !== typeof value || Array.isArray(current) !== Array.isArray(value))) return false;
        node.setProperty(property, LiteGraph.cloneObject(value));
        return true;
    }

    createDefaultNodeForSlot(optPass = {}) {
        // one undo step: the node, its link and the value it takes
        const graph = this.graph;
        const create = () => this._createDefaultNodeForSlot(optPass);
        const node = (graph?.transact ? LGraphCanvas._insertNode(this, "addNodeForSlot", create) : create()) || null;
        this.selectAddedNode(node);
        return !!node;
    }

    _createDefaultNodeForSlot(optPass) { // addNodeMenu for connection
        var opts = Object.assign(
            {
                nodeFrom: null, // input
                slotFrom: null, // input
                nodeTo: null, // output
                slotTo: null, // output
                position: [],	// pass the event coords
                nodeType: null,	// choose a nodetype to add, AUTO to set at first good
                posAdd: [0,0],	// adjust x,y
                posSizeFix: [0,0], // alpha, adjust the position x,y based on the new node size w,h
            },
            optPass,
        );
        var that = this;

        var isFrom = opts.nodeFrom && opts.slotFrom!==null;
        var isTo = !isFrom && opts.nodeTo && opts.slotTo!==null;

        if (!isFrom && !isTo) {
            LiteGraph.log_warn("lgraphcanvas","createDefaultNodeForSlot","No data passed "+opts.nodeFrom+" "+opts.slotFrom+" "+opts.nodeTo+" "+opts.slotTo);
            return false;
        }
        if (!opts.nodeType) {
            LiteGraph.log_warn("lgraphcanvas","createDefaultNodeForSlot","No type");
            return false;
        }

        var nodeX = isFrom ? opts.nodeFrom : opts.nodeTo;
        var slotX = isFrom ? opts.slotFrom : opts.slotTo;

        var iSlotConn = false;
        switch (typeof slotX) {
            case "string":
                iSlotConn = isFrom ? nodeX.findOutputSlot(slotX,false) : nodeX.findInputSlot(slotX,false);
                slotX = isFrom ? nodeX.outputs[slotX] : nodeX.inputs[slotX];
                break;
            case "object":
                // ok slotX
                iSlotConn = isFrom ? nodeX.findOutputSlot(slotX.name) : nodeX.findInputSlot(slotX.name);
                break;
            case "number":
                iSlotConn = slotX;
                slotX = isFrom ? nodeX.outputs[slotX] : nodeX.inputs[slotX];
                break;
            default:
                // bad ?
                // iSlotConn = 0;
                LiteGraph.log_warn("lgraphcanvas","createDefaultNodeForSlot","Cant get slot information "+slotX);
                return false;
        }

        if (slotX===false || iSlotConn===false) {
            LiteGraph.log_warn("lgraphcanvas","createDefaultNodeForSlot","bad slotX "+slotX+" "+iSlotConn);
        }

        // check for defaults nodes for this slottype
        var fromSlotType = slotX.type==LiteGraph.EVENT?"_event_":slotX.type;
        var slotTypesDefault = isFrom ? LiteGraph.slot_types_default_out : LiteGraph.slot_types_default_in;
        if(slotTypesDefault && slotTypesDefault[fromSlotType]) {
            if (slotX.link !== null) {
                // is connected
            }else{
                // is not not connected
            }
            var nodeNewType = false;
            if(typeof slotTypesDefault[fromSlotType] == "object") {
                for(var typeX in slotTypesDefault[fromSlotType]) {
                    if (opts.nodeType == slotTypesDefault[fromSlotType][typeX] || opts.nodeType == "AUTO") {
                        nodeNewType = slotTypesDefault[fromSlotType][typeX];
                        LiteGraph.log_verbose("lgraphcanvas","createDefaultNodeForSlot","opts.nodeType == slotTypesDefault[fromSlotType][typeX] :: "+opts.nodeType);
                        break; // --------
                    }
                }
            } else {
                if (opts.nodeType == slotTypesDefault[fromSlotType] || opts.nodeType == "AUTO")
                    nodeNewType = slotTypesDefault[fromSlotType];
            }
            if (nodeNewType) {
                var nodeNewOpts = false;
                if (typeof nodeNewType == "object" && nodeNewType.node) {
                    nodeNewOpts = nodeNewType;
                    nodeNewType = nodeNewType.node;
                }

                // that.graph.beforeChange();

                var newNode = LiteGraph.createNode(nodeNewType);
                if(newNode) {
                    // if is object pass options
                    if (nodeNewOpts) NodeSearch.applyPresetData(newNode, nodeNewOpts);

                    // add the node
                    if (!that.graph.add(newNode)) return false;
                    newNode.pos = [
                        opts.position[0]+opts.posAdd[0]+(opts.posSizeFix[0]?opts.posSizeFix[0]*newNode.size[0]:0),
                        opts.position[1]+opts.posAdd[1]+(opts.posSizeFix[1]?opts.posSizeFix[1]*newNode.size[1]:0),
                    ]; // that.last_click_position; //[e.canvasX+30, e.canvasX+5];*/

                    // that.graph.afterChange();

                    // connect the two!
                    if (isFrom) {
                        opts.nodeFrom.connectByType( iSlotConn, newNode, fromSlotType );
                    }else{
                        opts.nodeTo.connectByTypeOutput( iSlotConn, newNode, fromSlotType );
                        that.passInputValue(newNode, opts.nodeTo, iSlotConn, nodeNewOpts?.properties);
                    }

                    /* if connecting in between
                    if (isFrom && isTo){
                        //@TODO
                        // managing externally ? eg. link
                    }
                    */

                    return newNode;

                }else{
                    LiteGraph.log_warn("lgraphcanvas","createDefaultNodeForSlot","failed creating", nodeNewType);
                }
            }
        }
        return false;
    }

    showConnectionMenu(optPass = {}) { // addNodeMenu for connection

        var opts = Object.assign({
            nodeFrom: null, // input
            slotFrom: null, // input
            nodeTo: null, // output
            slotTo: null, // output
            e: null,
            isCustomEvent: false,
            dropped: null, // a link released on empty space: adds the "link-release" menu contributions
        },optPass);

        var that = this;
        var isFrom = opts.nodeFrom && opts.slotFrom;
        var isTo = !isFrom && opts.nodeTo && opts.slotTo;

        if (!isFrom && !isTo) {
            LiteGraph.log_warn("lgraphcanvas","showConnectionMenu","No data passed to showConnectionMenu");
            return false;
        }

        var nodeX = isFrom ? opts.nodeFrom : opts.nodeTo;
        var slotX = isFrom ? opts.slotFrom : opts.slotTo;

        var iSlotConn = false;
        switch (typeof slotX) {
            case "string":
                iSlotConn = isFrom ? nodeX.findOutputSlot(slotX,false) : nodeX.findInputSlot(slotX,false);
                slotX = isFrom ? nodeX.outputs[slotX] : nodeX.inputs[slotX];
                break;
            case "object":
                // ok slotX
                iSlotConn = isFrom ? nodeX.findOutputSlot(slotX.name) : nodeX.findInputSlot(slotX.name);
                break;
            case "number":
                iSlotConn = slotX;
                slotX = isFrom ? nodeX.outputs[slotX] : nodeX.inputs[slotX];
                break;
            default:
                // bad ?
                // iSlotConn = 0;
                LiteGraph.log_warn("lgraphcanvas","showConnectionMenu","Cant get slot information "+slotX);
                return false;
        }

        var options = ["Add Node",null];
        if (opts.dropped) options.splice(1, 0, ...that._releaseMenuContributions(opts.dropped, opts.e));

        if (that.allow_searchbox) {
            options.push("Search");
            options.push(null);
        }

        // inside a subgraph: the slot can become part of the interface
        const host = that.graph?._subgraph_node;
        const exposeLabel = isFrom ? "Add subgraph output" : "Add subgraph input";
        if (host?.exposeSlot && nodeX.type !== "graph/input" && nodeX.type !== "graph/output") {
            options.push(exposeLabel);
            options.push(null);
        }

        // get defaults nodes for this slottype
        const fromSlotType = slotX.type === LiteGraph.EVENT ? "_event_" : slotX.type;
        const slotTypesDefault = isFrom ? LiteGraph.slot_types_default_out : LiteGraph.slot_types_default_in;
        const offers = LiteGraph.nodeSearch?.offering({ canvas: this });
        const suggested = (entry) => offers?.(entry?.node ?? entry) ?? true;
        // shown by name, with what the node does; picking one passes the table's own entry on
        const suggestion = (entry) => {
            const type = entry?.node ?? entry, def = LiteGraph.getNodeDefinition(type);
            return { content: LGraphCanvas.escapeHTML(entry?.title ?? def?.title ?? type), tooltip: def?.description || undefined, suggestion: entry };
        };

        if (slotTypesDefault && slotTypesDefault[fromSlotType]) {
            const slotType = slotTypesDefault[fromSlotType];

            if (Array.isArray(slotType) || typeof slotType === "object") {
                Object.values(slotType).forEach((typeX) => {
                    if (suggested(typeX)) options.push(suggestion(typeX));
                });
            } else if (suggested(slotType)) {
                options.push(suggestion(slotType));
            }
        }

        const graph = this.graph;
        const search = (event, initialQuery = "") => {
            if (that.graph !== graph || nodeX.graph !== graph || that.read_only) return;
            const currentSlots = isFrom ? nodeX.outputs : nodeX.inputs;
            if (!currentSlots?.includes(slotX)) return;
            that.showSearchBox(event, {
                ...(isFrom ? { node_from: nodeX, type_filter_in: fromSlotType } : { node_to: nodeX, type_filter_out: fromSlotType }),
                slot_from: slotX,
                initialQuery,
            });
        };

        // build menu
        var menu = LiteGraph.ContextMenu(options, {
            event: opts.e,
            isCustomEvent: opts.isCustomEvent,
            onType: opts.searchOnType && that.allow_searchbox ? (key) => {
                menu.close();
                search(opts.e, key);
            } : undefined,
            title: (slotX && slotX.name!="" ? (slotX.name + (fromSlotType?" | ":"")) : "")+(slotX && fromSlotType ? fromSlotType : ""),
            callback: (v, options, e) => {
                if (v && typeof v === "object" && typeof v.callback === "function") return; // a contributed item runs its own callback
                const cases = {
                    "Add Node": () => {
                        LiteGraph.log_debug("lgraphcanvas","showConnectionMenu","callback","Add Node calling onMenuAdd",v,options,e);
                        LGraphCanvas.onMenuAdd(null, null, e, menu, (node) => {
                            if (isFrom) opts.nodeFrom.connectByType(iSlotConn, node, fromSlotType);
                            else {
                                opts.nodeTo.connectByTypeOutput(iSlotConn, node, fromSlotType);
                                that.passInputValue(node, opts.nodeTo, iSlotConn);
                            }
                        });
                    },
                    [exposeLabel]: () => {
                        const pos = opts.e && Number.isFinite(opts.e.canvasX) ? [opts.e.canvasX, opts.e.canvasY] : undefined;
                        host.exposeSlot(nodeX, iSlotConn, !!isFrom, pos);
                        that.setDirty(true, true);
                    },
                    "Search": () => {
                        search(opts.searchOnType ? opts.e : e);
                    },
                    "default": () => {
                        LiteGraph.log_debug("lgraphcanvas","showConnectionMenu","callback","createDefaultNodeForSlot",v,options,e);
                        // const new_pos = this.convertOffsetToEditorArea([opts.e.clientX, opts.e.clientY]);
                        const new_pos = [opts.e.canvasX, opts.e.canvasY];
                        that.createDefaultNodeForSlot(Object.assign(opts, {position: new_pos, nodeType: v?.suggestion ?? v}));
                    },
                };

                // Execute the corresponding function based on the value of v
                (cases[v] || cases["default"])();
            },
        });

        return false;
    }

    renameNodes(nodes, event) {
        if (!this.graph || this.read_only || !nodes.length) return false;
        const graph = this.graph;
        const ids = nodes.map((node) => node.id);
        const property = nodes.length === 1 ? nodes[0].constructor.titleProperty : null;
        const info = property ? nodes[0].getPropertyInfo?.(property) : null;
        const choices = typeof info?.choices === "function" ? info.choices({ target: nodes[0] }) : info?.choices;
        const dialog = this.prompt(property ? LiteGraph.getNodeDefinition(nodes[0].type)?.title ?? "Node title" : "Node title", nodes.length === 1 ? nodes[0].getEditableTitle() : "", (title) => {
            if (this.graph !== graph) return;
            const targets = ids.map((id) => graph.getNodeById(id)).filter((node) => node && node.getEditableTitle() !== title);
            if (!targets.length) return;
            graph.transact("rename", () => {
                for (const node of targets) node.setEditableTitle(title);
                graph.onGraphChanged({ action: "rename" });
            });
            this.setDirty(true, true);
        }, event, property ? { multiline: false, choices } : nodes.length === 1 && this.isMultilineTitle(nodes[0]));
        dialog?.querySelector(".value")?.select?.();
        return true;
    }

    doShowNodeInfoEditor(node, item, e, options){
        LGraphCanvas.onShowNodeInfoEditor(item, options, e, null, node);
    }

    // TODO refactor :: this is used fot title but not for properties!
    /**
     * Edits one field of a node or group (item.property, default "title") in the canvas prompt.
     * Group titles are multi-line when LiteGraph.Group.MultilineTitle is on (default), node titles
     * when LiteGraph.Node.MultilineTitle is on (default off). One undo step.
     */
    static onShowNodeInfoEditor(item, options, e, menu, node) {
        const canvas = LGraphCanvas.active_canvas;
        if (!canvas || !node) return null;
        const property = item?.property || "title";
        const type = item?.type;
        const isGroup = node instanceof LiteGraph.LGraphGroup;
        const multiline = !type && property === "title" && canvas.isMultilineTitle(node);
        const dialog = canvas.prompt(property, node[property] ?? "", (text) => {
            let value = text;
            if (type === "Number") value = Number(text);
            else if (type === "Boolean") value = Boolean(text);
            if (Object.is(node[property], value)) return;
            const apply = () => {
                node[property] = value;
                node.graph?.onGraphChanged?.({ action: isGroup ? "groupEdit" : "nodeEdit" });
            };
            if (node.graph?.transact) node.graph.transact(isGroup ? "groupEdit" : "nodeEdit", apply);
            else apply();
            node.setDirtyCanvas?.(true, true);
        }, e, multiline);
        dialog?.querySelector(".value")?.select?.();
        return dialog;
    }

    /** whether titles of this node or group are edited (and drawn) on several lines */
    isMultilineTitle(item) {
        if (item instanceof LiteGraph.LGraphGroup) return this._groupSetting("MultilineTitle", true) === true;
        try {
            return LiteGraph.settings?.get?.("LiteGraph.Node.MultilineTitle") === true;
        } catch {
            return false;
        }
    }

    /** The fifth argument accepts the legacy multiline flag or editor options. */
    prompt(title = "", value, callback, event, options = {}) {
        if (typeof options === "boolean") options = { multiline: options };
        else options = { ...LiteGraph.valueTypes.get(options?.type)?.options, ...options };
        const numeric = options.type === "number" || options.type === "int";
        const flexible = !numeric && !options.singleWord && options.multiline !== false &&
            (options.type === "string" || options.type === "text" || PanelBuilder.useMultiline(value, options));
        const field = flexible ? "<textarea rows='1'></textarea>" : "<input type='text'>";
        this.prompt_box?.close();
        const doc = this.canvas.ownerDocument;
        const previous = doc.activeElement;
        const dialog = this.createDialog(
            "<span class='name'></span>" + field + "<button type='button' class='apply' title='Apply (" + (flexible ? "Ctrl/⌘ + " : "") + "Enter)'>Apply</button>" +
            "<span class='hint' aria-live='polite'></span><button type='button' class='cancel' aria-label='Cancel' title='Cancel (Esc)'>✕</button>",
            { event, position: options.position, onOutside: () => this._leaveValueEditor(dialog, commit) },
        );
        this.prompt_box = dialog;
        const close = dialog.close;
        dialog.close = () => {
            if (this.prompt_box !== dialog) return;
            this.prompt_box = null;
            const restore = dialog.contains(doc.activeElement);
            close();
            if (restore) (previous?.isConnected && previous !== doc.body ? previous : this.canvas).focus({ preventScroll: true });
        };
        dialog.classList.add("value-editor");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-label", title || "Value");
        dialog.querySelector(".cancel").addEventListener("click", dialog.close);
        for (const type of ["pointerdown", "wheel", "dblclick"]) {
            dialog.addEventListener(type, e => e.stopPropagation(), { passive: true });
        }
        if (numeric) dialog.classList.add("numeric");
        const input = dialog.querySelector("input, textarea");
        const hint = dialog.querySelector(".hint");
        const apply = dialog.querySelector(".apply");
        dialog.querySelector(".name").textContent = title;
        input.className = "value";
        input.setAttribute("aria-label", title || "Value");
        input.value = value ?? "";
        if (!numeric) PanelBuilder.setTextLimits(input, options);
        if (!flexible && options.choices != null) PanelBuilder.suggest(input, options.choices, { target: options.target, name: options.property, options });

        const read = () => {
            if (!numeric) return input.value;
            return input.value.trim() ? LiteGraph.valueTypes.coerce(options.type, input.value, options) : NaN;
        };
        const refresh = () => {
            const multiline = flexible && PanelBuilder.useMultiline(input.value, options);
            dialog.classList.toggle("multiline", multiline);
            const next = read();
            const error = LiteGraph.valueTypes.validate(numeric ? options.type : "string", next, options);
            input.setAttribute("aria-invalid", String(!!error));
            apply.disabled = !!error;
            hint.textContent = error || (numeric ? "= " + next + (options.unit ? " " + options.unit : "") :
                options.singleWord ? "One word" : "");
            if (!numeric && options.maxLength != null) hint.textContent += "  " + input.value.length + "/" + options.maxLength;
            return next;
        };
        const commit = () => {
            const next = refresh();
            if (apply.disabled) { input.focus(); return; }
            callback?.(next);
            this.setDirty(true);
            dialog.close();
        };
        const step = (direction, e) => {
            const amount = (options.step || 1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
            const current = read();
            const next = (Number.isFinite(current) ? current : 0) + direction * amount;
            input.value = String(LiteGraph.valueTypes.coerce(options.type, Number(next.toPrecision(14)), options));
            dialog.modified();
            refresh();
            input.focus();
        };
        if (numeric) {
            input.inputMode = "decimal";
            input.spellcheck = false;
            for (const direction of [-1, 1]) {
                const button = doc.createElement("button");
                button.type = "button";
                button.className = direction < 0 ? "decrease" : "increase";
                button.textContent = direction < 0 ? "−" : "+";
                button.title = direction < 0 ? "Decrease" : "Increase";
                button.addEventListener("click", e => step(direction, e));
                dialog.append(button);
            }
        }
        apply.addEventListener("click", commit);
        input.addEventListener("input", () => {
            dialog.modified();
            const wasMultiline = dialog.classList.contains("multiline");
            refresh();
            if (wasMultiline !== dialog.classList.contains("multiline")) position();
        });
        dialog.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.isComposing) return;
            if (e.key === "Escape" || e.keyCode === 27) dialog.close();
            else if (e.target !== input) return;
            else if ((e.key === "Enter" || e.keyCode === 13) && PanelBuilder.appliesOnEnter(e, input, flexible, options)) commit();
            else if (numeric && (e.key === "ArrowUp" || e.key === "ArrowDown")) step(e.key === "ArrowUp" ? 1 : -1, e);
            else return;
            e.preventDefault();
        });
        refresh();
        const parent = dialog.offsetParent ?? this.canvas;
        const x = dialog.offsetLeft;
        const y = dialog.offsetTop;
        const position = () => {
            dialog.style.left = Math.max(0, Math.min(x - dialog.offsetWidth / 2, parent.clientWidth - dialog.offsetWidth)) + "px";
            dialog.style.top = Math.max(0, Math.min(y, parent.clientHeight - dialog.offsetHeight)) + "px";
        };
        position();
        if (!dialog.classList.contains("multiline")) input.select();
        else input.setSelectionRange(0, 0);
        // Pointer-down can return focus to the canvas. Never steal it from a later interaction.
        setTimeout(() => {
            if (dialog.isConnected && [previous, this.canvas, doc.body].includes(doc.activeElement)) input.focus({ preventScroll: true });
        }, 0);
        return dialog;
    }

    /**
     * Opens the node search box (NodeSearchBox, src/searchbox.js) and returns its dialog element
     * (`canvas.search_box`, with `close(restoreFocus)`).
     * @param {Event} [event] - where it opens and where the node goes
     * @param {object} [options] - `node_from` / `node_to` and `slot_from` (connect the new node to
     *   that slot), `type_filter_in` / `type_filter_out` (the dragged link's type), `splice_link`
     *   (insert into that link), `do_type_filter` (only nodes that connect; default
     *   LiteGraph.search_filter_enabled), `show_general_if_none_on_typefilter`,
     *   `show_general_after_typefiltered`, `show_all_if_empty`, `show_all_on_open`
     * @returns {HTMLElement} the dialog
     */
    showSearchBox(event, options) {
        // a context menu calls it with the menu as `this`
        const canvas = this instanceof LGraphCanvas ? this : LGraphCanvas.active_canvas;
        if (!canvas) return null;
        LiteGraph.log_debug("lgraphcanvas", "showSearchBox", event, options);
        return (LGraphCanvas.SearchBox ?? NodeSearchBox).open(canvas, event, options).dialog;
    }

    showEditPropertyValue(node, property, options) {
        if (!node || node.properties[property] === undefined) {
            return;
        }

        options = options || {};

        var info = node.getPropertyInfo(property);
        let type = info && info!==null ? info.type : "string";

        if (["string", "text", "number", "int"].includes(type)) {
            const graph = node.graph;
            return this.prompt(info.label || property, node.properties[property], value => {
                if (node.graph !== graph) return;
                const change = () => {
                    const previous = node.properties[property];
                    node.setProperty(property, value);
                    if (node.properties[property] !== previous) graph?.onGraphChanged({ action: "propertyChanged", doSave: true });
                };
                if (graph) graph.transact("Edit " + property, change);
                else change();
                options.onclose?.();
                node.setDirtyCanvas(true, true);
            }, options.event, { ...info, position: options.position, target: node, property });
        }

        let input_html;
        // Other value types (vec3, color, ...) are typed as text and parsed by their type.
        const legacy_text = ["array", "object", "code"].includes(type);
        const value_type = legacy_text ? null : LiteGraph.valueTypes?.get(type);
        const typed_by_value_type = !!value_type && !["enum", "boolean"].includes(value_type.name) && value_type.editor !== "readonly";

        if (legacy_text || typed_by_value_type) {
            input_html = "<input autofocus type='text' class='value'/>";
        } else if ( (type == "enum" || type == "combo") && info.values) {
            // values: an array, an object (key shown, value stored) or a function returning one of them
            input_html = "<select autofocus class='value'></select>";
                } else if (type == "boolean" || type == "toggle") {
            // one click on the switch applies it: no OK button
            input_html = "<label class='value lg-switch'><input autofocus type='checkbox'" + (node.properties[property] ? " checked" : "") +
                "/><span class='lg-switch-track'></span><span class='lg-switch-text'>" + (node.properties[property] ? "on" : "off") + "</span></label>";
        } else {
            LiteGraph.log_warn("lgraphcanvas", "showEditPropertyValue", "unknown type", type);
            return;
        }

        const is_switch = type == "boolean" || type == "toggle";
        var dialog = this.createDialog(
            "<span class='name'>" +
                (info.label ? info.label : property) +
                "</span>" +
                input_html +
                (is_switch ? "" : "<button type='button' class='apply'>Apply</button>") +
                "<button type='button' class='cancel' aria-label='Cancel' title='Cancel (Esc)'>✕</button>",
            { onOutside: () => this._leaveValueEditor(dialog, is_switch ? dialog.close : inner), ...options },
        );
        dialog.classList.add("value-editor");
        if (is_switch) dialog.classList.add("switch");

        var input = false;
        if ((type == "enum" || type == "combo") && info.values) {
            LiteGraph.log_debug("lgraphcanvas", "showEditPropertyValue", "showEditPropertyValue ENUM COMBO",input,type,dialog);
            input = dialog.querySelector("select");
            const values = typeof info.values === "function" ? info.values({ target: node, name: property, options: info }) : info.values;
            const current = node.properties[property];
            const isMap = values && typeof values === "object" && !Array.isArray(values);
            for (const choice of PanelBuilder.normalizeChoices(values, { target: node, name: property, options: info })) {
                const option = dialog.ownerDocument.createElement("option");
                option.value = choice.value;
                option.textContent = isMap ? choice.value : (choice.label || choice.value);
                if (choice.value == current || (isMap && values[choice.value] === current)) option.selected = true;
                input.appendChild(option);
            }
            input.addEventListener("change", function(e) {
                dialog.modified();
                LiteGraph.log_debug("lgraphcanvas", "showEditPropertyValue", "Enum change",input,info,e.target);
                setValue(e.target.value);
                // var index = e.target.value;
                // setValue( e.options[e.selectedIndex].value );
            });
        } else if (type == "boolean" || type == "toggle") {
            LiteGraph.log_debug("lgraphcanvas", "showEditPropertyValue", "TOGGLE", input, type, dialog);
            input = dialog.querySelector("input");
            if (input) {
                input.addEventListener("click", function(_event) {
                    dialog.modified();
                    setValue(!!input.checked);
                });
            }
        } else {
            input = dialog.querySelector("input");
            LiteGraph.log_debug("lgraphcanvas", "showEditPropertyValue", input, type, dialog);
            if (input) {
                input.addEventListener("blur", function(_event) {
                    this.focus();
                });

                let v = node.properties[property] !== undefined ? node.properties[property] : "";
                if (typed_by_value_type) {
                    v = LiteGraph.valueTypes.format(type, v, info);
                } else if (type !== 'string') {
                    v = JSON.stringify(v);
                }

                input.value = v;
                input.addEventListener("input", dialog.modified);
                input.addEventListener("keydown", function(e) {
                    if (e.keyCode == 27) {
                        // ESC
                        dialog.close();
                    } else if (e.keyCode == 13) {
                        // ENTER
                        inner(); // save
                    } else if (e.keyCode != 13) {
                        dialog.modified();
                        return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                });
            }
        }
        if (input) input.focus();

        dialog.querySelector(".apply")?.addEventListener("click", inner);
        dialog.querySelector(".cancel").addEventListener("click", () => dialog.close());
        dialog.addEventListener("keydown", (e) => {
            if (e.key === "Escape") dialog.close();
            else if (is_switch && e.key === "Enter") setValue(!input.checked);
            else return;
            e.preventDefault();
            e.stopPropagation();
        });

        function inner() {
            setValue(input.value);
        }

        function setValue(value) {

            const map = typeof info?.values === "function" ? info.values({ target: node, name: property, options: info }) : info?.values;
            if (map && typeof map === "object" && !Array.isArray(map) && map[value] !== undefined) value = map[value];

            if (typeof node.properties[property] == "number") {
                value = Number(value);
            }
            if (type == "array" || type == "object") {
                value = JSON.parse(value);
            }
            if (typed_by_value_type) {
                try {
                    value = LiteGraph.valueTypes.coerce(type, LiteGraph.valueTypes.parse(type, value, info), info);
                } catch (error) {
                    LiteGraph.log_warn("lgraphcanvas", "showEditPropertyValue", "value refused", property, error.message);
                    return;
                }
            }
            const prevValue = node.properties[property];
            node.setProperty(property, value);
            if (!Object.is(node.properties[property], prevValue)) {
                node.graph?.onGraphChanged({action: "propertyChanged", doSave: true});
            }

            if(options.onclose)
                options.onclose();
            dialog.close();
            node.setDirtyCanvas(true, true);
        }

        return dialog;
    }

    /**
     * A pointer press outside an open value editor (setting `LiteGraph.Canvas.ValueEditorClickOutside`):
     * keeps what was typed and closes, as a field in Details does, or only closes, or stays open.
     */
    _leaveValueEditor(dialog, apply) {
        const mode = LiteGraph.settings?.get("LiteGraph.Canvas.ValueEditorClickOutside") ?? "apply";
        if (mode === "stay") return;
        try {
            if (mode === "apply" && dialog.is_modified) apply();
        } catch (error) {
            LiteGraph.log_warn("lgraphcanvas", "value editor", "value refused", error?.message);
        }
        if (dialog.isConnected) dialog.close(); // a value that is not valid is dropped
    }

    // TODO refactor, theer are different dialog, some uses createDialog, some dont
    createDialog(html, options) {
        var def_options = { checkForInput: false, closeOnLeave: true, closeOnLeave_checkModified: true };
        options = Object.assign(def_options, options || {});

        var dialog = document.createElement("div");
        dialog.className = "graphdialog";
        dialog.innerHTML = html;
        dialog.is_modified = false;

        var rect = this.canvas.getBoundingClientRect();
        var offsetx = -20;
        var offsety = -20;
        if (rect) {
            offsetx -= rect.left;
            offsety -= rect.top;
        }

        if (options.position) {
            offsetx += options.position[0];
            offsety += options.position[1];
        } else if (options.event) {
            offsetx += options.event.clientX;
            offsety += options.event.clientY;
        } else { // centered
            offsetx += this.cssWidth * 0.5;
            offsety += this.cssHeight * 0.5;
        }

        dialog.style.left = offsetx + "px";
        dialog.style.top = offsety + "px";

        this.canvas.parentNode.appendChild(dialog);

        // check for input and use default behaviour: save on enter, close on esc
        if (options.checkForInput) {
            var aI = [];
            var focused = false;
            aI = dialog.querySelectorAll("input");
            if (aI) {
                aI.forEach(function(iX) {
                    iX.addEventListener("keydown",function(e) {
                        dialog.modified();
                        if (e.keyCode == 27) {
                            dialog.close();
                        } else if (e.keyCode != 13) {
                            return;
                        }
                        // set value ?
                        e.preventDefault();
                        e.stopPropagation();
                    });
                    if (!focused) iX.focus();
                });
            }
        }

        dialog.modified = function() {
            dialog.is_modified = true;
        }
        // onOutside: called on a pointer press outside the dialog, until it closes
        const doc = dialog.ownerDocument;
        const outside = (event) => {
            if (!dialog.isConnected) doc.removeEventListener("pointerdown", outside, true);
            else if (!event.composedPath().includes(dialog)) options.onOutside(event);
        };
        if (options.onOutside) doc.addEventListener("pointerdown", outside, true);
        dialog.close = function() {
            doc.removeEventListener("pointerdown", outside, true);
            if (dialog.parentNode) {
                dialog.parentNode.removeChild(dialog);
            }
        };

        var dialogCloseTimer = null;
        var prevent_timeout = false;
        dialog.addEventListener("pointerleave", function(event) {
            // a held button resizes the text box or selects its text
            if (prevent_timeout || event.buttons)
                return;
            if (options.closeOnLeave && !dialog.is_modified && LiteGraph.dialog_close_on_mouse_leave)
                dialogCloseTimer = setTimeout(() => { if (!dialog.is_modified) dialog.close(); }, LiteGraph.dialog_close_on_mouse_leave_delay);
        });
        dialog.addEventListener("pointerenter", function(_event) {
            if(options.closeOnLeave || LiteGraph.dialog_close_on_mouse_leave)
                if(dialogCloseTimer) clearTimeout(dialogCloseTimer);
        });
        var selInDia = dialog.querySelectorAll("select");
        if (selInDia) {
            // if filtering, check focus changed to comboboxes and prevent closing
            selInDia.forEach(function(selIn) {
                selIn.addEventListener("click", function(_event) {
                    prevent_timeout++;
                });
                selIn.addEventListener("blur", function(_event) {
                    prevent_timeout = 0;
                });
                selIn.addEventListener("change", function(_event) {
                    prevent_timeout = -1;
                });
            });
        }

        return dialog;
    }

    /**
     * Creates a side panel (see src/panels.js): header, optional toolbar and tabs, content, footer.
     * Former API kept: addWidget, addHTML, addButton, addSeparator, clear, close, toggleAltContent,
     * toggleFooterVisibility, content / alt_content / footer / title_element. New: addRow, addSection,
     * addTabs / useTab, addToolbar, addNote, applyFilter, applySort.
     * @param {string} title
     * @param {object} [options] - {closable, window, width, height, onOpen, onClose, id}
     * @returns {HTMLElement}
     */
    createPanel(title, options) {
        return PanelBuilder.create(title, { ...(options || {}), canvas: this });
    }

    static getPropertyPrintableValue(value, values) {
        if(!values){
            if( typeof(value)=="number"){
                return parseFloat(value.toFixed(5));
            // TODO add option to format numbers in string
            // }else if((typeof(value) == "string" && !isNaN(value) && !isNaN(parseFloat(value)))){
            //     return parseFloat(Number(value).toFixed(5));
            }
            return String(value);
        }

        if(values.constructor === Array) {
            return String(value);
        }

        if(values.constructor === Object) {
            var desc_value = "";
            for(var k in values) {
                if(values[k] != value)
                    continue;
                desc_value = k;
                break;
            }
            return String(value) + " ("+desc_value+")";
        }
    }

    showKeyboardShortcuts() {
        return PanelBuilder.showKeyboardShortcuts(this);
    }

    /**
     * Opens the graph options panel: Graph (execution model, document facts), Canvas (this view's
     * options, LGraphCanvas.optionInfo) and Settings (LiteGraph.settings) tabs, with search.
     */
    showShowGraphOptionsPanel(refOpts, obEv) {
        let graphcanvas;
        if(this.constructor && this.constructor.name == "HTMLDivElement") {
            // assume coming from the menu event click
            if (! obEv?.event?.target?.lgraphcanvas) {
                LiteGraph.log_warn("lgraphcanvas", "showShowGraphOptionsPanel", "References not found to add optionPanel", refOpts, obEv); // need a ref to canvas obj
                return;
            }
            graphcanvas = obEv.event.target.lgraphcanvas;
        }else{
            // assume called internally
            graphcanvas = this;
        }
        return PanelBuilder.showGraphOptions(graphcanvas);
    }

    /**
     * Shows a short notice over the canvas (execution refusals: invalid modes, skipped nodes).
     * Without a DOM it only logs. The element has the class "litegraph-execution-notice".
     */
    showExecutionNotice(message, ms = 6000) {
        LiteGraph.log_warn("lgraphcanvas", "execution", message);
        const host = this.canvas?.parentNode;
        const doc = this.canvas?.ownerDocument;
        if (!host || !doc) return null;
        this._executionNotice?.remove();
        const notice = doc.createElement("div");
        notice.className = "litegraph-execution-notice";
        notice.textContent = message;
        Object.assign(notice.style, {
            position: "absolute", left: "50%", top: "48px", transform: "translateX(-50%)", maxWidth: "70%",
            padding: "6px 10px", background: "rgba(60,30,20,0.92)", color: "#FDB", border: "1px solid #A64",
            borderRadius: "4px", font: "12px Arial, sans-serif", zIndex: 20, pointerEvents: "none",
        });
        host.appendChild(notice);
        this._executionNotice = notice;
        setTimeout(() => { if (this._executionNotice === notice) { notice.remove(); this._executionNotice = null; } }, ms);
        return notice;
    }

    /**
     * Opens the node details panel: header, General, Properties, Widgets, Inputs, Outputs, Execution
     * and Advanced sections, contributed sections, live refresh and one undo step per edit.
     * The node hooks onAddPropertyToPanel and onShowCustomPanelInfo still apply.
     */
    showShowNodePanel(node) {
        return PanelBuilder.showNode(this, node);
    }

    /**
     * Opens the node panel unless the onShowNodePanel callback handles the request.
     * @returns {boolean} true when the built-in panel was opened
     */
    openNodePanel(node) {
        let r = this.processCallbackHandlers("onShowNodePanel",{
            def_cb: this.onShowNodePanel
        }, node);
        if(!CallbackHandler.handledAt("onShowNodePanel", r, CallbackHandler.valueOf)){
            this.showShowNodePanel(node); // use onShowNodePanel, this is an only local method
            return true;
        }
        return false;
    }

    /**
     * Opens the group panel (title, colour, font size, properties) unless the onShowGroupPanel
     * callback handles the request.
     * @returns {HTMLElement|null} the panel, or null when a callback handled it
     */
    openGroupPanel(group) {
        if (!group) return null;
        const r = this.processCallbackHandlers("onShowGroupPanel", { def_cb: this.onShowGroupPanel }, group);
        if (CallbackHandler.handledAt("onShowGroupPanel", r, CallbackHandler.valueOf)) return null;
        return PanelBuilder.showGroup(this, group);
    }

    showSubgraphPropertiesDialog(node) {
        LiteGraph.log_debug("lgraphcanvas", "showSubgraphPropertiesDialog", "showing subgraph properties dialog");

        var old_panel = this.canvas.parentNode.querySelector(".subgraph_dialog");
        if(old_panel)
            old_panel.close();

        var panel = this.createPanel("Subgraph Inputs",{closable: true, width: 500});
        panel.node = node;
        panel.classList.add("subgraph_dialog");

        function inner_refresh() {
            panel.clear();

            // show currents
            if(node.inputs)
                for(let i = 0; i < node.inputs.length; ++i) {
                    var input = node.inputs[i];
                    if(input.not_subgraph_input)
                        continue;
                    var html = "<button>&#10005;</button> <span class='bullet_icon'></span><span class='name'></span><span class='type'></span>";
                    var elem = panel.addHTML(html,"subgraph_property");
                    elem.dataset["name"] = input.name;
                    elem.dataset["slot"] = i;
                    elem.querySelector(".name").innerText = input.name;
                    elem.querySelector(".type").innerText = input.type;
                    elem.querySelector("button").addEventListener("click",function(_event) {
                        node.removeInput( Number( this.parentNode.dataset["slot"] ) );
                        inner_refresh();
                    });
                }
        }

        // add extra
        var html = " + <span class='label'>Name</span><input class='name'/><span class='label'>Type</span><input class='type'></input><button>+</button>";
        var elem = panel.addHTML(html,"subgraph_property extra", true);
        elem.querySelector("button").addEventListener("click", function(_event) {
            var elem = this.parentNode;
            var name = elem.querySelector(".name").value;
            var type = elem.querySelector(".type").value;
            if(!name || node.findInputSlot(name) != -1)
                return;
            if(["event","action"].indexOf(type)>-1){
                type = LiteGraph.EVENT;
            }
            node.addInput(name,type);
            elem.querySelector(".name").value = "";
            elem.querySelector(".type").value = "";
            inner_refresh();
        });

        inner_refresh();
        this.canvas.parentNode.appendChild(panel);
        return panel;
    }

    showSubgraphPropertiesDialogRight(node) {

        LiteGraph.log_verbose("lgraphcanvas", "showSubgraphPropertiesDialogRight", "showing subgraph properties dialog RIGHT");

        // old_panel if old_panel is exist close it
        var old_panel = this.canvas.parentNode.querySelector(".subgraph_dialog");
        if (old_panel)
            old_panel.close();
        // new panel
        var panel = this.createPanel("Subgraph Outputs", { closable: true, width: 500 });
        panel.node = node;
        panel.classList.add("subgraph_dialog");

        function inner_refresh() {
            panel.clear();
            // show currents
            if (node.outputs)
                for (let i = 0; i < node.outputs.length; ++i) {
                    var input = node.outputs[i];
                    if (input.not_subgraph_output)
                        continue;
                    var html = "<button>&#10005;</button> <span class='bullet_icon'></span><span class='name'></span><span class='type'></span>";
                    var elem = panel.addHTML(html, "subgraph_property");
                    elem.dataset["name"] = input.name;
                    elem.dataset["slot"] = i;
                    elem.querySelector(".name").innerText = input.name;
                    elem.querySelector(".type").innerText = input.type;
                    elem.querySelector("button").addEventListener("click", function (_event) {
                        node.removeOutput(Number(this.parentNode.dataset["slot"]));
                        inner_refresh();
                    });
                }
        }

        // add extra
        var html = " + <span class='label'>Name</span><input class='name'/><span class='label'>Type</span><input class='type'></input><button>+</button>";
        var elem = panel.addHTML(html, "subgraph_property extra", true);
        elem.querySelector(".name").addEventListener("keydown", function (_event) {
            if (_event.keyCode == 13) {
                addOutput.apply(this)
            }
        })
        elem.querySelector("button").addEventListener("click", function (_event) {
            addOutput.apply(this)
        });
        function addOutput() {
            var elem = this.parentNode;
            var name = elem.querySelector(".name").value;
            var type = elem.querySelector(".type").value;
            if (!name || node.findOutputSlot(name) != -1)
                return;
            if(["event","action"].indexOf(type)>-1){
                type = LiteGraph.EVENT;
            }
            node.addOutput(name, type);
            elem.querySelector(".name").value = "";
            elem.querySelector(".type").value = "";
            inner_refresh();
        }

        inner_refresh();
        this.canvas.parentNode.appendChild(panel);
        return panel;
    }

    /**
     * will close node-panel and option-panel
     * @returns void 
     */
    closePanels({ tools = true } = {}) {
        if (tools) this.tool_panel?.close();
        this.node_panel?.close?.();
        this.options_panel?.close?.();
        this.shortcuts_panel?.close?.();
        this.group_panel?.close?.();
        const doc = this.canvas?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
        doc?.querySelector("#node-panel")?.close?.();
        doc?.querySelector("#option-panel")?.close?.();
    }

    /**
     * will close .litegraph.dialog
     * @returns void
     */
    checkPanels() {
        if(!this.canvas || !this.canvas.parentNode)
            return;
        var panels = this.canvas.parentNode.querySelectorAll(".litegraph.dialog");
        for(let i = 0; i < panels.length; ++i) {
            var panel = panels[i];
            if( !panel.node )
                continue;
            // close panels of nodes that left this graph (panels have no .graph of their own)
            if( panel.node.graph !== this.graph )
                panel.close();
        }
    }

    static onMenuNodeCollapse(value, options, e, menu, node) {
        node.graph.beforeChange(/* ?*/);

        var fApplyMultiNode = function(node) {
            node.collapse();
        }

        var graphcanvas = LGraphCanvas.active_canvas;
        if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1) {
            fApplyMultiNode(node);
        }else{
            for (let i in graphcanvas.selected_nodes) {
                fApplyMultiNode(graphcanvas.selected_nodes[i]);
            }
        }

        node.graph.afterChange(/* ?*/);
    }

    static onMenuNodePin(value, options, e, menu, node) {
        node.pin();
    }

    static onMenuNodeMode(value, options, e, menu, node) {
        const validModes = node && LiteGraph.getValidNodeModes ? LiteGraph.getValidNodeModes(node) : LiteGraph.NODE_MODES.map((_, i) => i);
        LiteGraph.ContextMenu(
            LiteGraph.NODE_MODES.filter((_, i) => validModes.includes(i)),
            { event: e, callback: inner_clicked, parentMenu: menu, node: node },
        );

        function inner_clicked(v) {
            if (!node) {
                return;
            }
            var kV = Object.values(LiteGraph.NODE_MODES).indexOf(v);
            const fApplyMultiNode = (node) => {
                if (kV>=0 && LiteGraph.NODE_MODES[kV]) {
                    if (node.changeMode(kV) === false && node.mode_refusal) LGraphCanvas.active_canvas?.showExecutionNotice(node.mode_refusal);
                } else{
                    LiteGraph.log_warn("lgraphcanvas", "onMenuNodeMode", "unexpected mode", v, kV);
                    node.changeMode(LiteGraph.ALWAYS);
                }
            }

            var graphcanvas = LGraphCanvas.active_canvas;
            if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1) {
                fApplyMultiNode(node);
            }else{
                for (let i in graphcanvas.selected_nodes) {
                    fApplyMultiNode(graphcanvas.selected_nodes[i]);
                }
            }
        }

        return false;
    }

    static onMenuNodeColors(value, options, e, menu, node) {
        if (!node) {
            // ? happens ?
            // throw new Error("no node for color");
            LiteGraph.log_warn("lgraphcanvas", "onMenuNodeColors", "invalid node");
            return;
        }

        var values = [];
        values.push({
            value: null,
            content:
                "<span style='display: block; padding-left: 4px;'>No color</span>",
        });

        for (let i in LGraphCanvas.node_colors) {
            let color = LGraphCanvas.node_colors[i];
            value = {
                value: i,
                content:
                    "<span style='display: block; color: #999; padding-left: 4px; border-left: 8px solid " +
                    color.color +
                    "; background-color:" +
                    color.bgcolor +
                    "'>" +
                    i +
                    "</span>",
            };
            values.push(value);
        }
        LiteGraph.ContextMenu(values, {
            event: e,
            callback: inner_clicked,
            parentMenu: menu,
            node: node,
        });

        function inner_clicked(v) {
            if (!node) {
                LiteGraph.log_warn("lgraphcanvas", "onMenuNodeColors", "inner_clicked", "no node");
                return;
            }

            let color = v.value ? LGraphCanvas.node_colors[v.value] : null;

            const fApplyColor = (node) => {
                if (color) {
                    if (node.constructor === LiteGraph.LGraphGroup) {
                        node.color = color.groupcolor;
                    } else {
                        node.color = color.color;
                        node.bgcolor = color.bgcolor;
                    }
                } else {
                    delete node.color;
                    delete node.bgcolor;
                }
            }

            var graphcanvas = LGraphCanvas.active_canvas;
            if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1) {
                fApplyColor(node);
            }else{
                for (let i in graphcanvas.selected_nodes) {
                    fApplyColor(graphcanvas.selected_nodes[i]);
                }
            }
            node.setDirtyCanvas(true, true);
        }

        return false;
    }

    static onMenuNodeShapes(value, options, e, menu, node) {
        if (!node) {
            // ? happens ?
            // throw new Error("no node passed");
            LiteGraph.log_warn("lgraphcanvas", "onMenuNodeShapes", "invalid node");
            return;
        }

        LiteGraph.ContextMenu(LiteGraph.VALID_SHAPES, {
            event: e,
            callback: inner_clicked,
            parentMenu: menu,
            node: node,
        });

        function inner_clicked(v) {
            if (!node) {
                LiteGraph.log_warn("lgraphcanvas", "onMenuNodeShapes", "inner_clicked", "no node");
                return;
            }
            node.graph.beforeChange(/* ?*/); // node

            const fApplyMultiNode = (node) => {
                node.shape = v;
            }

            var graphcanvas = LGraphCanvas.active_canvas;
            if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1) {
                fApplyMultiNode(node);
            }else{
                for (let i in graphcanvas.selected_nodes) {
                    fApplyMultiNode(graphcanvas.selected_nodes[i]);
                }
            }

            node.graph.afterChange(/* ?*/); // node
            node.setDirtyCanvas(true);
        }

        return false;
    }

    static onMenuNodeRemove(value, options, e, menu, node) {
        if (!node) {
            // ? happens ?
            // throw new Error("no node passed");
            LiteGraph.log_warn("lgraphcanvas", "onMenuNodeShapes", "invalid node");
            return;
        }

        var graph = node.graph;
        graph.beforeChange();

        const fApplyMultiNode = (node) => {
            if (node.removable === false) {
                return;
            }
            graph.remove(node);
        }

        var graphcanvas = LGraphCanvas.active_canvas;
        if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1) {
            fApplyMultiNode(node);
        }else{
            for (let i in graphcanvas.selected_nodes) {
                fApplyMultiNode(graphcanvas.selected_nodes[i]);
            }
        }

        graph.afterChange();
        node.setDirtyCanvas(true, true);
    }

    static onMenuNodeToSubgraph(value, options, e, menu, node) {
        var graph = node.graph;
        var graphcanvas = LGraphCanvas.active_canvas;
        if(!graphcanvas){
            // ? happens ?
            // throw new Error("no graph");
            LiteGraph.log_warn("lgraphcanvas", "onMenuNodeToSubgraph", "graphcanvas invalid");
            return;
        }

        var nodes_list = Object.values( graphcanvas.selected_nodes || {} );
        if( !nodes_list.length )
            nodes_list = [ node ];

        // one undo step; nothing is left behind if the conversion fails (rollback)
        var subgraph_node = graph.convertToSubgraph( nodes_list );

        graphcanvas.deselectAllNodes();
        if (subgraph_node) graphcanvas.selectNodes([subgraph_node]);
        graphcanvas.setDirty(true, true);
    }

    static onMenuNodeClone(value, options, e, menu, node) {

        node.graph.beforeChange();

        var newSelected = {};

        const fApplyMultiNode = (node) => {
            if (node.clonable === false) {
                return;
            }
            var newnode = node.clone();
            if (!newnode) {
                return;
            }
            newnode.pos = [node.pos[0] + 5, node.pos[1] + 5];
            if (!node.graph.add(newnode)) return;
            newSelected[newnode.id] = newnode;
        }

        var graphcanvas = LGraphCanvas.active_canvas;
        if (!graphcanvas.selected_nodes || Object.keys(graphcanvas.selected_nodes).length <= 1) {
            fApplyMultiNode(node);
        }else{
            for (let i in graphcanvas.selected_nodes) {
                fApplyMultiNode(graphcanvas.selected_nodes[i]);
            }
        }

        if(Object.keys(newSelected).length) {
            graphcanvas.selectNodes(newSelected);
        }

        node.graph.afterChange();

        node.setDirtyCanvas(true, true);
    }

    getCanvasMenuOptions() {
        var options = null;
        var that = this;
        let r = this.processCallbackHandlers("getMenuOptions",{
            def_cb: this.getMenuOptions
        });
        if(CallbackHandler.is(r, true)){
            // managed
        } else {

            options = [
                {
                    id: "canvas.add-node",
                    content: "Add Node",
                    has_submenu: true,
                    callback: LGraphCanvas.onMenuAdd,
                },
                {
                    id: "canvas.search",
                    content: "Search",
                    has_submenu: false,
                    callback: (_value, options, event) => that.showSearchBox(options.event ?? event),
                },
                { id: "canvas.add-group", content: "Add Group", callback: LGraphCanvas.onGroupAdd },
                { id: "canvas.insert-subgraph", content: "Insert subgraph", has_submenu: true, callback: LGraphCanvas.onMenuInsertSubgraph },
                // { content: "Arrange", callback: that.graph.arrange },
                // {content:"Collapse All", callback: LGraphCanvas.onMenuCollapseAll }
            ];
            // graph info: the document's execution model and the canvas options (LiteGraph.showCanvasOptions)
            if (LiteGraph.showCanvasOptions) {
                options.push({ id: "canvas.options", content: "Options", callback: () => this.showShowGraphOptionsPanel() });
            }

            if (this.live_mode) {
                options.push({ id: "canvas.live-visibility", content: (this.live_edit_visibility ? "✓ " : "") + "Edit Live visibility", callback: () => {
                    this.live_edit_visibility = !this.live_edit_visibility;
                    this.setDirty(true, true);
                } });
            }

            options.push({ id: "canvas.shortcuts", content: "Keyboard Shortcuts", callback: () =>
                LiteGraph.commands.execute("litegraph.canvas.shortcuts", LiteGraph.commands.contextFor(this, { source: "menu" })) });

            if (this.selectedItems.some(item => !(item instanceof LiteGraph.LLink))) {
                options.push({ id: "canvas.group-selected", content: "Group selected", callback: () => this.groupSelected() });
            }
            const selected_nodes = Object.values(this.selected_nodes);
            if (selected_nodes.length) {
                options.push({
                    id: "canvas.convert-to-subgraph",
                    content: "Convert selection to subgraph",
                    callback: () => {
                        const subgraph_node = this.graph.convertToSubgraph(selected_nodes);
                        this.deselectAllNodes();
                        if (subgraph_node) this.selectNodes([subgraph_node]);
                    },
                });
            }

            if (!this.read_only && Object.values(this.selected_nodes).filter(n => !LiteGraph.isPositionLocked(n)).length > 1) {
                options.push({
                    id: "canvas.align",
                    content: "Align",
                    has_submenu: true,
                    callback: (v, o, e, menu) => LGraphCanvas.onGroupAlign(v, o, e, menu, this),
                })
            }

            if (this._graph_stack && this._graph_stack.length > 0) {
                options.push(null, {
                    id: "canvas.close-subgraph",
                    content: "Close subgraph",
                    callback: this.closeSubgraph.bind(this),
                });
            }
        }

        r = this.processCallbackHandlers("getExtraMenuOptions",{
            def_cb: this.getExtraMenuOptions
        }, this, options);
        const extra = CallbackHandler.objectOf(r);
        if (extra !== undefined) options = options.concat(extra);

        // extension contributions (LiteGraph.menus.register("canvas", ...))
        if (options) LiteGraph.menus?.contribute("canvas", LiteGraph.commands.contextFor(this), options);
        return options;
    }

    // called by processContextMenu to extract the menu list
    /**
     * Whether a node is drawn in Live mode: its own choice (`node.flags.live`, saved with the
     * document), else its class's `static live`, else the legacy rule (it draws content:
     * onDrawForeground or onDrawBackground).
     */
    isNodeShownLive(node) {
        if (typeof node?.flags?.live === "boolean") return node.flags.live;
        const shows = this._liveShows();
        if (shows === "marked") return false;
        if (typeof node?.constructor?.live === "boolean" && this._liveClassDefaults()) return node.constructor.live;
        return !!(node?.onDrawBackground || node?.onDrawForeground) || (shows === "controls" && this.hasLiveControl(node));
    }

    /** setting `LiteGraph.Canvas.LiveShow`: what shows in Live mode without a choice of its own */
    _liveShows() {
        return LiteGraph.settings?.get("LiteGraph.Canvas.LiveShow") ?? "controls";
    }

    /**
     * Whether a node has something to operate on its face: a visible widget that is neither the
     * editor of an input socket (a setting of a node in the middle of the graph) nor driven by a wire.
     */
    hasLiveControl(node) {
        if (!node?.widgets?.length) return false;
        for (const widget of node.widgets) {
            if (!widget || widget.disabled || widget.options?.collapsedOnly || !isCanvasWidgetVisible(node, widget)) continue;
            if (node._effectiveWidgetInput?.(widget) || node.isWidgetLinked?.(widget) || node.isOutputWidgetReadOnly?.(widget)) continue;
            return true;
        }
        return false;
    }

    /** setting `LiteGraph.Canvas.LiveClassDefaults`: node types' `static live` applies */
    _liveClassDefaults() {
        return LiteGraph.settings?.get("LiteGraph.Canvas.LiveClassDefaults") !== false;
    }

    /** a node shown on purpose, or with a control, is drawn whole in Live mode (title, widgets); other content nodes draw only their content */
    liveDrawsWholeNode(node) {
        return this.isNodeShownLive(node) && ((node.flags?.live !== false && this._liveShows() === "controls" && this.hasLiveControl(node)) || node.flags?.live === true || (node.constructor?.live === true && node.flags?.live !== false && this._liveClassDefaults()));
    }

    /** shows or hides nodes in Live mode (one undo step); `shown` defaults to the opposite of the first node */
    setNodesShownLive(nodes, shown = !this.isNodeShownLive(nodes[0])) {
        const graph = this.graph;
        if (!graph || !nodes?.length) return;
        graph.transact(shown ? "Show in Live mode" : "Hide in Live mode", () => {
            for (const node of nodes) {
                node.flags ??= {};
                node.flags.live = shown;
            }
            graph.onGraphChanged?.({ action: "nodeLive" });
        });
        this.setDirty(true, true);
    }

    getNodeMenuOptions(node) {
        var options = null;

        let r = node.processCallbackHandlers("getMenuOptions",{
            def_cb: node.getMenuOptions
        }, this);
        options = CallbackHandler.objectOf(r, options);
        const standard = options === null;
        const slotActions = [];
        if (standard) {
            options = [
                { id: "node.rename", content: "Rename", callback: (_item, _opts, event) => this.renameNodes([node], event) },
                { id: "node.details", content: "Details", callback: () => { this.openNodePanel(node); } },
                { id: "node.collapse", content: node.flags?.collapsed ? "Expand" : "Collapse", callback: LGraphCanvas.onMenuNodeCollapse },
                { id: "node.properties", content: "Properties", has_submenu: true, callback: LGraphCanvas.onShowMenuNodeProperties },
                { id: "node.mode", content: "Mode", has_submenu: true, callback: LGraphCanvas.onMenuNodeMode },
                { id: "node.live", content: (this.isNodeShownLive(node) ? "✓ " : "") + "Show in Live mode", callback: () => {
                    const nodes = node.is_selected ? Object.values(this.selected_nodes ?? {}) : [node];
                    this.setNodesShownLive(nodes.length ? nodes : [node], !this.isNodeShownLive(node));
                } },
                null,
            ];
            slotActions.push(
                { id: "node.optional-inputs", content: "Optional inputs", has_submenu: true, callback: LGraphCanvas.showMenuNodeOptionalInputs },
                { id: "node.optional-outputs", content: "Optional outputs", has_submenu: true, callback: LGraphCanvas.showMenuNodeOptionalOutputs },
            );
        }
        if (!standard && !options.some((entry) => entry?.id === "node.details" || entry?.content === "Details")) {
            options = [...options, { id: "node.details", content: "Details", callback: () => { this.openNodePanel(node); } }];
        }
        const slotMenu = standard ? slotActions : options;
        slotMenu.push({ id: "node.input-widgets", content: "Automatic input widgets", submenu: {
            options: [["Show", true], ["Hide", false], ["Use default", undefined]].map(([content, value]) => ({
                content,
                callback: () => this.setSelectedInputWidgetVisibility(node, value),
            })),
        } });
        slotMenu.push(this.getExecutionSlotMenu(node));
        if (node.constructor.allowCustomInputs === true) slotMenu.push({ id: "node.create-input", content: "Create input", callback: (_value, _options, event) => this.showNewSlotMenu(node, true, event) });
        if (node.canCreateCustomOutputs?.()) slotMenu.push({ id: "node.create-output", content: "Create output", callback: (_value, _options, event) => this.showNewSlotMenu(node, false, event) });
        const valueOptions = [...Object.keys(node.properties ?? {}).map((name) => ({
            content: LGraphCanvas.escapeHTML(name),
            submenu: { options: this.getValueExposureOptions(node, name) },
        }))];
        for (const widget of node.widgets ?? []) {
            if (widget?.type === "button" || widget?.options?.property) continue;
            valueOptions.push({ content: LGraphCanvas.escapeHTML(widget.name), submenu: { options: this.getValueExposureOptions(node, widget.name, widget) } });
        }
        if (Object.keys(node.properties ?? {}).length) slotMenu.push({ id: "node.expose-all", content: "Expose all properties", submenu: { options: this.getBulkExposureOptions(node) } });
        if (valueOptions.length) slotMenu.push({ id: "node.expose-value", content: "Expose value", submenu: { options: valueOptions } });
        if (standard) {
            options.push({ id: "node.slots", content: "Slots and widgets", submenu: { options: slotActions, extra: node } });
            const appearance = [
                { id: "node.pin", content: "Pin", callback: LGraphCanvas.onMenuNodePin },
                { id: "node.colors", content: "Colors", has_submenu: true, callback: LGraphCanvas.onMenuNodeColors },
                { id: "node.shapes", content: "Shapes", has_submenu: true, callback: LGraphCanvas.onMenuNodeShapes },
                { id: "node.tooltip", content: "Edit tooltip…", callback: (_item, _opts, event) => this.editNodeTooltip(node, event) },
            ];
            appearance.push({ id: "node.collapsed-show", content: "When collapsed, show", submenu: {
                options: LGraphCanvas.COLLAPSED_CHOICES.map(([content, value]) => ({
                    content: (node.flags?.collapsed_show === value ? "✓ " : "") + content,
                    callback: () => this.setNodesCollapsedShow(Object.values(this.selected_nodes).includes(node) ? Object.values(this.selected_nodes) : [node], value),
                })),
            } });
            if (node.resizable !== false) {
                appearance.push({ id: "node.resize", content: "Resize", callback: LGraphCanvas.onMenuResizeNode });
                const own = node.flags?.resize_limit;
                appearance.push({ id: "node.resize-limit", content: "Smallest size", submenu: {
                    options: [["Use default", undefined], ["Any size", "free"], ["Keep sockets visible", "slots"], ["Keep all content visible", "content"]].map(([content, value]) => ({
                        content: (own === value ? "✓ " : "") + content,
                        callback: () => this.setNodesResizeLimit(Object.values(this.selected_nodes).includes(node) ? Object.values(this.selected_nodes) : [node], value),
                    })),
                } });
            }
            options.push({ id: "node.appearance", content: "Appearance", submenu: { options: appearance, extra: node } });
        }

        r = node.processCallbackHandlers("getExtraMenuOptions",{
            def_cb: node.getExtraMenuOptions
        }, this, options);
        // an array, or {return_value: array}; a non-array return_value is reported
        const extra = CallbackHandler.objectOf(r, undefined, true);
        if (extra !== undefined) {
            if (extra.length) options = options.concat(extra);
            else if (extra !== r) LiteGraph.log_warn("getExtraMenuOptions", "not array", extra);
        }

        for (const upgrade of node.constructor.upgrades ?? []) {
            if (!upgrade.applies(node)) continue;
            options.push({ id: "node.upgrade", content: `Upgrade: ${upgrade.title}`, title: upgrade.description, callback: () => {
                node.graph?.upgradeNodes({ filter: (target, entry) => target === node && entry === upgrade, deep: false });
                this.setDirty(true, true);
            } });
        }
        if (node.clonable !== false) {
            options.push({
                id: "node.clone",
                content: "Clone",
                callback: LGraphCanvas.onMenuNodeClone,
            });
        }
        // the selection (or this node) becomes one subgraph node, one undo step
        options.push({
            id: "node.to-subgraph",
            content: "Convert to subgraph",
            callback: LGraphCanvas.onMenuNodeToSubgraph,
        });
        // inside a subgraph: show a widget on the subgraph node (promote), or stop showing it
        const host = this.graph?._subgraph_node;
        if (host?.promoteWidget && node.widgets?.length && node.type !== "graph/input" && node.type !== "graph/output") {
            for (const widget of node.widgets) {
                if (!widget?.name || widget.type === "button") continue;
                const promoted = host.isWidgetPromoted(node, widget.name);
                options.push({
                    id: "node.promote-widget",
                    widget: widget.name,
                    content: `${promoted ? "Unpromote" : "Promote"} widget "${widget.name}"`,
                    callback: () => {
                        if (promoted) host.unpromoteWidget(node, widget.name); else host.promoteWidget(node, widget.name);
                        this.setDirty(true, true);
                    },
                });
            }
        }
        if (!this.read_only && !LiteGraph.isPositionLocked(node) && Object.values(this.selected_nodes).filter(n => !LiteGraph.isPositionLocked(n)).length > 1) {
            options.push({
                id: "node.align",
                content: "Align Selected To",
                has_submenu: true,
                callback: (v, o, e, menu) => LGraphCanvas.onNodeAlign(v, o, e, menu, node, this),
            })
        }

        options.push(null, {
            id: "node.remove",
            content: "Remove",
            disabled: !(node.removable !== false && !node.block_delete ),
            callback: LGraphCanvas.onMenuNodeRemove,
        });

        if (node.graph) {
            node.graph.processCallbackHandlers("onGetNodeMenuOptions",{
                def_cb: node.graph.onGetNodeMenuOptions
            }, options, node);
        }

        // extension contributions (LiteGraph.menus.register("node", ...))
        LiteGraph.menus?.contribute("node", LiteGraph.commands.contextFor(this, { node }), options);
        return options;
    }

    /** choices for what a collapsed node shows; undefined follows the setting */
    static COLLAPSED_CHOICES = [["Use default", undefined], ["Automatic", "auto"], ["Title", "title"], ["Value", "value"], ["Title and value", "title-value"], ["Editor", "editor"]];

    /** what nodes show while collapsed (`flags.collapsed_show`); one undo step */
    setNodesCollapsedShow(nodes, shows) {
        const graph = this.graph;
        if (this.read_only || !graph || !nodes?.length) return;
        graph.transact("Collapsed display", () => {
            for (const node of nodes) {
                node.flags ??= {};
                if (shows === undefined) delete node.flags.collapsed_show;
                else node.flags.collapsed_show = shows;
            }
            graph.onGraphChanged?.({ action: "nodeCollapsedShow" });
        });
        this.setDirty(true, true);
    }

    /** how small nodes can be made by hand (`free`, `slots`, `content`, or undefined for the setting); grows those below it; one undo step */
    setNodesResizeLimit(nodes, limit) {
        const graph = this.graph;
        if (this.read_only || !graph || !nodes?.length) return;
        graph.transact("Smallest size", () => {
            for (const node of nodes) {
                node.flags ??= {};
                if (limit === undefined) delete node.flags.resize_limit;
                else node.flags.resize_limit = limit;
                const min = node.getMinResize?.();
                if (min && !node.flags.collapsed) node.setSize([Math.max(min[0], node.size[0]), Math.max(min[1], node.size[1])]);
            }
            graph.onGraphChanged?.({ action: "nodeResizeLimit" });
        });
        this.setDirty(true, true);
    }

    setSelectedInputWidgetVisibility(node, visible) {
        const graph = this.graph;
        if (this.read_only || !graph || node.graph !== graph) return;
        const targets = this.selected_nodes?.[node.id] ? Object.values(this.selected_nodes) : [node];
        const changes = targets.filter((target) => target.graph === graph && target.flags.autoInputWidgets !== visible);
        if (!changes.length) return;
        graph.transact("inputWidgetVisibility", () => {
            for (const target of changes) {
                if (visible === undefined) delete target.flags.autoInputWidgets;
                else target.flags.autoInputWidgets = visible;
                target.refreshAutoInputWidgets();
            }
            graph.onGraphChanged({ action: "inputWidgetVisibility" });
        });
        this.setDirty(true, true);
    }

    editSlotBinding(node, edit) {
        const graph = node.graph;
        if (!graph || graph !== this.graph) return;
        graph.transact("editSlotBinding", () => {
            if (!edit()) {
                this.showExecutionNotice("This value cannot be bound to the selected slot or property.");
                return;
            }
            node.setDirtyCanvas(true, true);
            graph.onGraphChanged({ action: "editSlotBinding" });
        });
    }

    getBulkExposureOptions(node) {
        const names = Object.keys(node.properties ?? {}).filter((name) => !node.getPropertyInfo(name)?.hidden);
        return ["Inputs", "Outputs", "Widgets"].map((label, side) => {
            const actions = names.map((name) => ({ name, action: this.getValueExposureOptions(node, name)[side] }));
            const eligible = actions.filter(({ action }) => !action.disabled && !action.exposed).map(({ name }) => name);
            const removable = actions.filter(({ action }) => !action.disabled && action.exposed).map(({ action }) => action);
            const refused = side === 1 && !node.canCreateCustomOutputs?.();
            // everything is exposed: the same button takes it back
            if (!eligible.length && removable.length) {
                return {
                    content: "Remove " + label.toLowerCase(),
                    className: ["lg-bind-input", "lg-bind-output", "lg-bind-widget"][side] + " lg-bind-active",
                    tooltip: "Remove the " + label.toLowerCase() + " added for properties",
                    disabled: false,
                    callback: () => this.editSlotBinding(node, () => removable.map((action) => action.remove()).some(Boolean)),
                };
            }
            return {
                content: label,
                className: ["lg-bind-input", "lg-bind-output", "lg-bind-widget"][side],
                tooltip: refused ? LGraphCanvas.CUSTOM_OUTPUTS_OFF : "Expose all eligible properties as " + label.toLowerCase(),
                disabled: !eligible.length,
                callback: () => this.editSlotBinding(node, () => {
                    let changed = false;
                    for (const name of eligible) {
                        const result = side === 2 ? node.bindPropertyWidget(name) : node.exposeSlotValue(side === 0, name);
                        if (result) changed = true;
                    }
                    if (changed) node.autoSize(true);
                    return changed;
                }),
            };
        });
    }

    getValueExposureOptions(node, name, widget) {
        if (widget?.type === "button") return [];
        const property = widget?.options?.property ?? (!widget ? name : null);
        const info = property ? node.getPropertyInfo(property) : null;
        const boundWidget = widget ?? node.widgets?.find((item) => item.options?.property === property);
        const actions = [true, false].map((input) => {
            const side = input ? "input" : "output";
            const attached = node.getExposedSlot(input, name, boundWidget);
            if (attached?.removable) {
                const remove = () => node.unexposeSlotValue(input, name, boundWidget);
                return {
                    content: "Remove " + side,
                    className: `lg-bind-${side} lg-bind-active`,
                    tooltip: `Remove this ${side}` + (attached.link != null || attached.links?.length ? " and its links" : ""),
                    disabled: false,
                    exposed: true,
                    remove,
                    callback: () => this.editSlotBinding(node, remove),
                };
            }
            const refused = !input && !attached && !node.canCreateCustomOutputs?.();
            return {
                content: input ? "Input" : "Output",
                className: `lg-bind-${side}${attached ? " lg-bind-active" : ""}`,
                tooltip: attached ? `This ${side} is part of the node` : refused ? LGraphCanvas.CUSTOM_OUTPUTS_OFF : "Expose as " + side,
                disabled: !!attached || refused || (input ? !!(info?.readonly || info?.prevent_input_bind) : !!info?.prevent_output_bind),
                callback: () => this.editSlotBinding(node, () => node.exposeSlotValue(input, name, widget)),
            };
        });
        if (!widget) {
            const attached = !!node.widgets?.some((item) => item.options?.property === name);
            const remove = () => node.removePropertyWidget(name);
            if (attached && node.isPropertyWidgetRemovable(name)) actions.push({
                content: "Remove widget",
                className: "lg-bind-widget lg-bind-active",
                tooltip: "Remove this widget; the property keeps its value",
                disabled: false,
                exposed: true,
                remove,
                callback: () => this.editSlotBinding(node, remove),
            });
            else actions.push({
                content: "Widget",
                className: `lg-bind-widget${attached ? " lg-bind-active" : ""}`,
                tooltip: attached ? "This widget is part of the node" : "Show a widget for this property",
                disabled: attached || !!info?.readonly || !node.getSlotWidgetType(info?.widget ?? info?.type),
                callback: () => this.editSlotBinding(node, () => {
                    const bound = node.bindPropertyWidget(name);
                    if (bound) node.autoSize(true); // room for its row
                    return bound;
                }),
            });
        } else if (!property) {
            actions.push({
                content: "Property…",
                className: "lg-bind-property",
                tooltip: "Bind this widget to a property",
                callback: (...args) => this.prompt("Property name", name, (text) => {
                    this.editSlotBinding(node, () => node.bindPropertyWidget(text.trim(), widget));
                }, args[2] ?? args[0]),
            });
        }
        return actions;
    }

    getSlotWidgetMenu(node, input, index) {
        const slot = (input ? node.inputs : node.outputs)?.[index];
        if (!slot) return [];
        const widget = node.getWidgetFromSlot(slot);
        if (!widget) {
            // inputs get editors; outputs only when they are the user's own and custom outputs are allowed
            if (!input && !(node.isCustomOutput(slot) && node.canCreateCustomOutputs?.())) return [];
            if (slot.type === LiteGraph.EVENT) return input ? [] : [{
                content: "Add button",
                className: "lg-bind-widget",
                tooltip: "A button that fires this event output",
                callback: () => this.editSlotBinding(node, () => node.attachSlotWidget(false, index)),
            }];
            return node.getSlotWidgetType(slot.type) ? [{
                content: "Add typed widget",
                className: "lg-bind-widget",
                tooltip: "Show an editor for this socket's value",
                callback: () => this.editSlotBinding(node, () => node.attachSlotWidget(input, index)),
            }] : [];
        }
        return [
            ["value", "Show widget value"],
            ["hide-connected", "Hide widget when connected"],
            ["hide-unconnected", "Hide widget when unconnected"],
        ].map(([value, content]) => ({
            content,
            className: `lg-bind-widget${(slot.widget.visibility ?? "value") === value ? " lg-bind-active" : ""}`,
            disabled: (slot.widget.visibility ?? "value") === value,
            callback: () => this.editSlotBinding(node, () => {
                slot.widget.visibility = value;
                node.autoSize();
                return true;
            }),
        }));
    }

    showNewSlotMenu(node, input, event) {
        if (input ? node.constructor.allowCustomInputs !== true : !node.canCreateCustomOutputs?.()) {
            if (!input) this.showExecutionNotice(LGraphCanvas.CUSTOM_OUTPUTS_OFF);
            return;
        }
        const side = input ? "input" : "output";
        const types = ["number", "boolean", "string", "color", "vec2", "vec3", "vec4", "array", "object", "event"];
        LiteGraph.ContextMenu(types.map((type) => ({
            content: type,
            callback: (_entry, _options, click) => {
                this.prompt(`New ${side} name`, "", (text) => {
                    const name = text.trim();
                    const find = input ? node.findInputSlot.bind(node) : node.findOutputSlot.bind(node);
                    if (!name || find(name) >= 0) {
                        this.showExecutionNotice(`Use a new, non-empty ${side} name.`);
                        return;
                    }
                    this.editSlotBinding(node, () => {
                        const add = input ? node.addInput.bind(node) : node.addOutput.bind(node);
                        add(name, type === "event" ? LiteGraph.EVENT : type, { removable: true, ...(input ? {} : { custom: true }) });
                        // a custom output's widget is its value (a button for an event output)
                        if (!input || type !== "event") node.attachSlotWidget(input, find(name));
                        return true;
                    });
                }, click);
            },
        })), { event, title: `New ${side} type` }, this.getCanvasWindow());
    }

    getExecutionSlotMenu(node) {
        const change = (edit) => () => {
            if (!node.graph || node.graph !== this.graph) return;
            node.graph.transact("executionSlots", () => {
                edit();
                node.autoSize(true);
                node.graph.onGraphChanged({ action: "executionSlots" });
                node.setDirtyCanvas(true, true);
            });
        };
        const slotEntry = (name, input) => {
            const index = input ? node.findInputSlot(name) : node.findOutputSlot(name);
            const slot = (input ? node.inputs : node.outputs)?.[index];
            const dedicated = LiteGraph.LGraphNode.isExecSlot(slot);
            return {
                content: `${dedicated ? "Remove" : "Add"} ${name}`,
                disabled: !!slot && !dedicated,
                callback: change(() => {
                    if (dedicated) {
                        if (input) node.removeInput(index);
                        else node.removeOutput(index);
                    } else if (input) node.addOnTriggerInput();
                    else node.addOnExecutedOutput();
                }),
            };
        };
        const placement = [
            [null, "Use editor default"],
            ["title", "Title"],
            ["rows", "Slot rows"],
            ["edges", "Node edges"],
        ].map(([layout, label]) => ({
            content: `${(node.exec_slot_layout ?? null) === layout ? "✓ " : ""}${label}`,
            callback: change(() => { node.exec_slot_layout = layout; }),
        }));
        return {
            id: "node.execution-slots",
            content: "Execution slots",
            has_submenu: true,
            submenu: {
                options: [
                    slotEntry("onTrigger", true),
                    slotEntry("onExecuted", false),
                    null,
                    { content: "Placement", has_submenu: true, submenu: { options: placement } },
                ],
            },
        };
    }

    getGroupMenuOptions(group) {
        const canvas = this;
        const modes = LiteGraph.NODE_MODES.map((name, mode) => ({ content: name, mode }))
            .filter((entry) => entry.content);
        var o = [
            { content: "Edit group…", callback: (item, options, e) => canvas.openGroupPanel(group) },
            { content: "Title", callback: LGraphCanvas.onShowNodeInfoEditor },
            {
                content: "Fit to contents",
                disabled: LiteGraph.isPositionLocked(group),
                callback: () => {
                    if (!group?.graph || LiteGraph.isPositionLocked(group)) return;
                    group.graph.transact("groupFit", () => {
                        group.fitToContents();
                        group.graph.onGraphChanged({ action: "groupFit" });
                    });
                    canvas.setDirty(true, true);
                },
            },
            {
                content: "Mode for all nodes",
                has_submenu: true,
                submenu: {
                    options: modes,
                    callback: entry => canvas._applyGroupMode(group, entry.mode),
                },
            },
            ...(group?.extra_fields?.litegraphNodeModes?.length ? [{
                content: "Restore previous node modes",
                callback: () => canvas._applyGroupMode(group),
            }] : []),
            {
                content: "Color",
                has_submenu: true,
                callback: LGraphCanvas.onMenuNodeColors,
            },
            {
                content: "Font size",
                property: "font_size",
                type: "Number",
                callback: LGraphCanvas.onShowNodeInfoEditor,
            },
            null,
            {
                content: "Remove group",
                callback: () => {
                    if (canvas.read_only || !group?.graph || group.graph !== canvas.graph || group.removable === false) return;
                    canvas.deselectItem(group);
                    group.graph.transact("groupRemove", () => group.graph.remove(group));
                },
            },
        ];

        LiteGraph.menus?.contribute("group", LiteGraph.commands.contextFor(this, { group }), o);
        return o;
    }

    processContextMenu(node, event, { full = false } = {}) {
        // a node's menu edits it directly; on a graph the host keeps read-only it does not open
        if (node && LiteGraph.profiles?.active && !LiteGraph.profiles.permits("edit", this.graph, { canvas: this })) return;
        var that = this;
        var canvas = LGraphCanvas.active_canvas;
        var ref_window = canvas.getCanvasWindow();

        // a right click on a link's centre marker opens the same menu as a left click
        const link = !node && !this.read_only && Number.isFinite(event?.canvasX) ? this.getLinkCenterOnPos(event.canvasX, event.canvasY, 6) : null;
        if (link) return this.showLinkMenu(link, event);
        // extensions first (addContextMenuHandler: the reroute extension's wire menu)
        const hit = !node && !this.read_only && Number.isFinite(event?.canvasX) && this._hooks?.contextMenu?.length ? this.hitTest(event.canvasX, event.canvasY) : null;
        if (hit && this._runHooks("contextMenu", (h) => h.handler(hit, event))) return;
        // a right click on a reroute opens the menu of the link through it (LiteGraph.Canvas.Reroute.Menu)
        const reroute = !node && !this.read_only && Number.isFinite(event?.canvasX) && this.graph?.reroutes?.size &&
            LiteGraph.settings?.get?.("LiteGraph.Canvas.Reroute.Menu") !== false
            ? this.graph.getRerouteOnPos(event.canvasX, event.canvasY, this._rerouteHitRadius(), this._hiddenReroutes) : null;
        if (reroute) return this.showRerouteMenu(reroute, event);

        var menu_info = null;
        var options = {
            event: event,
            callback: inner_option_clicked,
            extra: node,
        };

        if(node)
            options.title = node.type;

        // check if mouse is in input
        var slot = null;
        if (node) {
            slot = node.getSlotInPosition(event.canvasX, event.canvasY, this._slotHitMargin(event));
            LGraphCanvas.active_node = node;
        }

        if (slot) {
            // on slot
            menu_info = [];
            let r = node.processCallbackHandlers("getSlotMenuOptions",{
                def_cb: node.getSlotMenuOptions
            }, slot);
            const custom = CallbackHandler.objectOf(r);
            if (custom !== undefined) {
                menu_info = custom;
            } else {
                if (LiteGraph.canSetSlotsLabels) {
                    menu_info.push({ content: "Set Label", slot: slot });
                }
                var _slot = slot.input || slot.output;
                if (_slot.nameLocked===false || LiteGraph.canRenameSlots) {
                    menu_info.push({ content: "Rename Slot", slot: slot });
                }
                if (slot?.output?.links?.length || slot.input?.link) {
                    menu_info.push({ content: "Disconnect Links", slot: slot });
                }
                if (_slot.removable || LiteGraph.canRemoveSlots) {
                    menu_info.push(_slot.locked
                        ? "Cannot remove"
                        : { content: "Remove Slot", slot: slot });
                }
            }
            if (custom === undefined) {
                const extras = LiteGraph.menus?.collect("slot", LiteGraph.commands.contextFor(this, { node, slot })) ?? [];
                if (extras.length) menu_info.push(...extras);
                const widgetOptions = this.getSlotWidgetMenu(node, !!slot.input, slot.slot);
                if (widgetOptions.length) menu_info = [...menu_info, { content: "Slot widget", submenu: { options: widgetOptions } }];
                const connected = this._slotInsertionLinks(slot);
                if (connected.length) {
                    menu_info = [...menu_info, {
                        content: "Insert Node",
                        callback: (_value, _options, click) => {
                            // Let the slot menu close before focusing the node picker.
                            queueMicrotask(() => this._showSlotInsertion(connected, click));
                        },
                    }];
                }
            }
            if (!menu_info) return;
            var slotOb = slot.input || slot.output;
            if (slotOb.label_icon) {
                const escape = (value) => String(value).replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]);
                menu_info.unshift({ content: `${escape(slotOb.name)} · ${escape(slotOb.type || "*")}`, disabled: true }, null);
            }
            options.title = slotOb.type || "*";
            if (slotOb.type == LiteGraph.ACTION) {
                options.title = "Action";
                if(LiteGraph.allow_action_widget_button){
                    menu_info.push({ content: "Toggle widget", callback: ()=>{ node.toggleActionWidget(slotOb.name, slot); } });
                }
            } else if (slotOb.type == LiteGraph.EVENT) {
                options.title = "Event";
            }
        } else if (!full && this.isNodePinMenuEvent(node, event)) {
            // on the pin (or the title, with LiteGraph.Node.TitleQuickMenu): the quick menu
            menu_info = this.getNodePinMenuOptions(node);
            options.title = node.title || node.type;
        } else {
            if (node) {
                // on node
                menu_info = this.getNodeMenuOptions(node);
            } else {
                menu_info = this.getCanvasMenuOptions();
                var group = this.graph.getGroupOnPos(
                    event.canvasX,
                    event.canvasY,
                );
                if (group) {
                    // on group: its entries first (LiteGraph.Group.MenuPosition "top"), or after the canvas entries
                    const groupEntries = [
                        {
                            content: "Edit Group",
                            has_submenu: true,
                            submenu: {
                                title: "Group",
                                extra: group,
                                options: this.getGroupMenuOptions(group),
                            },
                        },
                        {
                            content: "Select nodes",
                            callback: () => {
                                group.recomputeInsideNodes();
                                this.selectNodes(group._nodes);
                            },
                        },
                    ];
                    if (this._groupSetting("MenuPosition", "top") === "bottom") menu_info.push(null, ...groupEntries);
                    else menu_info.unshift(...groupEntries, null);
                }
            }
        }

        // show menu
        if (!menu_info) {
            return;
        }

        LiteGraph.ContextMenu(menu_info, options, ref_window);

        function inner_option_clicked(v, options) {
            if (!v) {
                return;
            }
            let info;

            if (v.content == "Remove Slot") {
                info = v.slot;
                node.graph.beforeChange();
                that.editSlotBinding(node, () => {
                    if (info.input) node.removeInput(info.slot);
                    else if (info.output) node.removeOutput(info.slot);
                    return true;
                });
                node.graph.afterChange();
                return;
            } else if (v.content == "Disconnect Links") {
                info = v.slot;
                node.graph.beforeChange();
                if (info.output) {
                    node.disconnectOutput(info.slot);
                } else if (info.input) {
                    node.disconnectInput(info.slot);
                }
                node.graph.afterChange();
                return;
            } else if (v.content == "Rename Slot" || v.content == "Rename Label") {
                const field = v.content == "Rename Slot" ? "name" : "label";
                const slot_info = v.slot.input ? node.getInputInfo(v.slot.slot) : node.getOutputInfo(v.slot.slot);
                that.prompt(field === "name" ? "Name" : "Label", slot_info?.[field] || "", (text) => {
                    if (!text || !slot_info) return;
                    node.graph.beforeChange();
                    slot_info[field] = text;
                    that.setDirty(true);
                    node.graph.afterChange();
                }, options.event, { type: "string", multiline: false });
            }
            // if(v.callback)
            //	return v.callback.call(that, node, options, e, menu, that, event );
        }
    }



    static DEFAULT_BACKGROUND_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAQBJREFUeNrs1rEKwjAUhlETUkj3vP9rdmr1Ysammk2w5wdxuLgcMHyptfawuZX4pJSWZTnfnu/lnIe/jNNxHHGNn//HNbbv+4dr6V+11uF527arU7+u63qfa/bnmh8sWLBgwYJlqRf8MEptXPBXJXa37BSl3ixYsGDBMliwFLyCV/DeLIMFCxYsWLBMwSt4Be/NggXLYMGCBUvBK3iNruC9WbBgwYJlsGApeAWv4L1ZBgsWLFiwYJmCV/AK3psFC5bBggULloJX8BpdwXuzYMGCBctgwVLwCl7Be7MMFixYsGDBsu8FH1FaSmExVfAxBa/gvVmwYMGCZbBg/W4vAQYA5tRF9QYlv/QAAAAASUVORK5CYII=";

    static tooltipStyles = {
        classic: ["#454", "#cec", 0.7],
        neutral: ["#2b2d31", "#eee", 0.95],
        "high-contrast": ["#101010", "#fff", 1],
    };

    static link_type_colors = {
        "-1": "#A86",
        "number": "#AAA",
        "node": "#DCA",
        "string": "#77F",
        "boolean": "#F77",
        "array": "#D9A76E",
        "object": "#78BBA7",
        "vec2": "#A994D4",
        "vec3": "#AD89CF",
        "vec4": "#BC84C3",
        "color": "#D88DA6",
    };

    static gradients = {}; // cache of gradients

    static search_limit = -1; // -1: the setting LiteGraph.Search.Limit decides

    /** the search box class showSearchBox opens; null: NodeSearchBox (a host may set a subclass) */
    static SearchBox = null;

    /**
     * What the Canvas tab of the options panel shows for each canvas option: label, tooltip,
     * category (Rendering, Links, Interaction, Advanced), type and default. Options listed in
     * LiteGraph.availableCanvasOptions without an entry appear under "Other"; entries with
     * `always: true` are shown even when not listed there.
     */
    static optionInfo = {
        highquality_render: { category: "Rendering", label: "High-quality rendering", default: true, tooltip: "Draw rounded shapes, shadows and full detail. Off draws simple boxes, which is faster on large graphs." },
        use_gradients: { category: "Rendering", label: "Title gradients", default: false, tooltip: "Fill title bars with a gradient instead of a flat colour." },
        render_shadows: { category: "Rendering", label: "Node shadows", default: true, tooltip: "Draw a shadow under each node." },
        render_title_colored: { category: "Rendering", label: "Coloured titles", default: true, tooltip: "Colour each title bar with the node's colour." },
        render_collapsed_slots: { category: "Rendering", label: "Slots on collapsed nodes", default: true, tooltip: "Show the input and output dots of collapsed nodes." },
        render_execution_order: { category: "Rendering", label: "Execution order", default: false, tooltip: "Show each node's position in the execution order on its title bar." },
        render_canvas_border: { category: "Rendering", label: "Canvas border", default: true, tooltip: "Draw a frame around the drawing area." },
        show_info: { category: "Rendering", label: "Info overlay", default: true, tooltip: "Show zoom, node count and frame rate in the corner." },
        clear_background: { category: "Rendering", label: "Clear each frame", default: true, tooltip: "Clear the canvas before drawing each frame. Turn off only when the host draws the background itself." },
        always_render_background: { category: "Rendering", label: "Redraw background every frame", default: false, tooltip: "Redraw the grid on every frame, not only when the view changed." },
        round_radius: { category: "Rendering", label: "Corner radius", type: "int", min: 0, max: 24, unit: "px", default: 8, always: true, tooltip: "Radius of the rounded corners of nodes and groups." },
        slot_label_mode: { category: "Nodes", label: "Slot labels", type: "enum", values: ["text", "icon+text", "icon"], default: "icon+text", always: true, tooltip: "Show optional slot glyphs with the label or alone. Right-click the socket for its original name and type." },
        links_render_mode: { category: "Links", label: "Link shape", type: "enum", store: "index", values: () => LiteGraph.LINK_RENDER_MODES, default: 2, always: true, tooltip: "How links are drawn: straight (right angles), linear or spline (curves).", examples: ["Spline: smooth curves", "Straight: right angles, tidy layouts"] },
        connections_width: { category: "Links", label: "Link width", type: "number", min: 1, max: 12, step: 0.5, unit: "px", default: 3, always: true, tooltip: "Thickness of links." },
        render_connections_border: { category: "Links", label: "Link outline", default: true, tooltip: "Draw a dark outline around links so they stand out on any background." },
        render_connections_shadows: { category: "Links", label: "Link shadows", default: false, tooltip: "Draw shadows under links. Slow on large graphs." },
        render_connection_arrows: { category: "Links", label: "Flow arrows", default: false, tooltip: "Draw arrows along links, pointing in the direction data flows." },
        render_link_tooltip: { category: "Links", label: "Link value tooltip", default: true, tooltip: "Show the value a link carries when the pointer is over its centre." },
        move_destination_link_without_shift: { category: "Links", label: "Drag links off inputs", default: false, tooltip: "Dragging from a connected input moves its link without holding Shift." },
        allow_interaction: { category: "Interaction", label: "Widgets and buttons", default: true, tooltip: "Allow clicking widgets, title buttons and collapse boxes." },
        allow_dragnodes: { category: "Interaction", label: "Move nodes", default: true, tooltip: "Move nodes by dragging them." },
        allow_dragcanvas: { category: "Interaction", label: "Pan by dragging", default: true, tooltip: "Pan the view by dragging the background." },
        allow_searchbox: { category: "Interaction", label: "Search on double click", default: true, tooltip: "Double-clicking the background opens the node search." },
        read_only: { category: "Interaction", label: "Read only", default: false, tooltip: "Nodes can be selected and inspected, but the graph cannot be changed from this canvas." },
        node_title_overflow: { category: "Nodes", label: "Reveal full title", type: "enum", values: ["never", "selected", "hover", "both", "always"], default: "selected", always: true, tooltip: "Truncate titles to fit; reveal the full title on selection or hover." },
        node_label_visibility: { category: "Nodes", label: "Socket and widget labels", type: "enum",
            values: { "Show at editing zoom": "zoom", "Show on hover": "hover" },
            default: "zoom", always: true, tooltip: "Show names on the node without hovering, or reveal them when the pointer is over it. Overview zoom hides labels unless its separate setting overrides this." },
        ...Object.fromEntries([["near", "near"], ["mid", "midrange"], ["overview", "overview"]].map(([key, label]) => [
            "node_label_visibility_" + key, { category: "Nodes", label: "Labels at " + label + " zoom", type: "enum",
                values: { "Use general setting": "inherit", "Show": "show", "Show on hover": "hover", "Hide": "hide" },
                default: "inherit", always: true, tooltip: "Override the general socket and widget label setting at this zoom level." },
        ])),
        node_content_min_width: { category: "Nodes", label: "Content minimum width", type: "number", min: 0, default: 0, always: true, tooltip: "Hide labels and widgets below this width. Zero disables the width threshold." },
        node_content_reveal: { category: "Nodes", label: "Reveal small node content", type: "enum", values: ["never", "selected", "hover", "both"], default: "hover", always: true, tooltip: "Reveal hidden content on hover or selection. Widgets still need room to fit." },
        node_widget_min_width: { category: "Nodes", label: "Widget minimum width", type: "number", min: 0, default: 60, always: true, tooltip: "Minimum width for a bounded widget row, in graph units." },
        node_bound_widgets: { category: "Nodes", label: "Keep widgets inside nodes", default: true, always: true, tooltip: "Hide widget rows that do not fit inside the node." },
        free_resize: { category: "Interaction", label: "Free resize", tooltip: "Resize nodes to any size, below their computed minimum." },
        live_mode: { category: "Interaction", label: "Live mode", default: false, tooltip: "Hide the editing chrome (titles, slots) and show only the nodes' live content." },
        pause_rendering: { category: "Advanced", label: "Pause drawing", default: false, tooltip: "Stop drawing this canvas. The graph keeps running." },
        set_canvas_dirty_on_mouse_event: { category: "Advanced", label: "Redraw on pointer events", default: true, tooltip: "Redraw on every pointer event. Off saves CPU, but hover effects may lag." },
        low_quality_rendering_threshold: { category: "Advanced", label: "Low-quality threshold", type: "int", min: 0, default: 5, always: true, tooltip: "Slow frames in a row before drawing switches to low quality." },
        allow_addOutSlot_onExecuted: { category: "Advanced", label: "Add onExecuted slot", tooltip: "Legacy: let the canvas add an onExecuted output slot (see LiteGraph.do_add_triggers_slots)." },
    };

    static node_colors = {
        red: { color: "#322", bgcolor: "#533", groupcolor: "#A88" },
        brown: { color: "#332922", bgcolor: "#593930", groupcolor: "#b06634" },
        green: { color: "#232", bgcolor: "#353", groupcolor: "#8A8" },
        blue: { color: "#223", bgcolor: "#335", groupcolor: "#88A" },
        pale_blue: { color: "#2a363b", bgcolor: "#3f5159", groupcolor: "#3f789e" },
        cyan: { color: "#233", bgcolor: "#355", groupcolor: "#8AA" },
        purple: { color: "#323", bgcolor: "#535", groupcolor: "#a1309b" },
        yellow: { color: "#432", bgcolor: "#653", groupcolor: "#b58b2a" },
        black: { color: "#222", bgcolor: "#000", groupcolor: "#444" },
    };

    /**
     * returns ture if low qualty rendering requered at requested scale
     * */
    lowQualityRenderingRequired(activation_scale) {
        if ( this.ds.scale < activation_scale) {
            return this.low_quality_rendering_counter > this.low_quality_rendering_threshold;
        }
        return false;
    }

    /**
     * Changes the background color of the canvas.
     *
     * @method updateBackground
     * @param {image} String
     * @param {clearBackgroundColor} String
     * @
     */
    updateBackground(image, clearBackgroundColor) {
        this._bg_img = new Image();
        this._bg_img.name = image;
        this._bg_img.src = image;
        this._bg_img.onload = () => {
            this.draw(true, true);
        };
        this.background_image = image;
    
        this.clear_background = true;
        this.clear_background_color = clearBackgroundColor;
        this._pattern = null
    }

}

// the hook API (registerCallbackHandler, processCallbackHandlers, onHook, ...)
installHooks(LGraphCanvas);

/* LGraphCanvas render */
var temp = new Float32Array(4);
var temp_vec2 = new Float32Array(2);

/**
 * draws the shape of the given node in the canvas
 * @method drawNodeShape
 **/
var tmp_area = new Float32Array(4);
var margin_area = new Float32Array(4);
var link_bounding = new Float32Array(4);
var tempA = new Float32Array(2);
var tempB = new Float32Array(2);
