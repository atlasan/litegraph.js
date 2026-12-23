import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/audio" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/audio", version: LiteGraph.VERSION, title: "Audio", description: "Web Audio: sources, oscillators, filters, gain, delay, reverb, analysers and the destination, wired as an audio graph.", tags: ["audio", "sound"], tier: "specialist", builtin: true });

class LGAudio {

    static audios_connected = new WeakMap();
    static audio_links = new WeakMap();

    // Assigns `value` to audionode[name] without throwing: AudioParams only take
    // finite numbers, and some fields are read-only or range-checked by the browser.
    static setNodeValue(audionode, name, value) {
        if (!audionode || audionode[name] === undefined) return false;
        var target = audionode[name];
        var isParam = typeof AudioParam !== "undefined" && target instanceof AudioParam;
        try {
            if (isParam) {
                // numeric strings are converted, as the browser itself would
                if (typeof value === "string" && value.trim() !== "") value = Number(value);
                if (typeof value !== "number" || !Number.isFinite(value)) return false;
                target.value = value;
            } else {
                audionode[name] = value;
            }
            return true;
        } catch (e) {
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "LGAudio: cannot set " + name, value, e.message);
            return false;
        }
    }

    static getAudioContext() {
        if (this._audio_context && this._audio_context.state !== "closed") return this._audio_context;
        const host = globalThis.window ?? globalThis;
        const Context = host.AudioContext ?? host.webkitAudioContext;
        if (!Context) return null;
        try {
            return this._audio_context = new Context();
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "Could not create an audio context", error);
            return null;
        }
    }

    static connect(source, target) {
        if (!source || !target) return false;
        let targets = LGAudio.audios_connected.get(source);
        if (!targets) LGAudio.audios_connected.set(source, targets = new Map());
        const count = targets.get(target) ?? 0;
        try {
            if (!count) source.connect(target);
            targets.set(target, count + 1);
            return true;
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "Could not connect audio nodes", error);
            return false;
        }
    }

    static disconnect(source, target) {
        const targets = LGAudio.audios_connected.get(source);
        const count = targets?.get(target);
        if (!count) return;
        if (count > 1) {
            targets.set(target, count - 1);
            return;
        }
        targets.delete(target);
        try {
            source.disconnect(target);
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "Could not disconnect audio nodes", error);
        }
    }

    static setLinkConnection(graph, link, connected) {
        if (!link) return;
        const route = LGAudio.audio_links.get(link);
        if (!connected) {
            if (route) {
                LGAudio.audio_links.delete(link);
                LGAudio.disconnect(route.source, route.target);
            }
            return;
        }
        if (route) return;
        const origin = graph?.getNodeById(link.origin_id);
        const destination = graph?.getNodeById(link.target_id);
        if (origin?.outputs?.[link.origin_slot]?.type !== "audio" || !destination) return;
        const source = origin.getAudioNodeInOutputSlot ? origin.getAudioNodeInOutputSlot(link.origin_slot) : origin.audionode;
        const target = destination.getAudioNodeInInputSlot ? destination.getAudioNodeInInputSlot(link.target_slot) : destination.audionode;
        if (LGAudio.connect(source, target)) LGAudio.audio_links.set(link, { source, target });
    }

    static changeAllAudiosConnections(node, connect) {
        const graph = node.graph;
        if (!graph) return;
        for (const input of node.inputs ?? []) {
            LGAudio.setLinkConnection(graph, graph.links[input.link], connect);
        }
        for (const output of node.outputs ?? []) {
            for (const link of output.links ?? []) LGAudio.setLinkConnection(graph, graph.links[link], connect);
        }
    }

    // Only the output callback owns the native route, even though both endpoints are notified.
    static onConnectionsChange(connection, _slot, connected, link) {
        if (connection === LiteGraph.OUTPUT) LGAudio.setLinkConnection(this.graph, link, connected);
    }

    // this function helps creating wrappers to existing classes
    static createAudioNodeWrapper(class_object) {
        var old_func = class_object.prototype.onPropertyChanged;

        class_object.prototype.onPropertyChanged = function (name, value) {
            if (old_func) {
                old_func.call(this, name, value);
            }

            if (!this.audionode) {
                return;
            }

            LGAudio.setNodeValue(this.audionode, name, value);
        };

        class_object.prototype.onConnectionsChange = LGAudio.onConnectionsChange;
    }

    // contains the samples decoded of the loaded audios in AudioBuffer format
    static cached_audios = {};

    static loadSound(url, onComplete, onError) {
        let settled = false;
        const done = buffer => {
            if (settled) return;
            settled = true;
            if (!url.startsWith("blob:")) LGAudio.cached_audios[url] = buffer;
            onComplete?.(buffer);
        };
        const fail = error => {
            if (settled) return;
            settled = true;
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "Could not load audio", error);
            onError?.(error);
        };
        try {
            if (LGAudio.onProcessAudioURL) url = String(LGAudio.onProcessAudioURL(url));
            const context = LGAudio.getAudioContext();
            if (!context) throw new Error("AudioContext is unavailable");
            const request = new XMLHttpRequest();
            request.open("GET", url, true);
            request.responseType = "arraybuffer";
            request.onload = () => {
                if ((request.status && (request.status < 200 || request.status >= 300)) || !request.response) {
                    fail(new Error("Audio request failed with status " + request.status));
                    return;
                }
                try {
                    const decoding = context.decodeAudioData(request.response, done, fail);
                    decoding?.then(done, fail);
                } catch (error) {
                    fail(error);
                }
            };
            request.onerror = request.ontimeout = fail;
            request.send();
            return request;
        } catch (error) {
            fail(error);
            return null;
        }
    }

    static cancelNodeLoad(node) {
        node._audioLoad = null;
        node._request?.abort();
        node._request = null;
    }

    static loadNodeSound(node, url, onComplete, onError) {
        LGAudio.cancelNodeLoad(node);
        const load = node._audioLoad = {};
        const finish = callback => value => {
            if (node._audioLoad !== load) return;
            node._audioLoad = node._request = null;
            callback(value);
        };
        const request = LGAudio.loadSound(url, finish(onComplete), finish(onError));
        if (node._audioLoad === load) node._request = request;
    }

}


class LGAudioSource {
    static inputProperties = { src: "src", gain: "gain", playbackRate: "playbackRate" };

