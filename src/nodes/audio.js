import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/audio" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/audio", version: LiteGraph.VERSION, title: "Audio", description: "Web Audio: sources, oscillators, filters, gain, delay, reverb, analysers and the destination, wired as an audio graph.", tags: ["audio", "sound"], builtin: true });

class LGAudio {

    static audios_connected = {};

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
        if (!this._audio_context) {
            window.AudioContext = window.AudioContext || window.webkitAudioContext;
            LiteGraph.logDiagnostic("trace", "litegraph/audio", "LGAudio","init _audio_context",window.AudioContext);
            if (!window.AudioContext) {
                LiteGraph.logDiagnostic("error", "litegraph/audio", "AudioContext not supported by browser");
                return null;
            }
            try {
                this._audio_context = new AudioContext();
            }catch(e){
                LiteGraph.logDiagnostic("error", "litegraph/audio", "LGAudio","_audio_context failed",this._audio_context);
                this._audio_context = false;
            }
            if(this._audio_context) {
                this._audio_context.onmessage = function (msg) {
                    LiteGraph.logDiagnostic("trace", "litegraph/audio", "msg", msg);
                };
                this._audio_context.onended = function (msg) {
                    LiteGraph.logDiagnostic("trace", "litegraph/audio", "ended", msg);
                };
                this._audio_context.oncomplete = function (msg) {
                    LiteGraph.logDiagnostic("trace", "litegraph/audio", "complete", msg);
                };
            }
        }

