import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/graphics" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/graphics", version: LiteGraph.VERSION, title: "Graphics", description: "2D images and canvas drawing, colours, image fades and video or webcam frames.", tags: ["image", "2d", "draw"], tier: "specialist", builtin: true });


class GraphicsPlot {

    static title = "Plot";
    static desc = "Plot recent numeric samples over time.";
    static usage = "Connect A, B, C or D. Each input has its own trace. A collapsed node pauses sampling.";

    constructor() {
        this.addInput("A", "Number");
        this.addInput("B", "Number");
        this.addInput("C", "Number");
        this.addInput("D", "Number");

        this.values = [[], [], [], []];
        this.properties = { scale: 2 };
    }

    onExecute() {
        if (this.flags.collapsed) {
            return;
        }

        var size = this.size;

        for (var i = 0; i < 4; ++i) {
            var v = this.getInputData(i);
            if (v == null) {
                continue;
            }
            var values = this.values[i];
            values.push(v);
            const limit = Math.max(0, Math.floor(size[0]));
            if (values.length > limit) values.splice(0, values.length - limit);
        }
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed) {
            return;
        }

        var size = this.size;

        var scale = (0.5 * size[1]) / this.properties.scale;
        var colors = GraphicsPlot.colors;
        var offset = size[1] * 0.5;

        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, size[0], size[1]);
        ctx.strokeStyle = "#555";
        ctx.beginPath();
        ctx.moveTo(0, offset);
        ctx.lineTo(size[0], offset);
        ctx.stroke();

        if (this.inputs) {
            for (let i = 0; i < 4; ++i) {
                let values = this.values[i];
                if (this.inputs[i]?.link == null || !values.length) {
                    continue;
                }
                ctx.strokeStyle = colors[i];
                ctx.beginPath();
                let v = values[0] * scale * -1 + offset;
                ctx.moveTo(0, LiteGraph.clamp(v, 0, size[1]));
                for (let j = 1; j < values.length && j < size[0]; ++j) {
                    v = values[j] * scale * -1 + offset;
                    ctx.lineTo(j, LiteGraph.clamp(v, 0, size[1]));
                }
                ctx.stroke();
            }
        }
    }
    static colors = ["#FFF", "#F99", "#9F9", "#99F"];
}
LiteGraph.registerNodeType("graphics/plot", GraphicsPlot);


class GraphicsImage {

    static title = "Image";
    static desc = "Load an image from a URL or a dropped file.";
    static usage = "Set url or drop an image. The frame becomes available when the image has loaded. Dropped files must be selected again after reopening.";

    constructor() {
        this.addOutput("frame", "image");
        this.properties = { url: "" };
    }

    onStart() { this.onAdded(); }