    static title = "Source";
    static def = {
        display_name: "Audio File",
        description: "Decode and play an audio file.",
        usage: "Set src or drop a file. Enable autoplay or trigger Play. Stop ends the active voices. The optional buffer output carries decoded samples.",
        search_aliases: ["play sound", "sample", "music"],
        properties: {
            src: { default: "", description: "The address of the audio file." },
            gain: { default: 0.5, description: "The volume while its input is not connected." },
            loop: { default: true, description: "Start again at the end." },
            autoplay: { default: true, description: "Start when the graph runs." },
            playbackRate: { default: 1, description: "The speed. 1 is normal, 2 is twice as fast." },
        },
        inputs: [
            { name: "gain", type: "number", property: "gain", widget: false, tooltip: "How loud the sound is." },
            { name: "playbackRate", type: "number", property: "playbackRate", widget: false, optional: true, tooltip: "The speed. 1 is normal, 2 is twice as fast." },
            { name: "src", type: "string", property: "src", widget: false, optional: true, tooltip: "The address of the audio file." },
            { name: "Play", type: LiteGraph.ACTION, optional: true, tooltip: "Starts the sound." },
            { name: "Stop", type: LiteGraph.ACTION, optional: true, tooltip: "Stops the sound." },
        ],
        outputs: [
            { name: "out", type: "audio", tooltip: "The sound." },
            { name: "buffer", type: "audiobuffer", optional: true, tooltip: "The decoded samples." },
            { name: "start", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the sound starts." },
            { name: "ended", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the sound ends." },
        ],
        examples: ["Set src to a sound file and connect out to Speakers."],
    };

    constructor() {
        this.properties = {
            src: "",
            gain: 0.5,
            loop: true,
            autoplay: true,
            playbackRate: 1,
        };

        this._loading_audio = false;
        this._audiobuffer = null; // points to AudioBuffer with the audio samples decoded
        this._audionodes = [];
        this._last_sourcenode = null; // the last AudioBufferSourceNode (there could be more if there are several sounds playing)

        this.addOutput("out", "audio");
        this.addInput("gain", "number");

        // init context
        var context = LGAudio.getAudioContext();

        // create gain node to control volume
        this.audionode = context.createGain();
        this.audionode.graphnode = this;
        this.audionode.gain.value = this.properties.gain;

    }

    onAdded(graph) {
        if (this.properties.src && this._effectiveSrc === undefined) this.loadSound(this.properties.src);
        if (graph.status === LiteGraph.LGraph.STATUS_RUNNING) {
            this.onStart();
        }
    }

    onStart() {
        if (!this._audiobuffer) {
            return;
        }

        if (this.properties.autoplay) {
            this.playBuffer(this._audiobuffer);
        }
    }

    onStop() {
        this.stopAllSounds();
    }

    onPause() {
        this.pauseAllSounds();
    }

    onUnpause() {
        this.unpauseAllSounds();
        // this.onStart();
    }

    onRemoved() {
        this.stopAllSounds(false);
        LGAudio.cancelNodeLoad(this);
        this.releaseDroppedFile();
        this._audiobuffer = null;
        this._effectiveSrc = undefined;
    }

    stopAllSounds(notify = true) {
        const playing = this._audionodes.splice(0);
        this._last_sourcenode = null;
        for (const source of playing) {
            if (!notify) source.onended = null;
            source.disconnect(this.audionode);
            source.stop();
        }
    }

    releaseDroppedFile() {
        if (this._dropped_url) URL.revokeObjectURL(this._dropped_url);
        this._dropped_url = null;
    }

    pauseAllSounds() {
        LGAudio.getAudioContext().suspend();
    }

    unpauseAllSounds() {
        LGAudio.getAudioContext().resume();
    }

    onExecute() {
        if (this.inputs) {
            for (let i = 0; i < this.inputs.length; ++i) {
                let input = this.inputs[i];
                if (!Object.hasOwn(this.properties, input.name)) continue;
                let v = this.getInputOrProperty(input.name);
                if (v == null && input.name !== "src") {
                    continue;
                }
                if (input.name == "gain") LGAudio.setNodeValue(this.audionode, "gain", v);
                else if (input.name == "src") {
                    if (v === "" && this._dropped_url && !this.isInputConnected(i) && !Object.hasOwn(input, "localValue")) v = this._dropped_url;
                    if (v !== this._effectiveSrc) this.loadSound(v);
                } else if (input.name == "playbackRate") {
                    for (let j = 0; j < this._audionodes.length; ++j) {
                        LGAudio.setNodeValue(this._audionodes[j], "playbackRate", v);
                    }
                }
            }
        }

        if (this.outputs) {
            for (let i = 0; i < this.outputs.length; ++i) {
                let output = this.outputs[i];
                if (output.name == "buffer") {
                    this.setOutputData(i, this._audiobuffer);
                }
            }
        }
    }

    onAction(event) {
        if (event === "Stop") this.stopAllSounds();
        else if (event === "Play" && this._audiobuffer) this.playBuffer(this._audiobuffer);
    }

    onPropertyChanged(name, value) {
        if (name == "src") {
            this.releaseDroppedFile();
            this.loadSound(value);
        } else if (name == "gain") {
            LGAudio.setNodeValue(this.audionode, "gain", value);
        } else if (name == "playbackRate") {
            for (var j = 0; j < this._audionodes.length; ++j) {
                LGAudio.setNodeValue(this._audionodes[j], "playbackRate", value);
            }
        }
    }

    playBuffer(buffer) {
        const context = LGAudio.getAudioContext();
        const source = context.createBufferSource();
        source.graphnode = this;
        source.buffer = buffer;
        source.loop = this.properties.loop;
        LGAudio.setNodeValue(source, "playbackRate", this.getInputOrProperty("playbackRate"));
        source.connect(this.audionode);
        const graph = this.graph;
        source.onended = () => {
            source.onended = null;
            const index = this._audionodes.indexOf(source);
            if (index !== -1) {
                this._audionodes.splice(index, 1);
                source.disconnect(this.audionode);
            }
            if (this._last_sourcenode === source) this._last_sourcenode = this._audionodes.at(-1) ?? null;
            if (this.graph === graph) this.trigger("ended");
        };
        source.start();
        this._last_sourcenode = source;
        this._audionodes.push(source);
        this.trigger("start");
        return source;
    }

    loadSound(url) {
        this._effectiveSrc = url;
        LGAudio.cancelNodeLoad(this);
        this.stopAllSounds(false);
        this._audiobuffer = null;
        this._loading_audio = false;
        this.boxcolor = LiteGraph.NODE_DEFAULT_BOXCOLOR;
        if (typeof url !== "string" || !url) {
            this.setDirtyCanvas(true);
            return;
        }

        this._loading_audio = true;
        this.boxcolor = "#AA4";
        this.setDirtyCanvas(true);
        LGAudio.loadNodeSound(this, url, buffer => {
            this.boxcolor = LiteGraph.NODE_DEFAULT_BOXCOLOR;
            this._audiobuffer = buffer;
            this._loading_audio = false;
            this.setDirtyCanvas(true);
            if (this.graph?.status === LiteGraph.LGraph.STATUS_RUNNING) this.onStart();
        }, () => {
            this._loading_audio = false;
            this.boxcolor = "#FAA";
            this.setDirtyCanvas(true);
        });
    }

    onGetInputs() {
        return [
            ["playbackRate", "number"],
            ["src", "string"],
            ["Play", LiteGraph.ACTION],
            ["Stop", LiteGraph.ACTION],
        ];
    }

    onGetOutputs() {
        return [
            ["buffer", "audiobuffer"],
            ["start", LiteGraph.EVENT],
            ["ended", LiteGraph.EVENT],
        ];
    }

    onDropFile(file) {
        const previous = this.properties.src;
        this.setProperty("src", "");
        if (this.properties.src !== "") return false;
        this.releaseDroppedFile();
        this._dropped_url = URL.createObjectURL(file);
        this.loadSound(this._dropped_url);
        if (previous) this.graph?.onGraphChanged({ action: "Drop audio file", doSave: true });
        return true;
    }

    static supported_extensions = ["wav", "ogg", "mp3"];
    static "@src" = { widget: "resource" };
}
// Helps connect/disconnect AudioNodes when new connections are made in the node
LGAudioSource.prototype.onConnectionsChange = LGAudio.onConnectionsChange;
LiteGraph.registerNodeType("audio/source", LGAudioSource);

//* ***************************************************

class LGAudioMediaSource {
    static inputProperties = { gain: "gain" };

    static title = "MediaSource";
    static def = {
        display_name: "Microphone",
        description: "Capture sound from the microphone.",
        usage: "Run the graph to request permission. The optional Play and Stop actions unmute and mute input. Stopping the graph releases capture.",
        search_aliases: ["mic", "record", "audio input"],
        properties: {
            gain: { default: 0.5, description: "The volume while its input is not connected." },
        },
        inputs: [
            { name: "gain", type: "number", property: "gain", widget: false, tooltip: "How loud the sound is." },
            { name: "playbackRate", type: "number", optional: true, tooltip: "Has no effect on a live microphone." },
            { name: "Play", type: LiteGraph.ACTION, optional: true, tooltip: "Unmutes the microphone." },
            { name: "Stop", type: LiteGraph.ACTION, optional: true, tooltip: "Mutes the microphone." },
        ],
        outputs: [{ name: "out", type: "audio", tooltip: "The sound of the microphone." }],
        examples: ["Run the graph, allow the microphone and connect out to Analyser to see your voice."],
    };

    constructor() {
        this.properties = { gain: 0.5 };

        this._media_stream = null;

        this.addOutput("out", "audio");
        this.addInput("gain", "number");

        // create gain node to control volume
        var context = LGAudio.getAudioContext();
        this.audionode = context.createGain();
        this.audionode.graphnode = this;
        this.audionode.gain.value = this.properties.gain;
    }

    onAdded(graph) {
        if (graph.status === LiteGraph.LGraph.STATUS_RUNNING) {
            this.onStart();
        }
    }

    onStart() {
        this._paused = false;
        this._captureFailed = false;
        this.updateGain();
        this.openStream();
    }

    onStop() {
        this.onPause();
        this.closeStream();
    }

    onPause() {
        this._paused = true;
        this.updateGain();
    }

    onUnpause() {
        this._paused = false;
        this.updateGain();
    }

    onRemoved() {
        this.onStop();
    }

    closeStream() {
        this._capture = null;
        if (this.audiosource_node) this.audiosource_node.disconnect(this.audionode);
        this.audiosource_node = null;
        for (const track of this._media_stream?.getTracks() ?? []) track.stop();
        this._media_stream = null;
    }

    async openStream() {
        if (this._capture || this._media_stream || this._captureFailed) return;
        const media = globalThis.navigator?.mediaDevices;
        if (typeof media?.getUserMedia !== "function") {
            this._captureFailed = true;
            LiteGraph.logDiagnostic("warn", "audio/media_source", "Media capture is unavailable");
            return;
        }
        const capture = this._capture = {};
        try {
            const stream = await media.getUserMedia({ audio: true, video: false });
            if (this._capture !== capture) {
                for (const track of stream.getTracks()) track.stop();
                return;
            }
            this._media_stream = stream;
            this.audiosource_node = LGAudio.getAudioContext().createMediaStreamSource(stream);
            this.audiosource_node.graphnode = this;
            this.audiosource_node.connect(this.audionode);
            this._capture = null;
            this.boxcolor = "white";
            this.setDirtyCanvas(true);
        } catch (error) {
            if (this._capture !== capture) return;
            this.closeStream();
            this._captureFailed = true;
            this.boxcolor = "red";
            this.setDirtyCanvas(true);
            LiteGraph.logDiagnostic("warn", "audio/media_source", "Could not capture audio", error);
        }
    }

    onExecute() {
        this.openStream();
        this.updateGain();
    }

    onAction(event) {
        if (event === "Play") this._muted = false;
        else if (event === "Stop") this._muted = true;
        else return;
        this.updateGain();
    }

    onPropertyChanged(name, value) {
        if (name === "gain") this.updateGain(value);
    }

    updateGain(value = this.getInputOrProperty("gain")) {
        LGAudio.setNodeValue(this.audionode, "gain", this._paused || this._muted ? 0 : value);
    }

    onGetInputs() {
        return [
            ["playbackRate", "number"],
            ["Play", LiteGraph.ACTION],
            ["Stop", LiteGraph.ACTION],
        ];
    }
}
// Helps connect/disconnect AudioNodes when new connections are made in the node
LGAudioMediaSource.prototype.onConnectionsChange = LGAudio.onConnectionsChange;
LiteGraph.registerNodeType("audio/media_source", LGAudioMediaSource);


class LGAudioAnalyser {
    static inputProperties = { minDecibels: "minDecibels", maxDecibels: "maxDecibels", smoothingTimeConstant: "smoothingTimeConstant" };

    static title = "Analyser";
    static def = {
        display_name: "Audio Analyser",
        description: "Sample the spectrum and waveform of an audio input.",
        usage: "Connect an audio source. The freqs and samples ports reuse byte arrays.",
        search_aliases: ["spectrum", "fft", "waveform"],
        properties: {
            fftSize: { default: 2048, description: "The number of samples per reading, a power of two." },
            minDecibels: { default: -100, description: "The level that gives 0." },
            maxDecibels: { default: -10, description: "The level that gives 255." },
            smoothingTimeConstant: { default: 0.5, description: "How slowly the spectrum changes, from 0 to 1." },
        },
        inputs: [
            { name: "in", type: "audio", tooltip: "The sound to measure." },
            { name: "minDecibels", type: "number", property: "minDecibels", widget: false, optional: true, tooltip: "The level that gives 0." },
            { name: "maxDecibels", type: "number", property: "maxDecibels", widget: false, optional: true, tooltip: "The level that gives 255." },
            { name: "smoothingTimeConstant", type: "number", property: "smoothingTimeConstant", widget: false, optional: true, tooltip: "How slowly the spectrum changes, from 0 to 1." },
        ],
        outputs: [
            { name: "freqs", type: "array", tooltip: "The level of each frequency, from 0 to 255." },
            { name: "samples", type: "array", tooltip: "The shape of the wave, from 0 to 255." },
        ],
        examples: ["Connect freqs to Audio Display to see the sound as bars."],
    };

    constructor() {
        this.properties = {
            fftSize: 2048,
            minDecibels: -100,
            maxDecibels: -10,
            smoothingTimeConstant: 0.5,
        };

        var context = LGAudio.getAudioContext();

        this.audionode = context.createAnalyser();
        this.audionode.graphnode = this;
        this.audionode.fftSize = this.properties.fftSize;
        this.audionode.minDecibels = this.properties.minDecibels;
        this.audionode.maxDecibels = this.properties.maxDecibels;
        this.audionode.smoothingTimeConstant =
            this.properties.smoothingTimeConstant;

        this.addInput("in", "audio");
        this.addOutput("freqs", "array");
        this.addOutput("samples", "array");

        this._freq_bin = null;
        this._time_bin = null;
    }

    onPropertyChanged(name, value) {
        LGAudio.setNodeValue(this.audionode, name, value);
    }

    onExecute() {
        let bufferLength;
        if (this.isOutputConnected(0)) {
            // send FFT
            bufferLength = this.audionode.frequencyBinCount;
            if (!this._freq_bin || this._freq_bin.length != bufferLength) {
                this._freq_bin = new Uint8Array(bufferLength);
            }
            this.audionode.getByteFrequencyData(this._freq_bin);
            this.setOutputData(0, this._freq_bin);
        }

        // send analyzer
        if (this.isOutputConnected(1)) {
            // send Samples
            bufferLength = this.audionode.frequencyBinCount;
            if (!this._time_bin || this._time_bin.length != bufferLength) {
                this._time_bin = new Uint8Array(bufferLength);
            }
            this.audionode.getByteTimeDomainData(this._time_bin);
            this.setOutputData(1, this._time_bin);
        }

        // properties
        for (var i = 1; i < this.inputs.length; ++i) {
            var input = this.inputs[i];
            var v = this.getInputOrProperty(input.name);
            if (v != null) {
                LGAudio.setNodeValue(this.audionode, input.name, v);
            }
        }

        // time domain
        // this.audionode.getFloatTimeDomainData( dataArray );
    }

    onGetInputs() {
        return [
            ["minDecibels", "number"],
            ["maxDecibels", "number"],
            ["smoothingTimeConstant", "number"],
        ];
    }

    onGetOutputs() {
        return [
            ["freqs", "array"],
            ["samples", "array"],
        ];
    }
}
LiteGraph.registerNodeType("audio/analyser", LGAudioAnalyser);


class LGAudioGain {
    static inputProperties = { gain: "gain" };

    static title = "Gain";
    static def = {
        display_name: "Volume",
        description: "Scale the input audio signal.",
        usage: "Connect audio to in and set or wire gain. A gain of 1 leaves the signal unchanged.",
        search_aliases: ["gain", "loudness", "amplify"],
        properties: {
            gain: { default: 1, description: "The amount while its input is not connected." },
        },
        inputs: [
            { name: "in", type: "audio", tooltip: "The sound to change." },
            { name: "gain", type: "number", property: "gain", widget: false, tooltip: "How much to multiply the sound by." },
        ],
        outputs: [{ name: "out", type: "audio", tooltip: "The resulting sound." }],
        examples: ["A gain of 0.5 makes the sound quieter; 0 makes it silent."],
    };

    constructor() {
        // default
        this.properties = { gain: 1 };

        this.audionode = LGAudio.getAudioContext().createGain();
        this.addInput("in", "audio");
        this.addInput("gain", "number");
        this.addOutput("out", "audio");
    }

    onExecute() {
        if (!this.inputs || !this.inputs.length) {
            return;
        }

        for (var i = 1; i < this.inputs.length; ++i) {
            var input = this.inputs[i];
            var v = this.getInputOrProperty(input.name);
            if (v != null) {
                LGAudio.setNodeValue(this.audionode, input.name, v);
            }
        }
    }
}
LGAudio.createAudioNodeWrapper(LGAudioGain);
LiteGraph.registerNodeType("audio/gain", LGAudioGain);


class LGAudioConvolver {

    static title = "Convolver";
    static def = {
        display_name: "Reverb",
        description: "Apply an impulse response to an audio signal.",
        usage: "Set impulse_src or drop an audio file. Normalize controls impulse response normalization.",
        search_aliases: ["echo", "room", "impulse response"],
        properties: {
            impulse_src: { default: "", description: "The address of a recording of the room." },
            normalize: { default: true, description: "Keep the loudness similar for different recordings." },
        },
        inputs: [{ name: "in", type: "audio", tooltip: "The sound to change." }],
        outputs: [{ name: "out", type: "audio", tooltip: "The resulting sound." }],
        examples: ["Use the recording of a clap in a church to place a voice there."],
    };

    constructor() {
        // default
        this.properties = {
            impulse_src: "",
            normalize: true,
        };

        this.audionode = LGAudio.getAudioContext().createConvolver();
        this.addInput("in", "audio");
        this.addOutput("out", "audio");
    }

    onAdded() {
        if (this.properties.impulse_src && !this._audioLoad && !this.audionode.buffer) {
            this.loadImpulse(this.properties.impulse_src);
        }
    }

    onRemoved() {
        LGAudio.cancelNodeLoad(this);
        this.releaseDroppedFile();
        this._impulse_buffer = this.audionode.buffer = null;
    }

    releaseDroppedFile() {
        if (this._dropped_url) URL.revokeObjectURL(this._dropped_url);
        this._dropped_url = null;
    }

    onPropertyChanged(name, value) {
        if (name === "impulse_src") {
            this.releaseDroppedFile();
            this.loadImpulse(value);
        }
    }

    onDropFile(file) {
        const previous = this.properties.impulse_src;
        this.setProperty("impulse_src", "");
        if (this.properties.impulse_src !== "") return false;
        this.releaseDroppedFile();
        this._dropped_url = URL.createObjectURL(file);
        this.loadImpulse(this._dropped_url);
        if (previous) this.graph?.onGraphChanged({ action: "Drop audio impulse", doSave: true });
        return true;
    }

    loadImpulse(url) {
        LGAudio.cancelNodeLoad(this);
        this._impulse_buffer = this.audionode.buffer = null;
        this._loading_impulse = false;
        if (typeof url !== "string" || !url) return;

        this._loading_impulse = true;
        LGAudio.loadNodeSound(this, url, buffer => {
            this._loading_impulse = false;
            this._impulse_buffer = this.audionode.buffer = buffer;
            this.setDirtyCanvas(true);
        }, () => {
            this._loading_impulse = false;
            this.setDirtyCanvas(true);
        });
    }

}
LGAudio.createAudioNodeWrapper(LGAudioConvolver);
LiteGraph.registerNodeType("audio/convolver", LGAudioConvolver);


class LGAudioDynamicsCompressor {
    static inputProperties = { threshold: "threshold", knee: "knee", ratio: "ratio", attack: "attack", release: "release" };

    static title = "DynamicsCompressor";
    static def = {
        display_name: "Compressor",
        description: "Reduce the level of louder parts of an audio signal.",
        usage: "Connect an audio source and configure threshold, knee, ratio, attack and release.",
        search_aliases: ["limiter", "even loudness"],
        properties: {
            threshold: { default: -50, description: "The level in decibels above which the sound gets quieter." },
            knee: { default: 40, description: "How gently the effect starts, in decibels." },
            ratio: { default: 12, description: "How strongly loud parts are lowered." },
            reduction: { default: -20, description: "Saved for old graphs. The browser sets it." },
            attack: { default: 0, description: "How fast it reacts, in seconds." },
            release: { default: 0.25, description: "How fast it lets go, in seconds." },
        },
        inputs: [
            { name: "in", type: "audio", tooltip: "The sound to change." },
            { name: "threshold", type: "number", property: "threshold", widget: false, optional: true, tooltip: "The level in decibels above which the sound gets quieter." },
            { name: "knee", type: "number", property: "knee", widget: false, optional: true, tooltip: "How gently the effect starts, in decibels." },
            { name: "ratio", type: "number", property: "ratio", widget: false, optional: true, tooltip: "How strongly loud parts are lowered." },
            { name: "reduction", type: "number", optional: true, tooltip: "Saved for old graphs. The browser sets it." },
            { name: "attack", type: "number", property: "attack", widget: false, optional: true, tooltip: "How fast it reacts, in seconds." },
            { name: "release", type: "number", property: "release", widget: false, optional: true, tooltip: "How fast it lets go, in seconds." },
        ],
        outputs: [{ name: "out", type: "audio", tooltip: "The resulting sound." }],
        examples: ["Place it before Speakers to keep loud sounds from standing out."],
    };

    constructor() {
        // default
        this.properties = {
            threshold: -50,
            knee: 40,
            ratio: 12,
            reduction: -20,
            attack: 0,
            release: 0.25,
        };

        this.audionode = LGAudio.getAudioContext().createDynamicsCompressor();
        this.addInput("in", "audio");
        this.addOutput("out", "audio");
    }

    onExecute() {
        if (!this.inputs || !this.inputs.length) {
            return;
        }
        for (var i = 1; i < this.inputs.length; ++i) {
            var input = this.inputs[i];
            var v = this.getInputOrProperty(input.name);
            if (v != null && input.name !== "reduction") {
                LGAudio.setNodeValue(this.audionode, input.name, v);
            }
        }
    }

    onGetInputs() {
        return [
            ["threshold", "number"],
            ["knee", "number"],
            ["ratio", "number"],
            ["reduction", "number"],
            ["attack", "number"],
            ["release", "number"],
        ];
    }
}
LGAudio.createAudioNodeWrapper(LGAudioDynamicsCompressor);
LiteGraph.registerNodeType("audio/dynamicsCompressor", LGAudioDynamicsCompressor);


class LGAudioWaveShaper {

    static title = "WaveShaper";
    static desc = "Distortion using wave shape";

    constructor() {
        // default
        this.properties = {};

        this.audionode = LGAudio.getAudioContext().createWaveShaper();
        this.addInput("in", "audio");
        this.addInput("shape", "waveshape");
        this.addOutput("out", "audio");
    }

    onExecute() {
        if (!this.inputs || !this.inputs.length) {
            return;
        }
        var v = this.getInputData(1);
        if (v === undefined) {
            return;
        }
        this.audionode.curve = v;
    }

    setWaveShape(shape) {
        this.audionode.curve = shape;
    }
}
LGAudio.createAudioNodeWrapper(LGAudioWaveShaper);
// disabled till I dont find a way to do a wave shape
// LiteGraph.registerNodeType("audio/waveShaper", LGAudioWaveShaper);


class LGAudioMixer {
    static inputProperties = { gain1: "in1 gain", gain2: "in2 gain" };

    static title = "Mixer";
    static def = {
        display_name: "Audio Mixer",
        description: "Combine two audio inputs with separate gain controls.",
        usage: "Connect in1 and in2 and set their levels with the matching gain inputs.",
        search_aliases: ["combine sounds", "mix audio"],
        properties: {
            gain1: { default: 0.5, description: "The first volume while its input is not connected." },
            gain2: { default: 0.5, description: "The second volume while its input is not connected." },
        },
        inputs: [
            { name: "in1", type: "audio", tooltip: "The first sound." },
            { name: "in1 gain", type: "number", property: "gain1", widget: false, tooltip: "How loud the first sound is." },
            { name: "in2", type: "audio", tooltip: "The second sound." },
            { name: "in2 gain", type: "number", property: "gain2", widget: false, tooltip: "How loud the second sound is." },
        ],
        outputs: [{ name: "out", type: "audio", tooltip: "The resulting sound." }],
        examples: ["Mix a voice at 1 with music at 0.3."],
    };

    constructor() {
        // default
        this.properties = {
            gain1: 0.5,
            gain2: 0.5,
        };

        this.audionode = LGAudio.getAudioContext().createGain();

        this.audionode1 = LGAudio.getAudioContext().createGain();
        this.audionode1.gain.value = this.properties.gain1;
        this.audionode2 = LGAudio.getAudioContext().createGain();
        this.audionode2.gain.value = this.properties.gain2;

        this.audionode1.connect(this.audionode);
        this.audionode2.connect(this.audionode);

        this.addInput("in1", "audio");
        this.addInput("in1 gain", "number");
        this.addInput("in2", "audio");
        this.addInput("in2 gain", "number");

        this.addOutput("out", "audio");
    }

    getAudioNodeInInputSlot(slot) {
        if (slot == 0) {
            return this.audionode1;
        } else if (slot == 2) {
            return this.audionode2;
        }
    }

    onPropertyChanged(name, value) {
        if (name == "gain1") {
            LGAudio.setNodeValue(this.audionode1, "gain", value);
        } else if (name == "gain2") {
            LGAudio.setNodeValue(this.audionode2, "gain", value);
        }
    }

    onExecute() {
        if (!this.inputs || !this.inputs.length) {
            return;
        }

        for (var i = 1; i < this.inputs.length; ++i) {
            var input = this.inputs[i];

            if (input.type == "audio") {
                continue;
            }

            var v = this.getInputOrProperty(input.name, i === 1 ? "gain1" : "gain2");
            if (v === undefined) {
                continue;
            }

            if (i == 1) {
                LGAudio.setNodeValue(this.audionode1, "gain", v);
            } else if (i == 3) {
                LGAudio.setNodeValue(this.audionode2, "gain", v);
            }
        }
    }
}
LGAudio.createAudioNodeWrapper(LGAudioMixer);
LiteGraph.registerNodeType("audio/mixer", LGAudioMixer);


class LGAudioADSR {
    static inputProperties = { A: "A", D: "D", S: "S", R: "R" };

    static title = "ADSR";
    static def = {
        display_name: "Envelope",
        description: "Apply an attack, decay, sustain and release envelope to audio.",
        usage: "Wire gate. A, D and R are times in seconds. S is the sustain level.",
        search_aliases: ["adsr", "fade in", "fade out", "note shape"],
        properties: {
            A: { default: 0.1, description: "The time to full volume, in seconds." },
            D: { default: 0.1, description: "The time to the sustain level, in seconds." },
            S: { default: 0.1, description: "The level while the gate stays true, from 0 to 1." },
            R: { default: 0.1, description: "The time to silence, in seconds." },
        },
        inputs: [
            { name: "in", type: "audio", tooltip: "The sound to change." },
            { name: "gate", type: "boolean", tooltip: "Starts the envelope when true and releases it when false." },
            { name: "A", type: "number", property: "A", widget: false, optional: true, tooltip: "The time to full volume, in seconds." },
            { name: "D", type: "number", property: "D", widget: false, optional: true, tooltip: "The time to the sustain level, in seconds." },
            { name: "S", type: "number", property: "S", widget: false, optional: true, tooltip: "The level while the gate stays true, from 0 to 1." },
            { name: "R", type: "number", property: "R", widget: false, optional: true, tooltip: "The time to silence, in seconds." },
        ],
        outputs: [{ name: "out", type: "audio", tooltip: "The resulting sound." }],
        examples: ["Connect a Button to gate for a tone that fades after you let go."],
    };

    constructor() {
        // default
        this.properties = {
            A: 0.1,
            D: 0.1,
            S: 0.1,
            R: 0.1,
        };

        this.audionode = LGAudio.getAudioContext().createGain();
        this.audionode.gain.value = 0;
        this.addInput("in", "audio");
        this.addInput("gate", "boolean");
        this.addOutput("out", "audio");
        this.gate = false;
    }

    onExecute() {
        var audioContext = LGAudio.getAudioContext();
        var now = audioContext.currentTime;
        var node = this.audionode;
        var gain = node.gain;
        var current_gate = this.getInputData(1);

        var A = this.getInputOrProperty("A");
        var D = this.getInputOrProperty("D");
        var S = this.getInputOrProperty("S");
        var R = this.getInputOrProperty("R");

        if (!this.gate && current_gate) {
            if ([A, D, S].some(value => !Number.isFinite(value))) return;
            A = Math.max(0, A);
            D = Math.max(0, D);
            gain.cancelScheduledValues(0);
            gain.setValueAtTime(0, now);
            gain.linearRampToValueAtTime(1, now + A);
            gain.linearRampToValueAtTime(S, now + A + D);
        } else if (this.gate && !current_gate) {
            const release = Number.isFinite(R) ? Math.max(0, R) : 0;
            gain.cancelScheduledValues(0);
            gain.setValueAtTime(gain.value, now);
            gain.linearRampToValueAtTime(0, now + release);
        }

        this.gate = current_gate;
    }

    onGetInputs() {
        return [
            ["A", "number"],
            ["D", "number"],
            ["S", "number"],
            ["R", "number"],
        ];
    }
}
LGAudio.createAudioNodeWrapper(LGAudioADSR);
LiteGraph.registerNodeType("audio/adsr", LGAudioADSR);


class LGAudioDelay {
    static inputProperties = { delayTime: "time" };

    static title = "Delay";
    static def = {
        display_name: "Audio Delay",
        description: "Delay an audio signal.",
        usage: "Set delayTime or wire time in seconds. The native delay line supports up to ten seconds.",
        search_aliases: ["echo", "later"],
        properties: {
            delayTime: { default: 0.5, description: "The time while its input is not connected." },
        },
        inputs: [
            { name: "in", type: "audio", tooltip: "The sound to change." },
            { name: "time", type: "number", property: "delayTime", widget: false, tooltip: "How long to wait, in seconds, up to 10." },
        ],
        outputs: [{ name: "out", type: "audio", tooltip: "The resulting sound." }],
        examples: ["Mix a sound with a copy delayed by 0.3 seconds for an echo."],
    };

    constructor() {
        // default
        this.properties = { delayTime: 0.5 };

        this.audionode = LGAudio.getAudioContext().createDelay(10);
        this.audionode.delayTime.value = this.properties.delayTime;
        this.addInput("in", "audio");
        this.addInput("time", "number");
        this.addOutput("out", "audio");
    }

    onExecute() {
        var v = this.getInputOrProperty("time", "delayTime");
        if (v !== undefined) {
            LGAudio.setNodeValue(this.audionode, "delayTime", v);
        }
    }
}
LGAudio.createAudioNodeWrapper(LGAudioDelay);
LiteGraph.registerNodeType("audio/delay", LGAudioDelay);


class LGAudioBiquadFilter {
    static inputProperties = { frequency: "frequency", detune: "detune", Q: "Q" };

    static title = "BiquadFilter";
    static def = {
        display_name: "Audio Filter",
        description: "Shape the frequencies of an audio signal.",
        usage: "Choose a filter type and set or wire frequency, detune and Q.",
        search_aliases: ["lowpass", "highpass", "equalizer", "eq"],
        properties: {
            frequency: { default: 350, description: "The frequency in hertz." },
            detune: { default: 0, description: "Fine tuning in hundredths of a semitone." },
            Q: { default: 1, description: "How narrow the filter is." },
            type: { default: "lowpass", type: "enum", values: ["lowpass", "highpass", "bandpass", "lowshelf", "highshelf", "peaking", "notch", "allpass"], description: "The kind of filter." },
        },
        inputs: [
            { name: "in", type: "audio", tooltip: "The sound to change." },
            { name: "frequency", type: "number", property: "frequency", widget: false, optional: true, tooltip: "The frequency in hertz." },
            { name: "detune", type: "number", property: "detune", widget: false, optional: true, tooltip: "Fine tuning in hundredths of a semitone." },
            { name: "Q", type: "number", property: "Q", widget: false, optional: true, tooltip: "How narrow the filter is." },
        ],
        outputs: [{ name: "out", type: "audio", tooltip: "The resulting sound." }],
        examples: ["A lowpass at 500 hertz makes music sound as if it plays next door."],
    };

    constructor() {
        // default
        this.properties = {
            frequency: 350,
            detune: 0,
            Q: 1,
        };
        this.addProperty("type", "lowpass", "enum", {
            values: [
                "lowpass",
                "highpass",
                "bandpass",
                "lowshelf",
                "highshelf",
                "peaking",
                "notch",
                "allpass",
            ],
        });

        // create node
        this.audionode = LGAudio.getAudioContext().createBiquadFilter();

        // slots
        this.addInput("in", "audio");
        this.addOutput("out", "audio");
    }

    onExecute() {
        if (!this.inputs || !this.inputs.length) {
            return;
        }

        for (var i = 1; i < this.inputs.length; ++i) {
            var input = this.inputs[i];
            var v = this.getInputOrProperty(input.name);
            if (v != null) {
                LGAudio.setNodeValue(this.audionode, input.name, v);
            }
        }
    }

    onGetInputs() {
        return [
            ["frequency", "number"],
            ["detune", "number"],
            ["Q", "number"],
        ];
    }
}
LGAudio.createAudioNodeWrapper(LGAudioBiquadFilter);
LiteGraph.registerNodeType("audio/biquadfilter", LGAudioBiquadFilter);


class LGAudioOscillatorNode {
    static inputProperties = { frequency: "frequency", detune: "detune", type: "type" };

    static title = "Oscillator";
    static def = {
        display_name: "Oscillator",
        description: "Generate a continuous waveform.",
        usage: "Start the graph to play the oscillator. Set or wire frequency, detune and waveform type.",
        search_aliases: ["tone", "synth", "sine wave", "beep"],
        properties: {
            frequency: { default: 440, description: "The frequency in hertz." },
            detune: { default: 0, description: "Fine tuning in hundredths of a semitone." },
            type: { default: "sine", type: "enum", values: ["sine", "square", "sawtooth", "triangle", "custom"], description: "The shape of the wave." },
        },
        inputs: [
            { name: "frequency", type: "number", property: "frequency", widget: false, optional: true, tooltip: "The frequency in hertz." },
            { name: "detune", type: "number", property: "detune", widget: false, optional: true, tooltip: "Fine tuning in hundredths of a semitone." },
            { name: "type", type: "string", property: "type", widget: false, optional: true, tooltip: "The shape of the wave: sine, square, sawtooth or triangle." },
        ],
        outputs: [{ name: "out", type: "audio", tooltip: "The tone." }],
        examples: ["A sine of 440 hertz is the note A used for tuning."],
    };

    constructor() {
        // default
        this.properties = {
            frequency: 440,
            detune: 0,
            type: "sine",
        };
        this.addProperty(
            "type",
            "sine",
            "enum", {
                values: [
                    "sine",
                    "square",
                    "sawtooth",
                    "triangle",
                    "custom",
                ],
            },
        );

        // create node
        this.audionode = LGAudio.getAudioContext().createOscillator();

        // slots
        this.addOutput("out", "audio");
    }

    onAdded(graph) {
        if (graph.status === LiteGraph.LGraph.STATUS_RUNNING) this.onStart();
    }

    onStart() {
        if (this._oscillatorStarted) return;
        if (this._oscillatorUsed) {
            LGAudio.changeAllAudiosConnections(this, false);
            this.audionode = LGAudio.getAudioContext().createOscillator();
            for (const name of ["frequency", "detune", "type"]) {
                LGAudio.setNodeValue(this.audionode, name, this.properties[name]);
            }
            LGAudio.changeAllAudiosConnections(this, true);
        }
        this.onExecute();
        try {
            this.audionode.start();
            this._oscillatorUsed = this._oscillatorStarted = true;
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "audio/oscillator", "Could not start oscillator", error);
        }
    }

    onStop() {
        if (!this._oscillatorStarted) return;
        this._oscillatorStarted = false;
        this.audionode.stop();
    }

    onRemoved() {
        this.onStop();
    }

    onPause() {
        this.onStop();
    }

    onUnpause() {
        this.onStart();
    }

    onExecute() {
        for (const { name } of this.inputs ?? []) {
            const value = this.getInputOrProperty(name);
            if (value != null) LGAudio.setNodeValue(this.audionode, name, value);
        }
    }

    onGetInputs() {
        return [
            ["frequency", "number"],
            ["detune", "number"],
            ["type", "string"],
        ];
    }
}
LGAudio.createAudioNodeWrapper(LGAudioOscillatorNode);
LiteGraph.registerNodeType("audio/oscillator", LGAudioOscillatorNode);


class LGAudioVisualization {
    static inputProperties = { mark: "mark" };

