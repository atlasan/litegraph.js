import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/midi" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/midi", version: LiteGraph.VERSION, title: "MIDI", description: "Web MIDI: device input and output, events, filters, generators and playback.", tags: ["midi", "music"], tier: "specialist", builtin: true });

var MIDI_COLOR = "#243";

class MIDIEvent {
    constructor(data) {
        this.channel = 0;
        this.cmd = 0;
        this.data = new Uint32Array(3);

        if (data) {
            this.setup(data);
        }
    }

    fromJSON(o) {
        this.setup(o.data);
    }

    setup(data) {
        const rawData = data?.data ?? data;
        const status = this.data[0] = rawData?.[0] ?? 0;
        this.data[1] = rawData?.[1] ?? 0;
        this.data[2] = rawData?.[2] ?? 0;

        this.status = status;
        this.channel = status < 0xf0 ? status & 0x0f : 0;
        this.cmd = status >= 0xf0 ? status : status & 0xf0;
        if (this.cmd === MIDIEvent.NOTEON && this.data[2] === 0) this.cmd = MIDIEvent.NOTEOFF;
        this.cmd_str = MIDIEvent.commands[this.cmd] || "";
    }

    get velocity() {
        if (this.cmd == MIDIEvent.NOTEON) {
            return this.data[2];
        }
        return -1;
    }

    set velocity(v) {
        this.data[2] = v; //  v / 127;
    }

    get note() {
        if (this.cmd != MIDIEvent.NOTEON) {
            return -1;
        }
        return MIDIEvent.toNoteString(this.data[1], true);
    }

    set note(v) {
        throw new Error("notes cannot be assigned this way, must modify the data[1]");
    }

    get octave() {
        if (this.cmd != MIDIEvent.NOTEON) {
            return -1;
        }
        var octave = this.data[1] - 24;
        return Math.floor(octave / 12 + 1);
    }

    set octave(v) {
        throw new Error("octave cannot be assigned this way, must modify the data[1]");
    }

    // returns HZs
    getPitch() {
        return Math.pow(2, (this.data[1] - 69) / 12) * 440;
    }

    static computePitch(note) {
        return Math.pow(2, (note - 69) / 12) * 440;
    }

    getCC() {
        return this.data[1];
    }

    getCCValue() {
        return this.data[2];
    }

    // not tested, there is a formula missing here
    getPitchBend() {
        return this.data[1] + (this.data[2] << 7) - 8192;
    }

    static computePitchBend(v1, v2) {
        return v1 + (v2 << 7) - 8192;
    }

    setCommandFromString(str) {
        this.cmd = MIDIEvent.computeCommandFromString(str);
    }

    static computeCommandFromString(str) {
        if (!str) {
            return 0;
        }

        if (typeof str === "number" || str instanceof Number) {
            return str;
        }

        if (typeof str !== "string" && !(str instanceof String)) return NaN;
        str = str.trim().toUpperCase();
        switch (str) {
            case "NOTE ON":
            case "NOTEON":
                return MIDIEvent.NOTEON;
            case "NOTE OFF":
            case "NOTEOFF":
                return MIDIEvent.NOTEOFF;
            case "KEY PRESSURE":
            case "KEYPRESSURE":
                return MIDIEvent.KEYPRESSURE;
            case "CONTROLLER CHANGE":
            case "CONTROLLERCHANGE":
            case "CC":
                return MIDIEvent.CONTROLLERCHANGE;
            case "PROGRAM CHANGE":
            case "PROGRAMCHANGE":
            case "PC":
                return MIDIEvent.PROGRAMCHANGE;
            case "CHANNEL PRESSURE":
            case "CHANNELPRESSURE":
                return MIDIEvent.CHANNELPRESSURE;
            case "PITCH BEND":
            case "PITCHBEND":
                return MIDIEvent.PITCHBEND;
            case "TIME TICK":
            case "TIMETICK":
                return MIDIEvent.TIMETICK;
            default:
                return Number(str); // assume its a hex code
        }
    }

    // transform from a pitch number to string like "C4"
    static toNoteString(d, skip_octave) {
        d = Math.round(d); // in case it has decimals
        var note = d - 21;
        var octave = Math.floor((d - 24) / 12 + 1);
        note = note % 12;
        if (note < 0) {
            note = 12 + note;
        }
        return MIDIEvent.notes[note] + (skip_octave ? "" : octave);
    }

    static NoteStringToPitch(str) {
        const parts = typeof str === "string" && /^([A-G]#?)(-?\d+)?$/i.exec(str.trim());
        if (!parts) return null;
        const pitch = MIDIEvent.note_to_index[parts[1].toUpperCase()];
        if (pitch == null) {
            return null;
        }
        const octave = parts[2] == null ? 4 : Number(parts[2]);
        return (octave - 1) * 12 + pitch + 21;
    }

    toString() {
        var str = "" + this.channel + ". ";
        switch (this.cmd) {
            case MIDIEvent.NOTEON:
                str += "NOTEON " + MIDIEvent.toNoteString(this.data[1]);
                break;
            case MIDIEvent.NOTEOFF:
                str += "NOTEOFF " + MIDIEvent.toNoteString(this.data[1]);
                break;
            case MIDIEvent.CONTROLLERCHANGE:
                str += "CC " + this.data[1] + " " + this.data[2];
                break;
            case MIDIEvent.PROGRAMCHANGE:
                str += "PC " + this.data[1];
                break;
            case MIDIEvent.PITCHBEND:
                str += "PITCHBEND " + this.getPitchBend();
                break;
            case MIDIEvent.KEYPRESSURE:
                str += "KEYPRESS " + this.data[1];
                break;
        }

        return str;
    }

    toHexString() {
        return Array.from(this.data, byte => byte.toString(16)).join(" ");
    }

    toJSON() {
        return {
            data: [this.data[0], this.data[1], this.data[2]],
            object_class: "MIDIEvent",
        };
    }

    static notes = [
        "A",
        "A#",
        "B",
        "C",
        "C#",
        "D",
        "D#",
        "E",
        "F",
        "F#",
        "G",
        "G#",
    ];

    static note_to_index = {
        A: 0,
        "A#": 1,
        B: 2,
        C: 3,
        "C#": 4,
        D: 5,
        "D#": 6,
        E: 7,
        F: 8,
        "F#": 9,
        G: 10,
        "G#": 11,
    };

    static commands = {
        0x80: "note off",
        0x90: "note on",
        0xa0: "key pressure",
        0xb0: "controller change",
        0xc0: "program change",
        0xd0: "channel pressure",
        0xe0: "pitch bend",
        0xf0: "system",
        0xf2: "Song pos",
        0xf3: "Song select",
        0xf6: "Tune request",
        0xf8: "time tick",
        0xfa: "Start Song",
        0xfb: "Continue Song",
        0xfc: "Stop Song",
        0xfe: "Sensing",
        0xff: "Reset",
    };

    static commands_short = {
        0x80: "NOTEOFF",
        0x90: "NOTEON",
        0xa0: "KEYP",
        0xb0: "CC",
        0xc0: "PC",
        0xd0: "CP",
        0xe0: "PB",
        0xf0: "SYS",
        0xf2: "POS",
        0xf3: "SELECT",
        0xf6: "TUNEREQ",
        0xf8: "TT",
        0xfa: "START",
        0xfb: "CONTINUE",
        0xfc: "STOP",
        0xfe: "SENS",
        0xff: "RESET",
    };

    static commands_reversed = {};
}
// @TODO: Enum
MIDIEvent.NOTEOFF = 0x80;
MIDIEvent.NOTEON = 0x90;
MIDIEvent.KEYPRESSURE = 0xa0;
MIDIEvent.CONTROLLERCHANGE = 0xb0;
MIDIEvent.PROGRAMCHANGE = 0xc0;
MIDIEvent.CHANNELPRESSURE = 0xd0;
MIDIEvent.PITCHBEND = 0xe0;
MIDIEvent.TIMETICK = 0xf8;

LiteGraph.MIDIEvent = MIDIEvent;
for (var i in MIDIEvent.commands) {
    MIDIEvent.commands_reversed[MIDIEvent.commands[i]] = i;
}

// MIDI wrapper, instantiate by MIDIIn and MIDIOut
class MIDIInterface {
    constructor(onReady, onError) {
        this.state = { note: [], cc: [] };
        this.input_ports_info = [];
        this.output_ports_info = [];

        const host = globalThis.navigator;
        if (typeof host?.requestMIDIAccess !== "function") {
            this.error = "Not supported";
            onError?.(this.error);
            return;
        }

        Promise.resolve().then(() => {
            if (!this.disposed) return host.requestMIDIAccess();
        }).then(access => {
            if (this.disposed) return;
            this.midi = access;
            this.updatePorts();
            this._onStateChange = () => {
                if (this.disposed) return;
                this.updatePorts();
                this.onPortsChanged?.();
            };
            access.addEventListener?.("statechange", this._onStateChange);
            onReady?.(this);
        }).catch(error => {
            if (this.disposed) return;
            this.error = error;
            if (onError) onError(error);
            else LiteGraph.logDiagnostic("error", "litegraph/midi", "Failed to get MIDI access", error);
        });
    }