    onAdded() {
        if (this.properties["url"] != "" && this.img == null) {
            this.loadImage(this.properties["url"]);
        }
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed) {
            return;
        }
        if (this.img && this.size[0] > 5 && this.size[1] > 5 && this.img.width) {
            ctx.drawImage(this.img, 0, 0, this.size[0], this.size[1]);
        }
    }

    onExecute() {
        this.releaseRetainedImage();
        if (!this.img) {
            this.boxcolor = "#000";
        }
        if (this.img && this.img.width) {
            this.setOutputData(0, this.img);
        } else {
            this.setOutputData(0, null);
        }
        if (this.img && this.img.dirty) {
            this.img.dirty = false;
        }
    }

    onPropertyChanged(name, value) {
        if (name === "url" && !(this._droppingImage && this.getCompatibilityProfile() === "legacy")) this.loadImage(value);
    }

    releaseRetainedImage() {
        const retained = this._retainedImage;
        this._retainedImage = null;
        if (!retained) return;
        retained.image.removeAttribute("src");
        if (retained.url) URL.revokeObjectURL(retained.url);
    }

    releaseImage(keepCompleted = false) {
        if (this.img) {
            this.img.onload = this.img.onerror = null;
            if (keepCompleted && !this._retainedImage && this.img.width && this.getOutputData(0) === this.img) {
                this._retainedImage = { image: this.img, url: this._url };
            } else {
                this.img.removeAttribute("src");
                if (this._url) URL.revokeObjectURL(this._url);
            }
            this.img = null;
        } else if (this._url) URL.revokeObjectURL(this._url);
        this._url = null;
        if (!keepCompleted) this.releaseRetainedImage();
    }

    loadImage(url, callback, owned = false) {
        this.releaseImage(this.getCompatibilityProfile() === "legacy");
        if (typeof url !== "string" || !url || !globalThis.document) {
            this.boxcolor = "#000";
            this.setOutputData(0, null);
            this.setDirtyCanvas(true);
            return;
        }

        if (owned) this._url = url;
        const img = this.img = document.createElement("img");
        this.boxcolor = "#F95";
        if (this.getCompatibilityProfile() !== "legacy") this.setOutputData(0, null);
        img.onload = () => {
            if (this.img !== img) return;
            callback?.(img);
            img.dirty = true;
            this.boxcolor = "#9F9";
            this.setDirtyCanvas(true);
        };
        img.onerror = () => {
            if (this.img !== img) return;
            this.boxcolor = "red";
            this.setDirtyCanvas(true);
            LiteGraph.logDiagnostic("warn", "graphics/image", "Error loading the image: " + url);
        };
        img.src = LiteGraph.proxy && /^https?:\/\//i.test(url)
            ? LiteGraph.proxy + url.slice(url.indexOf("://") + 3) : url;
    }

    onWidget(e, widget) {
        if (widget.name === "load" && !this._url) this.loadImage(this.properties.url);
    }

    onDropFile(file) {
        const previous = this.properties.url;
        this._droppingImage = true;
        try { this.setProperty("url", ""); }
        finally { this._droppingImage = false; }
        if (this.properties.url !== "") return false;
        this.loadImage(URL.createObjectURL(file), img => {
            this.size[1] = (img.height / img.width) * this.size[0];
        }, true);
        if (previous) this.graph?.onGraphChanged({ action: "Drop image", doSave: true });
        return true;
    }

    _releaseResources() { this.releaseImage(); }
    onRemoved() { this.releaseImage(); }
    onConfigure() { this.releaseRetainedImage(); }


    static widgets = [{ name: "load", text: "Load", type: "button" }];
    static supported_extensions = ["jpg", "jpeg", "png", "gif"];
}
LiteGraph.registerNodeType("graphics/image", GraphicsImage);


class ColorPalette {

    static title = "Palette";
    static desc = "Interpolate between saved RGB color stops.";
    static def = {
        usage: "Set colorA through colorD and wire a factor from 0 to 1. Missing or non-numeric factors use 0.5. Empty or invalid stops are skipped. Color returns normalized RGB and Hex returns CSS rgba text.",
    };

    constructor() {
        this.addInput("f", "number");
        this.addOutput("Color", "color");
        this.addOutput("Hex", "string");
        this.addProperty("colorA", "#444444", "string");
        this.addProperty("colorB", "#44AAFF", "string");
        this.addProperty("colorC", "#44FFAA", "string");
        this.addProperty("colorD", "#FFFFFF", "string");
    }

