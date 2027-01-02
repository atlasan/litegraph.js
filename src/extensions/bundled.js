import { LiteGraph } from "../litegraph.js";
import { autoconnectExtension } from "./autoconnect.js";
import { keyboardHelperExtension } from "./keyboard_helper.js";
import { renamerExtension } from "./renamer.js";
import { quickConnectExtension } from "./quick_connect.js";
import { subgraphToolsExtension } from "./subgraph_tools.js";
import { nodePacksExtension } from "./node_packs.js";
import { viewToolsExtension } from "./view_tools.js";
import { layoutExtension } from "./layout_organization.js";
import { nodePinExtension } from "./node_pin.js";
import { reroutesExtension } from "./reroutes.js";
import { linkToolsExtension } from "./link_tools.js";
import { graphStatusExtension } from "./graph_status.js";
import { selectionInspectorExtension } from "./selection_inspector.js";
import { nodePresetsExtension } from "./node_presets.js";
import { settingsProfilesExtension } from "./settings_profiles.js";
import { problemsExtension } from "./problems.js";
import { executionTraceExtension } from "./execution_trace.js";
import { flowDebuggerExtension } from "./flow_debugger.js";

/**
 * The bundled editor extensions, in registration order. The `full` bundles and the source modules
 * register every one when loaded. The extensions module (`build/litegraph.extensions.js`) registers
 * none: a host picks them with registerBundledExtensions.
 */
export const BUNDLED_EXTENSIONS = [
    autoconnectExtension,
    keyboardHelperExtension,
    renamerExtension,
    quickConnectExtension,
    subgraphToolsExtension,
    nodePacksExtension,
    viewToolsExtension,
    layoutExtension,
    nodePinExtension,
    reroutesExtension,
    linkToolsExtension,
    graphStatusExtension,
    selectionInspectorExtension,
    nodePresetsExtension,
    settingsProfilesExtension,
    problemsExtension,
    executionTraceExtension,
    flowDebuggerExtension,
];

/**
 * Registers bundled extensions that are not registered yet, and attaches any canvas given.
 * `only` keeps just the named extensions; `except` leaves the named ones out. Names are the
 * extensions' `name` (for example "litegraph.reroutes"). Unknown names throw, so a typo does not
 * silently load everything.
 * @param {{only?: string[], except?: string[], canvas?: object}} [options]
 * @returns {string[]} the names registered by this call
 */
export function registerBundledExtensions({ only = null, except = [], canvas = null } = {}) {
    const known = new Set(BUNDLED_EXTENSIONS.map((def) => def.name));
    const unknown = [...(only ?? []), ...except].filter((name) => !known.has(name));
    if (unknown.length) throw new RangeError(`registerBundledExtensions: unknown extension ${unknown.join(", ")}`);
    const registered = [];
    for (const def of BUNDLED_EXTENSIONS) {
        if (only && !only.includes(def.name)) continue;
        if (except.includes(def.name) || LiteGraph.extensions?.has(def.name)) continue;
        LiteGraph.registerExtension(def);
        registered.push(def.name);
    }
    if (canvas) LiteGraph.extensions.attachCanvas(canvas);
    return registered;
}