    updatePorts() {
        this.input_ports = this.midi.inputs;
        this.output_ports = this.midi.outputs;
        this.input_ports_info = Array.from(this.input_ports.values());
        this.output_ports_info = Array.from(this.output_ports.values());
        this.num_input_ports = this.input_ports_info.length;
        this.num_output_ports = this.output_ports_info.length;
    }

    openInputPort(port, callback) {
        const input = this.input_ports?.get("input-" + port) ?? this.input_ports_info[port] ?? this.input_ports?.get(port);
        if (input && input === this._input && input.state !== "disconnected") return true;
        this.closeInputPort();
        if (!input || input.state === "disconnected") return false;

        MIDIInterface.input = this;
        MIDIInterface.activeInputs.add(this);
        this._input = input;
        let portState = MIDIInterface.portUsers.get(input);
        if (!portState) {
            const callbacks = new Map();
            const listener = event => {
                let latest;
                for (const [owner, receive] of Array.from(callbacks)) {
                    if (callbacks.get(owner) !== receive) continue;
                    const message = new MIDIEvent(event.data);
                    owner.updateState(message);
                    receive?.(event.data, message);
                    latest = message;
                }
                if (latest) MIDIInterface.on_message?.(event.data, latest);
            };
            const native = typeof input.addEventListener === "function";
            portState = { callbacks, listener, native, previousHandler: input.onmidimessage, owned: input.connection === "closed" };
            MIDIInterface.portUsers.set(input, portState);
            if (native) {
                input.addEventListener("midimessage", listener);
                Promise.resolve().then(() => {
                    if (MIDIInterface.portUsers.get(input) === portState) return input.open?.();
                }).catch(error => {
                    if (MIDIInterface.portUsers.get(input) !== portState) return;
                    for (const owner of callbacks.keys()) owner.closeInputPort();
                    LiteGraph.logDiagnostic("warn", "litegraph/midi", "Failed to open MIDI input", error);
                });
            } else {
                input.onmidimessage = listener;
            }
        }
        portState.callbacks.set(this, callback);
        return true;
    }

    closeInputPort() {
        const input = this._input;
        if (!input) return;
        this._input = null;
        MIDIInterface.activeInputs.delete(this);
        if (MIDIInterface.input === this) MIDIInterface.input = Array.from(MIDIInterface.activeInputs).at(-1) ?? null;

        const portState = MIDIInterface.portUsers.get(input);
        if (!portState) return;
        portState.callbacks.delete(this);
        if (portState.callbacks.size) return;
        MIDIInterface.portUsers.delete(input);
        if (portState.native) input.removeEventListener("midimessage", portState.listener);
        else if (input.onmidimessage === portState.listener) input.onmidimessage = portState.previousHandler ?? null;
        if (portState.owned && typeof input.close === "function") {
            return Promise.resolve(input.close()).catch(error => {
                LiteGraph.logDiagnostic("warn", "litegraph/midi", "Failed to close MIDI input", error);
            });
        }
    }

    dispose() {
        this.disposed = true;
        const cleanup = this.closeInputPort();
        this.midi?.removeEventListener?.("statechange", this._onStateChange);
        if (MIDIInterface.output === this) MIDIInterface.output = null;
        return cleanup;
    }

    updateState(midi_event) {
        switch (midi_event.cmd) {
            case MIDIEvent.NOTEON:
                this.state.note[midi_event.data[1]] = midi_event.data[2];
                break;
            case MIDIEvent.NOTEOFF:
                this.state.note[midi_event.data[1]] = 0;
                break;
            case MIDIEvent.CONTROLLERCHANGE:
                this.state.cc[midi_event.getCC()] = midi_event.getCCValue();
                break;
        }
    }

    sendMIDI(port, message) {
        const output = this.output_ports_info[port] ?? this.output_ports?.get(port);
        if (!output || !message) return false;

        let bytes = message;
        if (message instanceof MIDIEvent) {
            const status = message.data[0];
            const command = status & 0xf0;
            let length = 3;
            if (command === MIDIEvent.PROGRAMCHANGE || command === MIDIEvent.CHANNELPRESSURE ||
                status === 0xf1 || status === 0xf3) length = 2;
            if (status === 0xf6 || status >= 0xf8) length = 1;
            bytes = message.data.subarray(0, length);
        }

        try {
            output.send(bytes);
            MIDIInterface.output = this;
            return true;
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "litegraph/midi", "Could not send MIDI data", error);
            return false;
        }
    }

    static input = null;
    static activeInputs = new Set();
    static portUsers = new WeakMap();
}
MIDIInterface.MIDIEvent = MIDIEvent;


class LGMIDIIn {