    onExecute() {
        const { colorA, colorB, colorC, colorD } = this.properties;
        const stops = [];
        for (const value of [colorA, colorB, colorC, colorD]) {
            if (typeof value !== "string") continue;
            const digits = value.trim().replace(/^#/, "");
            if (!/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(digits)) continue;
            // Keep RGB channels only, including for colors saved with an alpha component.
            const rgb = digits.length <= 4
                ? digits.slice(0, 3).replace(/./g, digit => digit + digit)
                : digits.slice(0, 6);
            stops.push(LiteGraph.hex2num(rgb));
        }

        let color = null;
        if (stops.length) {
            const input = this.getInputData(0);
            const factor = typeof input === "number" && !Number.isNaN(input)
                ? LiteGraph.clamp(input, 0, 1)
                : 0.5;
            const position = (stops.length - 1) * factor;
            const index = Math.floor(position);
            const weight = position - index;
            const next = stops[Math.min(index + 1, stops.length - 1)];
            color = stops[index].map((channel, i) => (channel * (1 - weight) + next[i] * weight) / 255);
        }

        const cssColor = color ? LiteGraph.colorToString(color) : null;
        if (this.boxcolor !== cssColor) {
            this.boxcolor = cssColor;
            this.setDirtyCanvas(true);
        }
        this.setOutputData(0, color);
        this.setOutputData(1, cssColor);
    }
}
LiteGraph.registerNodeType("color/palette", ColorPalette);


class ImageFrame {

    static title = "Frame";
    static desc = "Preview an image or canvas frame.";
    static usage = "Connect a frame. Resize box fits the node to the source dimensions. View Image uses the host preview helper when available.";

    constructor() {
        this.addInput("", "image,canvas");
        this.size = [200, 200];
    }

    onDrawBackground(ctx) {
        if (this.frame && !this.flags.collapsed) {
            ctx.drawImage(this.frame, 0, 0, this.size[0], this.size[1]);
        }
    }

    onExecute() {
        this.frame = this.getInputData(0);
        this.setDirtyCanvas(true);
    }

    onWidget(e, widget) {
        if (widget.name == "resize" && this.frame) {
            var width = this.frame.width;
            var height = this.frame.height;

            if (!width && this.frame.videoWidth != null) {
                width = this.frame.videoWidth;
                height = this.frame.videoHeight;
            }

            if (width && height) {
                this.size = [width, height];
            }
            this.setDirtyCanvas(true, true);
        } else if (widget.name == "view") {
            this.show();
        }
    }

    show() {
        // var str = this.canvas.toDataURL("image/png");
        // showElement is an optional host-page helper
        if (typeof showElement === "function" && this.frame) {
            showElement(this.frame);
        }
    }

    static widgets = [
        { name: "resize", text: "Resize box", type: "button" },
        { name: "view", text: "View Image", type: "button" },
    ];
}
LiteGraph.registerNodeType("graphics/frame", ImageFrame);


// Accepts what CanvasRenderingContext2D.drawImage takes; anything else would throw.
function isDrawableImage(value) {
    if (!value || typeof value !== "object") return false;
    var types = ["HTMLImageElement", "HTMLCanvasElement", "HTMLVideoElement",
        "ImageBitmap", "OffscreenCanvas", "SVGImageElement", "VideoFrame"];
    for (var i = 0; i < types.length; ++i) {
        var Ctor = globalThis[types[i]];
        if (typeof Ctor === "function" && value instanceof Ctor) return true;
    }
    return false;
}

class ImageFade {

    static title = "Image fade";
    static desc = "Blend two images into one canvas.";
    static usage = "Connect img1 and img2. A wired fade controls the second image's opacity. Width and height set the canvas dimensions.";

    constructor() {
        this.addInputs([
            ["img1", "image"],
            ["img2", "image"],
            ["fade", "number"],
        ]);
        this.addOutput("", "image");
        this.properties = { fade: 0.5, width: 512, height: 512 };
    }

    onAdded() {
        this.createCanvas();
        var ctx = this.canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, this.properties["width"], this.properties["height"]);
    }

    createCanvas() {
        this.canvas = document.createElement("canvas");
        this.canvas.width = this.properties["width"];
        this.canvas.height = this.properties["height"];
    }

