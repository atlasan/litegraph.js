import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/network" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/network", version: LiteGraph.VERSION, title: "Network", description: "Browser network clients: WebSocket, HTTP request and WebRTC.", tags: ["network", "web"], tier: "specialist", builtin: true });

// Host-approved converters belong to a live node, never to serialized properties
// or the process-wide LiteGraph constructor namespace.
const websocketObjectDecoders = new WeakMap();
const deprecatedWebRTCHelpers = new Set();

function warnWebRTCHelper(name, type) {
    if (deprecatedWebRTCHelpers.has(name)) return;
    deprecatedWebRTCHelpers.add(name);
    LiteGraph.logDiagnostic("warn", "deprecated", `WebRTC.${name} is deprecated; use applyDescription(value, "${type}") or the ${type} input. It keeps working; no removal date.`);
}

function closeWebRTCChannels(node, keep) {
    const channels = new Set([node._boundDataChannel, node.dataChannel]);
    node._boundDataChannel = node.dataChannel = null;
    for (const channel of channels) {
        if (!channel || channel === keep) continue;
        channel.onopen = channel.onclose = channel.onmessage = channel.onerror = null;
        channel.close();
    }
}

class LGWebSocket {
    static title = "WS Client";
    static def = {
        display_name: "WebSocket Client",
        description: "Exchange data and events over a WebSocket.",
        usage: "Set url and run the graph. Use actions to send messages, or enable auto_send_input to publish changed input data. Optional room names filter incoming messages.",
        search_aliases: ["realtime", "live connection", "socket"],
        properties: {
            url: { default: "ws://127.0.0.1:8010", description: "The address of the server, starting with ws:// or wss://." },
            room: { default: null, description: "Only messages with this name are read. Empty reads all." },
            auto_send_input: { default: false, description: "Send connected values on each step." },
            only_send_changes: { default: true, description: "Send a value only when it changed." },
            runOnServerToo: { default: false, description: "Also connect when the graph runs in Node.js." },
            auto_reconnect: { default: true, description: "Connect again after the connection is lost." },
            reconnectInterval: { default: 3000, description: "The time between tries, in milliseconds." },
        },
        inputs: [
            { name: "msg_w_data", type: LiteGraph.ACTION, tooltip: "Sends the value it carries." },
            { name: "DATA_1", type: 0, tooltip: "A value to send." },
            { name: "EV_1", type: LiteGraph.ACTION, tooltip: "Sends an event with this name." },
        ],
        outputs: [
            { name: "onReceived", type: LiteGraph.EVENT, tooltip: "Fires when a message arrives." },
            { name: "dataRec", type: 0, tooltip: "The last message." },
            { name: "DATA_1", type: 0, tooltip: "The last value sent to this slot." },
            { name: "EV_1", type: LiteGraph.EVENT, tooltip: "Fires when this event arrives." },
        ],
        examples: ["Point two browsers at the same server and send a slider value from one to the other."],
    };

    constructor() {
        this.size = [60, 20];
        // Fixed inputs and outputs
        this.addInput("msg_w_data", LiteGraph.ACTION, { nameLocked: true, removable: false });
        this.addInput("DATA_1", 0, { nameLocked: false, removable: true });
        this.addInput("EV_1", LiteGraph.ACTION, { nameLocked: false, removable: true });
        this.addOutput("onReceived", LiteGraph.EVENT);
        this.addOutput("dataRec", 0, { nameLocked: true, removable: false });
        this.addOutput("DATA_1", 0, { nameLocked: false, removable: true });
        this.addOutput("EV_1", LiteGraph.EVENT, { nameLocked: false, removable: true });

        // Configurable properties
        this.properties = {
            url: "ws://127.0.0.1:8010",
            room: null,
            auto_send_input: false,
            only_send_changes: true,
            runOnServerToo: false,
            auto_reconnect: true, // New property: attempt reconnection if disconnected
            reconnectInterval: 3000 // milliseconds before trying to reconnect
        };

        this._ws = null;
        this._last_sent_data = [];
        this._hasWarned = false; // To warn only once in server mode
    }

