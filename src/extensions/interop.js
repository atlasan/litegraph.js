import { LiteGraph } from "../litegraph.js";
import { interopExtension } from "./interop_core.js";
import { interopUnrealExtension } from "./interop_unreal.js";
import { interopNodeRedExtension } from "./interop_nodered.js";
import { interopReactFlowExtension, interopLangflowExtension, interopFlowiseExtension } from "./interop_reactflow.js";
import { interopReteExtension, interopDrawflowExtension } from "./interop_nodemap.js";
import { interopBaklavaExtension, interopJsonCanvasExtension } from "./interop_wirelist.js";
import { interopN8nExtension } from "./interop_n8n.js";
import { interopFbpExtension } from "./interop_fbp.js";
import { interopKhrInteractivityExtension } from "./interop_khr.js";
import { interopComfyUIExtension } from "./interop_comfyui.js";

/** The formats this module brings, in the order dialogs list them. */
export const INTEROP_EXTENSIONS = [interopUnrealExtension, interopNodeRedExtension, interopReactFlowExtension, interopLangflowExtension, interopFlowiseExtension,
    interopReteExtension, interopDrawflowExtension, interopBaklavaExtension, interopJsonCanvasExtension, interopN8nExtension, interopFbpExtension, interopKhrInteractivityExtension, interopComfyUIExtension];

/**
 * Registers the shared extension and the formats. Nothing is registered by loading the module.
 * @param {{only?: string[], except?: string[], canvas?: object}} [options] format ids ("unreal",
 *   "node-red", "react-flow", "langflow", "flowise", "rete", "drawflow", "baklava", "json-canvas",
 *   "n8n", "fbp", "khr-interactivity", "comfyui"); unknown ids throw
 * @returns {string[]} the ids of the formats registered by this call
 */
export function registerInterop({ only = null, except = [], canvas = null } = {}) {
    const prefix = `${interopExtension.name}.`;
    const ids = INTEROP_EXTENSIONS.map((def) => def.name.slice(prefix.length));
    const unknown = [...(only ?? []), ...except].filter((id) => !ids.includes(id));
    if (unknown.length) throw new RangeError(`registerInterop: unknown format ${unknown.join(", ")}`);
    if (!LiteGraph.extensions.has(interopExtension.name)) LiteGraph.registerExtension(interopExtension);
    const registered = [];
    INTEROP_EXTENSIONS.forEach((def, i) => {
        if ((only && !only.includes(ids[i])) || except.includes(ids[i]) || LiteGraph.extensions.has(def.name)) return;
        LiteGraph.registerExtension(def);
        registered.push(ids[i]);
    });
    if (canvas) LiteGraph.extensions.attachCanvas(canvas);
    return registered;
}