    static title = "Visualization";
    static def = {
        display_name: "Audio Display",
        description: "Display byte samples as a waveform or bars.",
        usage: "Wire data from an Analyser. Use mark to highlight a frequency in a spectrum.",
        search_aliases: ["show spectrum", "waveform view"],
        properties: {
            continuous: { default: true, description: "Draw one line instead of bars." },
            mark: { default: -1, description: "The frequency to mark while its input is not connected, or -1 for none." },
        },
        inputs: [
            { name: "data", type: "array", tooltip: "The values to draw, such as those of Analyser." },
            { name: "mark", type: "number", property: "mark", widget: false, tooltip: "A frequency to mark with a line." },
        ],
        outputs: [],
        examples: ["Connect samples of Audio Analyser to see the wave."],
    };

    constructor() {
        this.properties = {
            continuous: true,
            mark: -1,
        };

        this.addInput("data", "array");
        this.addInput("mark", "number");
        this.size = [300, 200];
        this._last_buffer = null;
    }

    onExecute() {
        this._last_buffer = this.getInputData(0);
        this._mark = this.getInputOrProperty("mark");
        this._sampleRate = this._mark >= 0 ? LGAudio.getAudioContext()?.sampleRate : null;
        this.setDirtyCanvas(true, false);
    }

    onDrawForeground(ctx) {
        const buffer = this._last_buffer;
        if (!buffer?.length) return;
        const [width, height] = this.size;
        if (!Number.isFinite(width) || width <= 0) return;
        const columns = Math.min(Math.ceil(width), 4096);
        const delta = buffer.length / columns;

        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = "white";
        ctx.beginPath();
        if (this.properties.continuous) ctx.moveTo(0, height);
        for (let column = 0; column < columns; column++) {
            const x = column * width / columns;
            const y = height - (buffer[Math.floor(column * delta)] / 255) * height;
            if (this.properties.continuous) ctx.lineTo(x, y);
            else {
                ctx.moveTo(x + 0.5, height);
                ctx.lineTo(x + 0.5, y);
            }
        }
        ctx.stroke();

        if (this._mark != null && this._mark >= 0 && this._sampleRate) {
            const x = Math.min(width - 1, 2 * this._mark * width / this._sampleRate);
            ctx.strokeStyle = "red";
            ctx.beginPath();
            ctx.moveTo(x, height);
            ctx.lineTo(x, 0);
            ctx.stroke();
        }
    }

}
LiteGraph.registerNodeType("audio/visualization", LGAudioVisualization);


class LGAudioBandSignal {
    static inputProperties = { band: "band" };