    onPropertyChanged(name, value, previous) {
        if (name === "runOnServerToo" && previous !== undefined && typeof process !== "undefined" && process.versions?.node) {
            if (value) this._attemptedURL = undefined;
            else this.disconnectSocket();
        }
        if (name !== "url" || previous === undefined || value === previous) return;
        if (this._ws || this._reconnect_timer) this.connectSocket();
        else this._attemptedURL = undefined;
    }

    onStart() {
        if (!this._ws) this._attemptedURL = undefined;
    }

    onExecute() {
        if (!this._ws && this._attemptedURL !== this.properties.url) this.connectSocket();

        // Only proceed if the socket is open.
        if (!this._ws || this._ws.readyState !== 1) {
            return;
        }

        const room = this.properties.room;
        const only_changes = this.properties.only_send_changes;

        if (this.properties.auto_send_input) {
            // Loop through dynamic data inputs (starting at index 1)
            for (let i = 1; i < this.inputs.length; ++i) {
                const data = this.getInputData(i);
                if (data == null) continue;

                let payload;
                try {
                    payload = {
                        type: 0,
                        channel: i,
                        data: data,
                    };
                    if (room) payload.room = room;
                    payload = JSON.stringify(payload);
                } catch (err) {
                    LiteGraph.logDiagnostic("error", "network/websocket", "Error stringifying data:", err);
                    continue;
                }

                if (only_changes && this._last_sent_data[i] === payload) {
                    continue;
                }
                try {
                    this._ws.send(payload);
                    this._last_sent_data[i] = payload;
                    LiteGraph.logDiagnostic("trace", "network/websocket", "WS sent by execute:", i, payload);
                } catch (err) {
                    LiteGraph.logDiagnostic("error", "network/websocket", "Error sending data:", err);
                }
            }
        }

        // Reset box color if needed.
        if (this.boxcolor === "#AFA") {
            this.boxcolor = "#6C6";
        }
    }

    connectSocket() {
        this.disconnectSocket();
        if (typeof process !== "undefined" && process.versions?.node && !this.properties.runOnServerToo) {
            if (!this._hasWarned) {
                LiteGraph.logDiagnostic("warn", "network/websocket", "Enable runOnServerToo to connect from Node.js");
                this._hasWarned = true;
            }
            return;
        }

        const address = this.properties.url;
        if (typeof address !== "string" || !address.trim()) return;
        let Socket = globalThis.WebSocket;
        try {
            if (!Socket && typeof require !== "undefined") Socket = require("ws");
            if (!Socket) throw new Error("WebSocket is unavailable");
            const scheme = address.toLowerCase();
            const url = scheme.startsWith("ws://") || scheme.startsWith("wss://") ? address : "ws://" + address;
            const socket = this._ws = new Socket(url);
            this._last_sent_data = [];
            socket.onopen = () => {
                if (this._ws === socket) this.boxcolor = "#6C6";
            };
            socket.onmessage = event => {
                if (this._ws === socket) this.receive(event.data);
            };
            socket.onerror = error => {
                if (this._ws !== socket) return;
                this.boxcolor = "#E88";
                LiteGraph.logDiagnostic("warn", "network/websocket", "WebSocket connection error", error);
            };
            socket.onclose = () => {
                if (this._ws !== socket) return;
                this.boxcolor = "#000";
                if (!this.properties.auto_reconnect) return;
                this._reconnect_timer = setTimeout(() => {
                    this._reconnect_timer = null;
                    if (this._ws === socket && this.properties.auto_reconnect) this.connectSocket();
                }, this.properties.reconnectInterval);
            };
        } catch (error) {
            this.boxcolor = "#E88";
            LiteGraph.logDiagnostic("warn", "network/websocket", "Could not open WebSocket", error);
        }
    }