        // in case it crashes
        // if(this._audio_context.state == "suspended")
        //	this._audio_context.resume();
        return this._audio_context;
    }

    static connect(audionodeA, audionodeB) {
        try {
            audionodeA.connect(audionodeB);
            this.audios_connected[audionodeA] = audionodeB;
            LiteGraph.logDiagnostic("trace", "litegraph/audio", "LGraphAudio:","audioNodesConnected", audionodeA, audionodeB);
        } catch (err) {
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "LGraphAudio:","connect", err);
        }
    }

    static disconnect(audionodeA, audionodeB) {
        try {
            if(this.audios_connected[audionodeA]){
                audionodeA.disconnect(audionodeB);
                this.audios_connected[audionodeA] = false;
                LiteGraph.logDiagnostic("trace", "litegraph/audio", "LGraphAudio:","audioNodesDisconnected", audionodeA, audionodeB);
            }else{
                LiteGraph.logDiagnostic("trace", "litegraph/audio", "LGraphAudio:","Not disconnecting unexisting connection",this.audios_connected, audionodeA, audionodeB);
            }
        } catch (err) {
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "LGraphAudio:","disconnect", err);
        }
    }

    static changeAllAudiosConnections(node, connect) {
        if (node.inputs) {
            for (let i = 0; i < node.inputs.length; ++i) {
                let input = node.inputs[i];
                let link_info = node.graph.links[input.link];
                if (!link_info) {
                    continue;
                }

                let origin_node = node.graph.getNodeById(link_info.origin_id);
                let origin_audionode = null;
                if (origin_node.getAudioNodeInOutputSlot) {
                    origin_audionode = origin_node.getAudioNodeInOutputSlot(link_info.origin_slot);
                } else {
                    origin_audionode = origin_node.audionode;
                }

                let target_audionode = null;
                if (node.getAudioNodeInInputSlot) {
                    target_audionode = node.getAudioNodeInInputSlot(i);
                } else {
                    target_audionode = node.audionode;
                }

                if (connect) {
                    LGAudio.connect(origin_audionode, target_audionode);
                } else {
                    LGAudio.disconnect(origin_audionode, target_audionode);
                }
            }
        }

        if (node.outputs) {
            for (let i = 0; i < node.outputs.length; ++i) {
                let output = node.outputs[i];
                for (let j = 0; j < output.links.length; ++j) {
                    let link_info = node.graph.links[output.links[j]];
                    if (!link_info) {
                        continue;
                    }

                    let origin_audionode = null;
                    if (node.getAudioNodeInOutputSlot) {
                        origin_audionode = node.getAudioNodeInOutputSlot(i);
                    } else {
                        origin_audionode = node.audionode;
                    }

                    let target_node = node.graph.getNodeById(link_info.target_id);
                    let target_audionode = null;
                    if (target_node.getAudioNodeInInputSlot) {
                        target_audionode = target_node.getAudioNodeInInputSlot(link_info.target_slot);
                    } else {
                        target_audionode = target_node.audionode;
                    }

                    if (connect) {
                        LGAudio.connect(origin_audionode, target_audionode);
                    } else {
                        LGAudio.disconnect(origin_audionode, target_audionode);
                    }
                }
            }
        }
    }


    // used by many nodes
    static onConnectionsChange(connection, slot, connected, link_info) {
        LiteGraph.logDiagnostic("trace", "litegraph/audio", "LGAudio","onConnectionsChange",connection, slot, connected, link_info);

        // only process the outputs events
        if (connection != LiteGraph.OUTPUT) {
            LiteGraph.logDiagnostic("trace", "litegraph/audio", "LGAudio","onConnectionsChange","skip checking INPUT"); // inputs are handled by the output side
            return;
        }

        var target_node = null;
        if (link_info) {
            target_node = this.graph.getNodeById(link_info.target_id);
        }

        if (!target_node) {
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "LGAudio","onConnectionsChange","no target_node");
            return;
        }

        // get origin audionode
        var local_audionode = null;
        if (this.getAudioNodeInOutputSlot) {
            local_audionode = this.getAudioNodeInOutputSlot(slot);
        } else {
            local_audionode = this.audionode;
        }

        // get target audionode
        var target_audionode = null;
        if (target_node.getAudioNodeInInputSlot) {
            target_audionode = target_node.getAudioNodeInInputSlot(link_info.target_slot);
        } else {
            target_audionode = target_node.audionode;
        }

        // do the connection/disconnection
        if (connected) {
            LGAudio.connect(local_audionode, target_audionode);
            LiteGraph.logDiagnostic("trace", "litegraph/audio", "LGAudio","onConnectionsChange","CONNECT");
        } else {
            LGAudio.disconnect(local_audionode, target_audionode);
            LiteGraph.logDiagnostic("trace", "litegraph/audio", "LGAudio","onConnectionsChange","DISCONNECT");
        }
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
        class_object.prototype.onConfigure = function(that){
            LiteGraph.logDiagnostic("trace", "litegraph/audio", that.type,that.id,"audio node configured");
        };
    }

    // contains the samples decoded of the loaded audios in AudioBuffer format
    static cached_audios = {};

    static loadSound(url, on_complete, on_error) {
        if (LGAudio.cached_audios[url] && url.includes("blob:")) {
            if (on_complete) {
                on_complete(LGAudio.cached_audios[url]);
            }
            return;
        }

        if (LGAudio.onProcessAudioURL) {
            url = LGAudio.onProcessAudioURL(url);
        }

        // load new sample
        var request = new XMLHttpRequest();
        request.open("GET", url, true);
        request.responseType = "arraybuffer";

        var context = LGAudio.getAudioContext();

        // Decode asynchronously
        request.onload = function () {
            LiteGraph.logDiagnostic("trace", "litegraph/audio", "AudioSource loaded");
            context.decodeAudioData(
                request.response,
                function (buffer) {
                    LiteGraph.logDiagnostic("trace", "litegraph/audio", "AudioSource decoded");
                    LGAudio.cached_audios[url] = buffer;
                    if (on_complete) {
                        on_complete(buffer);
                    }
                },
                onError,
            );
        };
        request.send();

        function onError(err) {
            LiteGraph.logDiagnostic("warn", "litegraph/audio", "Audio loading sample error:", err);
            if (on_error) {
                on_error(err);
            }
        }

        return request;
    }
}


class LGAudioSource {
    static inputProperties = { src: "src", gain: "gain", playbackRate: "playbackRate" };

    static title = "Source";
    static desc = "Plays an audio file";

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