    static title = "Signal";
    static def = {
        display_name: "Frequency Level",
        description: "Extract the level at a frequency from a byte spectrum.",
        usage: "Connect Analyser freqs and set or wire band in hertz. Amplitude scales the result.",
        search_aliases: ["beat detection", "band level", "react to music"],
        properties: {
            band: { default: 440, description: "The frequency while its input is not connected." },
            amplitude: { default: 1, description: "Multiplies the result." },
        },
        inputs: [
            { name: "freqs", type: "array", tooltip: "The spectrum from Analyser." },
            { name: "band", type: "number", property: "band", widget: false, optional: true, tooltip: "The frequency to read, in hertz." },
        ],
        outputs: [{ name: "signal", type: "number", tooltip: "The level at that frequency." }],
        examples: ["Read 60 hertz and connect signal to a size to make it move with the bass."],
    };

    constructor() {
        // default
        this.properties = {
            band: 440,
            amplitude: 1,
        };

        this.addInput("freqs", "array");
        this.addOutput("signal", "number");
    }

    onExecute() {
        const frequencies = this.getInputData(0);
        const band = this.getInputOrProperty("band");
        if (!frequencies?.length || band == null) {
            this.setOutputData(0, band == null ? band : null);
            return;
        }
        const sampleRate = LGAudio.getAudioContext()?.sampleRate;
        const position = 2 * (Number(band) / (sampleRate / frequencies.length));
        if (Number.isNaN(position)) {
            this.setOutputData(0, null);
            return;
        }
        const index = LiteGraph.clamp(position, 0, frequencies.length - 1);
        const left = Math.floor(index);
        const right = Math.min(left + 1, frequencies.length - 1);
        const weight = index - left;
        const sample = frequencies[left] * (1 - weight) + frequencies[right] * weight;
        this.setOutputData(0, (sample / 255) * this.properties.amplitude);
    }