    /** Register a synchronous host decoder for one object_class marker on this node. */
    registerObjectDecoder(name, decode) {
        if (typeof name !== "string" || !name.trim()) throw new TypeError("Object decoder name must be a non-empty string");
        if (typeof decode !== "function") throw new TypeError("Object decoder must be a function");
        let decoders = websocketObjectDecoders.get(this);
        if (!decoders) websocketObjectDecoders.set(this, decoders = new Map());
        const entry = { decode, warned: false };
        decoders.set(name, entry);
        return () => {
            if (decoders.get(name) === entry) decoders.delete(name);
        };
    }

    decodeObject(data) {
        if (!data || typeof data !== "object" || !Object.hasOwn(data, "object_class")) return data;
        const name = data.object_class;
        if (typeof name !== "string") return data;
        const entry = websocketObjectDecoders.get(this)?.get(name);
        if (entry) {
            try {
                const decoded = entry.decode(data);
                if (decoded && typeof decoded.then === "function") {
                    // Async conversion is not part of this synchronous delivery contract.
                    // Observe a rejected Promise without ever publishing its later result.
                    Promise.resolve(decoded).catch(() => {});
                    throw new TypeError("Object decoders must be synchronous");
                }
                return decoded;
            } catch {
                if (!entry.warned) {
                    entry.warned = true;
                    LiteGraph.logDiagnostic("warn", "network/websocket", `Object decoder for ${name.slice(0, 80)} failed; using plain data. Decoders must be synchronous.`);
                }
                return data;
            }
        }
        // Keep the built-in MIDI wire format when no host override is installed.
        if (name === "MIDIEvent" && Array.isArray(data.data) && typeof LiteGraph.MIDIEvent === "function") {
            return new LiteGraph.MIDIEvent(data.data);
        }
        return data;
    }

    receive(message) {
        if (typeof message === "string") {
            try { message = JSON.parse(message); } catch { /* plain text is valid */ }
        } else if (message instanceof ArrayBuffer) {
            message = new TextDecoder().decode(message);
        }
        if (message?.room && message.room !== this.properties.room) return;

        const channel = message?.channel ?? 1;
        const action = message?.action || 0;
        let data = message?.data === undefined ? message : message.data;
        if (message?.type === 1) data = this.decodeObject(data);
        this.boxcolor = "#AFA";
        this.setOutputData("dataRec", data);
        if (!action) this.setOutputData("DATA_" + channel, data);
        this.triggerSlot(0, data);
        if (action) {
            const slot = typeof action === "string" ? this.findOutputSlot(action) : action;
            if (Number.isInteger(slot) && slot > 0 && this.outputs?.[slot]?.type === LiteGraph.EVENT) this.triggerSlot(slot, data);
        }
        this.setDirtyCanvas(true);
    }

    disconnectSocket() {
        this._attemptedURL = this.properties.url;
        clearTimeout(this._reconnect_timer);
        this._reconnect_timer = null;
        const socket = this._ws;
        this._ws = null;
        if (!socket) return;
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
        socket.close();
    }

    sendPacket(packet) {
        if (!this._ws || this._ws.readyState !== 1) return;
        try {
            this._ws.send(JSON.stringify(packet));
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "network/websocket", "Could not send WebSocket data", error);
        }
    }

    send(data) {
        this.sendPacket({ type: 1, data });
    }

    onAction(action, data) {
        const packet = { type: 1, action, data };
        if (this.properties.room) packet.room = this.properties.room;
        this.sendPacket(packet);
    }

    // Return additional dynamic input slots only if they exist beyond the fixed ones.
    onGetInputs() {
        // Fixed inputs are: "msg_w_data", "DATA_1", "EV_1" (total 3)
        return this.inputs.length > 3 ? this.inputs.slice(3) : [];
    }

    // Return additional dynamic output slots only if they exist beyond the fixed ones.
    onGetOutputs() {
        // Fixed outputs are: "onReceived", "dataRec", "DATA_1", "EV_1" (total 4)
        return this.outputs && this.outputs.length > 4 ? this.outputs.slice(4) : [];
    }

    onStop() {
        if (this.getCompatibilityProfile() !== "legacy") this.disconnectSocket();
    }

    _releaseResources() {
        this.disconnectSocket();
        websocketObjectDecoders.get(this)?.clear();
        websocketObjectDecoders.delete(this);
    }
    onConfigure() { this.disconnectSocket(); this._attemptedURL = undefined; }
    onRemoved() { this._releaseResources(); }
}