    onExecute() {
        if (!this.canvas) this.createCanvas();
        const { width, height } = this.properties;
        if (this.canvas.width !== Number(width)) this.canvas.width = width;
        if (this.canvas.height !== Number(height)) this.canvas.height = height;
        const ctx = this.canvas.getContext("2d");
        if (!ctx) return;

        var A = this.getInputData(0);
        if (isDrawableImage(A)) {
            ctx.drawImage(A, 0, 0, this.canvas.width, this.canvas.height);
        }

        var fade = this.getInputData(2);
        if (typeof fade !== "number" || !Number.isFinite(fade)) {
            fade = this.properties["fade"];
        }

        const B = this.getInputData(1);
        if (isDrawableImage(B)) {
            ctx.save();
            try {
                ctx.globalAlpha = fade;
                ctx.drawImage(B, 0, 0, this.canvas.width, this.canvas.height);
            } finally {
                ctx.restore();
            }
        }

        this.setOutputData(0, this.canvas);
        this.setDirtyCanvas(true);
    }

    static widgets = [
        { name: "resizeA", text: "Resize to A", type: "button" },
        { name: "resizeB", text: "Resize to B", type: "button" },
    ];
}
LiteGraph.registerNodeType("graphics/imagefade", ImageFade);


class ImageCrop {

    static title = "Crop";
    static desc = "Draw a region of an image into a fixed-size canvas.";
    static usage = "Set width, height, x, y and scale. The result is a reusable canvas. Missing input yields no frame.";

    constructor() {
        this.addInput("", "image");
        this.addOutput("", "image");
        this.properties = { width: 256, height: 256, x: 0, y: 0, scale: 1.0 };
        this.size = [50, 20];
    }

    onAdded() {
        this.createCanvas();
    }

    createCanvas() {
        this.canvas = document.createElement("canvas");
        this.canvas.width = this.properties["width"];
        this.canvas.height = this.properties["height"];
    }

    onExecute() {
        var input = this.getInputData(0);
        if (!this.canvas) this.createCanvas();
        const ctx = this.canvas.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        if (isDrawableImage(input) && input.width) {
            ctx.drawImage(
                input,
                -this.properties["x"],
                -this.properties["y"],
                input.width * this.properties["scale"],
                input.height * this.properties["scale"],
            );
            this.setOutputData(0, this.canvas);
        } else {
            this.setOutputData(0, null);
        }
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed) {
            return;
        }
        if (this.canvas) {
            ctx.drawImage(
                this.canvas,
                0,
                0,
                this.canvas.width,
                this.canvas.height,
                0,
                0,
                this.size[0],
                this.size[1],
            );
        }
    }

    onPropertyChanged(name, value) {
        this.properties[name] = value;

        if (name == "scale") {
            this.properties[name] = parseFloat(value);
            if (this.properties[name] == 0) {
                LiteGraph.logDiagnostic("error", "graphics/cropImage", "Error in scale");
                this.properties[name] = 1.0;
            }
        } else {
            this.properties[name] = parseInt(value);
        }

        this.createCanvas();

        return true;
    }
}
LiteGraph.registerNodeType("graphics/cropImage", ImageCrop);


class CanvasNode {

    static title = "Canvas";
    static desc = "Provide a reusable 2D drawing canvas.";
    static usage = "Set width and height. Enable autoclear for a fresh frame, or trigger clear to erase the canvas manually.";

    constructor() {
        this.addInput("clear", LiteGraph.ACTION);
        this.addOutput("", "canvas");
        this.properties = { width: 512, height: 512, autoclear: true };

        this.canvas = document.createElement("canvas");
        this.ctx = this.canvas.getContext("2d");
    }

    onExecute() {
        var canvas = this.canvas;
        var w = this.properties.width | 0;
        var h = this.properties.height | 0;
        if (canvas.width != w) {
            canvas.width = w;
        }
        if (canvas.height != h) {
            canvas.height = h;
        }

        if (this.properties.autoclear) {
            this.ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        this.setOutputData(0, canvas);
    }

    onAction(action) {
        if (action == "clear") {
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        }
    }
}
LiteGraph.registerNodeType("graphics/canvas", CanvasNode);


class DrawImageNode {