    onGetInputs() {
        return [["band", "number"]];
    }
}
LiteGraph.registerNodeType("audio/signal", LGAudioBandSignal);


class LGAudioScript {

    static title = "Script";

    constructor() {
        // default
        this.properties = { code: LGAudioScript.default_code };

        // create node
        var ctx = LGAudio.getAudioContext();
        this._usesProcessor = typeof ctx.createScriptProcessor === "function";
        if (this._usesProcessor) {
            this.audionode = ctx.createScriptProcessor(4096, 1, 1);
        } else { // buffer size, input channels, output channels
            LiteGraph.logDiagnostic("warn", "audio/script", "ScriptProcessorNode deprecated");
            this.audionode = ctx.createGain(); // bypass audio
        }

        this._processAudio = event => {
            if (LiteGraph.allow_scripts) {
                if (this._compiledCode !== this.properties.code) this.processCode();
                if (this._callback) {
                    this._callback.call(this.audionode, event);
                    return;
                }
            }
            LGAudioScript.passThrough(event);
        };
        if (this._usesProcessor) this.audionode.onaudioprocess = LGAudioScript.passThrough;

        // slots
        this.addInput("in", "audio");
        this.addOutput("out", "audio");
    }

    onAdded(graph) {
        if (graph.status === LiteGraph.LGraph.STATUS_RUNNING) this.onStart();
    }