LiteGraph.registerNodeType("network/websocket", LGWebSocket);



// HTTP Request
class HTTPRequestNode {
    static inputProperties = { url: "url" };

    static title = "HTTP Request";
    static def = {
        display_name: "HTTP Request",
        description: "Request a URL and publish its response text.",
        usage: "Set or wire url, then trigger request or click Fetch. Read data when ready fires. Add the optional error event to handle failures.",
        search_aliases: ["fetch", "api", "get url", "download text"],
        properties: {
            url: { default: "", description: "The address while its input is not connected." },
        },
        inputs: [
            { name: "request", type: LiteGraph.ACTION, tooltip: "Starts the request." },
            { name: "url", type: "string", property: "url", widget: false, tooltip: "The address to read." },
        ],
        outputs: [
            { name: "ready", type: LiteGraph.EVENT, tooltip: "Fires when the answer has arrived." },
            { name: "data", type: "string", tooltip: "The answer as text." },
            { name: "error", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the request fails." },
        ],
        examples: ["Request a JSON address and connect data to JSON Parse to read its fields."],
    };

    constructor() {
        this.addInput("request", LiteGraph.ACTION);
        this.addInput("url", "string");
        this.addProperty("url", "");
        this.addOutput("ready", LiteGraph.EVENT);
        this.addOutput("data", "string");
        this.addWidget("button", "Fetch", null, () => this.fetch());
        this._data = null;
        this._fetching = null;
    }

    async fetch() {
        const url = this.getInputOrProperty("url");
        if (!url) return;
        this.cancelFetch();
        const request = this._fetching = new AbortController();
        this.boxcolor = "#FF0";
        this.setDirtyCanvas(true);
        let text;
        try {
            const response = await globalThis.fetch(url, { signal: request.signal });
            if (!response.ok) throw new Error("HTTP status " + response.status);
            text = await response.text();
        } catch (error) {
            if (this._fetching !== request) return;
            this._fetching = null;
            this._data = null;
            this.boxcolor = "#F00";
            this.setOutputData(1, null);
            this.setDirtyCanvas(true);
            LiteGraph.logDiagnostic("warn", "network/httprequest", "HTTP request failed", error);
            this.trigger("error");
            return;
        }
        if (this._fetching !== request) return;
        this._fetching = null;
        this._data = text;
        this.boxcolor = "#0F0";
        this.setOutputData(1, text);
        this.setDirtyCanvas(true);
        this.trigger("ready");
    }

    cancelFetch() {
        const request = this._fetching;
        this._fetching = null;
        request?.abort();
    }

    onAction(event) {
        if (event === "request") this.fetch();
    }

    onExecute() {
        this.setOutputData(1, this._data);
    }

    onStop() {
        this.cancelFetch();
    }

    onRemoved() {
        this.cancelFetch();
    }

    onGetOutputs() {
        return [["error", LiteGraph.EVENT]];
    }
}
LiteGraph.registerNodeType("network/httprequest", HTTPRequestNode);


class WebRTCNode {
    static title = "WebRTC";
    static def = {
        display_name: "WebRTC Peer",
        description: "Exchange data with a WebRTC peer.",
        usage: "Wire one peer’s offer to the other peer’s offer input, then wire its answer back. Optional STUN and TURN settings support connections beyond the local network.",
        search_aliases: ["peer to peer", "direct connection"],
        properties: {
            signalingServer: { default: "", description: "Saved for the host. The node does not connect to it." },
            stunServer: { default: "", description: "The address of a STUN server, which finds your public address." },
            turnServer: { default: "", description: "The address of a TURN server, which relays the data." },
            username: { default: "", description: "The user name for the TURN server." },
            credential: { default: "", description: "The password for the TURN server. It is saved with the graph." },
        },
        inputs: [
            { name: "send", type: LiteGraph.ACTION, tooltip: "Sends the value of data." },
            { name: "data", type: 0, tooltip: "The value to send." },
            { name: "offer", type: "string", tooltip: "The offer of the other peer." },
            { name: "answer", type: "string", tooltip: "The answer of the other peer." },
        ],
        outputs: [
            { name: "offer", type: "string", tooltip: "The offer to give to the other peer." },
            { name: "answer", type: "string", tooltip: "The answer to give back." },
            { name: "received", type: LiteGraph.EVENT, tooltip: "Fires when a value arrives." },
            { name: "data", type: 0, tooltip: "The last value received." },
        ],
        examples: ["Copy the offer of one peer to another computer and its answer back to connect them."],
    };