    static title = "DrawImage";
    static desc = "Draw an image into a shared canvas.";
    static usage = "Connect canvas and img. Supply x, y and opacity. The node modifies the incoming canvas.";

    constructor() {
        this.addInput("canvas", "canvas");
        this.addInput("img", "image,canvas");
        this.addInput("x", "number");
        this.addInput("y", "number");
        this.properties = { x: 0, y: 0, opacity: 1 };
    }

    onExecute() {
        var canvas = this.getInputData(0);
        if (!canvas || typeof canvas.getContext !== "function") {
            return;
        }

        var img = this.getInputOrProperty("img");
        if (!isDrawableImage(img)) {
            return;
        }

        var x = this.getInputOrProperty("x");
        var y = this.getInputOrProperty("y");
        var ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.save();
        try {
            ctx.globalAlpha *= this.properties.opacity;
            ctx.drawImage(img, x, y);
        } finally {
            ctx.restore();
        }
    }
}
LiteGraph.registerNodeType("graphics/drawImage", DrawImageNode);


class DrawRectangleNode {

    static title = "DrawRectangle";
    static desc = "Draw a filled rectangle into a shared canvas.";
    static usage = "Connect canvas and set or wire x, y, w and h. Color and opacity affect the fill.";

    constructor() {
        this.addInput("canvas", "canvas");
        this.addInput("x", "number");
        this.addInput("y", "number");
        this.addInput("w", "number");
        this.addInput("h", "number");
        this.properties = {
            x: 0,
            y: 0,
            w: 10,
            h: 10,
            color: "white",
            opacity: 1,
        };
    }

    onExecute() {
        var canvas = this.getInputData(0);
        if (!canvas || typeof canvas.getContext !== "function") {
            return;
        }

        var x = this.getInputOrProperty("x");
        var y = this.getInputOrProperty("y");
        var w = this.getInputOrProperty("w");
        var h = this.getInputOrProperty("h");
        var ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.save();
        try {
            ctx.fillStyle = this.properties.color;
            ctx.globalAlpha *= this.properties.opacity;
            ctx.fillRect(x, y, w, h);
        } finally {
            ctx.restore();
        }
    }
}
LiteGraph.registerNodeType("graphics/drawRectangle", DrawRectangleNode);


class ImageVideo {

    static title = "Video";
    static desc = "Play a video and expose its current frame and timing.";
    static usage = "Set url. Wire a normalized t from 0 to 1 to seek and pause. The other outputs report seconds.";

    constructor() {
        this.addInput("t", "number");
        this.addOutputs([
            ["frame", "image"],
            ["t", "number"],
            ["d", "number"],
        ]);
        this.properties = { url: "", use_proxy: true };
    }

    onExecute() {
        const { url, use_proxy } = this.properties;
        if (url !== this._video_url || use_proxy !== this._video_proxy) this.loadVideo(url);
        const video = this._video;
        if (!video?.videoWidth) return;

        const input = this.getInputData(0);
        const position = typeof input === "number" || (typeof input === "string" && input.trim()) ? Number(input) : NaN;
        if (position >= 0 && position <= 1 && Number.isFinite(video.duration)) {
            video.currentTime = position * video.duration;
            video.pause();
        }

        video.dirty = true;
        this.setOutputData(0, video);
        this.setOutputData(1, video.currentTime);
        this.setOutputData(2, video.duration);
        this.setDirtyCanvas(true);
    }

    onStart() {
        this.play();
    }

    onStop() {
        this.stop();
    }

    onRemoved() {
        this.releaseVideo();
        this._video_url = undefined;
    }

    releaseVideo() {
        const video = this._video;
        this._video = null;
        if (!video) return;
        video.onloadedmetadata = video.onerror = video.onended = null;
        video.pause();
        video.removeAttribute("src");
        video.load();
    }