    onStart() {
        if (this._usesProcessor) this.audionode.onaudioprocess = this._processAudio;
    }

    onStop() {
        if (this._usesProcessor) this.audionode.onaudioprocess = LGAudioScript.passThrough;
    }

    onPause() {
        this.onStop();
    }

    onUnpause() {
        this.onStart();
    }

    onExecute() {
        // Keep the node scheduled so graph lifecycle hooks are delivered.
    }

    onRemoved() {
        this.onStop();
        this._callback = null;
        this._compiledCode = undefined;
    }

    processCode() {
        this._callback = null;
        this._compiledCode = undefined;
        if (!this._usesProcessor || !LiteGraph.allow_scripts || typeof this.properties.code !== "string") return;
        this._compiledCode = this.properties.code;
        try {
            const build = new Function("properties", this._compiledCode);
            const script = new build(this.properties);
            if (typeof script.onaudioprocess === "function") this._callback = script.onaudioprocess;
        } catch (error) {
            LiteGraph.logDiagnostic("error", "audio/script", "Error in onaudioprocess code", error);
        }
    }

    onPropertyChanged(name) {
        if (name === "code") this.processCode();
    }

    static passThrough(event) {
        const { inputBuffer, outputBuffer } = event;
        for (let channel = 0; channel < outputBuffer.numberOfChannels; channel++) {
            const output = outputBuffer.getChannelData(channel);
            if (channel < inputBuffer.numberOfChannels) output.set(inputBuffer.getChannelData(channel));
            else output.fill(0);
        }
    }