        // debug
        if (this.properties.src) {
            this.loadSound(this.properties.src);
        }
    }

    onAdded(graph) {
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
        this.stopAllSounds();
        if (this._dropped_url) {
            URL.revokeObjectURL(this._url);
        }
    }

    stopAllSounds() {
        // iterate and stop
        for (var i = 0; i < this._audionodes.length; ++i) {
            if (this._audionodes[i].started) {
                this._audionodes[i].started = false;
                this._audionodes[i].stop();
            }
            // this._audionodes[i].disconnect( this.audionode );
        }
        this._audionodes.length = 0;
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
                if (output.name == "buffer" && this._audiobuffer) {
                    this.setOutputData(i, this._audiobuffer);
                }
            }
        }
    }

    onAction(event) {
        if (this._audiobuffer) {
            if (event == "Play") {
                this.playBuffer(this._audiobuffer);
            } else if (event == "Stop") {
                this.stopAllSounds();
            }
        }
    }

    onPropertyChanged(name, value) {
        if (name == "src") {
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
        var that = this;
        var context = LGAudio.getAudioContext();

        // create a new audionode (this is mandatory, AudioAPI doesnt like to reuse old ones)
        var audionode = context.createBufferSource(); // create a AudioBufferSourceNode
        this._last_sourcenode = audionode;
        audionode.graphnode = this;
        audionode.buffer = buffer;
        audionode.loop = this.properties.loop;
        LGAudio.setNodeValue(audionode, "playbackRate", this.getInputOrProperty("playbackRate"));
        this._audionodes.push(audionode);
        audionode.connect(this.audionode); // connect to gain

        this._audionodes.push(audionode);

        this.trigger("start");

        audionode.onended = function () {
            // console.log?.("ended!");
            that.trigger("ended");
            // remove
            var index = that._audionodes.indexOf(audionode);
            if (index != -1) {
                that._audionodes.splice(index, 1);
            }
        };

        if (!audionode.started) {
            audionode.started = true;
            audionode.start();
        }
        return audionode;
    }

    loadSound(url) {
        this._effectiveSrc = url;
        var that = this;

        // kill previous load
        if (this._request) {
            this._request.abort();
            this._request = null;
        }

        this._audiobuffer = null; // points to the audiobuffer once the audio is loaded
        this._loading_audio = false;

        if (!url) {
            return;
        }

        this._request = LGAudio.loadSound(url, (buffer) => {
            this.boxcolor = LiteGraph.NODE_DEFAULT_BOXCOLOR;
            that._audiobuffer = buffer;
            that._loading_audio = false;
            // if is playing, then play it
            if (that.graph && that.graph.status === LiteGraph.LGraph.STATUS_RUNNING) {
                that.onStart();
            } // this controls the autoplay already
        });

        this._loading_audio = true;
        this.boxcolor = "#AA4";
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
        if (this._dropped_url) {
            URL.revokeObjectURL(this._dropped_url);
        }
        var url = URL.createObjectURL(file);
        this.properties.src = url;
        this.loadSound(url);
        this._dropped_url = url;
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
    static desc = "Plays microphone";

    constructor() {
        this.properties = { gain: 0.5 };

        this._audionodes = [];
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
        if (this._media_stream == null && !this._waiting_confirmation) {
            this.openStream();
        }
    }

    onStop() {
        this.audionode.gain.value = 0;
    }

    onPause() {
        this.audionode.gain.value = 0;
    }

    onUnpause() {
        this.audionode.gain.value = this.properties.gain;
    }

    onRemoved() {
        this.audionode.gain.value = 0;
        if (this.audiosource_node) {
            this.audiosource_node.disconnect(this.audionode);
            this.audiosource_node = null;
        }
        if (this._media_stream) {
            var tracks = this._media_stream.getTracks();
            if (tracks.length) {
                tracks[0].stop();
            }
        }
    }

    openStream() {
        if (!navigator.mediaDevices) {
            LiteGraph.logDiagnostic("warn", "audio/media_source", "Media capture is unavailable in this browser");
            return;
        }

        this._waiting_confirmation = true;

        // Not showing vendor prefixes.
        navigator.mediaDevices
            .getUserMedia({ audio: true, video: false })
            .then(this.streamReady.bind(this))
            .catch(onFailSoHard);

        var that = this;
        function onFailSoHard(err) {
            LiteGraph.logDiagnostic("warn", "audio/media_source", "Media rejected", err);
            that._media_stream = false;
            that.boxcolor = "red";
        }
    }

    streamReady(localMediaStream) {
        this._media_stream = localMediaStream;
        // this._waiting_confirmation = false;

        // init context
        if (this.audiosource_node) {
            this.audiosource_node.disconnect(this.audionode);
        }
        var context = LGAudio.getAudioContext();
        this.audiosource_node = context.createMediaStreamSource(localMediaStream);
        this.audiosource_node.graphnode = this;
        this.audiosource_node.connect(this.audionode);
        this.boxcolor = "white";
    }

    onExecute() {
        if (this._media_stream == null && !this._waiting_confirmation) {
            this.openStream();
        }

        if (!this._muted) LGAudio.setNodeValue(this.audionode, "gain", this.getInputOrProperty("gain"));
    }

    onAction(event) {
        if (event == "Play") {
            this._muted = false;
            LGAudio.setNodeValue(this.audionode, "gain", this.getInputOrProperty("gain"));
        } else if (event == "Stop") {
            this._muted = true;
            this.audionode.gain.value = 0;
        }
    }

    onPropertyChanged(name, value) {
        if (name == "gain") {
            LGAudio.setNodeValue(this.audionode, "gain", value);
        }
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
    static desc = "Audio Analyser";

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
    static desc = "Audio gain";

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
    static desc = "Convolves the signal (used for reverb)";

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

    onRemoved() {
        if (this._dropped_url) {
            URL.revokeObjectURL(this._dropped_url);
        }
    }

    onPropertyChanged(name, value) {
        if (name == "impulse_src") {
            this.loadImpulse(value);
        } else if (name == "normalize") {
            this.audionode.normalize = value;
        }
    }

    onDropFile(file) {
        if (this._dropped_url) {
            URL.revokeObjectURL(this._dropped_url);
        }
        this._dropped_url = URL.createObjectURL(file);
        this.properties.impulse_src = this._dropped_url;
        this.loadImpulse(this._dropped_url);
    }

    loadImpulse(url) {
        var that = this;

        // kill previous load
        if (this._request) {
            this._request.abort();
            this._request = null;
        }

        this._impulse_buffer = null;
        this._loading_impulse = false;

        if (!url) {
            return;
        }

        // load new sample
        this._request = LGAudio.loadSound(url, inner);
        this._loading_impulse = true;

        // Decode asynchronously
        function inner(buffer) {
            that._impulse_buffer = buffer;
            that.audionode.buffer = buffer;
            LiteGraph.logDiagnostic("trace", "audio/convolver", "Impulse signal set");
            that._loading_impulse = false;
        }
    }
}
LGAudio.createAudioNodeWrapper(LGAudioConvolver);
LiteGraph.registerNodeType("audio/convolver", LGAudioConvolver);


class LGAudioDynamicsCompressor {
    static inputProperties = { threshold: "threshold", knee: "knee", ratio: "ratio", attack: "attack", release: "release" };

    static title = "DynamicsCompressor";
    static desc = "Dynamics Compressor";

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
    static desc = "Audio mixer";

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
    static desc = "Audio envelope";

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

        if ([A, D, S, R].some((value) => !Number.isFinite(value))) return;
        if (!this.gate && current_gate) {
            gain.cancelScheduledValues(0);
            gain.setValueAtTime(0, now);
            gain.linearRampToValueAtTime(1, now + A);
            gain.linearRampToValueAtTime(S, now + A + D);
        } else if (this.gate && !current_gate) {
            gain.cancelScheduledValues(0);
            gain.setValueAtTime(gain.value, now);
            gain.linearRampToValueAtTime(0, now + R);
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
    static desc = "Audio delay";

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
    static desc = "Audio filter";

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
    static desc = "Oscillator";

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

    onStart() {
        if (!this.audionode.started) {
            this.audionode.started = true;
            try {
                this.audionode.start();
            } catch (error) {
                LiteGraph.logDiagnostic("warn", "audio/oscillator", error);
            }
        }
    }

    onStop() {
        if (this.audionode.started) {
            this.audionode.started = false;
            this.audionode.stop();
        }
    }

    onPause() {
        this.onStop();
    }

    onUnpause() {
        this.onStart();
    }

    onExecute() {
        if (!this.inputs || !this.inputs.length) {
            return;
        }

        for (var i = 0; i < this.inputs.length; ++i) {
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
            ["type", "string"],
        ];
    }
}
LGAudio.createAudioNodeWrapper(LGAudioOscillatorNode);
LiteGraph.registerNodeType("audio/oscillator", LGAudioOscillatorNode);


class LGAudioVisualization {
    static inputProperties = { mark: "mark" };

    static title = "Visualization";
    static desc = "Audio Visualization";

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
        this.setDirtyCanvas(true, false);
    }

    onDrawForeground(ctx) {
        if (!this._last_buffer) {
            return;
        }

        var buffer = this._last_buffer;

        // delta represents how many samples we advance per pixel
        var delta = buffer.length / this.size[0];
        var h = this.size[1];

        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, this.size[0], this.size[1]);
        ctx.strokeStyle = "white";
        ctx.beginPath();
        var x = 0;

        if (this.properties.continuous) {
            ctx.moveTo(x, h);
            for (let i = 0; i < buffer.length; i += delta) {
                ctx.lineTo(x, h - (buffer[i | 0] / 255) * h);
                x++;
            }
        } else {
            for (let i = 0; i < buffer.length; i += delta) {
                ctx.moveTo(x + 0.5, h);
                ctx.lineTo(x + 0.5, h - (buffer[i | 0] / 255) * h);
                x++;
            }
        }
        ctx.stroke();

        const mark = this.getInputOrProperty("mark");
        if (mark != null && mark >= 0) {
            var samplerate = LGAudio.getAudioContext().sampleRate;
            var binfreq = samplerate / buffer.length;
            x = (2 * (mark / binfreq)) / delta;
            if (x >= this.size[0]) {
                x = this.size[0] - 1;
            }
            ctx.strokeStyle = "red";
            ctx.beginPath();
            ctx.moveTo(x, h);
            ctx.lineTo(x, 0);
            ctx.stroke();
        }
    }
}
LiteGraph.registerNodeType("audio/visualization", LGAudioVisualization);


class LGAudioBandSignal {
    static inputProperties = { band: "band" };

    static title = "Signal";
    static desc = "extract the signal of some frequency";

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
        this._freqs = this.getInputData(0);
        if (!this._freqs) {
            return;
        }

        var band = this.getInputOrProperty("band");
        if (band == null) return this.setOutputData(0, band);

        var samplerate = LGAudio.getAudioContext().sampleRate;
        var binfreq = samplerate / this._freqs.length;
        var index = 2 * (band / binfreq);
        var v = 0;
        if (index < 0) {
            v = this._freqs[0];
        }
        if (index >= this._freqs.length) {
            v = this._freqs[this._freqs.length - 1];
        } else {
            var pos = index | 0;
            var v0 = this._freqs[pos];
            var v1 = this._freqs[pos + 1];
            var f = index - pos;
            v = v0 * (1 - f) + v1 * f;
        }

        this.setOutputData(0, (v / 255) * this.properties.amplitude);
    }

    onGetInputs() {
        return [["band", "number"]];
    }
}
LiteGraph.registerNodeType("audio/signal", LGAudioBandSignal);