    loadVideo(url) {
        this.releaseVideo();
        this._video_url = url;
        this._video_proxy = this.properties.use_proxy;
        for (let i = 0; i < 3; i++) this.setOutputData(i, null);
        if (typeof url !== "string" || !url || !globalThis.document) return;

        const video = this._video = document.createElement("video");
        video.muted = true;
        video.autoplay = true;
        video.onloadedmetadata = () => {
            if (this._video !== video) return;
            video.width = video.videoWidth;
            video.height = video.videoHeight;
            this.setDirtyCanvas(true);
        };
        video.onended = () => { if (this._video === video) this.play(); };
        video.onerror = () => {
            if (this._video === video) LiteGraph.logDiagnostic("error", "graphics/video", "Error loading video: " + video.src);
        };
        let source = url;
        if (this._video_proxy && LiteGraph.proxy && /^https?:\/\//i.test(url)) {
            try {
                const parsed = new URL(url);
                if (parsed.host !== globalThis.location?.host) source = LiteGraph.proxy + url.slice(url.indexOf("://") + 3);
            } catch {
                // Let the media element report an invalid URL through its usual error path.
            }
        }
        video.src = source;
    }

    onPropertyChanged(name, _value, previous) {
        if (previous !== undefined && (name === "url" || name === "use_proxy")) {
            this.loadVideo(this.properties.url);
        }
    }

    onConfigure() {
        const { url, use_proxy } = this.properties;
        if (url !== this._video_url || use_proxy !== this._video_proxy) this.loadVideo(url);
    }

    play() {
        const video = this._video;
        if (video?.videoWidth) {
            video.play()?.catch(error => {
                if (this._video === video) LiteGraph.logDiagnostic("trace", "graphics/video", "Playback did not start", error);
            });
        }
    }

    playPause() {
        if (!this._video) return;
        if (this._video.paused) this.play();
        else this.pause();
    }

    stop() {
        if (!this._video) return;
        this._video.pause();
        this._video.currentTime = 0;
    }

    pause() {
        this._video?.pause();
    }

    onWidget(_e, _widget) { // @BUG: Consider excising this, it's dead code
        /*
    if(widget.name == "demo")
    {
        this.loadVideo();
    }
    else if(widget.name == "play")
    {
        if(this._video)
            this.playPause();
    }
    if(widget.name == "stop")
    {
        this.stop();
    }
    else if(widget.name == "mute")
    {
        if(this._video)
            this._video.muted = !this._video.muted;
    }
    */
    }

    static widgets = [
        { name: "play", text: "PLAY", type: "minibutton" },
        { name: "stop", text: "STOP", type: "minibutton" },
        { name: "demo", text: "Demo video", type: "button" },
        { name: "mute", text: "Mute video", type: "button" },
    ];
}
LiteGraph.registerNodeType("graphics/video", ImageVideo);


class ImageWebcam {

    static title = "Webcam";
    static desc = "Capture frames from the browser camera.";
    static usage = "Run the graph to request camera permission. Optional outputs expose frame dimensions and stream events. Stopping or removing the node releases capture.";

    constructor() {
        this.addOutput("Webcam", "image");
        this.properties = { filterFacingMode: false, facingMode: "user" };
        this.boxcolor = "black";
        this.frame = 0;
    }

    async openStream() {
        if (this._captureRequest || this._webcam_stream) return;
        const media = globalThis.navigator?.mediaDevices;
        if (!media?.getUserMedia || !globalThis.document) {
            this._webcam_stream = false;
            LiteGraph.logDiagnostic("warn", "graphics/webcam", "Media capture is unavailable in this browser");
            return;
        }

        const request = this._captureRequest = {};
        const constraints = {
            audio: false,
            video: this.properties.filterFacingMode ? { facingMode: this.properties.facingMode } : true,
        };
        try {
            const stream = await media.getUserMedia(constraints);
            if (this._captureRequest !== request) {
                for (const track of stream.getTracks()) track.stop();
                return;
            }
            this.streamReady(stream);
            if (this._captureRequest === request) this._captureRequest = null;
        } catch (error) {
            if (this._captureRequest !== request) return;
            this.closeStream();
            this._webcam_stream = false;
            this.boxcolor = "red";
            LiteGraph.logDiagnostic("trace", "graphics/webcam", "Webcam rejected", error);
            this.trigger("stream_error");
        }
    }