    static default_code = LGAudioScript.default_function.toString().replace(/^[^{]*\{/, "").replace(/\}[^}]*$/, "");

    static default_function() {
        this.onaudioprocess = function (audioProcessingEvent) {
            // The input buffer is the song we loaded earlier
            var inputBuffer = audioProcessingEvent.inputBuffer;

            // The output buffer contains the samples that will be modified and played
            var outputBuffer = audioProcessingEvent.outputBuffer;

            // Loop through the output channels (in this case there is only one)
            for (
                var channel = 0;
                channel < outputBuffer.numberOfChannels;
                channel++
            ) {
                var inputData = inputBuffer.getChannelData(channel);
                var outputData = outputBuffer.getChannelData(channel);

                // Loop through the 4096 samples
                for (var sample = 0; sample < inputBuffer.length; sample++) {
                    // make output equal to the same as the input
                    outputData[sample] = inputData[sample];
                }
            }
        };
    }
    "@code" = { widget: "code", type: "code" };

    static def = {
        display_name: "Audio Script",
        description: "Process audio with trusted JavaScript.",
        usage: "Set code to provide an onaudioprocess callback. Processing requires LiteGraph.allow_scripts. Without it, audio passes through.",
        search_aliases: ["custom audio", "process samples"],
        properties: {
            code: { default: LGAudioScript.default_code, description: "JavaScript code that sets this.onaudioprocess." },
        },
        inputs: [{ name: "in", type: "audio", tooltip: "The sound to change." }],
        outputs: [{ name: "out", type: "audio", tooltip: "The resulting sound." }],
        examples: ["With LiteGraph.allow_scripts on, copy each input sample times 0.5 to halve the volume."],
    };
}
LGAudio.createAudioNodeWrapper(LGAudioScript);
LiteGraph.registerNodeType("audio/script", LGAudioScript);


class LGAudioDestination {

    static title = "Destination";
    static def = {
        display_name: "Speakers",
        description: "Send a signal to the AudioContext output.",
        usage: "Connect the final audio signal to in. The browser controls device selection and playback permissions.",
        search_aliases: ["audio output", "play audio", "headphones"],
        inputs: [{ name: "in", type: "audio", tooltip: "The sound to play." }],
        outputs: [],
        examples: ["Connect Oscillator to hear its tone."],
    };

    constructor() {
        this.audionode = LGAudio.getAudioContext().destination;
        this.addInput("in", "audio");
    }
}
LiteGraph.registerNodeType("audio/destination", LGAudioDestination);

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("audio/", ["browser", "audio"]);

// declaration pass (flows track): the envelope follows the audio clock every step
LiteGraph.declareNodeExecution(["audio/adsr"], { ticks: true });
// Volatile (FLW-02), ALWAYS: audio/analyser. The other audio nodes are wired as a Web Audio graph in
// onConnectionsChange and run outside the engine (audit finding 9); they declare nothing yet.

LiteGraph.packs.close("litegraph/audio");
