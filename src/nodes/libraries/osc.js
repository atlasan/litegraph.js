LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/osc", version: LiteGraph.VERSION, title: "Browser OSC", description: "Messages and events over an OSC WebSocket bridge.", tags: ["osc", "network", "music"], tier: "specialist", builtin: true });

// Load OSC-JS library for both browser and server
LiteGraph.LibraryManager.registerLibrary({
    key: "osc-js",
    defaultExport: true,
    version: "2.4.1",
    globalObject: "OSC",
    browser: { remote: "https://cdn.jsdelivr.net/npm/osc-js@2.4.1/lib/osc.min.js" },
    server: { npm: "osc-js" }
});
// deferred LiteGraph.LibraryManager.loadLibrary("osc-js-browser");

class OSCClientNode {
    static inputProperties = { address: "address", message: "message" };
    static title = "WS Client for OSCBridge";
    static def = {
        display_name: "OSC Client",
        description: "Exchange OSC messages through a WebSocket bridge.",
        usage: "Set the bridge host and port. Set or wire an OSC address and message arguments, then trigger SEND.",
        search_aliases: ["open sound control", "music control"],
        properties: {
            host: { default: "127.0.0.1", description: "The address of the bridge." },
            port: { default: 8002, description: "The port of the bridge." },
            address: { default: "/example", description: "The address while its input is not connected." },
            auto_send_input: { default: false, description: "Saved for old graphs." },
            message: { default: [], type: "array", description: "The values while their input is not connected." },
        },
        inputs: [
            { name: "SEND", type: LiteGraph.ACTION, tooltip: "Sends the message." },
            { name: "address", type: "string", property: "address", widget: false, tooltip: "The OSC address, such as /volume." },
            { name: "message", type: "array", property: "message", widget: false, tooltip: "The list of values to send." },
        ],
        outputs: [
            { name: "onReceived", type: LiteGraph.EVENT, tooltip: "Fires when a message arrives." },
            { name: "dataRec", type: "object", tooltip: "The last message." },
        ],
        examples: ["Run OSC Bridge on a server and send [0.5] to /volume."],
    };

    constructor() {
        this.libraries = ["osc-js"];
        this.size = [80, 40];
        this.properties = {
            host: "127.0.0.1", // Default WebSocket server for OSC
            port: 8002,
            address: "/example",
            auto_send_input: false,
        };

        this.addInput("SEND", LiteGraph.ACTION);
        this.addInput("address", "string", { param_bind: true });
        this.addInput("message", "array", { param_bind: true });

        this.addOutput("onReceived", LiteGraph.EVENT);
        this.addOutput("dataRec", "object");

        this.addProperty("message", [], "array");

        this._osc = null;
    }

    onPropertyChanged(name, _value, previous) {
        if (previous !== undefined && this._osc && (name === "host" || name === "port")) this.connectOSC();
    }

    onExecute() {
        if (!this._osc && this.properties.host) this.connectOSC();
    }

    connectOSC() {
        const OSC = LiteGraph.getGlobalVariable("OSC");
        if (!LiteGraph.isBrowser() || typeof OSC !== "function") return;
        this.closeOSC();
        if (!this.properties.host) return;
        try {
            const client = this._osc = new OSC();
            client.on("open", () => {
                if (this._osc === client) this.boxcolor = "#0F0";
            });
            client.on("*", message => {
                if (this._osc !== client) return;
                this.setOutputData(1, message);
                this.triggerSlot(0, message);
            });
            client.on("close", () => {
                if (this._osc === client) this.boxcolor = "#FF0";
            });
            client.on("error", error => {
                if (this._osc !== client) return;
                this.boxcolor = "#F00";
                LiteGraph.logDiagnostic("warn", "browser/network/osc_client", "OSC WebSocket error", error);
            });
            this.boxcolor = "#00F";
            client.open({ host: this.properties.host, port: this.properties.port });
        } catch (error) {
            this.closeOSC();
            this.boxcolor = "#F00";
            LiteGraph.logDiagnostic("warn", "browser/network/osc_client", "Could not open OSC WebSocket", error);
        }
    }

    closeOSC() {
        const client = this._osc;
        this._osc = null;
        client?.close();
    }

    onStop() {
        this.closeOSC();
    }

    onRemoved() {
        this.closeOSC();
    }

    onAction(action) {
        if (!this._osc || action !== "SEND") return;
        const OSC = LiteGraph.getGlobalVariable("OSC");
        const address = this.getInputOrProperty("address");
        const message = this.getInputOrProperty("message") || [];
        try {
            this._osc.send(new OSC.Message(address, ...(Array.isArray(message) ? message : [message])));
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "browser/network/osc_client", "Could not send OSC message", error);
        }
    }

}

// Register for LiteGraph
LiteGraph.registerNodeType("browser/network/osc_client", OSCClientNode);

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("browser/", ["browser", "network"]);

LiteGraph.packs.close("litegraph/osc");