    closeStream() {
        this._captureRequest = null;
        const stream = this._webcam_stream;
        this._webcam_stream = null;
        if (stream) {
            for (const track of stream.getTracks()) track.stop();
            ImageWebcam.is_webcam_open = false;
        }
        if (this._video) {
            this._video.onloadedmetadata = null;
            this._video.srcObject = null;
            this._video = null;
        }
        this.boxcolor = "black";
        this.setOutputData(0, null);
        for (const name of ["width", "height"]) {
            const slot = this.findOutputSlot(name);
            if (slot !== -1) this.setOutputData(slot, null);
        }
        if (stream) this.trigger("stream_closed");
    }

    onPropertyChanged(name) {
        if ((name === "facingMode" || name === "filterFacingMode") &&
            (this._captureRequest || this._webcam_stream != null)) {
            this.closeStream();
        }
    }

    onStop() {
        this.closeStream();
    }

    onRemoved() {
        this.closeStream();
    }

    streamReady(localMediaStream) {
        this._webcam_stream = localMediaStream;
        this.boxcolor = "green";

        var video = this._video;
        if (!video) {
            video = document.createElement("video");
            video.autoplay = true;
            video.srcObject = localMediaStream;
            this._video = video;
            // document.body.appendChild( video ); //debug
            // when video info is loaded (size and so)
            video.onloadedmetadata = function (e) {
                // Ready to go. Do some stuff.
                LiteGraph.logDiagnostic("trace", "graphics/webcam", e);
                ImageWebcam.is_webcam_open = true;
            };
        }

        this.trigger("stream_ready", video);
    }

    onExecute() {
        if (this._webcam_stream == null && !this._captureRequest) {
            this.openStream();
        }

        if (!this._video || !this._video.videoWidth) {
            return;
        }

        this._video.frame = ++this.frame;
        this._video.width = this._video.videoWidth;
        this._video.height = this._video.videoHeight;
        this.setOutputData(0, this._video);
        for (var i = 1; i < this.outputs.length; ++i) {
            if (!this.outputs[i]) {
                continue;
            }
            switch (this.outputs[i].name) {
                case "width":
                    this.setOutputData(i, this._video.videoWidth);
                    break;
                case "height":
                    this.setOutputData(i, this._video.videoHeight);
                    break;
            }
        }
    }

    getExtraMenuOptions() {
        var that = this;
        var txt = !that.properties.show ? "Show Frame" : "Hide Frame";
        return [
            {
                content: txt,
                callback: function () {
                    that.properties.show = !that.properties.show;
                },
            },
        ];
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed || this.size[1] <= 20 || !this.properties.show) {
            return;
        }

        if (!this._video) {
            return;
        }

        // render to graph canvas
        ctx.save();
        ctx.drawImage(this._video, 0, 0, this.size[0], this.size[1]);
        ctx.restore();
    }

    onGetOutputs() {
        return [
            ["width", "number"],
            ["height", "number"],
            ["stream_ready", LiteGraph.EVENT],
            ["stream_closed", LiteGraph.EVENT],
            ["stream_error", LiteGraph.EVENT],
        ];
    }

    static is_webcam_open = false;
}
LiteGraph.registerNodeType("graphics/webcam", ImageWebcam);

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("graphics/", ["browser", "dom"]);

LiteGraph.packs.close("litegraph/graphics");
