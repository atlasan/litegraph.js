// built-in pack: node types registered below belong to "litegraph/socketio" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/socketio", version: LiteGraph.VERSION, title: "Socket.IO", description: "Socket.IO client for the browser and Node.js.", tags: ["network", "socketio"], tier: "specialist", builtin: true });

// src/nodes/libraries/socket.io.js

// -- client&server libraries --
LiteGraph.LibraryManager.registerLibrary({
    key: "io",
    defaultExport: "io",
    version: "4.6.1",
    globalObject: "io",
    browser: { /*local: "/libs/socket.io.js",*/ remote: "https://cdn.jsdelivr.net/npm/socket.io-client@4.6.1/dist/socket.io.min.js" },
    server: { npm: ["socket.io-client"], /*remote: "https://cdn.jsdelivr.net/npm/socket.io-client@4.6.1/dist/socket.io.min.js"*/ }
});
// deferred LiteGraph.LibraryManager.loadLibrary("io");

class LGSocketIO {
    static title = "Socket.IO Client";
    static desc = "Send and receive named Socket.IO events.";
    static def = { usage: "Set url, eventOut and dataOut, then trigger SEND. Incoming events publish their name and payload separately." };

    constructor() {
        this.libraries = ["io"];
        this.size = [60, 20];
        this.properties = {
            url: "http://127.0.0.1:3030",
            room: null,
            auto_send_input: false,
            only_send_changes: true,
            runOnServerToo: false
        };
        this.addProperty("eventOut", "message", "string");
        this.addProperty("dataOut", "", "string");

        this.addInput("SEND", LiteGraph.ACTION);
        this.addInput("eventOut", "string", { param_bind: true });
        this.addInput("dataOut", "string", { param_bind: true });
        this.addOutput("onReceived", LiteGraph.EVENT);
        this.addOutput("eventIn", 0);
        this.addOutput("dataIn", 0);

        this._io_client = null;
        this._socket = null;
    }

    onPropertyChanged(name, _value, previous) {
        if (name === "url" && previous !== undefined && this._socket) this.connectSocket();
    }

    onExecute() {
        if (!this._socket && this.properties.url) this.connectSocket();
    }

    connectSocket() {
        if (!LiteGraph.isBrowser()) return;
        const client = this._io_client ?? LiteGraph.getGlobalVariable("io");
        if (typeof client !== "function") return;
        this._io_client = client;
        this.disconnectSocket();
        if (!this.properties.url) return;

        try {
            const socket = this._socket = client(this.properties.url);
            this.boxcolor = "#00F";
            socket.on("connect", () => {
                if (this._socket !== socket) return;
                if (this.properties.room) socket.emit("join", this.properties.room);
                this.boxcolor = "#0F0";
            });
            socket.onAny((event, ...args) => {
                if (this._socket !== socket) return;
                let data = args.length === 1 ? args[0] : args;
                if (data && typeof data === "object" && Object.keys(data).length === 1 &&
                    Object.hasOwn(data, "0") && data[0] !== undefined) data = data[0];
                this.setOutputData("eventIn", event);
                this.setOutputData("dataIn", data);
                this.triggerSlot("onReceived", { event, data });
            });
            socket.on("disconnect", () => {
                if (this._socket === socket) this.boxcolor = "#FF0";
            });
            socket.on("connect_error", error => {
                if (this._socket !== socket) return;
                this.boxcolor = socket.active ? "#FF0" : "#F00";
                if (!socket.active) LiteGraph.logDiagnostic("warn", "network/socketio", "Socket.IO connection failed", error);
            });
        } catch (error) {
            this.disconnectSocket();
            this.boxcolor = "#F00";
            LiteGraph.logDiagnostic("warn", "network/socketio", "Could not open Socket.IO connection", error);
        }
    }

    disconnectSocket() {
        const socket = this._socket;
        this._socket = null;
        if (!socket) return;
        socket.offAny?.();
        socket.removeAllListeners?.();
        socket.disconnect();
    }

    onStop() {
        this.disconnectSocket();
    }

    onRemoved() {
        this.disconnectSocket();
    }

    onAction(action, param) {
        if (!this._socket && this.properties.url){
            this.connectSocket();
        }
        if (!this._socket){
            return;
        }
        if (action === "msg_w_data") {
            this._socket.emit("data", param);
        }
        if (action === "SEND") {
            const event = this.getInputOrProperty("eventOut");
            if (typeof event !== "string" || !event) return;
            try {
                this._socket.emit(event, this.getInputOrProperty("dataOut"));
            } catch (error) {
                LiteGraph.logDiagnostic("warn", "network/socketio", "Could not send Socket.IO event", error);
            }
        }
    }
}

LiteGraph.registerNodeType("network/socketio", LGSocketIO);
LiteGraph.registerNodeReplacement({ old_type: "network/SocketIO", new_type: "network/socketio", auto: true, reason: "renamed in the catalog cleanup (Wave 4e)" });

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("network/", ["network"]);

LiteGraph.packs.close("litegraph/socketio");
