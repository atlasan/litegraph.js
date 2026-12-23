// Paste graphs of other node editors, and copy them back (canvas menu, Ctrl+V, dropped files).
import { LiteGraph } from "../../../src/litegraph.js";
import { registerInterop } from "../../../src/extensions/interop.js";

// off for library users, on in this editor; what the user chose in Settings still wins
LiteGraph.settings.load({ litegraph_settings: 1, values: {
    "LiteGraph.Interop.PasteDetection": true,
    "LiteGraph.Interop.CopyToSystemClipboard": true,
} }, { asDefaults: true });
registerInterop();