    static title = "MIDI Input";
    static def = {
        display_name: "MIDI Input",
        description: "Read messages from a Web MIDI input port.",
        usage: "Select a port and start the graph. The out port holds the last message and on_midi emits each arrival.",
        search_aliases: ["keyboard", "controller", "midi device"],
        properties: {
            port: { default: 0, description: "The number of the input device, counted from 0." },
        },
        inputs: [],
        outputs: [
            { name: "on_midi", type: LiteGraph.EVENT, tooltip: "Fires for each message and carries it." },
            { name: "out", type: "midi", tooltip: "The last message." },
            { name: "last_midi", type: "midi", optional: true, tooltip: "The last message." },
            { name: "on_noteon", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when a note starts." },
            { name: "on_noteoff", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when a note ends." },
            { name: "on_cc", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when a controller moves." },
            { name: "on_pc", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the program changes." },
            { name: "on_pitchbend", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the pitch wheel moves." },
        ],
        examples: ["Choose your keyboard and connect on_midi to MIDI Show to see each key."],
    };

    constructor() {
        this.addOutput("on_midi", LiteGraph.EVENT);
        this.addOutput("out", "midi");
        this.properties = { port: 0 };
        this._last_midi_event = null;
        this._current_midi_event = null;
        this.boxcolor = "#AAA";
        this._last_time = 0;

    }

    onAdded(graph) {
        this._listening = graph?.status === graph?.constructor.STATUS_RUNNING;
        this._midi = new MIDIInterface(() => {
            if (this._listening) this.openPort();
        });
        this._midi.onPortsChanged = () => {
            if (this._listening && (!this._midi._input || this._midi._input.state === "disconnected")) this.openPort();
        };
    }

    onRemoved() {
        this._listening = false;
        const cleanup = this._midi?.dispose();
        this._midi = null;
        return cleanup;
    }

    getPropertyInfo(name) {
        if (!this._midi?.midi) {
            return;
        }

        if (name == "port") {
            var values = {};
            for (var i = 0; i < this._midi.input_ports_info.length; ++i) {
                var input = this._midi.input_ports_info[i];
                values[i] = i + ".- " + input.name + " version:" + input.version;
            }
            return { type: "enum", values: values };
        }
    }

    onStart() {
        this._listening = true;
        this.openPort();
    }

    onStop() {
        this._listening = false;
        return this._midi?.closeInputPort();
    }

    openPort() {
        this._midi?.openInputPort(this.properties.port, (data, message) => this.onMIDIEvent(data, message));
    }

    onPropertyChanged(name, _value, previous) {
        if (name === "port" && previous !== undefined && this._listening) this.openPort();
    }

    onMIDIEvent(data, midi_event) {
        this._last_midi_event = midi_event;
        this.boxcolor = "#AFA";
        this._last_time = LiteGraph.getTime();
        for (const name of ["out", "last_midi"]) {
            const slot = this.findOutputSlot(name);
            if (slot !== -1) this.setOutputData(slot, midi_event);
        }
        this.setDirtyCanvas(true);
        this.trigger("on_midi", midi_event);
        if (midi_event.cmd == MIDIEvent.NOTEON) {
            this.trigger("on_noteon", midi_event);
        } else if (midi_event.cmd == MIDIEvent.NOTEOFF) {
            this.trigger("on_noteoff", midi_event);
        } else if (midi_event.cmd == MIDIEvent.CONTROLLERCHANGE) {
            this.trigger("on_cc", midi_event);
        } else if (midi_event.cmd == MIDIEvent.PROGRAMCHANGE) {
            this.trigger("on_pc", midi_event);
        } else if (midi_event.cmd == MIDIEvent.PITCHBEND) {
            this.trigger("on_pitchbend", midi_event);
        }
    }

    onDrawBackground(ctx) {
        this.boxcolor = "#AAA";
        if (!this.flags.collapsed && this._last_midi_event) {
            ctx.fillStyle = "white";
            var now = LiteGraph.getTime();
            var f = 1.0 - Math.max(0, (now - this._last_time) * 0.001);
            if (f > 0) {
                var t = ctx.globalAlpha;
                ctx.globalAlpha *= f;
                ctx.font = "12px Tahoma";
                ctx.fillText(
                    this._last_midi_event.toString(),
                    2,
                    this.size[1] * 0.5 + 3,
                );
                // ctx.fillRect(0,0,this.size[0],this.size[1]);
                ctx.globalAlpha = t;
            }
        }
    }

    onExecute() {
        if (this.outputs) {
            var last = this._last_midi_event;
            for (var i = 0; i < this.outputs.length; ++i) {
                var output = this.outputs[i];
                var v = null;
                switch (output.name) {
                    case "midi":
                        v = this._midi?.midi ? this._midi : undefined;
                        break;
                    case "last_midi":
                        v = last;
                        break;
                    default:
                        continue;
                }
                this.setOutputData(i, v);
            }
        }
    }

    onGetOutputs() {
        return [
            ["last_midi", "midi"],
            ["on_midi", LiteGraph.EVENT],
            ["on_noteon", LiteGraph.EVENT],
            ["on_noteoff", LiteGraph.EVENT],
            ["on_cc", LiteGraph.EVENT],
            ["on_pc", LiteGraph.EVENT],
            ["on_pitchbend", LiteGraph.EVENT],
        ];
    }

    static color = MIDI_COLOR;
}
LGMIDIIn.MIDIInterface = MIDIInterface;
LiteGraph.registerNodeType("midi/input", LGMIDIIn);


class LGMIDIOut {

    static title = "MIDI Output";
    static def = {
        display_name: "MIDI Output",
        description: "Send a message to a Web MIDI output port.",
        usage: "Select a Device and send a MIDI message to the send action. Optional on_midi fires after a successful send.",
        search_aliases: ["synthesizer", "send midi"],
        properties: {
            port: { default: 0, description: "The number of the output device, counted from 0." },
        },
        inputs: [{ name: "send", type: LiteGraph.ACTION, tooltip: "Sends the message it carries." }],
        outputs: [{ name: "on_midi", type: LiteGraph.EVENT, optional: true, tooltip: "Fires after a message was sent." }],
        examples: ["Connect MIDI Keys to send to play an external synthesizer."],
    };

    constructor() {
        this.addInput("send", LiteGraph.EVENT);
        this.properties = { port: 0 };

        this.widget = this.addWidget("combo", "Device", this.properties.port, {
            property: "port",
            values: this.getMIDIOutputs.bind(this),
        });
        this.size = [340, 60];
    }

    onAdded() {
        this._midi = new MIDIInterface();
    }

    onRemoved() {
        this._midi?.dispose();
        this._midi = null;
    }

    onGetPropertyInfo(name) {
        if (!this._midi) {
            return;
        }

        if (name == "port") {
            var values = this.getMIDIOutputs();
            return { type: "enum", values: values };
        }
    }

    getMIDIOutputs() {
        var values = {};
        if (!this._midi?.midi) return LGMIDIOut.default_ports;
        if (this._midi.output_ports_info)
            for (var i = 0; i < this._midi.output_ports_info.length; ++i) {
                var output = this._midi.output_ports_info[i];
                if (!output) continue;
                var name = i + ".- " + output.name + " version:" + output.version;
                values[i] = name;
            }
        return values;
    }

    onAction(event, message, options) {
        if (!this._midi?.midi) return;
        if (event === "send" && this._midi.sendMIDI(this.properties.port, message)) {
            this.trigger("on_midi", message, options);
        }
        this.trigger("midi", message, options);
    }

    onGetInputs() {
        return [["send", LiteGraph.ACTION]];
    }

    onGetOutputs() {
        return [["on_midi", LiteGraph.EVENT]];
    }

    static color = MIDI_COLOR;
    static default_ports = { 0: "unknown" };
}
LGMIDIOut.MIDIInterface = MIDIInterface;
LiteGraph.registerNodeType("midi/output", LGMIDIOut);


class LGMIDIShow {

    static title = "MIDI Show";
    static def = {
        display_name: "MIDI Monitor",
        description: "Display the last MIDI message.",
        usage: "Connect a MIDI event to on_midi. The node shows a short description of the received message.",
        search_aliases: ["debug midi", "show message"],
        inputs: [
            { name: "on_midi", type: LiteGraph.ACTION, tooltip: "The message to show." },
            { name: "in", type: LiteGraph.ACTION, optional: true, tooltip: "The message to show." },
        ],
        outputs: [{ name: "on_midi", type: LiteGraph.EVENT, optional: true, tooltip: "Passes the message on." }],
        examples: ["Connect on_midi of MIDI Input to read what a device sends."],
    };

    constructor() {
        this.addInput("on_midi", LiteGraph.EVENT);
        this._str = "";
        this.size = [200, 40];
    }

    getTitle() {
        if (this.flags.collapsed) {
            return this._str;
        }
        return this.title;
    }

    onAction(event, midi_event) {
        if (!midi_event) {
            return;
        }
        if (midi_event.constructor === MIDIEvent) {
            this._str = midi_event.toString();
        } else {
            this._str = "???";
        }
        this.setDirtyCanvas(true);
    }

    onDrawForeground(ctx) {
        if (!this._str || this.flags.collapsed) {
            return;
        }

        ctx.font = "30px Arial";
        ctx.fillText(this._str, 10, this.size[1] * 0.8);
    }

    onGetInputs() {
        return [["in", LiteGraph.ACTION]];
    }

    onGetOutputs() {
        return [["on_midi", LiteGraph.EVENT]];
    }

    static color = MIDI_COLOR;
}
LiteGraph.registerNodeType("midi/show", LGMIDIShow);


class LGMIDIFilter {

    static title = "MIDI Filter";
    static def = {
        display_name: "MIDI Filter",
        description: "Forward MIDI messages that match the channel, command and first data byte.",
        usage: "Use -1 for an unrestricted field. Learn copies the next message into the saved filter.",
        search_aliases: ["select channel", "only notes"],
        properties: {
            channel: { default: -1, description: "The channel to accept, or -1 for all." },
            cmd: { default: -1, description: "The command to accept, or -1 for all." },
            min_value: { default: -1, description: "The lowest first data byte to accept, or -1 for no limit." },
            max_value: { default: -1, description: "The highest first data byte to accept, or -1 for no limit." },
        },
        inputs: [{ name: "in", type: LiteGraph.ACTION, tooltip: "The messages to check." }],
        outputs: [{ name: "on_midi", type: LiteGraph.EVENT, tooltip: "Passes on the messages that match." }],
        examples: ["Press Learn and move a knob: only messages like that one pass."],
    };

    constructor() {
        this.properties = {
            channel: -1,
            cmd: -1,
            min_value: -1,
            max_value: -1,
        };

        var that = this;
        this._learning = false;
        this.addWidget("button", "Learn", "", function () {
            that._learning = true;
            that.boxcolor = "#FA3";
        });

        this.addInput("in", LiteGraph.EVENT);
        this.addOutput("on_midi", LiteGraph.EVENT);
        this.boxcolor = "#AAA";
    }

    getTitle() {
        var str = null;
        if (this.properties.cmd == -1) {
            str = "Nothing";
        } else {
            str = MIDIEvent.commands_short[this.properties.cmd] || "Unknown";
        }

        if (this.properties.min_value != -1 && this.properties.max_value != -1) {
            str +=
                " " +
                (this.properties.min_value == this.properties.max_value
                    ? this.properties.max_value
                    : this.properties.min_value + ".." + this.properties.max_value);
        }

        return "Filter: " + str;
    }

    onPropertyChanged(name, value) {
        if (name == "cmd") {
            var num = Number(value);
            if (isNaN(num)) {
                num = MIDIEvent.commands[value] || 0;
            }
            this.properties.cmd = num;
        }
    }

    onAction(event, midi_event) {
        if (!midi_event || midi_event.constructor !== MIDIEvent) {
            return;
        }

        if (this._learning) {
            this._learning = false;
            this.boxcolor = "#AAA";
            const learn = () => {
                this.setProperty("channel", midi_event.channel);
                this.setProperty("cmd", midi_event.cmd);
                this.setProperty("min_value", midi_event.data[1]);
                this.setProperty("max_value", midi_event.data[1]);
                this.graph?.onGraphChanged({ action: "Learn MIDI filter", doSave: true });
            };
            if (this.graph) this.graph.transact("Learn MIDI filter", learn);
            else learn();
        } else {
            if (
                this.properties.channel != -1 &&
                midi_event.channel != this.properties.channel
            ) {
                return;
            }
            if (
                this.properties.cmd != -1 &&
                midi_event.cmd != this.properties.cmd
            ) {
                return;
            }
            if (
                this.properties.min_value != -1 &&
                midi_event.data[1] < this.properties.min_value
            ) {
                return;
            }
            if (
                this.properties.max_value != -1 &&
                midi_event.data[1] > this.properties.max_value
            ) {
                return;
            }
        }

        this.trigger("on_midi", midi_event);
    }
    static color = MIDI_COLOR;
    static "@cmd" = {
        type: "enum",
        title: "Command",
        values: MIDIEvent.commands_reversed,
    };
}
LiteGraph.registerNodeType("midi/filter", LGMIDIFilter);


class LGMIDIEvent {

    static title = "MIDIEvent";
    static def = {
        display_name: "MIDI Message",
        description: "Build a MIDI message from the selected command, channel and data bytes.",
        usage: "Trigger send to emit the message. Assign copies an incoming message. Add optional ports to read its fields.",
        search_aliases: ["make note", "create midi"],
        properties: {
            channel: { default: 0, description: "The channel, counted from 0." },
            cmd: { default: 144, description: "The command number. 144 starts a note." },
            value1: { default: 1, description: "The first data byte, such as the note." },
            value2: { default: 1, description: "The second data byte, such as how hard it is played." },
        },
        inputs: [
            { name: "send", type: LiteGraph.ACTION, tooltip: "Sends the message." },
            { name: "assign", type: LiteGraph.ACTION, tooltip: "Copies the message it carries into the settings." },
            { name: "cmd", type: "number", optional: true, tooltip: "The command number." },
            { name: "note", type: "number", optional: true, tooltip: "The note number." },
            { name: "value1", type: "number", optional: true, tooltip: "The first data byte." },
            { name: "value2", type: "number", optional: true, tooltip: "The second data byte." },
        ],
        outputs: [
            { name: "on_midi", type: LiteGraph.EVENT, tooltip: "Fires with the message." },
            { name: "midi", type: "midi", optional: true, tooltip: "The message." },
            { name: "command", type: "number", optional: true, tooltip: "The command number." },
            { name: "note", type: "number", optional: true, tooltip: "The note number." },
            { name: "velocity", type: "number", optional: true, tooltip: "How hard the note is played." },
            { name: "cc", type: "number", optional: true, tooltip: "The controller number." },
            { name: "cc_value", type: "number", optional: true, tooltip: "The value of the controller." },
            { name: "pitch", type: "number", optional: true, tooltip: "The frequency of the note in hertz." },
            { name: "gate", type: "bool", optional: true, tooltip: "True while the note is held." },
            { name: "pitchbend", type: "number", optional: true, tooltip: "The position of the pitch wheel." },
        ],
        examples: ["Command 144 with value1 60 and value2 100 starts a middle C."],
    };

    constructor() {
        this.properties = {
            channel: 0,
            cmd: 144, // 0x90
            value1: 1,
            value2: 1,
        };

        this.addInput("send", LiteGraph.EVENT);
        this.addInput("assign", LiteGraph.EVENT);
        this.addOutput("on_midi", LiteGraph.EVENT);

        this.gate = false;
    }

    onAction(event, message) {
        if (event === "assign") {
            if (!(message instanceof MIDIEvent)) return;
            this.setProperty("channel", message.channel);
            this.setProperty("cmd", message.cmd);
            this.setProperty("value1", message.data[1]);
            this.setProperty("value2", message.data[2]);
            if (message.cmd === MIDIEvent.NOTEON) this.gate = true;
            else if (message.cmd === MIDIEvent.NOTEOFF) this.gate = false;
            return;
        }
        this.trigger("on_midi", this.createMessage());
    }

    createMessage() {
        const { channel, cmd, value1, value2 } = this.properties;
        const command = MIDIEvent.computeCommandFromString(cmd);
        const status = command >= 0xf0 ? command : (command & 0xf0) | (channel & 0x0f);
        const bytes = [value1, value2].map(value => LiteGraph.clamp(Math.trunc(Number(value) || 0), 0, 127));
        return new MIDIEvent([status, ...bytes]);
    }

    onExecute() {
        for (let slot = 0; slot < (this.inputs?.length ?? 0); slot++) {
            const name = this.inputs[slot].name;
            if (name !== "cmd" && name !== "note" && name !== "value1" && name !== "value2") continue;
            const input = this.getInputData(slot);
            if (input == null) continue;
            if (name === "cmd") {
                this.properties.cmd = input;
            } else {
                const value = name === "note" && typeof input === "string" ? MIDIEvent.NoteStringToPitch(input) : input;
                if (value != null) this.properties[name === "note" ? "value1" : name] = LiteGraph.clamp(value | 0, 0, 127);
            }
        }

        const message = this.createMessage();
        const { cmd, data } = message;
        for (let slot = 0; slot < this.outputs.length; slot++) {
            let value;
            switch (this.outputs[slot].name) {
                case "midi": value = message; break;
                case "command": value = MIDIEvent.computeCommandFromString(this.properties.cmd); break;
                case "cc": value = data[1]; break;
                case "cc_value": value = data[2]; break;
                case "note": value = cmd === MIDIEvent.NOTEON || cmd === MIDIEvent.NOTEOFF ? data[1] : null; break;
                case "velocity": value = cmd === MIDIEvent.NOTEON ? data[2] : null; break;
                case "pitch": value = cmd === MIDIEvent.NOTEON ? message.getPitch() : null; break;
                case "pitchbend": value = cmd === MIDIEvent.PITCHBEND ? message.getPitchBend() : null; break;
                case "gate": value = this.gate; break;
                default: continue;
            }
            this.setOutputData(slot, value);
        }
    }

    onPropertyChanged(name, value) {
        if (name === "cmd") this.properties.cmd = MIDIEvent.computeCommandFromString(value);
    }

    onGetInputs() {
        return [
            ["cmd", "number"],
            ["note", "number"],
            ["value1", "number"],
            ["value2", "number"],
        ];
    }

    onGetOutputs() {
        return [
            ["midi", "midi"],
            ["on_midi", LiteGraph.EVENT],
            ["command", "number"],
            ["note", "number"],
            ["velocity", "number"],
            ["cc", "number"],
            ["cc_value", "number"],
            ["pitch", "number"],
            ["gate", "bool"],
            ["pitchbend", "number"],
        ];
    }
    static color = MIDI_COLOR;
}
LiteGraph.registerNodeType("midi/event", LGMIDIEvent);


class LGMIDICC {

    static title = "MIDICC";
    static def = {
        display_name: "MIDI Controller Value",
        description: "Read a controller value from the active MIDI input.",
        usage: "Set cc to a controller number. The output retains the last known value.",
        search_aliases: ["knob", "fader", "control change"],
        properties: {
            cc: { default: 1, description: "The number of the controller." },
            value: { default: 0, description: "The last value." },
        },
        inputs: [],
        outputs: [{ name: "value", type: "number", tooltip: "The last value of the controller, from 0 to 127." }],
        examples: ["Set cc to 1 to read the modulation wheel."],
    };

    constructor() {
        this.properties = {
            //		channel: 0,
            cc: 1,
            value: 0,
        };

        this.addOutput("value", "number");
    }

    onExecute() {
        if (MIDIInterface.input) {
            const value = MIDIInterface.input.state.cc[this.properties.cc];
            if (value !== undefined) this.properties.value = value;
        }
        this.setOutputData(0, this.properties.value);
    }
    static color = MIDI_COLOR;
}
LiteGraph.registerNodeType("midi/cc", LGMIDICC);


class LGMIDIGenerator {

    static title = "MIDI Generator";
    static def = {
        display_name: "MIDI Note Generator",
        description: "Generate a MIDI note from a scale.",
        usage: "Send generate to pick the next or a random note. Set duration in seconds for the matching note-off.",
        search_aliases: ["random notes", "arpeggio", "melody"],
        properties: {
            notes: { default: "A,A#,B,C,C#,D,D#,E,F,F#,G,G#", description: "The notes to use, such as C,D,E,G,A." },
            octave: { default: 2, description: "The octave of the notes." },
            duration: { default: 0.5, description: "The length of a note in seconds." },
            mode: { default: "sequence", description: "sequence plays the notes in order, random picks any." },
        },
        inputs: [
            { name: "generate", type: LiteGraph.ACTION, tooltip: "Starts the next note." },
            { name: "scale", type: "string", tooltip: "The notes to use, such as C,D,E,G,A." },
            { name: "octave", type: "number", tooltip: "The octave of the notes." },
        ],
        outputs: [{ name: "note", type: LiteGraph.EVENT, tooltip: "Fires when a note starts and again when it ends." }],
        examples: ["Connect a Timer to generate and set notes to C,E,G for a slow chord pattern."],
    };

    constructor() {
        this.addInput("generate", LiteGraph.ACTION);
        this.addInput("scale", "string");
        this.addInput("octave", "number");
        this.addOutput("note", LiteGraph.EVENT);
        this.properties = {
            notes: "A,A#,B,C,C#,D,D#,E,F,F#,G,G#",
            octave: 2,
            duration: 0.5,
            mode: "sequence",
        };
        // TODO add property with addProperty and specify combo mode sequence,random
        // TODO how to play all instantly? (use multiple nodes..)

        this.notes_pitches = LGMIDIGenerator.processScale(this.properties.notes);
        this.sequence_index = 0;
        this._noteTimers = new Set();
    }

    static processScale(scale) {
        if (typeof scale !== "string") return [];
        const notes = [];
        for (const token of scale.split(",")) {
            const note = token.trim().toUpperCase();
            if (/^[A-G]#?$/.test(note)) {
                if (Object.hasOwn(MIDIEvent.note_to_index, note)) notes.push(MIDIEvent.note_to_index[note]);
            } else if (/^[A-G]#?\d$/.test(note)) {
                const pitch = MIDIEvent.NoteStringToPitch(note);
                if (pitch != null) notes.push(-pitch);
            }
        }
        return notes;
    }

    onPropertyChanged(name, value) {
        if (name == "notes") {
            this.notes_pitches = LGMIDIGenerator.processScale(value);
        }
    }

    onExecute() {
        var octave = this.getInputData(2);
        if (octave != null) {
            this.properties.octave = octave;
        }

        var scale = this.getInputData(1);
        if (scale) {
            this.notes_pitches = LGMIDIGenerator.processScale(scale);
        }
    }

    onAction(event, midi_event) {
        // var range = this.properties.max - this.properties.min;
        // var pitch = this.properties.min + ((Math.random() * range)|0);
        var pitch = 0;
        var range = this.notes_pitches.length;
        if (!range) return;
        var index = 0;

        if (this.properties.mode == "sequence") {
            index = this.sequence_index = (this.sequence_index + 1) % range;
        } else if (this.properties.mode == "random") {
            index = Math.floor(Math.random() * range);
        }

        var note = this.notes_pitches[index];
        if (note >= 0) {
            pitch = note + (this.properties.octave - 1) * 12 + 33;
        } else {
            pitch = -note;
        }

        if (!Number.isFinite(pitch)) return;
        pitch = LiteGraph.clamp(pitch, 0, 127);
        const noteOff = new MIDIEvent([MIDIEvent.NOTEOFF, pitch, 0]);
        const duration = this.properties.duration || 1;
        const timer = setTimeout(() => {
            this._noteTimers.delete(timer);
            this.trigger("note", noteOff);
        }, duration * 1000);
        this._noteTimers.add(timer);
        this.trigger("note", new MIDIEvent([MIDIEvent.NOTEON, pitch, 10]));
    }

    onRemoved() {
        for (const timer of this._noteTimers) clearTimeout(timer);
        this._noteTimers.clear();
    }

    static color = MIDI_COLOR;
}
LiteGraph.registerNodeType("midi/generator", LGMIDIGenerator);


class LGMIDITranspose {

    static title = "MIDI Transpose";
    static def = {
        display_name: "MIDI Transpose",
        description: "Shift note-on and note-off pitches by semitones.",
        usage: "Set or wire amount. Other MIDI messages pass through unchanged.",
        search_aliases: ["change key", "shift notes"],
        properties: {
            amount: { default: 0, description: "The semitones while their input is not connected." },
        },
        inputs: [
            { name: "in", type: LiteGraph.ACTION, tooltip: "The messages to change." },
            { name: "amount", type: "number", tooltip: "How many semitones to move the notes." },
        ],
        outputs: [{ name: "out", type: LiteGraph.EVENT, tooltip: "The changed message." }],
        examples: ["An amount of 12 plays every note one octave higher."],
    };

    constructor() {
        this.properties = {amount: 0};
        this.addInput("in", LiteGraph.ACTION);
        this.addInput("amount", "number");
        this.addOutput("out", LiteGraph.EVENT);

    }

    onAction(_event, message) {
        if (!(message instanceof MIDIEvent)) return;
        if (message.cmd === MIDIEvent.NOTEON || message.cmd === MIDIEvent.NOTEOFF) {
            const amount = Number(this.properties.amount);
            const pitch = Math.round(message.data[1] + (Number.isFinite(amount) ? amount : 0));
            message = new MIDIEvent([message.data[0], LiteGraph.clamp(pitch, 0, 127), message.data[2]]);
        }
        this.trigger("out", message);
    }

    onExecute() {
        var amount = this.getInputData(1);
        if (amount != null) {
            this.properties.amount = amount;
        }
    }
    static color = MIDI_COLOR;
}
LiteGraph.registerNodeType("midi/transpose", LGMIDITranspose);


class LGMIDIQuantize {

    static title = "MIDI Quantize Pitch";
    static def = {
        display_name: "MIDI Fit to Scale",
        description: "Move note-on and note-off pitches to notes in the scale.",
        usage: "Use comma-separated note names. Ties choose the lower note. Non-note messages pass through unchanged.",
        search_aliases: ["snap to scale", "quantize pitch"],
        properties: {
            scale: { default: "A,A#,B,C,C#,D,D#,E,F,F#,G,G#", description: "The notes to use, such as C,D,E,G,A." },
        },
        inputs: [
            { name: "note", type: LiteGraph.ACTION, tooltip: "The messages to change." },
            { name: "scale", type: "string", tooltip: "The notes to use, such as C,D,E,G,A." },
        ],
        outputs: [{ name: "out", type: LiteGraph.EVENT, tooltip: "The message with its note moved to the scale." }],
        examples: ["With the scale C,D,E,G,A every key plays a note that fits."],
    };

    constructor() {
        this.properties = {scale: "A,A#,B,C,C#,D,D#,E,F,F#,G,G#"};
        this.addInput("note", LiteGraph.ACTION);
        this.addInput("scale", "string");
        this.addOutput("out", LiteGraph.EVENT);

        this.valid_notes = new Array(12);
        this.offset_notes = new Array(12);
        this.processScale(this.properties.scale);
    }

    onPropertyChanged(name, value) {
        if (name == "scale") {
            this.processScale(value);
        }
    }

    processScale(scale) {
        this._current_scale = scale;
        this.notes_pitches = LGMIDIGenerator.processScale(scale);
        for (let i = 0; i < 12; ++i) {
            this.valid_notes[i] = this.notes_pitches.indexOf(i) != -1;
        }
        for (let i = 0; i < 12; ++i) {
            if (this.valid_notes[i]) {
                this.offset_notes[i] = 0;
                continue;
            }
            this.offset_notes[i] = 0;
            for (var j = 1; j < 12; ++j) {
                if (this.valid_notes[(i - j + 12) % 12]) {
                    this.offset_notes[i] = -j;
                    break;
                }
                if (this.valid_notes[(i + j) % 12]) {
                    this.offset_notes[i] = j;
                    break;
                }
            }
        }
    }

    onAction(_event, message) {
        if (!(message instanceof MIDIEvent)) return;
        if (message.cmd === MIDIEvent.NOTEON || message.cmd === MIDIEvent.NOTEOFF) {
            const index = MIDIEvent.note_to_index[MIDIEvent.toNoteString(message.data[1], true)];
            const pitch = message.data[1] + (this.offset_notes[index] ?? 0);
            message = new MIDIEvent([message.data[0], LiteGraph.clamp(pitch, 0, 127), message.data[2]]);
        }
        this.trigger("out", message);
    }

    onExecute() {
        var scale = this.getInputData(1);
        if (scale != null && scale != this._current_scale) {
            this.processScale(scale);
        }
    }
    static color = MIDI_COLOR;
}
LiteGraph.registerNodeType("midi/quantize", LGMIDIQuantize);


class LGMIDIFromFile {

    static title = "MIDI fromFile";
    static def = {
        display_name: "MIDI File Player",
        description: "Emit channel messages from a MIDI file.",
        usage: "Set a URL or drop a file. The host must provide MidiParser. Play restarts the file and Pause toggles playback.",
        search_aliases: ["play midi file", "load midi"],
        properties: {
            url: { default: "", description: "The address of the MIDI file." },
            autoplay: { default: true, description: "Start when the file has loaded." },
        },
        inputs: [
            { name: "play", type: LiteGraph.ACTION, tooltip: "Plays the file from the start." },
            { name: "pause", type: LiteGraph.ACTION, tooltip: "Pauses or continues." },
        ],
        outputs: [{ name: "note", type: LiteGraph.EVENT, tooltip: "Fires for each message in the file." }],
        examples: ["Drop a .mid file on the node and connect note to MIDI Play."],
    };

    constructor() {
        this.properties = {
            url: "",
            autoplay: true,
        };

        this.addInput("play", LiteGraph.ACTION);
        this.addInput("pause", LiteGraph.ACTION);
        this.addOutput("note", LiteGraph.EVENT);
        this._midi = null;
        this._current_time = 0;
        this._playing = false;

    }

    onAction(name) {
        if (name == "play") this.play();
        else if (name == "pause") this._playing = !this._playing;
    }

    onPropertyChanged(name, value) {
        if (name == "url") this.loadMIDIFile(value);
    }

    onExecute() {
        if (!this._midi) return;

        if (!this._playing) return;

        this._current_time += this.graph.elapsed_time;
        var current_time = this._current_time * 100;

        for (var i = 0; i < this._midi.tracks; ++i) {
            var track = this._midi.track[i];
            if (!track._last_pos) {
                track._last_pos = 0;
                track._time = 0;
            }

            var elem = track.event[track._last_pos];
            if (elem && track._time + elem.deltaTime <= current_time) {
                track._last_pos++;
                track._time += elem.deltaTime;

                if (elem.type >= 8 && elem.type <= 14 && elem.channel >= 0 && elem.channel <= 15) {
                    const status = (elem.type << 4) | elem.channel;
                    const values = Array.isArray(elem.data) ? elem.data : [elem.data];
                    this.trigger("note", new MIDIEvent([status, ...values]));
                }
            }
        }
    }

    play() {
        this._playing = true;
        this._current_time = 0;
        if (!this._midi) return;

        for (var i = 0; i < this._midi.tracks; ++i) {
            var track = this._midi.track[i];
            track._last_pos = 0;
            track._time = 0;
        }
    }

    loadMIDIFile(source) {
        this._midi = null;
        this._playing = false;
        const request = this._fileRequest = {};
        if (!source) return;

        const fail = error => {
            if (this._fileRequest !== request) return;
            this._fileRequest = null;
            this.boxcolor = "#FAA";
            this.setDirtyCanvas(true);
            LiteGraph.logDiagnostic("warn", "midi/fromFile", "Could not load MIDI file", error);
        };
        const complete = data => {
            if (this._fileRequest !== request) return;
            let parsed;
            try {
                parsed = globalThis.MidiParser.parse(new Uint8Array(data));
                if (!Array.isArray(parsed?.track)) throw new Error("Invalid MIDI file");
            } catch (error) {
                fail(error);
                return;
            }
            this._fileRequest = null;
            this._midi = parsed;
            this.boxcolor = "#AFA";
            if (this.properties.autoplay) this.play();
            this.setDirtyCanvas(true);
        };
        if (typeof globalThis.MidiParser?.parse !== "function") {
            fail(new Error("MidiParser is unavailable"));
        } else if (typeof source.arrayBuffer === "function") {
            source.arrayBuffer().then(complete, fail);
        } else {
            LiteGraph.fetchFile(source, "arraybuffer", complete, fail);
        }
    }

    onDropFile(file) {
        const previous = this.properties.url;
        this.setProperty("url", "");
        if (this.properties.url !== "") return false;
        this.loadMIDIFile(file);
        if (previous) this.graph?.onGraphChanged({ action: "Drop MIDI file", doSave: true });
        return true;
    }

    onRemoved() {
        this._fileRequest = this._midi = null;
        this._playing = false;
    }

    static color = MIDI_COLOR;
}
LiteGraph.registerNodeType("midi/fromFile", LGMIDIFromFile);


class LGMIDIPlay {

    static title = "MIDI Play";
    static def = {
        display_name: "MIDI Play",
        description: "Play note-on messages through the host synthesizer.",
        usage: "Set or wire volume and duration. Audio requires AudioSynth. MIDI messages continue through the note output.",
        search_aliases: ["synth", "play note"],
        properties: {
            volume: { default: 0.5, description: "The volume while its input is not connected." },
            duration: { default: 1, description: "The length while its input is not connected." },
        },
        inputs: [
            { name: "note", type: LiteGraph.ACTION, tooltip: "The notes to play." },
            { name: "volume", type: "number", tooltip: "How loud the notes are, from 0 to 1." },
            { name: "duration", type: "number", tooltip: "The length of a note in seconds." },
        ],
        outputs: [{ name: "note", type: LiteGraph.EVENT, tooltip: "Passes the message on." }],
        examples: ["Connect MIDI Keys to note to hear each key you click."],
    };

    constructor() {
        this.properties = {
            volume: 0.5,
            duration: 1,
        };
        this.addInput("note", LiteGraph.ACTION);
        this.addInput("volume", "number");
        this.addInput("duration", "number");
        this.addOutput("note", LiteGraph.EVENT);

        if (typeof AudioSynth == "undefined") {
            LiteGraph.logDiagnostic("error", "midi/play", "Audiosynth.js not included, LGMidiPlay requires that library");
            this.boxcolor = "red";
        } else {
            var Synth = (this.synth = new AudioSynth());
            this.instrument = Synth.createInstrument("piano");
        }
    }

    onAction(event, midi_event) {
        if (!midi_event || midi_event.constructor !== MIDIEvent) {
            return;
        }

        if (this.instrument && midi_event.cmd === MIDIEvent.NOTEON) {
            var note = midi_event.note; // C#
            if (!note || note == "undefined" || note.constructor !== String) {
                return;
            }
            this.instrument.play(
                note,
                midi_event.octave,
                this.properties.duration,
                this.properties.volume,
            );
        }
        this.trigger("note", midi_event);
    }

    onExecute() {
        var volume = this.getInputData(1);
        if (volume != null) {
            this.properties.volume = volume;
        }

        var duration = this.getInputData(2);
        if (duration != null) {
            this.properties.duration = duration;
        }
    }
    static color = MIDI_COLOR;
}
LiteGraph.registerNodeType("midi/play", LGMIDIPlay);


class LGMIDIKeys {

    static title = "MIDI Keys";
    static def = {
        display_name: "MIDI Keys",
        description: "Play or display MIDI notes on an on-canvas keyboard.",
        usage: "Click or drag on the keys to send notes. Wire note to display incoming MIDI and pass it through.",
        search_aliases: ["piano", "on-screen keyboard"],
        properties: {
            num_octaves: { default: 2, description: "How many octaves to show." },
            start_octave: { default: 2, description: "The first octave." },
        },
        inputs: [
            { name: "note", type: LiteGraph.ACTION, tooltip: "Notes to show on the keys." },
            { name: "reset", type: LiteGraph.ACTION, tooltip: "Releases all keys." },
        ],
        outputs: [{ name: "note", type: LiteGraph.EVENT, tooltip: "Fires when a key is pressed or released, and passes incoming notes on." }],
        examples: ["Click a key to send its note to MIDI Play."],
    };

    constructor() {
        this.properties = {
            num_octaves: 2,
            start_octave: 2,
        };
        this.addInput("note", LiteGraph.ACTION);
        this.addInput("reset", LiteGraph.ACTION);
        this.addOutput("note", LiteGraph.EVENT);
        this.size = [400, 100];
        this.keys = [];
        this._last_key = -1;
    }

    onDrawForeground(ctx) {
        if (this.flags.collapsed) {
            return;
        }

        const num_keys = this.getKeyCount();
        var key_width = this.size[0] / (this.properties.num_octaves * 7);
        var key_height = this.size[1];

        ctx.globalAlpha = 1;

        for (
            var k = 0;
            k < 2;
            k++ // draw first whites (0) then blacks (1)
        ) {
            for (var i = 0; i < num_keys; ++i) {
                var key_info = LGMIDIKeys.keys[i % 12];
                if (key_info.t != k) {
                    continue;
                }
                var octave = Math.floor(i / 12);
                var x = octave * 7 * key_width + key_info.x * key_width;
                if (k == 0) {
                    ctx.fillStyle = this.keys[i] ? "#CCC" : "white";
                } else {
                    ctx.fillStyle = this.keys[i] ? "#333" : "black";
                }
                ctx.fillRect(
                    x + 1,
                    0,
                    key_width * key_info.w - 2,
                    key_height * key_info.h,
                );
            }
        }
    }

    getKeyCount() {
        const octaves = Number(this.properties.num_octaves);
        return Number.isFinite(octaves) ? LiteGraph.clamp(Math.trunc(octaves * 12), 0, 132) : 0;
    }

    getKeyIndex(pos) {
        if (pos[1] < 0 || pos[1] > this.size[1]) return -1;
        const count = this.getKeyCount();
        var key_width = this.size[0] / (this.properties.num_octaves * 7);
        var key_height = this.size[1];

        for (
            var k = 1;
            k >= 0;
            k-- // test blacks first (1) then whites (0)
        ) {
            for (var i = 0; i < count; ++i) {
                var key_info = LGMIDIKeys.keys[i % 12];
                if (key_info.t != k) {
                    continue;
                }
                var octave = Math.floor(i / 12);
                var x = octave * 7 * key_width + key_info.x * key_width;
                var w = key_width * key_info.w;
                var h = key_height * key_info.h;
                if (pos[0] < x || pos[0] > x + w || pos[1] > h) {
                    continue;
                }
                return i;
            }
        }
        return -1;
    }

    onAction(event, message) {
        if (event === "reset") {
            this.releaseKey();
            this.keys.length = 0;
            this.setDirtyCanvas(true);
            return;
        }

        if (!(message instanceof MIDIEvent)) return;
        const start = (this.properties.start_octave - 1) * 12 + 29;
        const index = message.data[1] - start;
        if (Number.isInteger(index) && index >= 0 && index < this.getKeyCount()) {
            if (message.cmd === MIDIEvent.NOTEON) this.keys[index] = true;
            else if (message.cmd === MIDIEvent.NOTEOFF) this.keys[index] = false;
            this.setDirtyCanvas(true);
        }
        this.trigger("note", message);
    }

    pressKey(index) {
        if (index < 0) return false;
        const pitch = (this.properties.start_octave - 1) * 12 + 29 + index;
        if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) return false;
        this.keys[index] = true;
        this._last_key = index;
        this._lastPitch = pitch;
        this.setDirtyCanvas(true);
        this.trigger("note", new MIDIEvent([MIDIEvent.NOTEON, pitch, 100]));
        return true;
    }

    releaseKey() {
        if (this._last_key === -1) return false;
        const pitch = this._lastPitch;
        this.keys[this._last_key] = false;
        this._last_key = -1;
        this.setDirtyCanvas(true);
        this.trigger("note", new MIDIEvent([MIDIEvent.NOTEOFF, pitch, 100]));
        return true;
    }

    onMouseDown(_event, pos) {
        this._draggingKey = this.pressKey(this.getKeyIndex(pos));
        return this._draggingKey;
    }

    onMouseMove(_event, pos) {
        if (!this._draggingKey) return;
        const index = this.getKeyIndex(pos);
        if (index !== this._last_key) {
            this.releaseKey();
            this.pressKey(index);
        }
        return true;
    }

    onMouseUp() {
        this._draggingKey = false;
        return this.releaseKey();
    }
    static color = MIDI_COLOR;

    static keys = [
        { x: 0, w: 1, h: 1, t: 0 },
        { x: 0.75, w: 0.5, h: 0.6, t: 1 },
        { x: 1, w: 1, h: 1, t: 0 },
        { x: 1.75, w: 0.5, h: 0.6, t: 1 },
        { x: 2, w: 1, h: 1, t: 0 },
        { x: 2.75, w: 0.5, h: 0.6, t: 1 },
        { x: 3, w: 1, h: 1, t: 0 },
        { x: 4, w: 1, h: 1, t: 0 },
        { x: 4.75, w: 0.5, h: 0.6, t: 1 },
        { x: 5, w: 1, h: 1, t: 0 },
        { x: 5.75, w: 0.5, h: 0.6, t: 1 },
        { x: 6, w: 1, h: 1, t: 0 },
    ];
}
LiteGraph.registerNodeType("midi/keys", LGMIDIKeys);

// nodes that only react to events (no onExecute)
LiteGraph.declareNodeExecution(["midi/filter", "midi/keys", "midi/output", "midi/show"], { default_mode: LiteGraph.ON_EVENT });

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("midi/", ["browser", "midi"]);

LiteGraph.packs.close("litegraph/midi");