    constructor() {
        this.size = [100, 60];
        this.addInput("send", LiteGraph.ACTION);
        this.addInput("data", 0);
        this.addInput("offer", "string");
        this.addInput("answer", "string");
        this.addOutput("offer", "string");
        this.addOutput("answer", "string");
        this.addOutput("received", LiteGraph.EVENT);
        this.addOutput("data", 0);
        this.properties = {
            signalingServer: "",
            stunServer: "", // stun:stun.l.google.com:19302
            turnServer: "",
            username: "",
            credential: ""
        };
        this.peerConnection = null;
        this.dataChannel = null;
        this._boundDataChannel = null;
        this._lastReceivedData = null;
    }

    onPropertyChanged(name, _value, previous) {
        if (previous !== undefined && ["signalingServer", "stunServer", "turnServer", "username", "credential"].includes(name)) {
            this.closePeer();
        }
    }

    createPeerConnection(createOffer = true) {
        if (typeof globalThis.RTCPeerConnection !== "function") return null;
        const { stunServer, turnServer, username, credential } = this.properties;
        if (createOffer && !stunServer && !turnServer && !this.isOutputConnected(0)) return null;

        const iceServers = [];
        if (stunServer) iceServers.push({ urls: stunServer });
        if (turnServer) iceServers.push({ urls: turnServer, username, credential });
        try {
            const peer = this.peerConnection = new RTCPeerConnection({ iceServers });
            peer.ondatachannel = event => {
                if (this.peerConnection === peer) this.setupDataChannel(event.channel);
                else event.channel.close();
            };
            peer.onicecandidate = event => {
                if (this.peerConnection !== peer || event.candidate) return;
                this.publishDescription(peer);
            };
            if (createOffer) {
                this.setupDataChannel(peer.createDataChannel("dataChannel"));
                this._signalTask = peer.createOffer().then(offer => {
                    if (this.peerConnection === peer) return peer.setLocalDescription(offer);
                }).then(() => {
                    if (peer.iceGatheringState === "complete") this.publishDescription(peer);
                }).catch(error => this.reportPeerError(peer, error));
            }
            return peer;
        } catch (error) {
            this.closePeer();
            LiteGraph.logDiagnostic("warn", "network/webrtc", "Could not create peer connection", error);
            return null;
        }
    }

    publishDescription(peer) {
        if (this.peerConnection !== peer || !peer.localDescription) return;
        const slot = peer.localDescription.type === "offer" ? 0 : 1;
        this.setOutputData(slot, JSON.stringify(peer.localDescription));
    }

    reportPeerError(peer, error) {
        if (this.peerConnection === peer) {
            LiteGraph.logDiagnostic("warn", "network/webrtc", "WebRTC signaling failed", error);
        }
    }