class LGAudioScript {

    static title = "Script";
    static desc = "apply script to signal";

    constructor() {
        if (!LGAudioScript.default_code) {
            var code = LGAudioScript.default_function.toString();
            var index = code.indexOf("{") + 1;
            var index2 = code.lastIndexOf("}");
            LGAudioScript.default_code = code.substr(index, index2 - index);
        }

        // default
        this.properties = { code: LGAudioScript.default_code };

        // create node
        var ctx = LGAudio.getAudioContext();
        if (ctx.createScriptProcessor) {
            this.audionode = ctx.createScriptProcessor(4096, 1, 1);
        } else { // buffer size, input channels, output channels
            LiteGraph.logDiagnostic("warn", "audio/script", "ScriptProcessorNode deprecated");
            this.audionode = ctx.createGain(); // bypass audio
        }

        this.processCode();
        if (!LGAudioScript._bypass_function) {
            LGAudioScript._bypass_function = this.audionode.onaudioprocess;
        }

        // slots
        this.addInput("in", "audio");
        this.addOutput("out", "audio");
    }

    onAdded(graph) {
        if (graph.status == LiteGraph.LGraph.STATUS_RUNNING) {
            this.audionode.onaudioprocess = this._callback;
        }
    }

    onStart() {
        this.audionode.onaudioprocess = this._callback;
    }

    onStop() {
        this.audionode.onaudioprocess = LGAudioScript._bypass_function;
    }

    onPause() {
        this.audionode.onaudioprocess = LGAudioScript._bypass_function;
    }

    onUnpause() {
        this.audionode.onaudioprocess = this._callback;
    }

    onExecute() {
        // nothing! because we need an onExecute to receive onStart... fix that
    }

    onRemoved() {
        this.audionode.onaudioprocess = LGAudioScript._bypass_function;
    }

    processCode() {
        try {
            var func = new Function("properties", this.properties.code);
            this._script = new func(this.properties);
            this._old_code = this.properties.code;
            this._callback = this._script.onaudioprocess;
        } catch (err) {
            LiteGraph.logDiagnostic("error", "audio/script", "Error in onaudioprocess code", err);
            this._callback = LGAudioScript._bypass_function;
            this.audionode.onaudioprocess = this._callback;
        }
    }

    onPropertyChanged(name, value) {
        if (name == "code") {
            this.properties.code = value;
            this.processCode();
            if (this.graph && this.graph.status == LiteGraph.LGraph.STATUS_RUNNING) {
                this.audionode.onaudioprocess = this._callback;
            }
        }
    }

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
}
LGAudio.createAudioNodeWrapper(LGAudioScript);
LiteGraph.registerNodeType("audio/script", LGAudioScript);


class LGAudioDestination {

    static title = "Destination";
    static desc = "Audio output";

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