    setupDataChannel(channel = this.dataChannel) {
        if (!channel) return;
        // Legacy hosts assign dataChannel before calling without arguments. Keep
        // the previously bound channel so that assignment cannot leak it.
        closeWebRTCChannels(this, channel);
        this.dataChannel = this._boundDataChannel = channel;
        channel.onopen = () => {
            if (this.dataChannel === channel) this.boxcolor = "#00FF00";
        };
        channel.onclose = () => {
            if (this.dataChannel === channel) this.boxcolor = "#990000";
        };
        channel.onmessage = event => {
            if (this.dataChannel !== channel) return;
            let data;
            try {
                data = JSON.parse(event.data);
            } catch (error) {
                LiteGraph.logDiagnostic("warn", "network/webrtc", "Could not parse WebRTC data", error);
                return;
            }
            this._lastReceivedData = data;
            this.setOutputData(3, data);
            this.triggerSlot(2, data);
        };
        channel.onerror = error => {
            if (this.dataChannel !== channel) return;
            this.boxcolor = "#FF0000";
            LiteGraph.logDiagnostic("warn", "network/webrtc", "WebRTC data channel error", error);
        };
    }

    sendData(data) {
        if (this.dataChannel?.readyState !== "open") return;
        try {
            this.dataChannel.send(JSON.stringify(data));
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "network/webrtc", "Could not send WebRTC data", error);
        }
    }

    onExecute() {
        this.updateSignaling();
        const data = this.getInputData(1);
        if (data != null) this.sendData(data);
        this.setOutputData(3, this._lastReceivedData);
    }

    onAction(_action, data) {
        this.updateSignaling();
        this.sendData(data);
    }

    updateSignaling() {
        const offer = this.getInputData(2);
        if (!this.peerConnection && !offer && !this.isInputConnected(2)) this.createPeerConnection();
        if (offer) this.applyDescription(offer, "offer");
        const answer = this.getInputData(3);
        if (answer) this.applyDescription(answer, "answer");
    }

    /** Compatibility entry points retain their Promise completion contract. */
    handleOffer(value) {
        warnWebRTCHelper("handleOffer", "offer");
        return this.applyDescription(value, "offer");
    }

    handleAnswer(value) {
        warnWebRTCHelper("handleAnswer", "answer");
        return this.applyDescription(value, "answer");
    }

    applyDescription(value, type) {
        const field = type === "offer" ? "_lastOffer" : "_lastAnswer";
        if (typeof value !== "string") return Promise.resolve();
        if (this[field] === value) return this._signalTask ?? Promise.resolve();
        const peer = this.peerConnection ?? (type === "offer" ? this.createPeerConnection(false) : null);
        if (!peer) return Promise.resolve();
        this[field] = value;
        return this._signalTask = Promise.resolve(this._signalTask).then(async () => {
            if (this.peerConnection !== peer) return;
            const description = JSON.parse(value);
            if (description?.type !== type || typeof description.sdp !== "string") {
                throw new Error("Invalid WebRTC " + type);
            }
            await peer.setRemoteDescription(description);
            if (type !== "offer" || this.peerConnection !== peer) return;
            const answer = await peer.createAnswer();
            if (this.peerConnection !== peer) return;
            await peer.setLocalDescription(answer);
            if (peer.iceGatheringState === "complete") this.publishDescription(peer);
        }).catch(error => this.reportPeerError(peer, error));
    }

    closeDataChannel() {
        closeWebRTCChannels(this);
    }

    closePeer() {
        const peer = this.peerConnection;
        this.peerConnection = null;
        this._signalTask = this._lastOffer = this._lastAnswer = null;
        this.closeDataChannel();
        if (peer) {
            peer.onicecandidate = peer.ondatachannel = null;
            peer.close();
        }
        this._lastReceivedData = null;
        if (this.graph) {
            for (const slot of [0, 1, 3]) this.setOutputData(slot, null);
        }
    }

    onStop() {
        if (this.getCompatibilityProfile() !== "legacy") this.closePeer();
    }

    _releaseResources() { this.closePeer(); }
    onConfigure() { this.closePeer(); }

    onRemoved() {
        this.closePeer();
    }

}
LiteGraph.registerNodeType("network/webrtc", WebRTCNode);

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("network/", ["network"]);

LiteGraph.packs.close("litegraph/network");
