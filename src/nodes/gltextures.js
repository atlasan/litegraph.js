import { LiteGraph } from "../litegraph.js";
import { GL, Shader } from "../../vendor/litegl.js";
// `gl` is the global WebGL context that litegl's GL.create sets (the bundles use it the same way)
import { CurveEditor } from "../curveeditor.js";

// built-in pack: node types registered below belong to "litegraph/gltextures" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/gltextures", version: LiteGraph.VERSION, title: "WebGL textures", description: "WebGL texture nodes: load, filter, mix, blur, warp and preview textures on the GPU.", tags: ["texture", "webgl", "image"], tier: "specialist", builtin: true });

// TODO move this
// LiteGraph.LGraphCanvas.link_type_colors["Texture"] = "#987";

let DEG2RAD = 0.0174532925;

function clamp(v, a, b) {
    return a > v ? a : b < v ? b : v;
}


export class LGraphTexture {

    static title = "Texture";
    static def = {
        display_name: "Load Texture",
        description: "Load a named or dropped texture and expose its name and dimensions.",
        usage: "Select a texture by name, drop an image or DDS file, or connect the optional in port.",
        search_aliases: ["image to texture", "texture file", "dds"],
        properties: {
            name: { default: "", description: "The name or address of the texture." },
            filter: { default: true, description: "Smooth the texture when it is enlarged." },
        },
        inputs: [{ name: "in", type: "Texture", optional: true, tooltip: "A texture to use instead of the named one." }],
        outputs: [
            { name: "tex", type: "Texture", tooltip: "The texture." },
            { name: "name", type: "string", tooltip: "Its name." },
            { name: "width", type: "number", optional: true, tooltip: "The width in pixels." },
            { name: "height", type: "number", optional: true, tooltip: "The height in pixels." },
            { name: "aspect", type: "number", optional: true, tooltip: "The width divided by the height." },
        ],
        examples: ["Drop a picture on the node and connect tex to Preview to see it."],
    };

    constructor() {
        this.addOutput("tex", "Texture");
        this.addOutput("name", "string");
        this.properties = {
            name: "",
            filter: true,
        };
        this.size = [
            LGraphTexture.image_preview_size,
            LGraphTexture.image_preview_size,
        ];
    }

    static widgets_info = {
        name: { widget: "texture" },
        filter: { widget: "checkbox" },
    };

    // REPLACE THIS TO INTEGRATE WITH YOUR FRAMEWORK
    static loadTextureCallback = null; // function in charge of loading textures when not present in the container
    static image_preview_size = 256;

    // flags to choose output texture type
    static UNDEFINED = 0; // not specified
    static PASS_THROUGH = 1; // do not apply FX (like disable but passing the in to the out)
    static COPY = 2; // create new texture with the same properties as the origin texture
    static LOW = 3; // create new texture with low precision (byte)
    static HIGH = 4; // create new texture with high precision (half-float)
    static REUSE = 5; // reuse input texture
    static DEFAULT = 2; // use the default

    static MODE_VALUES = {
        undefined: LGraphTexture.UNDEFINED,
        "pass through": LGraphTexture.PASS_THROUGH,
        copy: LGraphTexture.COPY,
        low: LGraphTexture.LOW,
        high: LGraphTexture.HIGH,
        reuse: LGraphTexture.REUSE,
        default: LGraphTexture.DEFAULT,
    };

    // returns the container where all the loaded textures are stored (overwrite if you have a Resources Manager)
    // Texture/fx nodes need litegl (GL) and a live WebGL context (gl). Without
    // them (no litegl, WebGL not enabled yet, headless) they must stay inert.
    static hasWebGL() {
        return typeof GL !== "undefined" && typeof gl !== "undefined" && !!gl;
    }

    static _webgl_guarded = new Set();

    // Makes a node type a no-op while WebGL is unavailable, and lets its shared
    // GPU resources (static initShader) be created on first use instead of in
    // the constructor, so nodes created before WebGL was enabled still work.
    static requireWebGL(ctor) {
        if (!ctor || LGraphTexture._webgl_guarded.has(ctor)) return;
        LGraphTexture._webgl_guarded.add(ctor);
        var proto = ctor.prototype;
        var original_property_changed = proto.onPropertyChanged;
        ["onExecute", "onPropertyChanged", "onAction"].forEach(function (name) {
            var original = proto[name];
            if (typeof original !== "function") return;
            proto[name] = function () {
                if (!LGraphTexture.hasWebGL()) {
                    // e.g. configure() restoring saved code: applied once WebGL is up
                    if (name === "onPropertyChanged") {
                        (this._webgl_skipped_properties ??= new Set()).add(arguments[0]);
                    }
                    // undefined (not false) from onPropertyChanged keeps the new value
                    return undefined;
                }
                if (typeof ctor.initShader === "function") ctor.initShader();
                if (typeof this.initWebGL === "function") this.initWebGL();
                var skipped = this._webgl_skipped_properties;
                if (skipped) {
                    this._webgl_skipped_properties = null;
                    for (var key of skipped) {
                        original_property_changed.call(this, key, this.properties?.[key]);
                    }
                }
                return original.apply(this, arguments);
            };
        });
    }

    static guardRegisteredWebGLNodes() {
        var types = LiteGraph.registered_node_types;
        for (var type in types) {
            if (/^(texture|fx)\//.test(type)) LGraphTexture.requireWebGL(types[type]);
        }
    }

    static getTexturesContainer() {
        return gl.textures;
    }

    // process the loading of a texture (overwrite it if you have a Resources Manager)
    static loadTexture(name, options) {
        options = options || {};
        var url = name;
        if (url.substr(0, 7) == "http://") {
            if (LiteGraph.proxy) {
                // proxy external files
                url = LiteGraph.proxy + url.substr(7);
            }
        }

        var container = LGraphTexture.getTexturesContainer();
        var tex = (container[name] = GL.Texture.fromURL(url, options));
        return tex;
    }

    static getTexture(name) {
        var container = this.getTexturesContainer();

        if (!container) {
            throw new Error("Cannot load texture, container of textures not found");
        }

        var tex = container[name];
        if (!tex && name && name[0] != ":") {
            return this.loadTexture(name);
        }

        return tex;
    }

    // used to compute the appropiate output texture
    static getTargetTexture(origin, target, mode) {
        if (!origin) {
            throw new Error("LGraphTexture.getTargetTexture expects a reference texture");
        }

        var tex_type = null;

        switch (mode) {
            case LGraphTexture.LOW:
                tex_type = gl.UNSIGNED_BYTE;
                break;
            case LGraphTexture.HIGH:
                tex_type = gl.HIGH_PRECISION_FORMAT;
                break;
            case LGraphTexture.REUSE:
                return origin;
            default:
                tex_type = origin ? origin.type : gl.UNSIGNED_BYTE;
                break;
        }

        if (
            !target ||
            target.width != origin.width ||
            target.height != origin.height ||
            target.type != tex_type ||
            target.format != origin.format
        ) {
            target = new GL.Texture(origin.width, origin.height, {
                type: tex_type,
                format: origin.format,
                filter: gl.LINEAR,
            });
        }

        return target;
    }

    static getTextureType(precision, ref_texture) {
        var type = ref_texture ? ref_texture.type : gl.UNSIGNED_BYTE;
        switch (precision) {
            case LGraphTexture.HIGH:
                type = gl.HIGH_PRECISION_FORMAT;
                break;
            case LGraphTexture.LOW:
                type = gl.UNSIGNED_BYTE;
                break;
            // no default
        }
        return type;
    }

    // Both an explicit REUSE target and a cached output fed back into a pass can alias a sampler.
    static _drawToTexture(target, inputs, draw) {
        const aliases = inputs.some(input => input === target ||
            (target.handler && input?.handler === target.handler));
        if (!aliases) {
            target.drawTo(draw);
            return;
        }

        const context = target.gl || gl;
        const scratch = GL.Texture.getTemporary(target.width, target.height, target, context);
        try {
            let failed = false;
            let error;
            scratch.drawTo(() => {
                try {
                    draw();
                } catch (cause) {
                    // Let LiteGL restore its framebuffer before propagating the failure.
                    failed = true;
                    error = cause;
                }
            });
            if (failed) throw error;
            // A previous pool user may have left a mipmap filter on this texture.
            scratch.setParameter(context.TEXTURE_MIN_FILTER, context.NEAREST);
            scratch.setParameter(context.TEXTURE_MAG_FILTER, context.NEAREST);
            scratch.copyTo(target);
        } finally {
            GL.Texture.releaseTemporary(scratch, context);
        }
    }

    static getWhiteTexture() {
        if (this._white_texture) {
            return this._white_texture;
        }
        var texture = (this._white_texture = GL.Texture.fromMemory(
            1,
            1,
            [255, 255, 255, 255],
            { format: gl.RGBA, wrap: gl.REPEAT, filter: gl.NEAREST },
        ));
        return texture;
    }

    static getNoiseTexture() {
        if (this._noise_texture) {
            return this._noise_texture;
        }

        var noise = new Uint8Array(512 * 512 * 4);
        for (var i = 0; i < 512 * 512 * 4; ++i) {
            noise[i] = Math.random() * 255;
        }

        var texture = GL.Texture.fromMemory(512, 512, noise, {
            format: gl.RGBA,
            wrap: gl.REPEAT,
            filter: gl.NEAREST,
        });
        this._noise_texture = texture;
        return texture;
    }

    onDropFile(data, filename, file) {
        if (typeof Blob !== "undefined" && data instanceof Blob) {
            const Reader = globalThis.FileReader;
            if (!LGraphTexture.hasWebGL() || typeof Reader !== "function") return false;
            const name = filename ?? data.name ?? "";
            const reader = new Reader();
            this.cancelDropRead();
            this._dropReader = reader;
            reader.onloadend = () => {
                if (this._dropReader !== reader) return;
                this._dropReader = null;
                try {
                    if (reader.error) throw reader.error;
                    if (reader.result != null && LGraphTexture.hasWebGL()) {
                        const apply = () => this.onDropFile(reader.result, name);
                        if (this.graph) this.graph.transact("Drop texture", apply);
                        else apply();
                    }
                } catch (error) {
                    LiteGraph.logDiagnostic("warn", "texture/texture", "Could not read the dropped texture", error);
                }
            };
            if (/\.dds$/i.test(name)) reader.readAsArrayBuffer(data);
            else reader.readAsDataURL(data);
            return true;
        }

        if (data && !LGraphTexture.hasWebGL()) return false;
        this.cancelDropRead();
        if (!data) {
            this._drop_texture = null;
            this.setProperty("name", "");
        } else {
            let texture;
            if (typeof data == "string") {
                texture = GL.Texture.fromURL(data, {}, loaded => {
                    if (this._drop_texture !== texture) return;
                    if (!loaded) LiteGraph.logDiagnostic("warn", "texture/texture", "Could not decode the dropped texture");
                    this.setDirtyCanvas(true);
                });
            } else if (/\.dds$/i.test(filename)) {
                texture = GL.Texture.fromDDSInMemory(data);
            } else {
                const blob = file ?? new Blob([data]);
                return this.onDropFile(blob, filename);
            }

            this.setProperty("name", filename ?? "");
            this._dropName = this.properties.name;
            this._drop_texture = texture;
        }
        this.setDirtyCanvas(true);
        return true;
    }

    cancelDropRead() {
        const reader = this._dropReader;
        this._dropReader = null;
        reader?.abort();
    }

    onPropertyChanged(name) {
        if (name !== "name") return;
        this.cancelDropRead();
        if (this.properties.name !== this._dropName) this._drop_texture = null;
        this._last_tex = this._last_preview_tex = this._canvas = null;
        this.setDirtyCanvas(true);
    }

    onRemoved() {
        this.cancelDropRead();
        this._drop_texture = this._last_tex = this._last_preview_tex = this._canvas = null;
        this._dropName = null;
    }

    getExtraMenuOptions() {
        var that = this;
        if (!this._drop_texture) {
            return;
        }
        return [
            {
                content: "Clear",
                callback: function () {
                    const clear = () => that.onDropFile(null);
                    if (that.graph) that.graph.transact("Clear texture", clear);
                    else clear();
                },
            },
        ];
    }

    onExecute() {
        let tex = this.getInputData(0);

        if (!tex && this._drop_texture) {
            tex = this._drop_texture;
        }

        if (!tex && this.properties.name) {
            tex = LGraphTexture.getTexture(this.properties.name);
        }

        if (!tex) {
            this._last_tex = this._last_preview_tex = this._canvas = null;
            this.setOutputData(0, null);
            this.setOutputData(1, "");
            for (let i = 2; i < this.outputs.length; i++) this.setOutputData(i, null);
            return;
        }

        this._last_tex = tex;

        if (this.properties.filter === false) {
            tex.setParameter(gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        } else {
            tex.setParameter(gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        }

        this.setOutputData(0, tex);
        this.setOutputData(1, tex.fullpath || tex.filename || (tex === this._drop_texture ? this._dropName : undefined));

        for (var i = 2; i < this.outputs.length; i++) {
            var output = this.outputs[i];
            if (!output) {
                continue;
            }
            var v = null;
            if (output.name == "width") {
                v = tex.width;
            } else if (output.name == "height") {
                v = tex.height;
            } else if (output.name == "aspect") {
                v = tex.width / tex.height;
            }
            this.setOutputData(i, v);
        }
    }

    onResourceRenamed(old_name, new_name) {
        if (this.properties.name == old_name) {
            this.properties.name = new_name;
        }
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed || this.size[1] <= 20) {
            return;
        }

        const texture = this._last_tex ?? this._drop_texture;
        if (!texture || texture.ready === false) return;

        // Different texture? then get it from the GPU
        const direct = !!ctx.webgl && (!texture.gl || texture.gl === ctx);
        if (this._last_preview_tex !== texture || this._previewWebGL !== direct) {
            if (direct) {
                this._canvas = texture;
            } else {
                var tex_canvas = LGraphTexture.generateLowResTexturePreview(texture);
                if (!tex_canvas) {
                    return;
                }

                this._canvas = GL.cloneCanvas(tex_canvas);
            }
            this._last_preview_tex = texture;
            this._previewWebGL = direct;
        }

        if (!this._canvas) {
            return;
        }

        // render to graph canvas
        ctx.save();
        if (!ctx.webgl) {
            // reverse image
            ctx.translate(0, this.size[1]);
            ctx.scale(1, -1);
        }
        ctx.drawImage(this._canvas, 0, 0, this.size[0], this.size[1]);
        ctx.restore();
    }

    // very slow, used at your own risk
    static generateLowResTexturePreview(tex) {
        if (!tex || tex.ready === false || !LGraphTexture.hasWebGL()) {
            return null;
        }

        var size = LGraphTexture.image_preview_size;
        var temp_tex = tex;

        if (tex.format == gl.DEPTH_COMPONENT || tex.format == gl.DEPTH_STENCIL) {
            return null;
        } // cannot generate from depth

        // Generate low-level version in the GPU to speed up
        if (tex.width > size || tex.height > size) {
            temp_tex = this._preview_temp_tex;
            if (!this._preview_temp_tex) {
                temp_tex = new GL.Texture(size, size, {minFilter: gl.NEAREST});
                this._preview_temp_tex = temp_tex;
            }

            // copy
            tex.copyTo(temp_tex);
            tex = temp_tex;
        }

        // create intermediate canvas with lowquality version
        var tex_canvas = this._preview_canvas;
        if (!tex_canvas) {
            tex_canvas = GL.createCanvas(size, size);
            this._preview_canvas = tex_canvas;
        }

        if (temp_tex) {
            temp_tex.toCanvas(tex_canvas);
        }
        return tex_canvas;
    }

    getResources(res) {
        if (this.properties.name) res[this.properties.name] = GL.Texture;
        return res;
    }

    onGetInputs() {
        return [["in", "Texture"]];
    }

    onGetOutputs() {
        return [
            ["width", "number"],
            ["height", "number"],
            ["aspect", "number"],
        ];
    }

    // used to replace shader code
    static replaceCode(code, context) {
        return code.replace(/\{\{[a-zA-Z0-9_]*\}\}/g, function (v) {
            v = v.replace(/[{}]/g, "");
            return context[v] || "";
        });
    }
}
LiteGraph.registerNodeType("texture/texture", LGraphTexture);

//* *************************
class LGraphTexturePreview {
    constructor() {
        this.addInput("Texture", "Texture");
        this.properties = { flipY: false };
        this.size = [
            LGraphTexture.image_preview_size,
            LGraphTexture.image_preview_size,
        ];
    }

    static title = "Preview";
    static def = {
        display_name: "Preview Texture",
        description: "Show a texture in the graph canvas",
        usage: "Connect a texture to see it on the node. It does not change the texture. Turn flipY on when the picture is upside down.",
        search_aliases: ["show texture", "view texture"],
        properties: {
            flipY: { default: false, description: "Turn the picture upside down." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to show." }],
        outputs: [],
        examples: ["Connect the result of Blur to compare it with the original."],
    };
    static allow_preview = false;

    onDrawBackground(ctx) {
        if (this.flags.collapsed) {
            return;
        }

        if (!ctx.webgl && !LGraphTexturePreview.allow_preview) {
            return;
        } // not working well

        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        var tex_canvas = null;

        if (ctx.webgl && (!tex.gl || tex.gl === ctx)) {
            tex_canvas = tex;
        } else {
            tex_canvas = LGraphTexture.generateLowResTexturePreview(tex);
        }
        if (!tex_canvas) return;

        // render to graph canvas
        ctx.save();
        if (this.properties.flipY) {
            ctx.translate(0, this.size[1]);
            ctx.scale(1, -1);
        }
        ctx.drawImage(tex_canvas, 0, 0, this.size[0], this.size[1]);
        ctx.restore();
    }
}
LiteGraph.registerNodeType("texture/preview", LGraphTexturePreview);

//* *************************************

class LGraphTextureSave {
    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("tex", "Texture");
        this.addOutput("name", "string");
        this.properties = { name: "", generate_mipmaps: false };
    }

    static title = "Save";
    static def = {
        display_name: "Store Texture",
        description: "Store a texture under a name, for other nodes to load.",
        usage: "Set name and connect a texture. Load Texture finds it by that name. It stays in memory and is not written to disk.",
        search_aliases: ["named texture", "save texture"],
        properties: {
            name: { default: "", description: "The name to store it under. Empty stores nothing." },
            generate_mipmaps: { default: false, description: "Create the smaller versions used when it is drawn small." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to store." }],
        outputs: [
            { name: "tex", type: "Texture", tooltip: "The same texture." },
            { name: "name", type: "string", tooltip: "The name it is stored under." },
        ],
        examples: ["Store a result as blurred, then set the name of a Load Texture node to blurred."],
    };

    getPreviewTexture() {
        return this._texture;
    }

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        if (this.properties.generate_mipmaps) {
            tex.bind(0);
            tex.setParameter(gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.generateMipmap(tex.texture_type);
            tex.unbind(0);
        }

        if (this.properties.name) {
            // for cases where we want to perform something when storing it
            if (LGraphTexture.storeTexture) {
                LGraphTexture.storeTexture(this.properties.name, tex);
            } else {
                var container = LGraphTexture.getTexturesContainer();
                container[this.properties.name] = tex;
            }
        }

        this._texture = tex;
        this.setOutputData(0, tex);
        this.setOutputData(1, this.properties.name);
    }
}
LiteGraph.registerNodeType("texture/save", LGraphTextureSave);

//* ***************************************************

class LGraphTextureOperation {
    static inputProperties = { value: "value" };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addInput("TextureB", "Texture");
        this.addInput("value", "number");
        this.addOutput("Texture", "Texture");
        this.help =
            "<p>pixelcode must be vec3, uvcode must be vec2, is optional</p>\
        <p><strong>uv:</strong> tex. coords</p><p><strong>color:</strong> texture <strong>colorB:</strong> textureB</p><p><strong>time:</strong> scene time <strong>value:</strong> input value</p><p>For multiline you must type: result = ...</p>";

        this.properties = {
            value: 1,
            pixelcode: "color + colorB * value",
            uvcode: "",
            precision: LGraphTexture.DEFAULT,
        };

        this.has_error = false;
    }

    static widgets_info = {
        uvcode: { widget: "code" },
        pixelcode: { widget: "code" },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    static title = "Operation";
    static def = {
        display_name: "Texture Operation",
        description: "Compute each pixel with a GLSL expression.",
        usage: "Write pixelcode with color, colorB, uv and value, and use uvcode to move the sample position. One expression needs no semicolon; several statements need them. It works only while an output is connected.",
        search_aliases: ["pixel code", "glsl expression", "combine textures"],
        properties: {
            value: { default: 1, description: "The number while its input is not connected." },
            pixelcode: { default: "color + colorB * value", description: "The GLSL code for the colour of each pixel." },
            uvcode: { default: "", description: "The GLSL code for the position to sample. Empty keeps it." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, reuse draws into the input and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "The first texture, read as color." },
            { name: "TextureB", type: "Texture", tooltip: "The second texture, read as colorB. White while not connected." },
            { name: "value", type: "number", property: "value", widget: false, tooltip: "A number the code reads as value." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["The pixelcode color * value with value 0.5 makes the texture half as bright."],
    };

    static presets = {};

    getExtraMenuOptions() {
        var that = this;
        var txt = !that.properties.show ? "Show Texture" : "Hide Texture";
        return [
            {
                content: txt,
                callback: function () {
                    that.properties.show = !that.properties.show;
                },
            },
        ];
    }

    onPropertyChanged() {
        this.has_error = false;
    }

    onDrawBackground(ctx) {
        if (
            this.flags.collapsed ||
            this.size[1] <= 20 ||
            !this.properties.show
        ) {
            return;
        }

        const texture = this._previewTexture;
        if (!texture) return;

        // only works if using a webgl renderer
        if (texture.gl != ctx) {
            return;
        }

        // render to graph canvas
        ctx.save();
        ctx.drawImage(texture, 0, 0, this.size[0], this.size[1]);
        ctx.restore();
    }

    onExecute() {
        var tex = this.getInputData(0);

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        var texB = this.getInputData(1);

        if (!this.properties.uvcode && !this.properties.pixelcode) {
            return;
        }

        var width = 512;
        var height = 512;
        if (tex) {
            width = tex.width;
            height = tex.height;
        } else if (texB) {
            width = texB.width;
            height = texB.height;
        }

        if (!texB) texB = GL.Texture.getWhiteTexture();

        var type = LGraphTexture.getTextureType(this.properties.precision, tex);

        const precision = this.properties.precision;
        let target;
        if (!tex && !this._tex) {
            target = new GL.Texture(width, height, {
                type: type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        } else {
            target = LGraphTexture.getTargetTexture(
                tex || this._tex,
                this._tex,
                precision,
            );
        }
        if (!tex || precision !== LGraphTexture.REUSE) this._tex = target;

        var uvcode = "";
        if (this.properties.uvcode) {
            uvcode = "uv = " + this.properties.uvcode;
            if (this.properties.uvcode.indexOf(";") != -1) {
                // there are line breaks, means multiline code
                uvcode = this.properties.uvcode;
            }
        }

        var pixelcode = "";
        if (this.properties.pixelcode) {
            pixelcode = "result = " + this.properties.pixelcode;
            if (this.properties.pixelcode.indexOf(";") != -1) {
                // there are line breaks, means multiline code
                pixelcode = this.properties.pixelcode;
            }
        }

        var shader = this._shader;

        if (
            !this.has_error &&
            (!shader || this._shader_code != uvcode + "|" + pixelcode)
        ) {
            var final_pixel_code = LGraphTexture.replaceCode(
                LGraphTextureOperation.pixel_shader,
                { UV_CODE: uvcode, PIXEL_CODE: pixelcode },
            );

            try {
                shader = new GL.Shader(
                    GL.Shader.SCREEN_VERTEX_SHADER,
                    final_pixel_code,
                );
                this.boxcolor = "#00FF00";
            } catch (err) {
                // console.log?.("Error compiling shader: ", err, final_pixel_code );
                GL.Shader.dumpErrorToConsole(
                    err,
                    GL.Shader.SCREEN_VERTEX_SHADER,
                    final_pixel_code,
                );
                this.boxcolor = "#FF0000";
                this.has_error = true;
                return;
            }
            this._shader = shader;
            this._shader_code = uvcode + "|" + pixelcode;
        }

        if (!this._shader) return;

        const value = this.getInputOrProperty("value");
        if (value == null) return this.setOutputData(0, undefined);

        var time = this.graph.getTime();

        LGraphTexture._drawToTexture(target, [tex, texB], function () {
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.CULL_FACE);
            gl.disable(gl.BLEND);
            if (tex) {
                tex.bind(0);
            }
            if (texB) {
                texB.bind(1);
            }
            var mesh = GL.Mesh.getScreenQuad();
            shader
                .uniforms({
                    u_texture: 0,
                    u_textureB: 1,
                    value: value,
                    texSize: [width, height, 1 / width, 1 / height],
                    time: time,
                })
                .draw(mesh);
        });

        this._previewTexture = target;
        this.setOutputData(0, target);
    }

    static pixel_shader = `
        precision highp float;
    
        uniform sampler2D u_texture;
        uniform sampler2D u_textureB;
        varying vec2 v_coord;
        uniform vec4 texSize;
        uniform float time;
        uniform float value;
    
        void main() {
            vec2 uv = v_coord;
            {{UV_CODE}};
            vec4 color4 = texture2D(u_texture, uv);
            vec3 color = color4.rgb;
            vec4 color4B = texture2D(u_textureB, uv);
            vec3 colorB = color4B.rgb;
            vec3 result = color;
            float alpha = 1.0;
            {{PIXEL_CODE}};
            gl_FragColor = vec4(result, alpha);
        }
    `;

    static registerPreset(name, code) {
        LGraphTextureOperation.presets[name] = code;
    }


    // webglstudio stuff...
    onInspect(widgets) {
        var that = this;
        widgets.addCombo("Presets", "", {
            values: Object.keys(LGraphTextureOperation.presets),
            callback: function (v) {
                var code = LGraphTextureOperation.presets[v];
                if (!code)
                    return;
                that.setProperty("pixelcode", code);
                that.title = v;
                widgets.refresh();
            },
        });
    }
}

// these are calls, not declarations!
LGraphTextureOperation.registerPreset("", "");
LGraphTextureOperation.registerPreset("bypass", "color");
LGraphTextureOperation.registerPreset("add", "color + colorB * value");
LGraphTextureOperation.registerPreset(
    "substract",
    "(color - colorB) * value",
);
LGraphTextureOperation.registerPreset(
    "mate",
    "mix( color, colorB, color4B.a * value)",
);
LGraphTextureOperation.registerPreset("invert", "vec3(1.0) - color");
LGraphTextureOperation.registerPreset("multiply", "color * colorB * value");
LGraphTextureOperation.registerPreset("divide", "(color / colorB) / value");
LGraphTextureOperation.registerPreset(
    "difference",
    "abs(color - colorB) * value",
);
LGraphTextureOperation.registerPreset("max", "max(color, colorB) * value");
LGraphTextureOperation.registerPreset("min", "min(color, colorB) * value");
LGraphTextureOperation.registerPreset(
    "displace",
    "texture2D(u_texture, uv + (colorB.xy - vec2(0.5)) * value).xyz",
);
LGraphTextureOperation.registerPreset(
    "grayscale",
    "vec3(color.x + color.y + color.z) * value / 3.0",
);
LGraphTextureOperation.registerPreset(
    "saturation",
    "mix( vec3(color.x + color.y + color.z) / 3.0, color, value )",
);
LGraphTextureOperation.registerPreset(
    "normalmap",
    "\n\
    float z0 = texture2D(u_texture, uv + vec2(-texSize.z, -texSize.w) ).x;\n\
    float z1 = texture2D(u_texture, uv + vec2(0.0, -texSize.w) ).x;\n\
    float z2 = texture2D(u_texture, uv + vec2(texSize.z, -texSize.w) ).x;\n\
    float z3 = texture2D(u_texture, uv + vec2(-texSize.z, 0.0) ).x;\n\
    float z4 = color.x;\n\
    float z5 = texture2D(u_texture, uv + vec2(texSize.z, 0.0) ).x;\n\
    float z6 = texture2D(u_texture, uv + vec2(-texSize.z, texSize.w) ).x;\n\
    float z7 = texture2D(u_texture, uv + vec2(0.0, texSize.w) ).x;\n\
    float z8 = texture2D(u_texture, uv + vec2(texSize.z, texSize.w) ).x;\n\
    vec3 normal = vec3( z2 + 2.0*z4 + z7 - z0 - 2.0*z3 - z5, z5 + 2.0*z6 + z7 -z0 - 2.0*z1 - z2, 1.0 );\n\
    normal.xy *= value;\n\
    result.xyz = normalize(normal) * 0.5 + vec3(0.5);\n\
",
);
LGraphTextureOperation.registerPreset(
    "threshold",
    "vec3(color.x > colorB.x * value ? 1.0 : 0.0,color.y > colorB.y * value ? 1.0 : 0.0,color.z > colorB.z * value ? 1.0 : 0.0)",
);
LiteGraph.registerNodeType("texture/operation", LGraphTextureOperation);


class LGraphTextureShader {
    constructor() {
        this.addOutput("out", "Texture");
        this.properties = {
            code: "",
            u_value: 1,
            u_color: [1, 1, 1, 1],
            width: 512,
            height: 512,
            precision: LGraphTexture.DEFAULT,
        };

        this.properties.code = LGraphTextureShader.pixel_shader;
        this._uniforms = {
            u_value: 1,
            u_color: vec4.create(),
            in_texture: 0,
            texSize: vec4.create(),
            time: 0,
        };
    }

    static title = "Shader";
    static widgets_info = {
        code: { type: "code", lang: "glsl" },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    onPropertyChanged(name, _value) {
        if (name != "code") {
            return;
        }

        const previousShader = this._shader;
        var shader = this.getShader();
        if (!shader) {
            return;
        }

        // update connections
        var uniforms = shader.uniformInfo;

        // remove deprecated slots
        if (this.inputs) {
            var already = {};
            for (let i = 0; i < this.inputs.length; ++i) {
                let info = this.getInputInfo(i);
                if (!info) {
                    continue;
                }

                if (uniforms[info.name] && uniforms[info.name].loc !== null && !already[info.name]) {
                    already[info.name] = true;
                    continue;
                }
                this.removeInput(i);
                i--;
            }
        }

        // update existing ones
        for (let i in uniforms) {
            let info = shader.uniformInfo[i];
            if (info.loc === null) {
                continue;
            } // is an attribute, not a uniform
            if (i == "time") {
                // default one
                continue;
            }

            var type = "number";
            if (this._shader.samplers[i]) {
                type = "texture";
            } else {
                switch (info.type_length || info.size) {
                    case 1:
                        type = "number";
                        break;
                    case 2:
                        type = "vec2";
                        break;
                    case 3:
                        type = "vec3";
                        break;
                    case 4:
                        type = "vec4";
                        break;
                    case 9:
                        type = "mat3";
                        break;
                    case 16:
                        type = "mat4";
                        break;
                    default:
                        continue;
                }
            }

            var slot = this.findInputSlot(i);
            if (slot == -1) {
                this.addInput(i, type);
                continue;
            }

            var input_info = this.getInputInfo(slot);
            if (!input_info) {
                this.addInput(i, type);
            } else {
                if (input_info.type == type) {
                    continue;
                }
                // LiteGL's uniform size counts array elements, not vector components.
                // Correct saved slot metadata in place so loading a graph retains its links.
                const previous = previousShader && previousShader.uniformInfo[i];
                if (previous && previous.type !== info.type) this.disconnectInput(slot);
                input_info.type = type;
            }
        }
    }

    getShader() {
        // replug
        if (this._shader && this._shader_code == this.properties.code) {
            return this._shader;
        }

        this._shader_code = this.properties.code;
        this._shader = new GL.Shader(
            GL.Shader.SCREEN_VERTEX_SHADER,
            this.properties.code,
        );
        if (!this._shader) {
            this.boxcolor = "red";
            return null;
        } else {
            this.boxcolor = "green";
        }
        return this._shader;
    }

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var shader = this.getShader();
        if (!shader) {
            return;
        }

        var tex_slot = 0;
        var in_tex = null;

        // set uniforms
        if (this.inputs)
            for (var i = 0; i < this.inputs.length; ++i) {
                var info = this.getInputInfo(i);
                var data = this.getInputData(i);
                if (data == null) {
                    continue;
                }

                if (data.constructor === GL.Texture) {
                    data.bind(tex_slot);
                    if (!in_tex) {
                        in_tex = data;
                    }
                    data = tex_slot;
                    tex_slot++;
                }
                shader.setUniform(info.name, data); // data is tex_slot
            }

        var uniforms = this._uniforms;
        var type = LGraphTexture.getTextureType(
            this.properties.precision,
            in_tex,
        );

        // render to texture
        var w = this.properties.width | 0;
        var h = this.properties.height | 0;
        if (w == 0) {
            w = in_tex ? in_tex.width : gl.canvas.width;
        }
        if (h == 0) {
            h = in_tex ? in_tex.height : gl.canvas.height;
        }
        uniforms.texSize[0] = w;
        uniforms.texSize[1] = h;
        uniforms.texSize[2] = 1 / w;
        uniforms.texSize[3] = 1 / h;
        uniforms.time = this.graph.getTime();
        uniforms.u_value = this.properties.u_value;
        uniforms.u_color.set(this.properties.u_color);

        if (
            !this._tex ||
            this._tex.type != type ||
            this._tex.width != w ||
            this._tex.height != h
        ) {
            this._tex = new GL.Texture(w, h, {
                type: type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }
        var tex = this._tex;
        var blend = gl.isEnabled(gl.BLEND);
        var depth = gl.isEnabled(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        try {
            tex.drawTo(function () {
                shader.uniforms(uniforms).draw(GL.Mesh.getScreenQuad());
            });
        } finally {
            if (blend) gl.enable(gl.BLEND);
            if (depth) gl.enable(gl.DEPTH_TEST);
        }

        this.setOutputData(0, this._tex);
    }

    static pixel_shader = `
        precision highp float;
    
        varying vec2 v_coord;
        uniform float time; // time in seconds
        uniform vec4 texSize; // tex resolution
        uniform float u_value;
        uniform vec4 u_color;
    
        void main() {
            vec2 uv = v_coord;
            vec3 color = vec3(0.0);
            // Your custom code here
            color.xy = uv;
    
            gl_FragColor = vec4(color, 1.0);
        }
    `;

    static def = {
        display_name: "Texture Shader",
        description: "Run a GLSL fragment shader and draw the result into a texture.",
        usage: "Edit code. Each uniform you declare becomes an input. A width or height of 0 uses the size of the input texture or the viewport. It works only while an output is connected.",
        search_aliases: ["fragment shader", "glsl"],
        properties: {
            code: { default: LGraphTextureShader.pixel_shader, description: "The fragment shader." },
            u_value: { default: 1, description: "The value of the uniform u_value." },
            u_color: { default: [1, 1, 1, 1], description: "The value of the uniform u_color." },
            width: { default: 512, description: "The width in pixels. 0 uses the input or the viewport." },
            height: { default: 512, description: "The height in pixels. 0 uses the input or the viewport." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more." },
        },
        inputs: [],
        outputs: [{ name: "out", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Declare uniform float speed; in the code to get an input named speed."],
    };
}
LiteGraph.registerNodeType("texture/shader", LGraphTextureShader);


// Texture Scale Offset
class LGraphTextureScaleOffset {
    static inputProperties = { scale: "scale", offset: "offset" };

    constructor() {
        this.addInput("in", "Texture");
        this.addInput("scale", "vec2");
        this.addInput("offset", "vec2");
        this.addOutput("out", "Texture");
        this.properties = {
            offset: vec2.fromValues(0, 0),
            scale: vec2.fromValues(1, 1),
            precision: LGraphTexture.DEFAULT,
        };
    }

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    static title = "Scale/Offset";
    static def = {
        display_name: "Scale and Offset Texture",
        description: "Scale and move a texture inside its own size.",
        usage: "Set or wire scale and offset. A scale above 1 enlarges the picture. Offset is a part of the size, so 0.5 moves it by half. It works only while an output is connected.",
        search_aliases: ["tile texture", "move texture", "zoom texture"],
        properties: {
            offset: { default: new Float32Array([0, 0]), description: "The move while its input is not connected." },
            scale: { default: new Float32Array([1, 1]), description: "The scale while its input is not connected." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "in", type: "Texture", tooltip: "The texture to change." },
            { name: "scale", type: "vec2", property: "scale", widget: false, tooltip: "The horizontal and vertical scale." },
            { name: "offset", type: "vec2", property: "offset", widget: false, tooltip: "The horizontal and vertical move." },
        ],
        outputs: [{ name: "out", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["A scale of [0.5, 0.5] on a repeating texture shows it twice in each direction."],
    };

    onExecute() {
        var tex = this.getInputData(0);

        if (!this.isOutputConnected(0) || !tex) {
            return;
        } // saves work

        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        var width = tex.width;
        var height = tex.height;
        const type = LGraphTexture.getTextureType(this.properties.precision, tex);

        if (
            !this._tex ||
            this._tex.width != width ||
            this._tex.height != height ||
            this._tex.type != type
        ) {
            this._tex = new GL.Texture(width, height, {
                type: type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        var shader = this._shader;

        if (!shader) {
            shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureScaleOffset.pixel_shader,
            );
        }

        const scale = this.getInputOrProperty("scale");
        const offset = this.getInputOrProperty("offset");
        if (!scale || !offset) return this.setOutputData(0, undefined);

        this._tex.drawTo(function () {
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.CULL_FACE);
            gl.disable(gl.BLEND);
            tex.bind(0);
            var mesh = GL.Mesh.getScreenQuad();
            shader
                .uniforms({
                    u_texture: 0,
                    u_scale: scale,
                    u_offset: offset,
                })
                .draw(mesh);
        });

        this.setOutputData(0, this._tex);
    }

    static pixel_shader = `
        precision highp float;
    
        uniform sampler2D u_texture;
        uniform sampler2D u_textureB;
        varying vec2 v_coord;
        uniform vec2 u_scale;
        uniform vec2 u_offset;
    
        void main() {
            vec2 uv = v_coord;
            uv = uv / u_scale - u_offset;
            gl_FragColor = texture2D(u_texture, uv);
        }
    `;
}
LiteGraph.registerNodeType("texture/scaleOffset", LGraphTextureScaleOffset);


class LGraphTextureWarp {
    static inputProperties = { factor: "factor" };

    constructor() {
        this.addInput("in", "Texture");
        this.addInput("warp", "Texture");
        this.addInput("factor", "number");
        this.addOutput("out", "Texture");
        this.properties = {
            factor: 0.01,
            scale: [1, 1],
            offset: [0, 0],
            precision: LGraphTexture.DEFAULT,
        };

        this._uniforms = {
            u_texture: 0,
            u_textureB: 1,
            u_factor: 1,
            u_scale: vec2.create(),
            u_offset: vec2.create(),
        };
    }

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    static title = "Warp";
    static def = {
        display_name: "Warp Texture",
        description: "Move the pixels of a texture by the colours of another one.",
        usage: "Connect a warp texture. Its red and green channels push pixels sideways and up; the middle value 0.5 leaves them in place. Use factor for the strength. It works only while an output is connected.",
        search_aliases: ["displace texture", "distort", "ripple"],
        properties: {
            factor: { default: 0.01, description: "The strength while its input is not connected." },
            scale: { default: [1, 1], description: "The strength of the move per axis." },
            offset: { default: [0, 0], description: "A move added to every pixel." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, reuse draws into the input and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "in", type: "Texture", tooltip: "The texture to change." },
            { name: "warp", type: "Texture", tooltip: "The texture whose red and green channels move the pixels." },
            { name: "factor", type: "number", property: "factor", widget: false, tooltip: "The strength of the move." },
        ],
        outputs: [{ name: "out", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Connect a Perlin Noise texture to warp for a wavy picture."],
    };

    onExecute() {
        var tex = this.getInputData(0);

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        var texB = this.getInputData(1);

        var width = 512;
        var height = 512;
        // var type = gl.UNSIGNED_BYTE;
        if (tex) {
            width = tex.width;
            height = tex.height;
        //  type = tex.type;
        } else if (texB) {
            width = texB.width;
            height = texB.height;
        //  type = texB.type;
        }

        const precision = this.properties.precision;
        let target;
        if (!tex && !this._tex) {
            target = new GL.Texture(width, height, {
                type: LGraphTexture.getTextureType(precision),
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        } else {
            target = LGraphTexture.getTargetTexture(
                tex || this._tex,
                this._tex,
                precision,
            );
        }
        if (!tex || precision !== LGraphTexture.REUSE) this._tex = target;

        var shader = LGraphTextureWarp._shader;
        if (!shader) {
            shader = LGraphTextureWarp._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureWarp.pixel_shader,
            );
        }

        const factor = this.getInputOrProperty("factor");
        if (factor == null) return this.setOutputData(0, undefined);
        var uniforms = this._uniforms;
        uniforms.u_factor = factor;
        uniforms.u_scale.set(this.properties.scale);
        uniforms.u_offset.set(this.properties.offset);

        LGraphTexture._drawToTexture(target, [tex, texB], function () {
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.CULL_FACE);
            gl.disable(gl.BLEND);
            if (tex) {
                tex.bind(0);
            }
            if (texB) {
                texB.bind(1);
            }
            var mesh = GL.Mesh.getScreenQuad();
            shader.uniforms(uniforms).draw(mesh);
        });

        this.setOutputData(0, target);
    }

    static pixel_shader = `
        precision highp float;
    
        uniform sampler2D u_texture;
        uniform sampler2D u_textureB;
        varying vec2 v_coord;
        uniform float u_factor;
        uniform vec2 u_scale;
        uniform vec2 u_offset;
    
        void main() {
            vec2 uv = v_coord;
            uv += (texture2D(u_textureB, uv).rg - vec2(0.5)) * u_factor * u_scale + u_offset;
            gl_FragColor = texture2D(u_texture, uv);
        }
    `;
}
LiteGraph.registerNodeType("texture/warp", LGraphTextureWarp);


class LGraphTextureToViewport {
    static inputProperties = { gamma: "gamma" };

    constructor() {
        this.addInput("Texture", "Texture");
        this.properties = {
            additive: false,
            antialiasing: false,
            filter: true,
            disable_alpha: false,
            gamma: 1.0,
            viewport: [0, 0, 1, 1],
        };
        this.size[0] = 130;
    }

    static title = "to Viewport";
    static def = {
        display_name: "Draw to Viewport",
        description: "Draw a texture on the WebGL viewport.",
        usage: "Connect a texture and set the part of the viewport to fill. Additive adds it to what is already there. The node draws on every step.",
        search_aliases: ["show on screen", "render texture", "output"],
        properties: {
            additive: { default: false, description: "Add the colours to the ones already on the viewport." },
            antialiasing: { default: false, description: "Smooth jagged edges." },
            filter: { default: true, description: "Smooth the texture when it is enlarged." },
            disable_alpha: { default: false, description: "Ignore transparency." },
            gamma: { default: 1, description: "The gamma correction while its input is not connected. 1 changes nothing." },
            viewport: { default: [0, 0, 1, 1], description: "The part to fill as x, y, width and height, each from 0 to 1." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "The texture to draw." },
            { name: "gamma", type: "number", property: "gamma", widget: false, optional: true, tooltip: "The gamma correction to apply." },
        ],
        outputs: [],
        examples: ["A viewport of [0, 0, 0.5, 0.5] draws the texture in one quarter of the screen."],
    };

    static _prev_viewport = new Float32Array(4);

    onDrawBackground(ctx) {
        if (this.flags.collapsed || this.size[1] <= 40) return;

        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        ctx.drawImage(
            ctx == gl ? tex : gl.canvas,
            10,
            30,
            this.size[0] - 20,
            this.size[1] - 40,
        );
    }

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex || tex.texture_type !== gl.TEXTURE_2D) return;
        var rect = this.properties.viewport || [0, 0, 1, 1];
        if (rect.length !== 4 || !Array.prototype.every.call(rect, Number.isFinite) || rect[2] <= 0 || rect[3] <= 0) return;
        const gamma = this.getInputOrProperty("gamma");
        if (gamma == null) return;
        var inverseGamma = Number.isFinite(gamma) && gamma > 0 ? 1 / gamma : 1;
        var type = this.properties.antialiasing ? "aa" : "gamma";
        var shader = LGraphTextureToViewport["_" + type + "_shader"];
        if (!shader) {
            shader = LGraphTextureToViewport["_" + type + "_shader"] = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER, LGraphTextureToViewport[type + "_pixel_shader"]);
        }

        var oldViewport = LGraphTextureToViewport._prev_viewport;
        oldViewport.set(gl.viewport_data);
        var depth = gl.isEnabled(gl.DEPTH_TEST);
        var blend = gl.isEnabled(gl.BLEND);
        var blendParams = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map(function(p) { return gl.getParameter(p); });
        var blendEquations = [gl.getParameter(gl.BLEND_EQUATION_RGB), gl.getParameter(gl.BLEND_EQUATION_ALPHA)];
        tex.bind(0);
        var oldFilter = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER);
        try {
            gl.disable(gl.DEPTH_TEST);
            if (this.properties.disable_alpha) gl.disable(gl.BLEND);
            else {
                gl.enable(gl.BLEND);
                gl.blendEquation(gl.FUNC_ADD);
                gl.blendFunc(gl.SRC_ALPHA, this.properties.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
            }
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, this.properties.filter === false ? gl.NEAREST : gl.LINEAR);
            gl.viewport(oldViewport[0] + oldViewport[2] * rect[0], oldViewport[1] + oldViewport[3] * rect[1],
                oldViewport[2] * rect[2], oldViewport[3] * rect[3]);
            tex.toViewport(shader, {u_texture: 0, u_igamma: inverseGamma,
                uViewportSize: [tex.width, tex.height], inverseVP: [1 / tex.width, 1 / tex.height]});
        } finally {
            tex.bind(0);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, oldFilter);
            gl.viewport(oldViewport[0], oldViewport[1], oldViewport[2], oldViewport[3]);
            gl.blendEquationSeparate.apply(gl, blendEquations);
            gl.blendFuncSeparate.apply(gl, blendParams);
            if (blend) gl.enable(gl.BLEND);
            else gl.disable(gl.BLEND);
            if (depth) gl.enable(gl.DEPTH_TEST);
        }
    }

    onGetInputs() {
        return [["gamma", "number"]];
    }

    static aa_pixel_shader = `
precision highp float;
		varying vec2 v_coord;
		uniform sampler2D u_texture;
		uniform vec2 uViewportSize;
		uniform vec2 inverseVP;
		uniform float u_igamma;
		#define FXAA_REDUCE_MIN   (1.0/ 128.0)
		#define FXAA_REDUCE_MUL   (1.0 / 8.0)
		#define FXAA_SPAN_MAX     8.0

		/* from mitsuhiko/webgl-meincraft based on the code on geeks3d.com */
		vec4 applyFXAA(sampler2D tex, vec2 fragCoord)
		{
			vec4 color = vec4(0.0);
			/*vec2 inverseVP = vec2(1.0 / uViewportSize.x, 1.0 / uViewportSize.y);*/
			vec3 rgbNW = texture2D(tex, (fragCoord + vec2(-1.0, -1.0)) * inverseVP).xyz;
			vec3 rgbNE = texture2D(tex, (fragCoord + vec2(1.0, -1.0)) * inverseVP).xyz;
			vec3 rgbSW = texture2D(tex, (fragCoord + vec2(-1.0, 1.0)) * inverseVP).xyz;
			vec3 rgbSE = texture2D(tex, (fragCoord + vec2(1.0, 1.0)) * inverseVP).xyz;
			vec3 rgbM  = texture2D(tex, fragCoord  * inverseVP).xyz;
			vec3 luma = vec3(0.299, 0.587, 0.114);
			float lumaNW = dot(rgbNW, luma);
			float lumaNE = dot(rgbNE, luma);
			float lumaSW = dot(rgbSW, luma);
			float lumaSE = dot(rgbSE, luma);
			float lumaM  = dot(rgbM,  luma);
			float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
			float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));

			vec2 dir;
			dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
			dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));

			float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * (0.25 * FXAA_REDUCE_MUL), FXAA_REDUCE_MIN);

			float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
			dir = min(vec2(FXAA_SPAN_MAX, FXAA_SPAN_MAX), max(vec2(-FXAA_SPAN_MAX, -FXAA_SPAN_MAX), dir * rcpDirMin)) * inverseVP;

			vec3 rgbA = 0.5 * (texture2D(tex, fragCoord * inverseVP + dir * (1.0 / 3.0 - 0.5)).xyz +
				texture2D(tex, fragCoord * inverseVP + dir * (2.0 / 3.0 - 0.5)).xyz);
			vec3 rgbB = rgbA * 0.5 + 0.25 * (texture2D(tex, fragCoord * inverseVP + dir * -0.5).xyz +
				texture2D(tex, fragCoord * inverseVP + dir * 0.5).xyz);

			//return vec4(rgbA,1.0);
			float lumaB = dot(rgbB, luma);
			if ((lumaB < lumaMin) || (lumaB > lumaMax))
				color = vec4(rgbA, 1.0);
			else
				color = vec4(rgbB, 1.0);
			if(u_igamma != 1.0)
				color.xyz = pow( color.xyz, vec3(u_igamma) );
			return color;
		}

		void main() {
		   gl_FragColor = applyFXAA( u_texture, v_coord * uViewportSize) ;
		}
    `;

    static gamma_pixel_shader = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform float u_igamma;
    
        void main() {
            vec4 color = texture2D(u_texture, v_coord);
            color.xyz = pow(color.xyz, vec3(u_igamma));
            gl_FragColor = color;
        }
    `;
}
LiteGraph.registerNodeType("texture/toviewport", LGraphTextureToViewport);


class LGraphTextureCopy {
    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("", "Texture");
        this.properties = {
            size: 0,
            generate_mipmaps: false,
            precision: LGraphTexture.DEFAULT,
        };
    }

    static title = "Copy";
    static def = {
        display_name: "Copy Texture",
        description: "Copy a texture, with another size or number format if needed.",
        usage: "Connect a texture. A size of 0 keeps the size of the input. It works only while an output is connected.",
        search_aliases: ["duplicate texture", "keep frame"],
        properties: {
            size: { default: 0, description: "The width and height in pixels. 0 keeps the size." },
            generate_mipmaps: { default: false, description: "Create the smaller versions used when it is drawn small." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to copy." }],
        outputs: [{ name: "", type: "Texture", tooltip: "The copy." }],
        examples: ["Copy a texture before a node that draws over it."],
    };

    static widgets_info = {
        size: {
            widget: "combo",
            values: [0, 32, 64, 128, 256, 512, 1024, 2048],
        },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex && !this._temp_texture) {
            return;
        }

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        // copy the texture
        if (tex) {
            var width = tex.width;
            var height = tex.height;

            if (this.properties.size != 0) {
                width = this.properties.size;
                height = this.properties.size;
            }

            var temp = this._temp_texture;

            var type = tex.type;
            if (this.properties.precision === LGraphTexture.LOW) {
                type = gl.UNSIGNED_BYTE;
            } else if (this.properties.precision === LGraphTexture.HIGH) {
                type = gl.HIGH_PRECISION_FORMAT;
            }

            if (
                !temp ||
                temp.width != width ||
                temp.height != height ||
                temp.type != type
            ) {
                var minFilter = gl.LINEAR;
                if (
                    this.properties.generate_mipmaps &&
                    GL.isPowerOfTwo(width) &&
                    GL.isPowerOfTwo(height)
                ) {
                    minFilter = gl.LINEAR_MIPMAP_LINEAR;
                }
                this._temp_texture = new GL.Texture(width, height, {
                    type: type,
                    format: gl.RGBA,
                    minFilter: minFilter,
                    magFilter: gl.LINEAR,
                });
            }
            tex.copyTo(this._temp_texture);

            if (this.properties.generate_mipmaps) {
                this._temp_texture.bind(0);
                gl.generateMipmap(this._temp_texture.texture_type);
                this._temp_texture.unbind(0);
            }
        }

        this.setOutputData(0, this._temp_texture);
    }
}
LiteGraph.registerNodeType("texture/copy", LGraphTextureCopy);


class LGraphTextureDownsample {
    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("", "Texture");
        this.properties = {
            iterations: 1,
            generate_mipmaps: false,
            precision: LGraphTexture.DEFAULT,
        };
    }

    static title = "Downsample";
    static def = {
        display_name: "Shrink Texture",
        description: "Halve a 2D texture's dimensions per iteration using a four-sample average.",
        usage: "Set iterations for how many times to halve the size. Each pass averages four pixels, so details fade evenly. It works only while an output is connected.",
        search_aliases: ["half size", "smaller texture", "downscale"],
        properties: {
            iterations: { default: 1, description: "How many times to halve the size." },
            generate_mipmaps: { default: false, description: "Create the smaller versions used when it is drawn small." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to shrink." }],
        outputs: [{ name: "", type: "Texture", tooltip: "The smaller texture." }],
        examples: ["With iterations 2, a texture of 512 by 512 becomes 128 by 128."],
    };

    static widgets_info = {
        iterations: { type: "number", step: 1, precision: 0, min: 0 },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    onExecute() {
        var tex = this.getInputData(0);

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        // we do not allow any texture different than texture 2D
        if (!tex || tex.texture_type !== GL.TEXTURE_2D) {
            return;
        }

        if (this.properties.iterations < 1 || this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        var shader = LGraphTextureDownsample._shader;
        if (!shader) {
            LGraphTextureDownsample._shader = shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureDownsample.pixel_shader,
            );
        }

        var width = tex.width | 0;
        var height = tex.height | 0;
        var type = tex.type;
        if (this.properties.precision === LGraphTexture.LOW) {
            type = gl.UNSIGNED_BYTE;
        } else if (this.properties.precision === LGraphTexture.HIGH) {
            type = gl.HIGH_PRECISION_FORMAT;
        }
        var iterations = this.properties.iterations || 1;

        var origin = tex;
        var temp = [];
        var options = {
            type: type,
            format: tex.format,
        };

        var offset = vec2.create();
        var uniforms = {u_offset: offset};

        const context = gl;
        try {
            for (let i = 0; i < iterations; ++i) {
                offset[0] = 1 / width;
                offset[1] = 1 / height;
                width = Math.max(1, width >> 1);
                height = Math.max(1, height >> 1);
                const target = GL.Texture.getTemporary(width, height, options);
                temp.push(target);
                const magFilter = origin.magFilter;
                origin.setParameter(GL.TEXTURE_MAG_FILTER, GL.NEAREST);
                try {
                    origin.copyTo(target, shader, uniforms);
                } finally {
                    origin.setParameter(GL.TEXTURE_MAG_FILTER, magFilter);
                }
                origin = target;
                if (width === 1 && height === 1) break;
            }

            const generateMipmaps = this.properties.generate_mipmaps &&
                (gl.webgl_version > 1 || (GL.isPowerOfTwo(width) && GL.isPowerOfTwo(height)));
            origin.setParameter(GL.TEXTURE_MIN_FILTER, generateMipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
            if (generateMipmaps) {
                origin.bind(0);
                try {
                    gl.generateMipmap(origin.texture_type);
                } finally {
                    origin.unbind(0);
                }
            }

            // The input can be our previous output through a feedback path.
            this.setOutputData(0, origin);
            this.releaseOutputTexture();
            this._texture = temp.pop();
        } finally {
            for (const texture of temp) GL.Texture.releaseTemporary(texture, texture.gl || context);
        }
    }

    releaseOutputTexture() {
        if (this._texture) {
            GL.Texture.releaseTemporary(this._texture, this._texture.gl);
            this._texture = null;
        }
    }

    onRemoved() {
        this.releaseOutputTexture();
    }

    static pixel_shader = `
        precision highp float;
        uniform sampler2D u_texture;
        uniform vec2 u_offset;
        varying vec2 v_coord;
    
        void main() {
            vec4 color = texture2D(u_texture, v_coord);
            color += texture2D(u_texture, v_coord + vec2(u_offset.x, 0.0));
            color += texture2D(u_texture, v_coord + vec2(0.0, u_offset.y));
            color += texture2D(u_texture, v_coord + u_offset);
            gl_FragColor = color * 0.25;
        }
    `;
}
LiteGraph.registerNodeType("texture/downsample", LGraphTextureDownsample);


class LGraphTextureResize {
    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("", "Texture");
        this.properties = {
            size: [512, 512],
            generate_mipmaps: false,
            precision: LGraphTexture.DEFAULT,
        };
    }

    static title = "Resize";
    static def = {
        display_name: "Resize Texture",
        description: "Draw a texture at another size.",
        usage: "Set size to a width and height in pixels. The picture is stretched to fit. It works only while an output is connected.",
        search_aliases: ["scale texture", "change resolution"],
        properties: {
            size: { default: [512, 512], description: "The width and height in pixels." },
            generate_mipmaps: { default: false, description: "Create the smaller versions used when it is drawn small." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to resize." }],
        outputs: [{ name: "", type: "Texture", tooltip: "The resized texture." }],
        examples: ["A size of [256, 128] gives a texture twice as wide as high."],
    };

    static widgets_info = {
        iterations: { type: "number", step: 1, precision: 0, min: 0 },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex && !this._temp_texture) {
            return;
        }

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        // we do not allow any texture different than texture 2D
        if (!tex || tex.texture_type !== GL.TEXTURE_2D) {
            return;
        }

        var width = this.properties.size[0] | 0;
        var height = this.properties.size[1] | 0;
        if (width == 0) width = tex.width;
        if (height == 0) height = tex.height;
        var type = tex.type;
        if (this.properties.precision === LGraphTexture.LOW) {
            type = gl.UNSIGNED_BYTE;
        } else if (this.properties.precision === LGraphTexture.HIGH) {
            type = gl.HIGH_PRECISION_FORMAT;
        }

        if (
            !this._texture ||
            this._texture.width != width ||
            this._texture.height != height ||
            this._texture.type != type
        )
            this._texture = new GL.Texture(width, height, { type: type });

        tex.copyTo(this._texture);

        if (this.properties.generate_mipmaps) {
            this._texture.bind(0);
            gl.generateMipmap(this._texture.texture_type);
            this._texture.unbind(0);
        }

        this.setOutputData(0, this._texture);
    }
}
LiteGraph.registerNodeType("texture/resize", LGraphTextureResize);


class LGraphTextureAverage {
    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("tex", "Texture");
        this.addOutput("avg", "vec4");
        this.addOutput("lum", "number");
        this.properties = {
            use_previous_frame: true, // to avoid stalls
            high_quality: false, // to use as much pixels as possible
        };

        this._uniforms = {
            u_texture: 0,
            u_mipmap_offset: 0,
        };
        this._luminance = new Float32Array(4);
    }

    static title = "Average";
    static def = {
        display_name: "Average Colour",
        description: "Get the average colour and brightness of a texture.",
        usage: "The fast mode samples 32 random points. Turn high_quality on to average the whole texture. Reading avg or lum brings the result back from the graphics card, which can slow the graph down.",
        search_aliases: ["mean color", "brightness", "luminance"],
        properties: {
            use_previous_frame: { default: true, description: "Let a host that announces its frames measure before it draws. Other hosts measure on every step." },
            high_quality: { default: false, description: "Average the whole texture instead of 32 points." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to measure." }],
        outputs: [
            { name: "tex", type: "Texture", tooltip: "A texture of one pixel with the average colour." },
            { name: "avg", type: "vec4", tooltip: "The average colour as numbers." },
            { name: "lum", type: "number", tooltip: "The average brightness." },
        ],
        examples: ["Connect lum to avg of Tone Mapping to adapt the exposure to the scene."],
    };

    onExecute() {
        // a host that announces its frames has measured already (onPreRenderExecute)
        if (!this.properties.use_previous_frame || !this._hostMeasures) {
            this.updateAverage();
        }

        var v = this._luminance;
        this.setOutputData(0, this._temp_texture);
        this.setOutputData(1, v);
        this.setOutputData(2, (v[0] + v[1] + v[2]) / 3);
    }

    // executed before rendering the frame
    onPreRenderExecute() {
        this._hostMeasures = true;
        this.updateAverage();
    }

    updateAverage() {
        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        if (
            !this.isOutputConnected(0) &&
            !this.isOutputConnected(1) &&
            !this.isOutputConnected(2)
        ) {
            return;
        } // saves work

        if (!LGraphTextureAverage._shader) {
            LGraphTextureAverage._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureAverage.pixel_shader,
            );
            // x and y of the 16 sample points (mirrored in the shader), one mat4 each
            var samples = new Float32Array(32);
            for (var i = 0; i < samples.length; ++i) {
                samples[i] = Math.random(); // poorly distributed samples
            }
            // upload only once
            LGraphTextureAverage._shader.uniforms({
                u_samples_a: samples.subarray(0, 16),
                u_samples_b: samples.subarray(16, 32),
            });
        }

        var temp = this._temp_texture;
        var type = gl.UNSIGNED_BYTE;
        if (tex.type != type) {
            // force floats, half floats cannot be read with gl.readPixels
            type = gl.FLOAT;
        }

        if (!temp || temp.type != type) {
            this._temp_texture = new GL.Texture(1, 1, {
                type: type,
                format: gl.RGBA,
                filter: gl.NEAREST,
            });
        }

        this._uniforms.u_mipmap_offset = 0;

        if (this.properties.high_quality) {
            if (
                !this._temp_pot2_texture ||
                this._temp_pot2_texture.type != type
            )
                this._temp_pot2_texture = new GL.Texture(512, 512, {
                    type: type,
                    format: gl.RGBA,
                    minFilter: gl.LINEAR_MIPMAP_LINEAR,
                    magFilter: gl.LINEAR,
                });

            tex.copyTo(this._temp_pot2_texture);
            tex = this._temp_pot2_texture;
            tex.bind(0);
            gl.generateMipmap(GL.TEXTURE_2D);
            this._uniforms.u_mipmap_offset = 9;
        }

        var shader = LGraphTextureAverage._shader;
        var uniforms = this._uniforms;
        if (Number.isFinite(this.properties.mipmap_offset)) uniforms.u_mipmap_offset = this.properties.mipmap_offset;
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        this._temp_texture.drawTo(function () {
            tex.toViewport(shader, uniforms);
        });

        if (this.isOutputConnected(1) || this.isOutputConnected(2)) {
            var pixel = this._temp_texture.getPixels();
            if (pixel) {
                var v = this._luminance;
                type = this._temp_texture.type;
                v.set(pixel);
                if (type == gl.UNSIGNED_BYTE) {
                    vec4.scale(v, v, 1 / 255);
                } else if (type == GL.HALF_FLOAT || type == GL.HALF_FLOAT_OES) {
                    // no half floats possible, hard to read back unless copyed to a FLOAT texture, so temp_texture is always forced to FLOAT
                }
            }
        }
    }

    static pixel_shader = `
        precision highp float;
        uniform mat4 u_samples_a;
        uniform mat4 u_samples_b;
        uniform sampler2D u_texture;
        uniform float u_mipmap_offset;
        varying vec2 v_coord;
    
        void main() {
            vec4 color = vec4(0.0);
            
            // Random average
            for (int i = 0; i < 4; ++i) {
                for (int j = 0; j < 4; ++j) {
                    color += texture2D(u_texture, vec2(u_samples_a[i][j], u_samples_b[i][j]), u_mipmap_offset);
                    color += texture2D(u_texture, vec2(1.0 - u_samples_a[i][j], 1.0 - u_samples_b[i][j]), u_mipmap_offset);
                }
            }
            
            gl_FragColor = color * 0.03125;
        }
    `;
}
LiteGraph.registerNodeType("texture/average", LGraphTextureAverage);


class LGraphTextureMinMax {
    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("min", "vec4");
        this.addOutput("max", "vec4");
        this.addOutput("avg", "vec4");
        this.properties = {};
        this._chains = [[], [], []];
        this._values = this._chains.map(() => new Float32Array(4));
    }

    static title = "MinMax";
    static def = {
        display_name: "Texture Minimum and Maximum",
        description: "Per-channel minimum, maximum, and average of a 2D texture.",
        usage: "Connect a 2D texture and read min, max and avg. It reads the result back from the graphics card, which can slow the graph down.",
        search_aliases: ["darkest", "brightest", "histogram range"],
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to measure." }],
        outputs: [
            { name: "min", type: "vec4", tooltip: "The lowest value of each channel." },
            { name: "max", type: "vec4", tooltip: "The highest value of each channel." },
            { name: "avg", type: "vec4", tooltip: "The average of each channel." },
        ],
        examples: ["A black texture with one white pixel gives a max of 1 in each channel."],
    };

    onStop() {
        for (const chain of this._chains) chain.splice(0).forEach((target) => target.delete());
        for (let mode = 0; mode < this._chains.length; mode++) this.setOutputData(mode, null);
    }

    onRemoved() {
        this.onStop();
    }

    onExecute() {
        const source = this.getInputData(0);
        const modes = this._chains.map((_chain, mode) => mode).filter((mode) => this.isOutputConnected(mode));
        if (!modes.length) return;
        if (!source || !source.width || !source.height || source.texture_type !== gl.TEXTURE_2D) {
            for (const mode of modes) this.setOutputData(mode, null);
            return;
        }
        const floatSupported = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("WEBGL_color_buffer_float"));
        const shader = gl.shaders[":texture_minmax"] || (gl.shaders[":texture_minmax"] =
            new GL.Shader(GL.Shader.SCREEN_VERTEX_SHADER, LGraphTextureMinMax.pixel_shader));
        const states = [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE];
        const previous = states.map((state) => gl.isEnabled(state));
        try {
            states.forEach((state) => gl.disable(state));
            for (const mode of modes) {
                const wantFloat = source.type !== gl.UNSIGNED_BYTE || mode === 2;
                this.reduce(source, shader, mode, wantFloat && floatSupported ? gl.FLOAT : gl.UNSIGNED_BYTE);
                this.setOutputData(mode, this._values[mode]);
            }
        } finally {
            states.forEach((state, index) => {
                if (previous[index]) gl.enable(state);
                else gl.disable(state);
            });
        }
    }

    reduce(source, shader, mode, type) {
        const chain = this._chains[mode];
        let {width, height} = source;
        const originalSize = [width, height];
        let input = source;
        let pass = 0;
        let span = 1;
        do {
            const sourceSize = [width, height];
            width = Math.ceil(width / 4);
            height = Math.ceil(height / 4);
            let target = chain[pass];
            if (!target || target.width !== width || target.height !== height || target.type !== type) {
                if (target) target.delete();
                target = chain[pass] = new GL.Texture(width, height, {type, format: gl.RGBA, filter: gl.NEAREST});
            }
            input.copyTo(target, shader, {source: 0, sourceSize, originalSize, mode, span});
            input = target;
            pass++;
            span *= 4;
        } while (width > 1 || height > 1);
        chain.splice(pass).forEach((target) => target.delete());
        const pixel = input.getPixels();
        const scale = type === gl.UNSIGNED_BYTE ? 1 / 255 : 1;
        const result = this._values[mode];
        for (let channel = 0; channel < 4; channel++) result[channel] = pixel[channel] * scale;
    }

    static pixel_shader = `
        precision highp float;
        uniform sampler2D source;
        uniform vec2 sourceSize, originalSize;
        uniform float span;
        uniform int mode;

        void main() {
            vec2 origin = floor(gl_FragCoord.xy) * 4.0;
            vec4 low = vec4(1.0e20);
            vec4 high = vec4(-1.0e20);
            vec4 sum = vec4(0.0);
            float count = 0.0;
            for (int y = 0; y < 4; ++y) {
                for (int x = 0; x < 4; ++x) {
                    vec2 pixel = origin + vec2(float(x), float(y));
                    if (any(greaterThanEqual(pixel, sourceSize))) continue;
                    vec4 color = texture2D(source, (pixel + 0.5) / sourceSize, -16.0);
                    if (mode == 0) low = min(low, color);
                    else if (mode == 1) high = max(high, color);
                    else {
                        // Edge tiles may represent fewer original pixels than full tiles.
                        vec2 size = min(vec2(span), originalSize - pixel * span);
                        float weight = size.x * size.y;
                        sum += color * weight;
                        count += weight;
                    }
                }
            }
            gl_FragColor = mode == 0 ? low : (mode == 1 ? high : sum / max(count, 1.0));
        }
    `;
}
LiteGraph.registerNodeType("texture/minmax", LGraphTextureMinMax);

// LiteGraph.registerNodeType("texture/clustered_operation", LGraphTextureClusteredOperation);


class LGraphTextureTemporalSmooth {
    static inputProperties = { factor: "factor" };

    constructor() {
        this.addInput("in", "Texture");
        this.addInput("factor", "Number");
        this.addOutput("out", "Texture");
        this.properties = { factor: 0.5 };
        this._uniforms = {
            u_texture: 0,
            u_textureB: 1,
            u_factor: this.properties.factor,
        };
    }

    static title = "Smooth";
    static def = {
        display_name: "Smooth over Time",
        description: "Blend each frame of a texture with the frames before it.",
        usage: "Set factor to how much of the previous result to keep: 0 shows only the new frame and values near 1 leave long trails. It works only while an output is connected.",
        search_aliases: ["motion blur", "trails", "accumulate frames"],
        properties: {
            factor: { default: 0.5, description: "How much to keep while its input is not connected." },
        },
        inputs: [
            { name: "in", type: "Texture", tooltip: "The new frame." },
            { name: "factor", type: "Number", property: "factor", widget: false, tooltip: "How much of the previous result to keep." },
        ],
        outputs: [{ name: "out", type: "Texture", tooltip: "The blended texture." }],
        examples: ["With factor 0.9, a moving light leaves a fading trail."],
    };

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex || !this.isOutputConnected(0)) {
            return;
        }

        if (!LGraphTextureTemporalSmooth._shader) {
            LGraphTextureTemporalSmooth._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureTemporalSmooth.pixel_shader,
            );
        }

        var temp = this._temp_texture;
        if (
            !temp ||
            temp.type != tex.type ||
            temp.width != tex.width ||
            temp.height != tex.height
        ) {
            var options = {
                type: tex.type,
                format: gl.RGBA,
                filter: gl.NEAREST,
            };
            this._temp_texture = new GL.Texture(tex.width, tex.height, options);
            this._temp_texture2 = new GL.Texture(
                tex.width,
                tex.height,
                options,
            );
            tex.copyTo(this._temp_texture2);
        }

        var tempA = this._temp_texture;
        var tempB = this._temp_texture2;

        var shader = LGraphTextureTemporalSmooth._shader;
        var uniforms = this._uniforms;
        uniforms.u_factor = 1.0 - this.getInputOrProperty("factor");

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        tempA.drawTo(function () {
            tempB.bind(1);
            tex.toViewport(shader, uniforms);
        });

        this.setOutputData(0, tempA);

        // swap
        this._temp_texture = tempB;
        this._temp_texture2 = tempA;
    }

    static pixel_shader =
        "precision highp float;\n\
    precision highp float;\n\
    uniform sampler2D u_texture;\n\
    uniform sampler2D u_textureB;\n\
    uniform float u_factor;\n\
    varying vec2 v_coord;\n\
    \n\
    void main() {\n\
        gl_FragColor = mix( texture2D( u_texture, v_coord ), texture2D( u_textureB, v_coord ), u_factor );\n\
    }\n\
    ";
}
LiteGraph.registerNodeType("texture/temporal_smooth", LGraphTextureTemporalSmooth);


class LGraphTextureLinearAvgSmooth {
    constructor() {
        this.addInput("in", "Texture");
        this.addOutput("avg", "Texture");
        this.addOutput("array", "Texture");
        this.properties = { samples: 64, frames_interval: 1 };
        this._uniforms = {
            u_texture: 0,
            u_textureB: 1,
            u_samples: this.properties.samples,
            u_isamples: 1 / this.properties.samples,
        };
        this.frame = 0;
    }

    static title = "Lineal Avg Smooth";
    static def = {
        display_name: "Average over Frames",
        description: "Average the colour of a texture over its latest frames.",
        usage: "Connect a texture of one pixel, such as the result of Average Colour. Set samples to the number of frames, up to 64, and frames_interval to skip frames. It works only while an output is connected.",
        search_aliases: ["rolling average", "moving average"],
        properties: {
            samples: { default: 64, description: "How many frames to average, up to 64." },
            frames_interval: { default: 1, description: "Take a sample every this many frames." },
        },
        inputs: [{ name: "in", type: "Texture", tooltip: "The texture to sample." }],
        outputs: [
            { name: "avg", type: "Texture", tooltip: "A texture of one pixel with the average." },
            { name: "array", type: "Texture", tooltip: "A texture with one pixel per sample." },
        ],
        examples: ["Average the brightness of 64 frames to avoid sudden exposure changes."],
    };

    static ["@samples"] = {
        type: "number",
        min: 1,
        max: 64,
        step: 1,
        precision: 1,
    };

    getPreviewTexture() {
        return this._temp_texture2;
    }

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex || !this.isOutputConnected(0)) {
            return;
        }

        if (!LGraphTextureLinearAvgSmooth._shader_avg) {
            LGraphTextureLinearAvgSmooth._shader_copy = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureLinearAvgSmooth.pixel_shader_copy,
            );
            LGraphTextureLinearAvgSmooth._shader_avg = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureLinearAvgSmooth.pixel_shader_avg,
            );
        }

        var samples = clamp(this.properties.samples, 0, 64);
        var frame = this.frame;
        var interval = this.properties.frames_interval;

        if (interval == 0 || frame % interval == 0) {
            var temp = this._temp_texture;
            if (!temp || temp.type != tex.type || temp.width != samples) {
                var options = {
                    type: tex.type,
                    format: gl.RGBA,
                    filter: gl.NEAREST,
                };
                this._temp_texture = new GL.Texture(samples, 1, options);
                this._temp_texture2 = new GL.Texture(samples, 1, options);
                this._temp_texture_out = new GL.Texture(1, 1, options);
            }

            var tempA = this._temp_texture;
            var tempB = this._temp_texture2;

            var shader_copy = LGraphTextureLinearAvgSmooth._shader_copy;
            var shader_avg = LGraphTextureLinearAvgSmooth._shader_avg;
            var uniforms = this._uniforms;
            uniforms.u_samples = samples;
            uniforms.u_isamples = 1.0 / samples;

            gl.disable(gl.BLEND);
            gl.disable(gl.DEPTH_TEST);
            tempA.drawTo(function () {
                tempB.bind(1);
                tex.toViewport(shader_copy, uniforms);
            });

            this._temp_texture_out.drawTo(function () {
                tempA.toViewport(shader_avg, uniforms);
            });

            this.setOutputData(0, this._temp_texture_out);

            // swap
            this._temp_texture = tempB;
            this._temp_texture2 = tempA;
        } else this.setOutputData(0, this._temp_texture_out);
        this.setOutputData(1, this._temp_texture2);
        this.frame++;
    }

    static pixel_shader_copy =
        "precision highp float;\n\
    precision highp float;\n\
    uniform sampler2D u_texture;\n\
    uniform sampler2D u_textureB;\n\
    uniform float u_isamples;\n\
    varying vec2 v_coord;\n\
    \n\
    void main() {\n\
        if( v_coord.x <= u_isamples )\n\
            gl_FragColor = texture2D( u_texture, vec2(0.5) );\n\
        else\n\
            gl_FragColor = texture2D( u_textureB, v_coord - vec2(u_isamples,0.0) );\n\
    }\n\
    ";

    static pixel_shader_avg =
        "precision highp float;\n\
    precision highp float;\n\
    uniform sampler2D u_texture;\n\
    uniform int u_samples;\n\
    uniform float u_isamples;\n\
    varying vec2 v_coord;\n\
    \n\
    void main() {\n\
        vec4 color = vec4(0.0);\n\
        for(int i = 0; i < 64; ++i)\n\
        {\n\
            color += texture2D( u_texture, vec2( float(i)*u_isamples,0.0) );\n\
            if(i == (u_samples - 1))\n\
                break;\n\
        }\n\
        gl_FragColor = color * u_isamples;\n\
    }\n\
    ";
}
LiteGraph.registerNodeType("texture/linear_avg_smooth", LGraphTextureLinearAvgSmooth);


class LGraphImageToTexture {
    constructor() {
        this.addInput("Image", "image");
        this.addOutput("", "Texture");
        this.properties = {};
    }

    static title = "Image to Texture";
    static def = {
        display_name: "Image to Texture",
        description: "Copy an image or canvas to a texture.",
        usage: "Connect an image, a canvas or a video. It is copied to the graphics card on every step, so large pictures cost time.",
        search_aliases: ["upload image", "canvas to texture"],
        inputs: [{ name: "Image", type: "image", tooltip: "The image, canvas or video." }],
        outputs: [{ name: "", type: "Texture", tooltip: "The texture." }],
        examples: ["Connect the frame of Load Image to use the picture with the texture nodes."],
    };
    // LGraphImageToTexture.widgets_info = { size: { widget:"combo", values:[0,32,64,128,256,512,1024,2048]} };

    onExecute() {
        var img = this.getInputData(0);
        if (!img) {
            this.setOutputData(0, null);
            return;
        }

        var width = img.videoWidth || img.naturalWidth || img.width;
        var height = img.videoHeight || img.naturalHeight || img.height;

        // this is in case we are using a webgl canvas already, no need to reupload it
        if (img.gltexture) {
            this.setOutputData(0, img.gltexture);
            return;
        }

        if (!(width > 0 && height > 0) || ("naturalWidth" in img && !img.naturalWidth) ||
            ("videoWidth" in img && img.readyState < 2)) {
            this.setOutputData(0, null);
            return;
        }
        var temp = this._temp_texture;
        if (!temp || temp.width != width || temp.height != height) {
            if (temp) temp.delete();
            this._temp_texture = new GL.Texture(width, height, {
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        try {
            this._temp_texture.uploadImage(img);
        } catch (err) {
            LiteGraph.logDiagnostic("error", "texture/imageToTexture", "image comes from an unsafe location, cannot be uploaded to webgl: "+err);
            this.setOutputData(0, null);
            return;
        }

        this.setOutputData(0, this._temp_texture);
    }
}
LiteGraph.registerNodeType("texture/imageToTexture", LGraphImageToTexture);


class LGraphTextureLUT {
    static inputProperties = { intensity: "Intensity" };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addInput("LUT", "Texture");
        this.addInput("Intensity", "number");
        this.addOutput("", "Texture");
        this.properties = {
            enabled: true,
            intensity: 1,
            precision: LGraphTexture.DEFAULT,
            texture: null,
        };

        if (LGraphTexture.hasWebGL()) LGraphTextureLUT.initShader();
    }

    static initShader() {
        if (LGraphTextureLUT._shader) return;
        LGraphTextureLUT._shader = new GL.Shader(
            GL.Shader.SCREEN_VERTEX_SHADER,
            LGraphTextureLUT.pixel_shader,
        );
    }

    static widgets_info = {
        texture: { widget: "texture" },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    static title = "LUT";
    static def = {
        display_name: "Apply Colour Table",
        description: "Change the colours of a texture with a colour lookup table.",
        usage: "Connect a 512 by 512 lookup texture or name one in texture. Intensity mixes the result with the original. Without a table the texture passes through. It works only while an output is connected.",
        search_aliases: ["lookup table", "color grading", "lut"],
        properties: {
            enabled: { default: true, description: "Apply the table." },
            intensity: { default: 1, description: "The strength while its input is not connected." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, reuse draws into the input and pass through gives the input unchanged." },
            texture: { default: null, description: "The name of the lookup texture while its input is not connected." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "The texture to change." },
            { name: "LUT", type: "Texture", tooltip: "The lookup texture." },
            { name: "Intensity", type: "number", property: "intensity", widget: false, tooltip: "How strong the effect is, from 0 to 1." },
        ],
        outputs: [{ name: "", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Use a warm colour table with intensity 0.5 for a light tint."],
    };

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var tex = this.getInputData(0);

        if (
            this.properties.precision === LGraphTexture.PASS_THROUGH ||
            this.properties.enabled === false
        ) {
            this.setOutputData(0, tex);
            return;
        }

        if (!tex) {
            return;
        }

        var lut_tex = this.getInputData(1);

        if (!lut_tex) {
            lut_tex = LGraphTexture.getTexture(this.properties.texture);
        }

        if (!lut_tex) {
            this.setOutputData(0, tex);
            return;
        }

        lut_tex.bind(0);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);

        const intensity = this.getInputOrProperty("Intensity", "intensity");
        if (intensity == null) return this.setOutputData(0, undefined);

        const precision = this.properties.precision;
        const target = LGraphTexture.getTargetTexture(
            tex,
            this._tex,
            precision,
        );
        if (precision !== LGraphTexture.REUSE) this._tex = target;

        // var mesh = GL.Mesh.getScreenQuad();

        LGraphTexture._drawToTexture(target, [tex, lut_tex], function () {
            lut_tex.bind(1);
            tex.toViewport(LGraphTextureLUT._shader, {
                u_texture: 0,
                u_textureB: 1,
                u_amount: intensity,
            });
        });

        this.setOutputData(0, target);
    }

    static pixel_shader =
        "precision highp float;\n\
    precision highp float;\n\
    varying vec2 v_coord;\n\
    uniform sampler2D u_texture;\n\
    uniform sampler2D u_textureB;\n\
    uniform float u_amount;\n\
    \n\
    void main() {\n\
            lowp vec4 textureColor = clamp( texture2D(u_texture, v_coord), vec4(0.0), vec4(1.0) );\n\
            mediump float blueColor = textureColor.b * 63.0;\n\
            mediump vec2 quad1;\n\
            quad1.y = floor(floor(blueColor) / 8.0);\n\
            quad1.x = floor(blueColor) - (quad1.y * 8.0);\n\
            mediump vec2 quad2;\n\
            quad2.y = floor(ceil(blueColor) / 8.0);\n\
            quad2.x = ceil(blueColor) - (quad2.y * 8.0);\n\
            highp vec2 texPos1;\n\
            texPos1.x = (quad1.x * 0.125) + 0.5/512.0 + ((0.125 - 1.0/512.0) * textureColor.r);\n\
            texPos1.y = 1.0 - ((quad1.y * 0.125) + 0.5/512.0 + ((0.125 - 1.0/512.0) * textureColor.g));\n\
            highp vec2 texPos2;\n\
            texPos2.x = (quad2.x * 0.125) + 0.5/512.0 + ((0.125 - 1.0/512.0) * textureColor.r);\n\
            texPos2.y = 1.0 - ((quad2.y * 0.125) + 0.5/512.0 + ((0.125 - 1.0/512.0) * textureColor.g));\n\
            lowp vec4 newColor1 = texture2D(u_textureB, texPos1);\n\
            lowp vec4 newColor2 = texture2D(u_textureB, texPos2);\n\
            lowp vec4 newColor = mix(newColor1, newColor2, fract(blueColor));\n\
            gl_FragColor = vec4( mix( textureColor.rgb, newColor.rgb, u_amount), textureColor.w);\n\
    }\n\
    ";
}
LiteGraph.registerNodeType("texture/LUT", LGraphTextureLUT);


class LGraphTextureEncode {
    constructor() {
        this.addInput("Texture", "Texture");
        this.addInput("Atlas", "Texture");
        this.addOutput("", "Texture");
        this.properties = {
            enabled: true,
            num_row_symbols: 4,
            symbol_size: 16,
            brightness: 1,
            colorize: false,
            filter: false,
            invert: false,
            precision: LGraphTexture.DEFAULT,
            generate_mipmaps: false,
            texture: null,
        };

        if (LGraphTexture.hasWebGL()) LGraphTextureEncode.initShader();

        this._uniforms = {
            u_texture: 0,
            u_textureB: 1,
            u_row_simbols: 4,
            u_simbol_size: 16,
            u_res: vec2.create(),
        };
    }

    static initShader() {
        if (LGraphTextureEncode._shader) return;
        LGraphTextureEncode._shader = new GL.Shader(
            GL.Shader.SCREEN_VERTEX_SHADER,
            LGraphTextureEncode.pixel_shader,
        );
    }

    static widgets_info = {
        texture: { widget: "texture" },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    static title = "Encode";
    static def = {
        display_name: "Draw with Symbols",
        description: "Redraw a texture with symbols from an atlas, such as letters.",
        usage: "Connect an atlas of symbols ordered from dark to bright, or name one in texture. Each cell takes the symbol that matches its brightness. Without an atlas the texture passes through. It works only while an output is connected.",
        search_aliases: ["ascii art", "mosaic", "symbols"],
        properties: {
            enabled: { default: true, description: "Apply the effect." },
            num_row_symbols: { default: 4, description: "How many symbols are in each row of the atlas." },
            symbol_size: { default: 16, description: "The size of a symbol on the result, in pixels." },
            brightness: { default: 1, description: "Multiplies the brightness before a symbol is chosen." },
            colorize: { default: false, description: "Tint the symbols with the colours of the texture." },
            filter: { default: false, description: "Smooth the symbols." },
            invert: { default: false, description: "Use the symbols from bright to dark." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
            generate_mipmaps: { default: false, description: "Create the smaller versions used when it is drawn small." },
            texture: { default: null, description: "The name of the atlas while its input is not connected." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "The texture to change." },
            { name: "Atlas", type: "Texture", tooltip: "The texture that holds the symbols." },
        ],
        outputs: [{ name: "", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["An atlas of 16 characters turns a video into letters."],
    };

    onExecute() {
        if (!this.isOutputConnected(0)) return;

        var tex = this.getInputData(0);
        if (!tex || this.properties.precision === LGraphTexture.PASS_THROUGH || this.properties.enabled === false) {
            this.setOutputData(0, tex || null);
            return;
        }

        var atlas = this.getInputData(1) || (this.properties.texture && LGraphTexture.getTexture(this.properties.texture));
        if (!atlas || atlas.texture_type !== gl.TEXTURE_2D) {
            this.setOutputData(0, tex);
            return;
        }

        var uniforms = this._uniforms;
        uniforms.u_row_simbols = Number.isFinite(this.properties.num_row_symbols) ? Math.max(1, Math.floor(this.properties.num_row_symbols)) : 4;
        uniforms.u_symbol_size = Number.isFinite(this.properties.symbol_size) ? Math.max(1, this.properties.symbol_size) : 16;
        uniforms.u_brightness = Number.isFinite(this.properties.brightness) ? this.properties.brightness : 1;
        uniforms.u_invert = this.properties.invert ? 1 : 0;
        uniforms.u_colorize = this.properties.colorize ? 1 : 0;

        // This pass reads the source while writing the target, so in-place rendering cannot be used.
        var precision = this.properties.precision === LGraphTexture.REUSE ? LGraphTexture.DEFAULT : this.properties.precision;
        this._tex = LGraphTexture.getTargetTexture(tex, this._tex, precision);
        uniforms.u_res[0] = this._tex.width;
        uniforms.u_res[1] = this._tex.height;
        var mipmaps = this.properties.generate_mipmaps &&
            (gl.webgl_version > 1 || (GL.isPowerOfTwo(this._tex.width) && GL.isPowerOfTwo(this._tex.height)));

        var parameters = [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER, gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T];
        var filter = this.properties.filter ? gl.LINEAR : gl.NEAREST;
        var sampling = [filter, filter, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE];
        atlas.bind(1);
        var previous = parameters.map(function(parameter) { return gl.getTexParameter(gl.TEXTURE_2D, parameter); });
        try {
            parameters.forEach(function(parameter, index) {
                gl.texParameteri(gl.TEXTURE_2D, parameter, sampling[index]);
            });
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.BLEND);
            LGraphTexture._drawToTexture(this._tex, [tex, atlas], function() {
                atlas.bind(1);
                tex.toViewport(LGraphTextureEncode._shader, uniforms);
            });
        } finally {
            atlas.bind(1);
            parameters.forEach(function(parameter, index) {
                gl.texParameteri(gl.TEXTURE_2D, parameter, previous[index]);
            });
            atlas.unbind(1);
        }

        this._tex.setParameter(gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        this._tex.setParameter(gl.TEXTURE_MIN_FILTER, mipmaps ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST);
        if (mipmaps) {
            this._tex.bind(0);
            gl.generateMipmap(this._tex.texture_type);
            this._tex.unbind(0);
        }
        this.setOutputData(0, this._tex);
    }

    static pixel_shader =
        "precision highp float;\n\
    precision highp float;\n\
    varying vec2 v_coord;\n\
    uniform sampler2D u_texture;\n\
    uniform sampler2D u_textureB;\n\
    uniform float u_row_simbols;\n\
    uniform float u_symbol_size;\n\
    uniform float u_brightness;\n\
    uniform float u_invert;\n\
    uniform float u_colorize;\n\
    uniform vec2 u_res;\n\
    \n\
    void main() {\n\
        vec2 total_symbols = u_res / u_symbol_size;\n\
        vec2 uv = floor(v_coord * total_symbols) / total_symbols; //pixelate \n\
        vec2 local_uv = mod(v_coord * u_res, u_symbol_size) / u_symbol_size;\n\
        lowp vec4 textureColor = texture2D(u_texture, uv );\n\
        float lum = clamp(u_brightness * (textureColor.x + textureColor.y + textureColor.z)/3.0,0.0,1.0);\n\
        if( u_invert == 1.0 ) lum = 1.0 - lum;\n\
        float index = floor( lum * (u_row_simbols * u_row_simbols - 1.0));\n\
        float col = mod( index, u_row_simbols );\n\
        float row = u_row_simbols - floor( index / u_row_simbols ) - 1.0;\n\
        vec2 simbol_uv = ( vec2( col, row ) + local_uv ) / u_row_simbols;\n\
        vec4 color = texture2D( u_textureB, simbol_uv );\n\
        if(u_colorize == 1.0)\n\
            color *= textureColor;\n\
        gl_FragColor = color;\n\
    }\n\
    ";
}
LiteGraph.registerNodeType("texture/encode", LGraphTextureEncode);


class LGraphTextureChannels {
    constructor() {
        this.addInput("Texture", "Texture");

        this.addOutput("R", "Texture");
        this.addOutput("G", "Texture");
        this.addOutput("B", "Texture");
        this.addOutput("A", "Texture");

        // this.properties = { use_single_channel: true };
        if (LGraphTexture.hasWebGL()) LGraphTextureChannels.initShader();
    }

    static initShader() {
        if (LGraphTextureChannels._shader) return;
        LGraphTextureChannels._shader = new GL.Shader(
            GL.Shader.SCREEN_VERTEX_SHADER,
            LGraphTextureChannels.pixel_shader,
        );
    }

    static title = "Texture to Channels";
    static def = {
        display_name: "Split Texture Channels",
        description: "Split a texture into separate red, green, blue and alpha textures.",
        usage: "Connect a texture and use the channels you need. Each result is a grey picture. Channels without a connection cost nothing.",
        search_aliases: ["rgb split", "separate channels"],
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to split." }],
        outputs: [
            { name: "R", type: "Texture", tooltip: "The red channel." },
            { name: "G", type: "Texture", tooltip: "The green channel." },
            { name: "B", type: "Texture", tooltip: "The blue channel." },
            { name: "A", type: "Texture", tooltip: "The alpha channel." },
        ],
        examples: ["Use A to see which parts of a picture are transparent."],
    };

    onExecute() {
        var texA = this.getInputData(0);
        if (!texA) {
            return;
        }

        if (!this._channels) {
            this._channels = Array(4);
        }

        // var format = this.properties.use_single_channel ? gl.LUMINANCE : gl.RGBA; //not supported by WebGL1
        var format = gl.RGB;
        var connections = 0;
        for (let i = 0; i < 4; i++) {
            if (this.isOutputConnected(i)) {
                if (
                    !this._channels[i] ||
                    this._channels[i].width != texA.width ||
                    this._channels[i].height != texA.height ||
                    this._channels[i].type != texA.type ||
                    this._channels[i].format != format
                ) {
                    this._channels[i] = new GL.Texture(
                        texA.width,
                        texA.height,
                        {
                            type: texA.type,
                            format: format,
                            filter: gl.LINEAR,
                        },
                    );
                }
                connections++;
            } else {
                this._channels[i] = null;
            }
        }

        if (!connections) {
            return;
        }

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        var mesh = GL.Mesh.getScreenQuad();
        var shader = LGraphTextureChannels._shader;
        var masks = [
            [1, 0, 0, 0],
            [0, 1, 0, 0],
            [0, 0, 1, 0],
            [0, 0, 0, 1],
        ];

        for (let i = 0; i < 4; i++) {
            if (!this._channels[i]) {
                continue;
            }

            this._channels[i].drawTo(function () {
                texA.bind(0);
                shader.uniforms({ u_texture: 0, u_mask: masks[i] }).draw(mesh);
            });
            this.setOutputData(i, this._channels[i]);
        }
    }

    static pixel_shader =
        "precision highp float;\n\
        precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform vec4 u_mask;\n\
        \n\
        void main() {\n\
            gl_FragColor = vec4( vec3( length( texture2D(u_texture, v_coord) * u_mask )), 1.0 );\n\
        }\n\
        ";
}
LiteGraph.registerNodeType("texture/textureChannels", LGraphTextureChannels);


class LGraphChannelsTexture {
    constructor() {
        this.addInput("R", "Texture");
        this.addInput("G", "Texture");
        this.addInput("B", "Texture");
        this.addInput("A", "Texture");

        this.addOutput("Texture", "Texture");

        this.properties = {
            precision: LGraphTexture.DEFAULT,
            R: 1,
            G: 1,
            B: 1,
            A: 1,
        };
        this._color = vec4.create();
        this._uniforms = {
            u_textureR: 0,
            u_textureG: 1,
            u_textureB: 2,
            u_textureA: 3,
            u_color: this._color,
        };
    }

    static title = "Channels to Texture";
    static def = {
        display_name: "Combine Texture Channels",
        description: "Combine separate red, green, blue and alpha inputs into one texture.",
        usage: "Connect one texture per channel. A channel without a texture is white. R, G, B and A in the settings multiply each channel.",
        search_aliases: ["rgb merge", "join channels"],
        properties: {
            precision: { default: 2, description: "The number format of the result: default and low use 8 bits per channel, high uses more." },
            R: { default: 1, description: "Multiplies the red channel." },
            G: { default: 1, description: "Multiplies the green channel." },
            B: { default: 1, description: "Multiplies the blue channel." },
            A: { default: 1, description: "Multiplies the alpha channel." },
        },
        inputs: [
            { name: "R", type: "Texture", tooltip: "The texture for the red channel." },
            { name: "G", type: "Texture", tooltip: "The texture for the green channel." },
            { name: "B", type: "Texture", tooltip: "The texture for the blue channel." },
            { name: "A", type: "Texture", tooltip: "The texture for the alpha channel." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Swap red and blue by connecting them the other way round."],
    };
    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    onExecute() {
        var white = LGraphTexture.getWhiteTexture();
        var texR = this.getInputData(0) || white;
        var texG = this.getInputData(1) || white;
        var texB = this.getInputData(2) || white;
        var texA = this.getInputData(3) || white;

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        var mesh = GL.Mesh.getScreenQuad();
        if (!LGraphChannelsTexture._shader) {
            LGraphChannelsTexture._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphChannelsTexture.pixel_shader,
            );
        }
        var shader = LGraphChannelsTexture._shader;

        var w = Math.max(texR.width, texG.width, texB.width, texA.width);
        var h = Math.max(texR.height, texG.height, texB.height, texA.height);
        var type =
            this.properties.precision == LGraphTexture.HIGH
                ? gl.HIGH_PRECISION_FORMAT
                : gl.UNSIGNED_BYTE;

        if (
            !this._texture ||
            this._texture.width != w ||
            this._texture.height != h ||
            this._texture.type != type
        ) {
            this._texture = new GL.Texture(w, h, {
                type: type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        var color = this._color;
        color[0] = this.properties.R;
        color[1] = this.properties.G;
        color[2] = this.properties.B;
        color[3] = this.properties.A;
        var uniforms = this._uniforms;

        this._texture.drawTo(function () {
            texR.bind(0);
            texG.bind(1);
            texB.bind(2);
            texA.bind(3);
            shader.uniforms(uniforms).draw(mesh);
        });
        this.setOutputData(0, this._texture);
    }

    static pixel_shader =
        "precision highp float;\n\
    precision highp float;\n\
    varying vec2 v_coord;\n\
    uniform sampler2D u_textureR;\n\
    uniform sampler2D u_textureG;\n\
    uniform sampler2D u_textureB;\n\
    uniform sampler2D u_textureA;\n\
    uniform vec4 u_color;\n\
    \n\
    void main() {\n\
        gl_FragColor = u_color * vec4( \
                texture2D(u_textureR, v_coord).r,\
                texture2D(u_textureG, v_coord).r,\
                texture2D(u_textureB, v_coord).r,\
                texture2D(u_textureA, v_coord).r);\n\
    }\n\
    ";
}
LiteGraph.registerNodeType("texture/channelsTexture", LGraphChannelsTexture);


class LGraphTextureColor {
    constructor() {
        this.addOutput("Texture", "Texture");

        this._sampledColor = vec4.create();
        this._tex_color = vec4.create();
        this.properties = {
            color: vec4.create(),
            precision: LGraphTexture.DEFAULT,
        };
    }

    static title = "Color";
    static def = {
        display_name: "Colour Texture",
        description: "Make a texture of one pixel with one colour.",
        usage: "Optional channel inputs override the saved color for the current sample. Disconnect them to restore the saved color.",
        search_aliases: ["solid color", "fill"],
        properties: {
            color: { default: new Float32Array([0, 0, 0, 0]), description: "The colour as red, green, blue and alpha." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more." },
        },
        inputs: [
            { name: "RGB", type: "vec3", optional: true, tooltip: "Red, green and blue together." },
            { name: "RGBA", type: "vec4", optional: true, tooltip: "Red, green, blue and alpha together." },
            { name: "R", type: "number", optional: true, tooltip: "The red channel." },
            { name: "G", type: "number", optional: true, tooltip: "The green channel." },
            { name: "B", type: "number", optional: true, tooltip: "The blue channel." },
            { name: "A", type: "number", optional: true, tooltip: "The alpha channel." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The texture." }],
        examples: ["Mix a picture with a red Colour Texture to tint it."],
    };

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    onDrawBackground(ctx) {
        const c = this.inputs?.some(input => input.link != null) ? this._sampledColor : this.properties.color;
        ctx.fillStyle =
            "rgb(" +
            Math.floor(clamp(c[0], 0, 1) * 255) +
            "," +
            Math.floor(clamp(c[1], 0, 1) * 255) +
            "," +
            Math.floor(clamp(c[2], 0, 1) * 255) +
            ")";
        if (this.flags.collapsed) {
            this.boxcolor = ctx.fillStyle;
        } else {
            ctx.fillRect(0, 0, this.size[0], this.size[1]);
        }
    }

    onExecute() {
        var type =
            this.properties.precision == LGraphTexture.HIGH
                ? gl.HIGH_PRECISION_FORMAT
                : gl.UNSIGNED_BYTE;

        const needsTexture = !this._tex || this._tex.type !== type;
        if (needsTexture) {
            this._tex = new GL.Texture(1, 1, {
                format: gl.RGBA,
                type: type,
                minFilter: gl.NEAREST,
            });
        }
        const color = this._sampledColor;
        color.set(this.properties.color);

        if (this.inputs) {
            for (var i = 0; i < this.inputs.length; i++) {
                var input = this.inputs[i];
                var v = this.getInputData(i);
                if (v == null) {
                    continue;
                }
                switch (input.name) {
                    case "RGB":
                    case "RGBA":
                        if (v.length >= 3) {
                            color[0] = v[0];
                            color[1] = v[1];
                            color[2] = v[2];
                            if (input.name === "RGBA" && v.length >= 4) color[3] = v[3];
                        }
                        break;
                    case "R":
                        color[0] = v;
                        break;
                    case "G":
                        color[1] = v;
                        break;
                    case "B":
                        color[2] = v;
                        break;
                    case "A":
                        color[3] = v;
                        break;
                }
            }
        }

        if (needsTexture || vec4.sqrDist(this._tex_color, color) > 0.001) {
            this._tex_color.set(color);
            this._tex.fill(color);
        }
        this.setOutputData(0, this._tex);
    }

    onGetInputs() {
        return [
            ["RGB", "vec3"],
            ["RGBA", "vec4"],
            ["R", "number"],
            ["G", "number"],
            ["B", "number"],
            ["A", "number"],
        ];
    }
}
LiteGraph.registerNodeType("texture/color", LGraphTextureColor);


class LGraphTextureGradient {
    static inputProperties = { A: "A", B: "B", angle: "angle", scale: "scale" };

    constructor() {
        this.addInput("A", "color");
        this.addInput("B", "color");
        this.addOutput("Texture", "Texture");

        this.properties = {
            angle: 0,
            scale: 1,
            A: [0, 0, 0],
            B: [1, 1, 1],
            texture_size: 32,
        };
        if (LGraphTexture.hasWebGL()) LGraphTextureGradient.initShader();

        this._uniforms = {
            u_angle: 0,
            u_colorA: vec3.create(),
            u_colorB: vec3.create(),
        };
    }

    static initShader() {
        if (LGraphTextureGradient._shader) return;
        LGraphTextureGradient._shader = new GL.Shader(
            GL.Shader.SCREEN_VERTEX_SHADER,
            LGraphTextureGradient.pixel_shader,
        );
    }

    static title = "Gradient";
    static def = {
        display_name: "Gradient Texture",
        description: "Draw a gradient between two colours.",
        usage: "Set or wire the colours A and B. Turn the gradient with angle, in degrees, and make it shorter with a larger scale.",
        search_aliases: ["color ramp", "fade"],
        properties: {
            angle: { default: 0, description: "The direction while its input is not connected." },
            scale: { default: 1, description: "The scale while its input is not connected." },
            A: { default: [0, 0, 0], description: "The first colour while its input is not connected." },
            B: { default: [1, 1, 1], description: "The second colour while its input is not connected." },
            texture_size: { default: 32, description: "The width and height in pixels." },
        },
        inputs: [
            { name: "A", type: "color", property: "A", widget: false, tooltip: "The first colour." },
            { name: "B", type: "color", property: "B", widget: false, tooltip: "The second colour." },
            { name: "angle", type: "number", property: "angle", widget: false, optional: true, tooltip: "The direction in degrees." },
            { name: "scale", type: "number", property: "scale", widget: false, optional: true, tooltip: "How often the gradient fits. Larger values make it shorter." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The gradient." }],
        examples: ["Black, white and an angle of 90 give a vertical gradient."],
    };
    static ["@A"] = { type: "color" };
    static ["@B"] = { type: "color" };
    static ["@texture_size"] = {
        type: "enum",
        values: [32, 64, 128, 256, 512],
    };

    onExecute() {
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        var mesh = GL.Mesh.getScreenQuad();
        var shader = LGraphTextureGradient._shader;

        const A = this.getInputOrProperty("A");
        const B = this.getInputOrProperty("B");
        const angle = this.getInputOrProperty("angle");
        const scale = this.getInputOrProperty("scale");
        if (!A || !B || angle == null || scale == null) return this.setOutputData(0, undefined);

        var uniforms = this._uniforms;
        uniforms.u_angle = angle * DEG2RAD;
        uniforms.u_scale = scale;
        vec3.copy(uniforms.u_colorA, A);
        vec3.copy(uniforms.u_colorB, B);

        var size = parseInt(this.properties.texture_size);
        if (!this._tex || this._tex.width != size) {
            this._tex = new GL.Texture(size, size, {
                format: gl.RGB,
                filter: gl.LINEAR,
            });
        }

        this._tex.drawTo(function () {
            shader.uniforms(uniforms).draw(mesh);
        });
        this.setOutputData(0, this._tex);
    }

    onGetInputs() {
        return [
            ["angle", "number"],
            ["scale", "number"],
        ];
    }

    static pixel_shader =
        "precision highp float;\n\
        precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform float u_angle;\n\
        uniform float u_scale;\n\
        uniform vec3 u_colorA;\n\
        uniform vec3 u_colorB;\n\
        \n\
        vec2 rotate(vec2 v, float angle)\n\
        {\n\
            vec2 result;\n\
            float _cos = cos(angle);\n\
            float _sin = sin(angle);\n\
            result.x = v.x * _cos - v.y * _sin;\n\
            result.y = v.x * _sin + v.y * _cos;\n\
            return result;\n\
        }\n\
        void main() {\n\
            float f = (rotate(u_scale * (v_coord - vec2(0.5)), u_angle) + vec2(0.5)).x;\n\
            vec3 color = mix(u_colorA,u_colorB,clamp(f,0.0,1.0));\n\
            gl_FragColor = vec4(color,1.0);\n\
        }\n\
        ";
}
LiteGraph.registerNodeType("texture/gradient", LGraphTextureGradient);


class LGraphTextureMix {
    static inputProperties = { factor: "factor" };

    constructor() {
        this.addInput("A", "Texture");
        this.addInput("B", "Texture");
        this.addInput("Mixer", "Texture");

        this.addOutput("Texture", "Texture");
        this.properties = {
            factor: 0.5,
            size_from_biggest: true,
            invert: false,
            precision: LGraphTexture.DEFAULT,
        };
        this._uniforms = {
            u_textureA: 0,
            u_textureB: 1,
            u_textureMix: 2,
            u_mix: vec4.create(),
        };
    }

    static title = "Mix";
    static def = {
        display_name: "Mix Textures",
        description: "Blend two textures.",
        usage: "Set factor from 0 for A to 1 for B, or connect a Mixer texture to choose per pixel. Both textures are needed. It works only while an output is connected.",
        search_aliases: ["blend", "crossfade", "mask"],
        properties: {
            factor: { default: 0.5, description: "How much of B to use while its input is not connected." },
            size_from_biggest: { default: true, description: "Use the size of B when it is wider than A." },
            invert: { default: false, description: "Swap A and B." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, reuse draws into the input and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "A", type: "Texture", tooltip: "The texture at factor 0." },
            { name: "B", type: "Texture", tooltip: "The texture at factor 1." },
            { name: "Mixer", type: "Texture", tooltip: "A texture that sets the factor of each pixel." },
            { name: "factor", type: "number", property: "factor", widget: false, optional: true, tooltip: "How much of B to use." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["With factor 0.5 both textures show at half strength."],
    };

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    onExecute() {
        var texA = this.getInputData(0);

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, texA);
            return;
        }

        var texB = this.getInputData(1);
        if (!texA || !texB) {
            return;
        }

        var texMix = this.getInputData(2);

        const factor = this.getInputOrProperty("factor");

        const precision = this.properties.precision;
        const target = LGraphTexture.getTargetTexture(
            this.properties.size_from_biggest && texB.width > texA.width
                ? texB
                : texA,
            this._tex,
            precision,
        );
        if (precision !== LGraphTexture.REUSE) this._tex = target;

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        var mesh = GL.Mesh.getScreenQuad();
        var shader = null;
        var uniforms = this._uniforms;
        if (texMix) {
            shader = LGraphTextureMix._shader_tex;
            if (!shader) {
                shader = LGraphTextureMix._shader_tex = new GL.Shader(
                    GL.Shader.SCREEN_VERTEX_SHADER,
                    LGraphTextureMix.pixel_shader,
                    { MIX_TEX: "" },
                );
            }
        } else {
            shader = LGraphTextureMix._shader_factor;
            if (!shader) {
                shader = LGraphTextureMix._shader_factor = new GL.Shader(
                    GL.Shader.SCREEN_VERTEX_SHADER,
                    LGraphTextureMix.pixel_shader,
                );
            }
            if (factor == null) return this.setOutputData(0, undefined);
            uniforms.u_mix.set([factor, factor, factor, factor]);
        }

        var invert = this.properties.invert;

        LGraphTexture._drawToTexture(target, [texA, texB, texMix], function () {
            texA.bind(invert ? 1 : 0);
            texB.bind(invert ? 0 : 1);
            if (texMix) {
                texMix.bind(2);
            }
            shader.uniforms(uniforms).draw(mesh);
        });

        this.setOutputData(0, target);
    }

    onGetInputs() {
        return [["factor", "number"]];
    }

    static pixel_shader =
        "precision highp float;\n\
        precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_textureA;\n\
        uniform sampler2D u_textureB;\n\
        #ifdef MIX_TEX\n\
            uniform sampler2D u_textureMix;\n\
        #else\n\
            uniform vec4 u_mix;\n\
        #endif\n\
        \n\
        void main() {\n\
            #ifdef MIX_TEX\n\
                vec4 f = texture2D(u_textureMix, v_coord);\n\
            #else\n\
                vec4 f = u_mix;\n\
            #endif\n\
            gl_FragColor = mix( texture2D(u_textureA, v_coord), texture2D(u_textureB, v_coord), f );\n\
        }\n\
        ";
}
LiteGraph.registerNodeType("texture/mix", LGraphTextureMix);


class LGraphTextureEdges {
    constructor() {
        this.addInput("Tex.", "Texture");

        this.addOutput("Edges", "Texture");
        this.properties = {
            invert: true,
            threshold: false,
            factor: 1,
            precision: LGraphTexture.DEFAULT,
        };

        if (LGraphTexture.hasWebGL()) LGraphTextureEdges.initShader();
    }

    static initShader() {
        if (LGraphTextureEdges._shader) return;
        LGraphTextureEdges._shader = new GL.Shader(
            GL.Shader.SCREEN_VERTEX_SHADER,
            LGraphTextureEdges.pixel_shader,
        );
    }

    static title = "Edges";
    static def = {
        display_name: "Find Edges",
        description: "Draw the edges of a texture.",
        usage: "Use factor to make edges stronger. Turn threshold on for plain black and white. Invert draws dark lines on white. It works only while an output is connected.",
        search_aliases: ["outline", "edge detection", "contours"],
        properties: {
            invert: { default: true, description: "Draw dark edges on a light background." },
            threshold: { default: false, description: "Use only full or no colour in each channel." },
            factor: { default: 1, description: "How strong the edges are." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, reuse draws into the input and pass through gives the input unchanged." },
        },
        inputs: [{ name: "Tex.", type: "Texture", tooltip: "The texture to read." }],
        outputs: [{ name: "Edges", type: "Texture", tooltip: "A texture with the edges." }],
        examples: ["Turn threshold on for a drawing made of outlines."],
    };

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var tex = this.getInputData(0);

        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        if (!tex) {
            return;
        }

        const precision = this.properties.precision;
        const target = LGraphTexture.getTargetTexture(
            tex,
            this._tex,
            precision,
        );
        if (precision !== LGraphTexture.REUSE) this._tex = target;

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        var mesh = GL.Mesh.getScreenQuad();
        var shader = LGraphTextureEdges._shader;
        var invert = this.properties.invert;
        var factor = this.properties.factor;
        var threshold = this.properties.threshold ? 1 : 0;

        LGraphTexture._drawToTexture(target, [tex], function () {
            tex.bind(0);
            shader
                .uniforms({
                    u_texture: 0,
                    u_isize: [1 / tex.width, 1 / tex.height],
                    u_factor: factor,
                    u_threshold: threshold,
                    u_invert: invert ? 1 : 0,
                })
                .draw(mesh);
        });

        this.setOutputData(0, target);
    }

    static pixel_shader =
        "precision highp float;\n\
        precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform vec2 u_isize;\n\
        uniform int u_invert;\n\
        uniform float u_factor;\n\
        uniform float u_threshold;\n\
        \n\
        void main() {\n\
            vec4 center = texture2D(u_texture, v_coord);\n\
            vec4 up = texture2D(u_texture, v_coord + u_isize * vec2(0.0,1.0) );\n\
            vec4 down = texture2D(u_texture, v_coord + u_isize * vec2(0.0,-1.0) );\n\
            vec4 left = texture2D(u_texture, v_coord + u_isize * vec2(1.0,0.0) );\n\
            vec4 right = texture2D(u_texture, v_coord + u_isize * vec2(-1.0,0.0) );\n\
            vec4 diff = abs(center - up) + abs(center - down) + abs(center - left) + abs(center - right);\n\
            diff *= u_factor;\n\
            if(u_invert == 1)\n\
                diff.xyz = vec3(1.0) - diff.xyz;\n\
            if( u_threshold == 0.0 )\n\
                gl_FragColor = vec4( diff.xyz, center.a );\n\
            else\n\
                gl_FragColor = vec4( diff.x > 0.5 ? 1.0 : 0.0, diff.y > 0.5 ? 1.0 : 0.0, diff.z > 0.5 ? 1.0 : 0.0, center.a );\n\
        }\n\
        ";
}
LiteGraph.registerNodeType("texture/edges", LGraphTextureEdges);


class LGraphTextureDepthRange {
    static inputProperties = { distance: "Distance", range: "Range" };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addInput("Distance", "number");
        this.addInput("Range", "number");
        this.addOutput("Texture", "Texture");
        this.properties = {
            distance: 100,
            range: 50,
            only_depth: false,
            high_precision: false,
        };
        this._uniforms = {
            u_texture: 0,
            u_distance: 100,
            u_range: 50,
            u_camera_planes: null,
        };
    }

    static title = "Depth Range";
    static def = {
        display_name: "Depth Range",
        description: "Make a mask from a depth texture, dark near a chosen distance.",
        usage: "Connect a depth texture. The result is 0 at distance, rises to 1 at the edge of range and stays 1 outside. Turn only_depth on to get the depth itself. It works only while an output is connected.",
        search_aliases: ["focus", "depth of field", "depth mask"],
        properties: {
            distance: { default: 100, description: "The distance while its input is not connected." },
            range: { default: 50, description: "The range while its input is not connected." },
            only_depth: { default: false, description: "Give the depth instead of the mask." },
            high_precision: { default: false, description: "Use a more precise number format." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "A depth texture." },
            { name: "Distance", type: "number", property: "distance", widget: false, tooltip: "The distance in focus." },
            { name: "Range", type: "number", property: "range", widget: false, tooltip: "How far the focus reaches." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The mask." }],
        examples: ["Connect the result to Mask of Bokeh to blur what is out of focus."],
    };

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var tex = this.getInputData(0);
        if (!tex) {
            this.setOutputData(0, null);
            return;
        }

        var precision = gl.UNSIGNED_BYTE;
        if (this.properties.high_precision) {
            precision = gl.half_float_ext ? gl.HALF_FLOAT_OES : gl.FLOAT;
        }

        if (
            !this._temp_texture ||
            this._temp_texture.type != precision ||
            this._temp_texture.width != tex.width ||
            this._temp_texture.height != tex.height
        ) {
            this._temp_texture = new GL.Texture(tex.width, tex.height, {
                type: precision,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        var uniforms = this._uniforms;

        // iterations
        const distance = this.getInputOrProperty("Distance", "distance");
        if (distance == null) return this.setOutputData(0, undefined);

        const range = this.getInputOrProperty("Range", "range");
        if (range == null) return this.setOutputData(0, undefined);

        uniforms.u_distance = distance;
        uniforms.u_range = range;

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        var mesh = GL.Mesh.getScreenQuad();
        if (!LGraphTextureDepthRange._shader) {
            LGraphTextureDepthRange._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureDepthRange.pixel_shader,
            );
            LGraphTextureDepthRange._shader_onlydepth = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureDepthRange.pixel_shader,
                { ONLY_DEPTH: "" },
            );
        }
        var shader = this.properties.only_depth
            ? LGraphTextureDepthRange._shader_onlydepth
            : LGraphTextureDepthRange._shader;

        // NEAR AND FAR PLANES
        var planes = null;
        if (tex.near_far_planes) {
            planes = tex.near_far_planes;
        } else if (window.LS && LS.Renderer._main_camera) {
            planes = LS.Renderer._main_camera._uniforms.u_camera_planes;
        } else {
            planes = [0.1, 1000];
        } // hardcoded
        uniforms.u_camera_planes = planes;

        this._temp_texture.drawTo(function () {
            tex.bind(0);
            shader.uniforms(uniforms).draw(mesh);
        });

        this._temp_texture.near_far_planes = planes;
        this.setOutputData(0, this._temp_texture);
    }

    static pixel_shader =
        "precision highp float;\n\
        precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform vec2 u_camera_planes;\n\
        uniform float u_distance;\n\
        uniform float u_range;\n\
        \n\
        float LinearDepth()\n\
        {\n\
            float zNear = u_camera_planes.x;\n\
            float zFar = u_camera_planes.y;\n\
            float depth = texture2D(u_texture, v_coord).x;\n\
            depth = depth * 2.0 - 1.0;\n\
            return zNear * (depth + 1.0) / (zFar + zNear - depth * (zFar - zNear));\n\
        }\n\
        \n\
        void main() {\n\
            float depth = LinearDepth();\n\
            #ifdef ONLY_DEPTH\n\
                gl_FragColor = vec4(depth);\n\
            #else\n\
                float diff = abs(depth * u_camera_planes.y - u_distance);\n\
                float dof = 1.0;\n\
                if(diff <= u_range)\n\
                    dof = u_range > 0.0 ? diff / u_range : 0.0;\n\
                gl_FragColor = vec4(dof);\n\
            #endif\n\
        }\n\
    ";
}
LiteGraph.registerNodeType("texture/depth_range", LGraphTextureDepthRange);


class LGraphTextureLinearDepth {
    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("Texture", "Texture");
        this.properties = {
            precision: LGraphTexture.DEFAULT,
            invert: false,
        };
        this._uniforms = {
            u_texture: 0,
            u_camera_planes: null, // filled later
            u_ires: vec2.create(),
        };
    }

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    static title = "Linear Depth";
    static def = {
        display_name: "Linear Depth",
        description: "Turn a depth texture into even steps from near to far.",
        usage: "Connect a depth texture from a 3D view. Its near and far planes are used when it has them, otherwise 0.1 and 1000. Invert makes near parts bright. It works only while an output is connected.",
        search_aliases: ["depth buffer", "z buffer", "distance"],
        properties: {
            precision: { default: 2, description: "The number format of the result: default and low use 8 bits per channel, high uses more, and pass through gives the input unchanged." },
            invert: { default: false, description: "Make near parts bright and far parts dark." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "A depth texture." }],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The depth, from 0 near to 1 far." }],
        examples: ["Use the result as a Mixer in Mix Textures to add fog."],
    };

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var tex = this.getInputData(0);
        if (
            !tex ||
            (tex.format != gl.DEPTH_COMPONENT && tex.format != gl.DEPTH_STENCIL)
        ) {
            this.setOutputData(0, null);
            return;
        }

        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        var precision =
            this.properties.precision == LGraphTexture.HIGH
                ? gl.HIGH_PRECISION_FORMAT
                : gl.UNSIGNED_BYTE;

        if (
            !this._temp_texture ||
            this._temp_texture.type != precision ||
            this._temp_texture.width != tex.width ||
            this._temp_texture.height != tex.height
        ) {
            this._temp_texture = new GL.Texture(tex.width, tex.height, {
                type: precision,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        var uniforms = this._uniforms;
        uniforms.u_invert = this.properties.invert ? 1 : 0;

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        var mesh = GL.Mesh.getScreenQuad();
        if (!LGraphTextureLinearDepth._shader)
            LGraphTextureLinearDepth._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureLinearDepth.pixel_shader,
            );
        var shader = LGraphTextureLinearDepth._shader;

        // NEAR AND FAR PLANES
        var planes = null;
        if (tex.near_far_planes) {
            planes = tex.near_far_planes;
        } else if (window.LS && LS.Renderer._main_camera) {
            planes = LS.Renderer._main_camera._uniforms.u_camera_planes;
        } else {
            planes = [0.1, 1000];
        } // hardcoded
        uniforms.u_camera_planes = planes;
        // uniforms.u_ires.set([1/tex.width, 1/tex.height]);
        uniforms.u_ires.set([0, 0]);

        this._temp_texture.drawTo(function () {
            tex.bind(0);
            shader.uniforms(uniforms).draw(mesh);
        });

        this._temp_texture.near_far_planes = planes;
        this.setOutputData(0, this._temp_texture);
    }

    static pixel_shader =
        "precision highp float;\n\
        precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform vec2 u_camera_planes;\n\
        uniform int u_invert;\n\
        uniform vec2 u_ires;\n\
        \n\
        void main() {\n\
            float zNear = u_camera_planes.x;\n\
            float zFar = u_camera_planes.y;\n\
            float depth = texture2D(u_texture, v_coord + u_ires*0.5).x * 2.0 - 1.0;\n\
            float f = zNear * (depth + 1.0) / (zFar + zNear - depth * (zFar - zNear));\n\
            if( u_invert == 1 )\n\
                f = 1.0 - f;\n\
            gl_FragColor = vec4(vec3(f),1.0);\n\
        }\n\
        ";
}
LiteGraph.registerNodeType("texture/linear_depth", LGraphTextureLinearDepth);


class LGraphTextureBlur {
    static inputProperties = { iterations: "Iterations", intensity: "Intensity" };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addInput("Iterations", "number");
        this.addInput("Intensity", "number");
        this.addOutput("Blurred", "Texture");
        this.properties = {
            intensity: 1,
            iterations: 1,
            preserve_aspect: false,
            scale: [1, 1],
            precision: LGraphTexture.DEFAULT,
        };
    }

    static title = "Blur";
    static def = {
        display_name: "Blur Texture",
        description: "Blur a texture.",
        usage: "Raise iterations for a wider blur and set scale to blur one direction more. An iterations of 0 passes the texture through. It works only while an output is connected.",
        search_aliases: ["soften", "gaussian", "smooth"],
        properties: {
            intensity: { default: 1, description: "The strength while its input is not connected." },
            iterations: { default: 1, description: "The passes while their input is not connected." },
            preserve_aspect: { default: false, description: "Correct the blur for the shape of the view." },
            scale: { default: [1, 1], description: "The size of the blur per axis." },
            precision: { default: 2, description: "Saved for old graphs. The result has the number format of the input." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "The texture to blur." },
            { name: "Iterations", type: "number", property: "iterations", widget: false, tooltip: "How many passes to run." },
            { name: "Intensity", type: "number", property: "intensity", widget: false, tooltip: "How strong each pass is." },
        ],
        outputs: [{ name: "Blurred", type: "Texture", tooltip: "The blurred texture." }],
        examples: ["A scale of [1, 0] blurs only sideways."],
    };

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    static max_iterations = 20;

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var temp = this._final_texture;

        if (
            !temp ||
            temp.width != tex.width ||
            temp.height != tex.height ||
            temp.type != tex.type
        ) {
            // we need two textures to do the blurring
            // this._temp_texture = new GL.Texture( tex.width, tex.height, { type: tex.type, format: gl.RGBA, filter: gl.LINEAR });
            temp = this._final_texture = new GL.Texture(tex.width, tex.height, {
                type: tex.type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        // iterations
        let iterations = this.getInputOrProperty("Iterations", "iterations");
        if (iterations == null) return this.setOutputData(0, undefined);
        iterations = Math.min(
            Math.floor(iterations),
            LGraphTextureBlur.max_iterations,
        );
        if (iterations == 0) {
            // skip blurring
            this.setOutputData(0, tex);
            return;
        }

        const intensity = this.getInputOrProperty("Intensity", "intensity");
        if (intensity == null) return this.setOutputData(0, undefined);

        // blur sometimes needs an aspect correction
        var aspect = LiteGraph.camera_aspect;
        if (!aspect && window.gl !== undefined) {
            aspect = gl.canvas.height / gl.canvas.width;
        }
        if (!aspect) {
            aspect = 1;
        }
        aspect = this.properties.preserve_aspect ? aspect : 1;

        var scale = this.properties.scale || [1, 1];
        tex.applyBlur(aspect * scale[0], scale[1], intensity, temp);
        for (var i = 1; i < iterations; ++i) {
            temp.applyBlur(
                aspect * scale[0] * (i + 1),
                scale[1] * (i + 1),
                intensity,
            );
        }

        this.setOutputData(0, temp);
    }

    /*
    LGraphTextureBlur.pixel_shader = "precision highp float;\n\
        precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform vec2 u_offset;\n\
        uniform float u_intensity;\n\
        void main() {\n\
            vec4 sum = vec4(0.0);\n\
            vec4 center = texture2D(u_texture, v_coord);\n\
            sum += texture2D(u_texture, v_coord + u_offset * -4.0) * 0.05/0.98;\n\
            sum += texture2D(u_texture, v_coord + u_offset * -3.0) * 0.09/0.98;\n\
            sum += texture2D(u_texture, v_coord + u_offset * -2.0) * 0.12/0.98;\n\
            sum += texture2D(u_texture, v_coord + u_offset * -1.0) * 0.15/0.98;\n\
            sum += center * 0.16/0.98;\n\
            sum += texture2D(u_texture, v_coord + u_offset * 4.0) * 0.05/0.98;\n\
            sum += texture2D(u_texture, v_coord + u_offset * 3.0) * 0.09/0.98;\n\
            sum += texture2D(u_texture, v_coord + u_offset * 2.0) * 0.12/0.98;\n\
            sum += texture2D(u_texture, v_coord + u_offset * 1.0) * 0.15/0.98;\n\
            gl_FragColor = u_intensity * sum;\n\
        }\n\
        ";
    */
}
LiteGraph.registerNodeType("texture/blur", LGraphTextureBlur);


// Independent glow FX
// based on https://catlikecoding.com/unity/tutorials/advanced-rendering/bloom/
class FXGlow {
    constructor() {
        this.intensity = 0.5;
        this.persistence = 0.6;
        this.iterations = 8;
        this.threshold = 0.8;
        this.scale = 1;

        this.dirt_texture = null;
        this.dirt_factor = 0.5;

        this._textures = [];
        this._uniforms = {
            u_intensity: 1,
            u_texture: 0,
            u_glow_texture: 1,
            u_threshold: 0,
            u_texel_size: vec2.create(),
        };
    }

    applyFX(tex, output_texture, glow_texture, average_texture) {
        var width = tex.width;
        var height = tex.height;

        var texture_info = {
            format: tex.format,
            type: tex.type,
            minFilter: GL.LINEAR,
            magFilter: GL.LINEAR,
            wrap: gl.CLAMP_TO_EDGE,
        };

        var uniforms = this._uniforms;
        var textures = this._textures;

        // cut
        var shader = FXGlow._cut_shader;
        if (!shader) {
            shader = FXGlow._cut_shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                FXGlow.cut_pixel_shader,
            );
        }

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);

        uniforms.u_threshold = this.threshold;
        var currentDestination = (textures[0] = GL.Texture.getTemporary(
            width,
            height,
            texture_info,
        ));
        tex.blit(currentDestination, shader.uniforms(uniforms));
        var currentSource = currentDestination;

        var iterations = this.iterations;
        iterations = clamp(iterations, 1, 16) | 0;
        var texel_size = uniforms.u_texel_size;
        texel_size[0] = 1 / width;
        texel_size[1] = 1 / height;
        var intensity = this.intensity;

        uniforms.u_intensity = 1;
        uniforms.u_delta = this.scale; // 1

        // downscale/upscale shader
        shader = FXGlow._shader;
        if (!shader) {
            shader = FXGlow._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                FXGlow.scale_pixel_shader,
            );
        }

        var i = 1;
        // downscale
        for (; i < iterations; i++) {
            width = width >> 1;
            if ((height | 0) > 1) {
                height = height >> 1;
            }
            if (width < 2) {
                break;
            }
            currentDestination = textures[i] = GL.Texture.getTemporary(
                width,
                height,
                texture_info,
            );
            texel_size[0] = 1 / currentSource.width;
            texel_size[1] = 1 / currentSource.height;
            currentSource.blit(currentDestination, shader.uniforms(uniforms));
            currentSource = currentDestination;
        }

        // average
        if (average_texture) {
            texel_size[0] = 1 / currentSource.width;
            texel_size[1] = 1 / currentSource.height;
            uniforms.u_intensity = intensity;
            uniforms.u_delta = 1;
            currentSource.blit(average_texture, shader.uniforms(uniforms));
        }

        // upscale and blend
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        uniforms.u_intensity = this.persistence;
        uniforms.u_delta = 0.5;

        // i-=2 => -1 to point to last element in array, -1 to go to texture above
        for (i -= 2; i >= 0; i--) {
            currentDestination = textures[i];
            textures[i] = null;
            texel_size[0] = 1 / currentSource.width;
            texel_size[1] = 1 / currentSource.height;
            currentSource.blit(currentDestination, shader.uniforms(uniforms));
            GL.Texture.releaseTemporary(currentSource);
            currentSource = currentDestination;
        }
        gl.disable(gl.BLEND);

        // glow
        if (glow_texture) {
            currentSource.blit(glow_texture);
        }

        // final composition
        if (output_texture) {
            var final_texture = output_texture;
            var dirt_texture = this.dirt_texture;
            var dirt_factor = this.dirt_factor;
            uniforms.u_intensity = intensity;

            shader = dirt_texture
                ? FXGlow._dirt_final_shader
                : FXGlow._final_shader;
            if (!shader) {
                if (dirt_texture) {
                    shader = FXGlow._dirt_final_shader = new GL.Shader(
                        GL.Shader.SCREEN_VERTEX_SHADER,
                        FXGlow.final_pixel_shader,
                        { USE_DIRT: "" },
                    );
                } else {
                    shader = FXGlow._final_shader = new GL.Shader(
                        GL.Shader.SCREEN_VERTEX_SHADER,
                        FXGlow.final_pixel_shader,
                    );
                }
            }

            final_texture.drawTo(function () {
                tex.bind(0);
                currentSource.bind(1);
                if (dirt_texture) {
                    shader.setUniform("u_dirt_factor", dirt_factor);
                    shader.setUniform("u_dirt_texture", dirt_texture.bind(2));
                }
                shader.toViewport(uniforms);
            });
        }

        GL.Texture.releaseTemporary(currentSource);
    }

    static cut_pixel_shader =
        "precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform float u_threshold;\n\
        void main() {\n\
            gl_FragColor = max( texture2D( u_texture, v_coord ) - vec4( u_threshold ), vec4(0.0) );\n\
        }";

    static scale_pixel_shader =
        "precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform vec2 u_texel_size;\n\
        uniform float u_delta;\n\
        uniform float u_intensity;\n\
        \n\
        vec4 sampleBox(vec2 uv) {\n\
            vec4 o = u_texel_size.xyxy * vec2(-u_delta, u_delta).xxyy;\n\
            vec4 s = texture2D( u_texture, uv + o.xy ) + texture2D( u_texture, uv + o.zy) + texture2D( u_texture, uv + o.xw) + texture2D( u_texture, uv + o.zw);\n\
            return s * 0.25;\n\
        }\n\
        void main() {\n\
            gl_FragColor = u_intensity * sampleBox( v_coord );\n\
        }";

    static final_pixel_shader =
        "precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform sampler2D u_glow_texture;\n\
        #ifdef USE_DIRT\n\
            uniform sampler2D u_dirt_texture;\n\
        #endif\n\
        uniform vec2 u_texel_size;\n\
        uniform float u_delta;\n\
        uniform float u_intensity;\n\
        uniform float u_dirt_factor;\n\
        \n\
        vec4 sampleBox(vec2 uv) {\n\
            vec4 o = u_texel_size.xyxy * vec2(-u_delta, u_delta).xxyy;\n\
            vec4 s = texture2D( u_glow_texture, uv + o.xy ) + texture2D( u_glow_texture, uv + o.zy) + texture2D( u_glow_texture, uv + o.xw) + texture2D( u_glow_texture, uv + o.zw);\n\
            return s * 0.25;\n\
        }\n\
        void main() {\n\
            vec4 glow = sampleBox( v_coord );\n\
            #ifdef USE_DIRT\n\
                glow = mix( glow, glow * texture2D( u_dirt_texture, v_coord ), u_dirt_factor );\n\
            #endif\n\
            gl_FragColor = texture2D( u_texture, v_coord ) + u_intensity * glow;\n\
        }";
}


// Texture Glow *****************************************
class LGraphTextureGlow {
    constructor() {
        this.addInput("in", "Texture");
        this.addInput("dirt", "Texture");
        this.addOutput("out", "Texture");
        this.addOutput("glow", "Texture");
        this.properties = {
            enabled: true,
            intensity: 1,
            persistence: 0.99,
            iterations: 16,
            threshold: 0,
            scale: 1,
            dirt_factor: 0.5,
            precision: LGraphTexture.DEFAULT,
        };

        this.fx = new FXGlow();
    }

    static title = "Glow";
    static def = {
        display_name: "Glow",
        description: "Add a glow around the bright parts of a texture.",
        usage: "Raise threshold so that only bright parts glow. Iterations and persistence set how far the glow spreads. Connect dirt to show marks on the lens.",
        search_aliases: ["bloom", "shine", "light bleed"],
        properties: {
            enabled: { default: true, description: "Apply the glow." },
            intensity: { default: 1, description: "How strong the glow is." },
            persistence: { default: 0.99, description: "How much of the glow each wider pass keeps." },
            iterations: { default: 16, description: "How many passes to run." },
            threshold: { default: 0, description: "How bright a pixel must be to glow." },
            scale: { default: 1, description: "How far each pass spreads." },
            dirt_factor: { default: 0.5, description: "How strongly the dirt shows." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "in", type: "Texture", tooltip: "The texture to change." },
            { name: "dirt", type: "Texture", tooltip: "A texture of marks that shows inside the glow." },
            { name: "enabled", type: "boolean", optional: true, tooltip: "Applies the glow while true." },
            { name: "threshold", type: "number", optional: true, tooltip: "How bright a pixel must be to glow." },
            { name: "intensity", type: "number", optional: true, tooltip: "How strong the glow is." },
            { name: "persistence", type: "number", optional: true, tooltip: "How much of the glow each wider pass keeps." },
            { name: "iterations", type: "number", optional: true, tooltip: "How many passes to run." },
            { name: "dirt_factor", type: "number", optional: true, tooltip: "How strongly the dirt shows." },
        ],
        outputs: [
            { name: "out", type: "Texture", tooltip: "The texture with the glow." },
            { name: "glow", type: "Texture", tooltip: "The glow alone." },
            { name: "average", type: "Texture", optional: true, tooltip: "A texture of one pixel with the average colour." },
        ],
        examples: ["With threshold 0.8, only lamps and highlights glow."],
    };

    static widgets_info = {
        iterations: {
            type: "number",
            min: 0,
            max: 16,
            step: 1,
            precision: 0,
        },
        threshold: {
            type: "number",
            min: 0,
            max: 10,
            step: 0.01,
            precision: 2,
        },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    onGetInputs() {
        return [
            ["enabled", "boolean"],
            ["threshold", "number"],
            ["intensity", "number"],
            ["persistence", "number"],
            ["iterations", "number"],
            ["dirt_factor", "number"],
        ];
    }

    onGetOutputs() {
        return [["average", "Texture"]];
    }

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex) {
            this.setOutputData(0, null);
            this.setOutputData(1, null);
            this.setOutputData(2, null);
            return;
        }

        if (!this.isAnyOutputConnected()) {
            return;
        } // saves work

        if (
            this.properties.precision === LGraphTexture.PASS_THROUGH ||
            this.getInputOrProperty("enabled") === false
        ) {
            this.setOutputData(0, tex);
            this.setOutputData(1, null);
            this.setOutputData(2, null);
            return;
        }

        var fx = this.fx;
        fx.threshold = this.getInputOrProperty("threshold");
        fx.iterations = this.getInputOrProperty("iterations");
        fx.intensity = this.getInputOrProperty("intensity");
        fx.persistence = this.getInputOrProperty("persistence");
        fx.dirt_texture = this.getInputData(1);
        fx.dirt_factor = this.getInputOrProperty("dirt_factor");
        fx.scale = this.properties.scale;

        var type = LGraphTexture.getTextureType(this.properties.precision, tex);

        var average_texture = null;
        if (this.isOutputConnected(2)) {
            average_texture = this._average_texture;
            if (
                !average_texture ||
                average_texture.type != tex.type ||
                average_texture.format != tex.format
            ) {
                average_texture = this._average_texture = new GL.Texture(1, 1, {
                    type: tex.type,
                    format: tex.format,
                    filter: gl.LINEAR,
                });
            }
        }

        var glow_texture = null;
        if (this.isOutputConnected(1)) {
            glow_texture = this._glow_texture;
            if (
                !glow_texture ||
                glow_texture.width != tex.width ||
                glow_texture.height != tex.height ||
                glow_texture.type != type ||
                glow_texture.format != tex.format
            ) {
                glow_texture = this._glow_texture = new GL.Texture(
                    tex.width,
                    tex.height,
                    { type: type, format: tex.format, filter: gl.LINEAR },
                );
            }
        }

        var final_texture = null;
        if (this.isOutputConnected(0)) {
            final_texture = this._final_texture;
            if (
                !final_texture ||
                final_texture.width != tex.width ||
                final_texture.height != tex.height ||
                final_texture.type != type ||
                final_texture.format != tex.format
            ) {
                final_texture = this._final_texture = new GL.Texture(
                    tex.width,
                    tex.height,
                    { type: type, format: tex.format, filter: gl.LINEAR },
                );
            }
        }

        // apply FX
        fx.applyFX(tex, final_texture, glow_texture, average_texture);

        if (this.isOutputConnected(0)) this.setOutputData(0, final_texture);

        if (this.isOutputConnected(1)) this.setOutputData(1, glow_texture);

        if (this.isOutputConnected(2)) this.setOutputData(2, average_texture);
    }
}
LiteGraph.registerNodeType("texture/glow", LGraphTextureGlow);


class LGraphTextureKuwaharaFilter {

    static title = "Kuwahara Filter";
    static def = {
        display_name: "Oil Painting",
        description: "Give a texture the look of an oil painting.",
        usage: "Raise radius for larger strokes. High values are slow. A radius of 0 passes the texture through. It works only while an output is connected.",
        search_aliases: ["kuwahara", "painting", "artistic filter"],
        properties: {
            intensity: { default: 1, description: "How strong the effect is, from 0 to 1." },
            radius: { default: 5, description: "The size of the strokes in pixels." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to change." }],
        outputs: [{ name: "Filtered", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["A radius of 5 turns a photo into broad strokes of colour."],
    };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("Filtered", "Texture");
        this.properties = { intensity: 1, radius: 5 };
    }

    static max_radius = 10;
    static _shaders = [];

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var temp = this._temp_texture;

        if (
            !temp ||
            temp.width != tex.width ||
            temp.height != tex.height ||
            temp.type != tex.type
        ) {
            this._temp_texture = new GL.Texture(tex.width, tex.height, {
                type: tex.type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        // iterations
        var radius = this.properties.radius;
        radius = Math.min(
            Math.max(0, Math.floor(radius)),
            LGraphTextureKuwaharaFilter.max_radius,
        );
        if (radius == 0) {
            // skip blurring
            this.setOutputData(0, tex);
            return;
        }

        var intensity = Math.max(0, Math.min(1, this.properties.intensity));

        // blur sometimes needs an aspect correction
        var aspect = LiteGraph.camera_aspect;
        if (!aspect && window.gl !== undefined) {
            aspect = gl.canvas.height / gl.canvas.width;
        }
        if (!aspect) {
            aspect = 1;
        }
        aspect = this.properties.preserve_aspect ? aspect : 1;

        if (!LGraphTextureKuwaharaFilter._shaders[radius]) {
            LGraphTextureKuwaharaFilter._shaders[radius] = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureKuwaharaFilter.pixel_shader,
                { RADIUS: radius.toFixed(0) },
            );
        }

        var shader = LGraphTextureKuwaharaFilter._shaders[radius];
        var mesh = GL.Mesh.getScreenQuad();
        tex.bind(0);

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        this._temp_texture.drawTo(function () {
            shader
                .uniforms({
                    u_texture: 0,
                    u_intensity: intensity,
                    u_resolution: [tex.width, tex.height],
                    u_iResolution: [1 / tex.width, 1 / tex.height],
                })
                .draw(mesh);
        });

        this.setOutputData(0, this._temp_texture);
    }

    // from https://www.shadertoy.com/view/MsXSz4
    static pixel_shader =
        "\n\
    precision highp float;\n\
    varying vec2 v_coord;\n\
    uniform sampler2D u_texture;\n\
    uniform float u_intensity;\n\
    uniform vec2 u_resolution;\n\
    uniform vec2 u_iResolution;\n\
    #ifndef RADIUS\n\
    #define RADIUS 7\n\
    #endif\n\
    void main() {\n\
    \n\
    const int radius = RADIUS;\n\
    vec2 fragCoord = v_coord;\n\
    vec2 src_size = u_iResolution;\n\
    vec2 uv = v_coord;\n\
    float n = float((radius + 1) * (radius + 1));\n\
    int i;\n\
    int j;\n\
    vec3 m0 = vec3(0.0); vec3 m1 = vec3(0.0); vec3 m2 = vec3(0.0); vec3 m3 = vec3(0.0);\n\
    vec3 s0 = vec3(0.0); vec3 s1 = vec3(0.0); vec3 s2 = vec3(0.0); vec3 s3 = vec3(0.0);\n\
    vec3 c;\n\
    \n\
    for (int j = -radius; j <= 0; ++j)  {\n\
        for (int i = -radius; i <= 0; ++i)  {\n\
            c = texture2D(u_texture, uv + vec2(i,j) * src_size).rgb;\n\
            m0 += c;\n\
            s0 += c * c;\n\
        }\n\
    }\n\
    \n\
    for (int j = -radius; j <= 0; ++j)  {\n\
        for (int i = 0; i <= radius; ++i)  {\n\
            c = texture2D(u_texture, uv + vec2(i,j) * src_size).rgb;\n\
            m1 += c;\n\
            s1 += c * c;\n\
        }\n\
    }\n\
    \n\
    for (int j = 0; j <= radius; ++j)  {\n\
        for (int i = 0; i <= radius; ++i)  {\n\
            c = texture2D(u_texture, uv + vec2(i,j) * src_size).rgb;\n\
            m2 += c;\n\
            s2 += c * c;\n\
        }\n\
    }\n\
    \n\
    for (int j = 0; j <= radius; ++j)  {\n\
        for (int i = -radius; i <= 0; ++i)  {\n\
            c = texture2D(u_texture, uv + vec2(i,j) * src_size).rgb;\n\
            m3 += c;\n\
            s3 += c * c;\n\
        }\n\
    }\n\
    \n\
    float min_sigma2 = 1e20;\n\
    m0 /= n;\n\
    s0 = abs(s0 / n - m0 * m0);\n\
    \n\
    float sigma2 = s0.r + s0.g + s0.b;\n\
    if (sigma2 < min_sigma2) {\n\
        min_sigma2 = sigma2;\n\
        gl_FragColor = vec4(m0, 1.0);\n\
    }\n\
    \n\
    m1 /= n;\n\
    s1 = abs(s1 / n - m1 * m1);\n\
    \n\
    sigma2 = s1.r + s1.g + s1.b;\n\
    if (sigma2 < min_sigma2) {\n\
        min_sigma2 = sigma2;\n\
        gl_FragColor = vec4(m1, 1.0);\n\
    }\n\
    \n\
    m2 /= n;\n\
    s2 = abs(s2 / n - m2 * m2);\n\
    \n\
    sigma2 = s2.r + s2.g + s2.b;\n\
    if (sigma2 < min_sigma2) {\n\
        min_sigma2 = sigma2;\n\
        gl_FragColor = vec4(m2, 1.0);\n\
    }\n\
    \n\
    m3 /= n;\n\
    s3 = abs(s3 / n - m3 * m3);\n\
    \n\
    sigma2 = s3.r + s3.g + s3.b;\n\
    if (sigma2 < min_sigma2) {\n\
        min_sigma2 = sigma2;\n\
        gl_FragColor = vec4(m3, 1.0);\n\
    }\n\
    gl_FragColor.rgb = mix(texture2D(u_texture, v_coord).rgb, gl_FragColor.rgb, u_intensity);\n\
    }\n\
    ";
}
LiteGraph.registerNodeType("texture/kuwahara", LGraphTextureKuwaharaFilter);


class LGraphTextureXDoGFilter {

    static title = "XDoG Filter";
    static def = {
        display_name: "Ink Drawing",
        description: "Give a texture the look of an ink drawing.",
        usage: "Sigma sets the width of the lines and epsilon how bright a part must be to stay white. Phi sets how hard the edges are. It works only while an output is connected.",
        search_aliases: ["xdog", "sketch", "comic"],
        properties: {
            sigma: { default: 1.4, description: "The width of the finer blur." },
            k: { default: 1.6, description: "How much wider the second blur is." },
            p: { default: 21.7, description: "How strongly the edges are sharpened." },
            epsilon: { default: 79, description: "The brightness above which the result is white." },
            phi: { default: 0.017, description: "How hard the change from black to white is." },
        },
        inputs: [{ name: "Texture", type: "Texture", tooltip: "The texture to change." }],
        outputs: [{ name: "Filtered", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Use it on a portrait for black lines on white."],
    };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addOutput("Filtered", "Texture");
        this.properties = {
            sigma: 1.4,
            k: 1.6,
            p: 21.7,
            epsilon: 79,
            phi: 0.017,
        };
    }

    static max_radius = 10;
    static _shaders = [];

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var temp = this._temp_texture;
        if (
            !temp ||
            temp.width != tex.width ||
            temp.height != tex.height ||
            temp.type != tex.type
        ) {
            this._temp_texture = new GL.Texture(tex.width, tex.height, {
                type: tex.type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        if (!LGraphTextureXDoGFilter._xdog_shader) {
            LGraphTextureXDoGFilter._xdog_shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureXDoGFilter.xdog_pixel_shader,
            );
        }
        var shader = LGraphTextureXDoGFilter._xdog_shader;
        var mesh = GL.Mesh.getScreenQuad();

        var sigma = this.properties.sigma;
        var k = this.properties.k;
        var p = this.properties.p;
        var epsilon = this.properties.epsilon;
        var phi = this.properties.phi;
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        tex.bind(0);
        this._temp_texture.drawTo(function () {
            shader
                .uniforms({
                    src: 0,
                    sigma: sigma,
                    k: k,
                    p: p,
                    epsilon: epsilon,
                    phi: phi,
                    cvsWidth: tex.width,
                    cvsHeight: tex.height,
                })
                .draw(mesh);
        });

        this.setOutputData(0, this._temp_texture);
    }

    // from https://github.com/RaymondMcGuire/GPU-Based-Image-Processing-Tools/blob/master/lib_webgl/scripts/main.js
    static xdog_pixel_shader = `precision highp float;
uniform sampler2D src;
uniform float cvsWidth, cvsHeight;
uniform float sigma, k, p, epsilon, phi;

void main() {
    float narrow = max(sigma, 0.05);
    float wide = max(narrow * k, 0.05);
    vec2 widths = vec2(narrow, wide);
    vec2 denominator = 2.0 * widths * widths;
    int radius = int(clamp(ceil(wide), 1.0, 10.0));
    int diameter = 2 * radius + 1;
    vec2 texel = 1.0 / vec2(cvsWidth, cvsHeight);
    vec2 sum = vec2(0.0);
    vec2 weights = vec2(0.0);

    // Include the extra edge tap used by the original LiteGraph shader.
    for (int tap = 0; tap <= 441; tap++) {
        if (tap > diameter * diameter) break;
        int row = tap / diameter;
        vec2 offset = vec2(row - radius, tap - row * diameter - radius);
        vec2 weight = exp(-dot(offset, offset) / denominator);
        float value = texture2D(src, (gl_FragCoord.xy + offset) * texel).r;
        sum += weight * value;
        weights += weight;
    }

    vec2 mean = sum / weights;
    float difference = 100.0 * ((1.0 + p) * mean.x - p * mean.y);
    float ramp = exp(clamp(2.0 * max(phi, 0.0) * (difference - epsilon), -80.0, 0.0));
    gl_FragColor = vec4(vec3(2.0 * ramp / (1.0 + ramp)), 1.0);
}`;
}
LiteGraph.registerNodeType("texture/xDoG", LGraphTextureXDoGFilter);


class LGraphTextureWebcam {

    constructor() {
        this.addOutput("Webcam", "Texture");
        this.properties = { texture_name: "", facingMode: "user" };
        this.boxcolor = "black";
        this.version = 0;
    }

    static title = "Webcam";
    static def = {
        display_name: "Webcam Texture",
        description: "Show the camera picture as a texture.",
        usage: "Run the graph and allow the camera. It opens only while an output is connected or texture_name is set, and closes when the graph stops.",
        search_aliases: ["camera", "video input"],
        properties: {
            texture_name: { default: "", description: "A name under which other nodes can load the picture. Empty does not store it." },
            facingMode: { default: "user", description: "Which camera to prefer: user (front) or environment (back)." },
        },
        inputs: [],
        outputs: [
            { name: "Webcam", type: "Texture", tooltip: "The current picture of the camera." },
            { name: "width", type: "number", optional: true, tooltip: "The width of the picture in pixels." },
            { name: "height", type: "number", optional: true, tooltip: "The height of the picture in pixels." },
            { name: "stream_ready", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the camera starts." },
            { name: "stream_closed", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the camera stops." },
            { name: "stream_error", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the camera cannot start, for example when permission is refused." },
        ],
        examples: ["Connect Webcam to Find Edges for a live line drawing."],
    };

    static is_webcam_open = false;

    openStream() {
        if (this._request || this._webcam_stream || this._failed) return;
        var request = this._request = {};
        var self = this;
        function fail(error) {
            if (self._request !== request) return;
            self.closeStream();
            self._failed = true;
            self.boxcolor = "red";
            self.trigger("stream_error", error);
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            fail(new Error("Camera capture is unavailable."));
            return;
        }
        navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: this.properties.facingMode}}).then(function(stream) {
            if (self._request !== request) {
                stream.getTracks().forEach(function(track) { track.stop(); });
                return;
            }
            self._webcam_stream = stream;
            stream.getVideoTracks().forEach(function(track) {
                track.addEventListener("ended", function() {
                    if (self._webcam_stream !== stream) return;
                    self.closeStream();
                    self._failed = true;
                }, {once: true});
            });
            var video = self._video = document.createElement("video");
            video.muted = video.playsInline = true;
            video.srcObject = stream;
            return video.play().then(function() {
                if (self._request === request) self._request = null;
            });
        }).catch(fail);
    }

    unpublish() {
        if (!this._publishedName) return;
        var container = LGraphTexture.getTexturesContainer();
        if (container[this._publishedName] === this._video_texture) {
            if (this._previousTexture === undefined) delete container[this._publishedName];
            else container[this._publishedName] = this._previousTexture;
        }
        this._publishedName = null;
        this._previousTexture = undefined;
    }

    closeStream() {
        this._request = null;
        this._failed = false;
        this.unpublish();
        var stream = this._webcam_stream;
        if (this._video_texture) this._video_texture.delete();
        if (this._video) {
            this._video.pause();
            this._video.srcObject = null;
        }
        this._video_texture = this._video = this._webcam_stream = null;
        if (stream) stream.getTracks().forEach(function(track) { track.stop(); });
        this.boxcolor = "black";
        LGraphTextureWebcam.is_webcam_open = false;
        this.setOutputData(0, null);
        for (var i = 1; i < this.outputs.length; i++) {
            if (this.outputs[i].name === "width" || this.outputs[i].name === "height") this.setOutputData(i, 0);
        }
        if (stream) this.trigger("stream_closed");
    }

    onPropertyChanged(name) {
        if (name === "facingMode") this.closeStream();
    }

    onRemoved() {
        this.closeStream();
    }

    onStop() {
        this.closeStream();
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed || this.size[1] <= 20) {
            return;
        }

        if (!this._video) {
            return;
        }

        // render to graph canvas
        ctx.save();
        if (!ctx.webgl) {
            // reverse image
            ctx.drawImage(this._video, 0, 0, this.size[0], this.size[1]);
        } else {
            if (this._video_texture) {
                ctx.drawImage(
                    this._video_texture,
                    0,
                    0,
                    this.size[0],
                    this.size[1],
                );
            }
        }
        ctx.restore();
    }

    onExecute() {
        var name = typeof this.properties.texture_name === "string" ? this.properties.texture_name : "";
        if (!name && !this.outputs.some(function(slot) { return slot.links && slot.links.length; })) {
            if (this._webcam_stream || this._request) this.closeStream();
            return;
        }
        if (!this._webcam_stream && !this._request && !this._failed) this.openStream();
        var video = this._video;
        if (!video || video.readyState < 2 || !video.videoWidth) return;
        var width = video.videoWidth;
        var height = video.videoHeight;
        var previous = this._video_texture;
        if (!previous || previous.width !== width || previous.height !== height) {
            this.unpublish();
            if (previous) previous.delete();
            this._video_texture = new GL.Texture(width, height, {format: gl.RGB, filter: gl.LINEAR});
        }
        if (name !== this._publishedName) this.unpublish();
        this._video_texture.uploadImage(video);
        this._video_texture.version = ++this.version;
        if (name) {
            var container = LGraphTexture.getTexturesContainer();
            if (!this._publishedName) this._previousTexture = Object.prototype.hasOwnProperty.call(container, name) ? container[name] : undefined;
            this._publishedName = name;
            container[name] = this._video_texture;
        }
        this.setOutputData(0, this._video_texture);
        for (var i = 1; i < this.outputs.length; i++) {
            if (this.outputs[i].name === "width") this.setOutputData(i, width);
            if (this.outputs[i].name === "height") this.setOutputData(i, height);
        }
        if (!previous) {
            this.boxcolor = "green";
            LGraphTextureWebcam.is_webcam_open = true;
            this.trigger("stream_ready", video);
        }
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
}
LiteGraph.registerNodeType("texture/webcam", LGraphTextureWebcam);


// from https://github.com/spite/Wagner
class LGraphLensFX {
    static inputProperties = { factor: "f" };

    constructor() {
        this.addInput("in", "Texture");
        this.addInput("f", "number");
        this.addOutput("out", "Texture");
        this.properties = {
            enabled: true,
            factor: 1,
            precision: LGraphTexture.LOW,
        };

        this._uniforms = { u_texture: 0, u_factor: 1 };
    }

    static title = "Lens FX";
    static def = {
        display_name: "Lens Effect",
        description: "Bend a texture like a lens and split its colours at the edges.",
        usage: "Raise factor for a stronger effect. With enabled off the texture passes through. It works only while an output is connected.",
        search_aliases: ["distortion", "chromatic aberration", "barrel"],
        properties: {
            enabled: { default: true, description: "Apply the effect." },
            factor: { default: 1, description: "The strength while its input is not connected." },
            precision: { default: 3, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "in", type: "Texture", tooltip: "The texture to change." },
            { name: "f", type: "number", property: "factor", widget: false, tooltip: "How strong the effect is." },
            { name: "enabled", type: "boolean", optional: true, tooltip: "Applies the effect while true." },
        ],
        outputs: [{ name: "out", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["A factor of 1 bends the corners and adds coloured edges."],
    };

    static widgets_info = {precision: { widget: "combo", values: LGraphTexture.MODE_VALUES }};

    onGetInputs() {
        return [["enabled", "boolean"]];
    }

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        if (
            this.properties.precision === LGraphTexture.PASS_THROUGH ||
            this.getInputOrProperty("enabled") === false
        ) {
            this.setOutputData(0, tex);
            return;
        }

        var type = LGraphTexture.getTextureType(this.properties.precision, tex);
        var temp = this._temp_texture;
        if (
            !temp ||
            temp.width != tex.width ||
            temp.height != tex.height ||
            temp.type != type
        ) {
            temp = this._temp_texture = new GL.Texture(tex.width, tex.height, {
                type: type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        var shader = LGraphLensFX._shader;
        if (!shader) {
            shader = LGraphLensFX._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphLensFX.pixel_shader,
            );
        }

        const factor = this.getInputOrProperty("f", "factor");
        if (factor == null) return this.setOutputData(0, undefined);

        var uniforms = this._uniforms;
        uniforms.u_factor = factor;

        // apply shader
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        temp.drawTo(function () {
            tex.bind(0);
            shader.uniforms(uniforms).draw(GL.Mesh.getScreenQuad());
        });

        this.setOutputData(0, temp);
    }

    static pixel_shader =
        "precision highp float;\n\
    varying vec2 v_coord;\n\
    uniform sampler2D u_texture;\n\
    uniform float u_factor;\n\
    vec2 barrelDistortion(vec2 coord, float amt) {\n\
        vec2 cc = coord - 0.5;\n\
        float dist = dot(cc, cc);\n\
        return coord + cc * dist * amt;\n\
    }\n\
    \n\
    float sat( float t )\n\
    {\n\
        return clamp( t, 0.0, 1.0 );\n\
    }\n\
    \n\
    float linterp( float t ) {\n\
        return sat( 1.0 - abs( 2.0*t - 1.0 ) );\n\
    }\n\
    \n\
    float remap( float t, float a, float b ) {\n\
        return sat( (t - a) / (b - a) );\n\
    }\n\
    \n\
    vec4 spectrum_offset( float t ) {\n\
        vec4 ret;\n\
        float lo = step(t,0.5);\n\
        float hi = 1.0-lo;\n\
        float w = linterp( remap( t, 1.0/6.0, 5.0/6.0 ) );\n\
        ret = vec4(lo,1.0,hi, 1.) * vec4(1.0-w, w, 1.0-w, 1.);\n\
    \n\
        return pow( ret, vec4(1.0/2.2) );\n\
    }\n\
    \n\
    const float max_distort = 2.2;\n\
    const int num_iter = 12;\n\
    const float reci_num_iter_f = 1.0 / float(num_iter);\n\
    \n\
    void main()\n\
    {	\n\
        vec2 uv=v_coord;\n\
        vec4 sumcol = vec4(0.0);\n\
        vec4 sumw = vec4(0.0);	\n\
        for ( int i=0; i<num_iter;++i )\n\
        {\n\
            float t = float(i) * reci_num_iter_f;\n\
            vec4 w = spectrum_offset( t );\n\
            sumw += w;\n\
            sumcol += w * texture2D( u_texture, barrelDistortion(uv, .6 * max_distort*t * u_factor ) );\n\
        }\n\
        gl_FragColor = sumcol / sumw;\n\
    }";
}
LiteGraph.registerNodeType("texture/lensfx", LGraphLensFX);


class LGraphTextureFromData {

    static title = "Data->Tex";
    static def = {
        display_name: "Data to Texture",
        description: "Upload numeric data as a texture with one, three or four source channels.",
        usage: "Connect a list or typed array and set width, height and channels. Without a size, all values make one row. A list that is too short gives no texture. It works only while an output is connected.",
        search_aliases: ["array to texture", "upload data"],
        properties: {
            precision: { default: 3, description: "The number format of the result: default and low use 8 bits per channel, high uses more." },
            width: { default: 0, description: "The width in pixels. 0 makes one row." },
            height: { default: 0, description: "The height in pixels. 0 makes one row." },
            channels: { default: 1, description: "The numbers per pixel: 1, 3 or 4." },
        },
        inputs: [{ name: "in", type: "", tooltip: "The numbers, channel after channel and row after row." }],
        outputs: [{ name: "out", type: "Texture", tooltip: "The texture, or null when the data does not fit." }],
        examples: ["Connect the freqs of Analyser to see a spectrum as a row of pixels."],
    };

    constructor() {
        this.addInput("in", "");
        this.properties = {
            precision: LGraphTexture.LOW,
            width: 0,
            height: 0,
            channels: 1,
        };
        this.addOutput("out", "Texture");
    }

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    }

    onExecute() {
        if (!this.isOutputConnected(0)) return;
        var data = this.getInputData(0);
        var channels = this.properties.channels;
        var w = Math.floor(this.properties.width);
        var h = Math.floor(this.properties.height);
        if (!w || !h) {
            w = Math.floor((data && data.length) / channels);
            h = 1;
        }
        var maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        if ((!Array.isArray(data) && !ArrayBuffer.isView(data)) || ![1, 3, 4].includes(channels) ||
            !Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > maxSize || h > maxSize ||
            !(data.length >= w * h * channels)) {
            this.setOutputData(0, null);
            return;
        }

        var type = LGraphTexture.getTextureType(this.properties.precision);
        if (this.properties.precision === LGraphTexture.HIGH && !(data instanceof Uint16Array) &&
            (gl.webgl_version > 1 || gl.extensions["OES_texture_float"])) {
            type = gl.FLOAT;
        }
        var half = type === GL.HALF_FLOAT_OES || type === gl.HALF_FLOAT;
        var temp = this._temp_texture;
        if (!temp || temp.width !== w || temp.height !== h || temp.type !== type) {
            if (temp) temp.delete();
            var filter = type === gl.FLOAT && !gl.extensions["OES_texture_float_linear"] ? gl.NEAREST : gl.LINEAR;
            temp = this._temp_texture = new GL.Texture(w, h, {type: type, format: gl.RGBA, filter: filter});
            this._pixels = half ? new Uint16Array(w * h * 4) :
                type === gl.FLOAT ? new Float32Array(w * h * 4) : new Uint8ClampedArray(w * h * 4);
        }
        var opaque = half ? 0x3c00 : type === gl.UNSIGNED_BYTE ? 255 : 1;
        var pixels = this._pixels;
        for (var i = 0, j = 0; j < pixels.length; i += channels, j += 4) {
            pixels[j] = data[i];
            pixels[j + 1] = channels === 1 ? data[i] : data[i + 1];
            pixels[j + 2] = channels === 1 ? data[i] : data[i + 2];
            pixels[j + 3] = channels === 4 ? data[i + 3] : opaque;
        }
        temp.uploadData(pixels, {no_flip: true});
        this.setOutputData(0, temp);
    }
}
LiteGraph.registerNodeType("texture/fromdata", LGraphTextureFromData);


class LGraphTextureCurve {

    static title = "Curve";
    static def = {
        display_name: "Colour Curve",
        description: "Change the brightness of a texture with a curve.",
        usage: "Drag the points of the curve on the node. Turn split_channels on for one curve per colour. Without an input, the output is a texture of the curve. It works only while an output is connected.",
        search_aliases: ["curves", "contrast", "levels"],
        properties: {
            precision: { default: 3, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
            split_channels: { default: false, description: "Use a separate curve for red, green and blue." },
        },
        inputs: [{ name: "in", type: "Texture", tooltip: "The texture to change." }],
        outputs: [{ name: "out", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Pull the lower half down and the upper half up for more contrast."],
    };

    constructor() {
        this.addInput("in", "Texture");
        this.addOutput("out", "Texture");
        this.properties = {
            precision: LGraphTexture.LOW,
            split_channels: false,
        };
        this._values = new Uint8Array(256 * 4);
        this._values.fill(255);
        this._curve_texture = null;
        this._uniforms = { u_texture: 0, u_curve: 1, u_range: 1.0 };
        this._must_update = true;
        this._points = {
            RGB: [
                [0, 0],
                [1, 1],
            ],
            R: [
                [0, 0],
                [1, 1],
            ],
            G: [
                [0, 0],
                [1, 1],
            ],
            B: [
                [0, 0],
                [1, 1],
            ],
        };
        this.curve_editor = null;
        this.addWidget("toggle", "Split Channels", false, "split_channels");
        this.addWidget(
            "combo",
            "Channel",
            "RGB",
            {values: ["RGB", "R", "G", "B"]},
        );
        this.curve_offset = 68;
        this.size = [240, 160];
    }

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var tex = this.getInputData(0);

        if (tex && this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        var temp = this._temp_texture;
        if (!tex) {
            // generate one texture, nothing else
            if (this._must_update || !this._curve_texture) this.updateCurve();
            this.setOutputData(0, this._curve_texture);
            return;
        }

        var type = LGraphTexture.getTextureType(this.properties.precision, tex);

        // apply curve to input texture
        if (
            !temp ||
            temp.type != type ||
            temp.width != tex.width ||
            temp.height != tex.height ||
            temp.format != tex.format
        )
            temp = this._temp_texture = new GL.Texture(tex.width, tex.height, {
                type: type,
                format: tex.format,
                filter: gl.LINEAR,
            });

        var shader = LGraphTextureCurve._shader;
        if (!shader) {
            shader = LGraphTextureCurve._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureCurve.pixel_shader,
            );
        }

        if (this._must_update || !this._curve_texture) this.updateCurve();

        var uniforms = this._uniforms;
        var curve_texture = this._curve_texture;

        // apply shader
        temp.drawTo(function () {
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.BLEND);
            tex.bind(0);
            curve_texture.bind(1);
            shader.uniforms(uniforms).draw(GL.Mesh.getScreenQuad());
        });

        this.setOutputData(0, temp);
    }

    sampleCurve(f, points) {
        points ||= this._points.RGB;
        if (!points)
            return;
        for (var i = 0; i < points.length - 1; ++i) {
            var p = points[i];
            var pn = points[i + 1];
            if (pn[0] < f) continue;
            var r = pn[0] - p[0];
            if (Math.abs(r) < 0.00001) return p[1];
            var local_f = (f - p[0]) / r;
            return p[1] * (1.0 - local_f) + pn[1] * local_f;
        }
        return 0;
    }

    updateCurve() {
        var values = this._values;
        var num = values.length / 4;
        var split = this.properties.split_channels;
        for (var i = 0; i < num; ++i) {
            if (split) {
                values[i * 4] = clamp(
                    this.sampleCurve(i / num, this._points.R) * 255,
                    0,
                    255,
                );
                values[i * 4 + 1] = clamp(
                    this.sampleCurve(i / num, this._points.G) * 255,
                    0,
                    255,
                );
                values[i * 4 + 2] = clamp(
                    this.sampleCurve(i / num, this._points.B) * 255,
                    0,
                    255,
                );
            } else {
                var v = this.sampleCurve(i / num); // sample curve
                values[i * 4] =
                    values[i * 4 + 1] =
                    values[i * 4 + 2] =
                        clamp(v * 255, 0, 255);
            }
            values[i * 4 + 3] = 255; // alpha fixed
        }
        if (!this._curve_texture)
            this._curve_texture = new GL.Texture(256, 1, {
                format: gl.RGBA,
                magFilter: gl.LINEAR,
                wrap: gl.CLAMP_TO_EDGE,
            });
        this._curve_texture.uploadData(values, null, true);
    }

    onSerialize(o) {
        var curves = {};
        for (var i in this._points) curves[i] = this._points[i].concat();
        o.curves = curves;
    }

    onConfigure(o) {
        for (const channel of Object.keys(this._points)) {
            const points = o.curves?.[channel];
            if (Array.isArray(points) && points.length >= 2) this._points[channel] = points.map((point) => point.slice());
        }
        if (this.curve_editor) this.curve_editor.points = this._points.RGB;
        this._must_update = true;
    }

    onMouseDown(e, localpos, graphcanvas) {
        if (this.curve_editor) {
            var r = this.curve_editor.onMouseDown(
                [localpos[0], localpos[1] - this.curve_offset],
                graphcanvas,
            );
            if (r) this.captureInput(true);
            return r;
        }
    }

    onMouseMove(e, localpos, graphcanvas) {
        if (this.curve_editor)
            return this.curve_editor.onMouseMove(
                [localpos[0], localpos[1] - this.curve_offset],
                graphcanvas,
            );
    }

    onMouseUp() {
        this.captureInput(false);
        if (this.curve_editor) return this.curve_editor.onMouseUp();
    }

    static channel_line_colors = {
        RGB: "#666",
        R: "#F33",
        G: "#3F3",
        B: "#33F",
    };

    onDrawBackground(ctx, graphcanvas) {
        if (this.flags.collapsed) return;

        if (!this.curve_editor)
            this.curve_editor = new CurveEditor(this._points.R);
        ctx.save();
        ctx.translate(0, this.curve_offset);
        var channel = this.widgets[1].value;

        if (this.properties.split_channels) {
            if (channel == "RGB") {
                this.widgets[1].value = channel = "R";
                this.widgets[1].disabled = false;
            }
            this.curve_editor.points = this._points.R;
            this.curve_editor.draw(
                ctx,
                [this.size[0], this.size[1] - this.curve_offset],
                graphcanvas,
                "#111",
                LGraphTextureCurve.channel_line_colors.R,
                true,
            );
            ctx.globalCompositeOperation = "lighten";
            this.curve_editor.points = this._points.G;
            this.curve_editor.draw(
                ctx,
                [this.size[0], this.size[1] - this.curve_offset],
                graphcanvas,
                null,
                LGraphTextureCurve.channel_line_colors.G,
                true,
            );
            this.curve_editor.points = this._points.B;
            this.curve_editor.draw(
                ctx,
                [this.size[0], this.size[1] - this.curve_offset],
                graphcanvas,
                null,
                LGraphTextureCurve.channel_line_colors.B,
                true,
            );
            ctx.globalCompositeOperation = "source-over";
        } else {
            this.widgets[1].value = channel = "RGB";
            this.widgets[1].disabled = true;
        }

        this.curve_editor.points = this._points[channel];
        this.curve_editor.draw(
            ctx,
            [this.size[0], this.size[1] - this.curve_offset],
            graphcanvas,
            this.properties.split_channels ? null : "#111",
            LGraphTextureCurve.channel_line_colors[channel],
        );
        ctx.restore();
    }

    static pixel_shader =
        "precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform sampler2D u_curve;\n\
        uniform float u_range;\n\
        \n\
        void main() {\n\
            vec4 color = texture2D( u_texture, v_coord ) * u_range;\n\
            color.x = texture2D( u_curve, vec2( color.x, 0.5 ) ).x;\n\
            color.y = texture2D( u_curve, vec2( color.y, 0.5 ) ).y;\n\
            color.z = texture2D( u_curve, vec2( color.z, 0.5 ) ).z;\n\
            //color.w = texture2D( u_curve, vec2( color.w, 0.5 ) ).w;\n\
            gl_FragColor = color;\n\
        }";
}
LiteGraph.registerNodeType("texture/curve", LGraphTextureCurve);


// simple exposition, but plan to expand it to support different gamma curves
class LGraphExposition {
    static inputProperties = { exposition: "exp" };

    constructor() {
        this.addInput("in", "Texture");
        this.addInput("exp", "number");
        this.addOutput("out", "Texture");
        this.properties = { exposition: 1, precision: LGraphTexture.LOW };
        this._uniforms = { u_texture: 0, u_exposition: 1 };
    }

    static title = "Exposition";
    static def = {
        display_name: "Exposure",
        description: "Make a texture brighter or darker.",
        usage: "Set or wire exp. It multiplies the colours, so 2 is twice as bright. Transparency does not change. It works only while an output is connected.",
        search_aliases: ["brightness", "exposure", "gain"],
        properties: {
            exposition: { default: 1, description: "The number while its input is not connected." },
            precision: { default: 3, description: "Saved for old graphs. The result has the number format of the input." },
        },
        inputs: [
            { name: "in", type: "Texture", tooltip: "The texture to change." },
            { name: "exp", type: "number", property: "exposition", widget: false, tooltip: "The number that multiplies the colours." },
        ],
        outputs: [{ name: "out", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["An exposure of 0.5 makes the picture half as bright."],
    };

    static widgets_info = {
        exposition: { widget: "slider", min: 0, max: 3 },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var temp = this._temp_texture;
        if (
            !temp ||
            temp.width != tex.width ||
            temp.height != tex.height ||
            temp.type != tex.type
        ) {
            temp = this._temp_texture = new GL.Texture(tex.width, tex.height, {
                type: tex.type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        var shader = LGraphExposition._shader;
        if (!shader) {
            shader = LGraphExposition._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphExposition.pixel_shader,
            );
        }

        const exposition = this.getInputOrProperty("exp", "exposition");
        if (exposition == null) return this.setOutputData(0, undefined);
        const uniforms = this._uniforms;
        uniforms.u_exposition = exposition;

        // apply shader
        temp.drawTo(function () {
            gl.disable(gl.DEPTH_TEST);
            tex.bind(0);
            shader.uniforms(uniforms).draw(GL.Mesh.getScreenQuad());
        });

        this.setOutputData(0, temp);
    }

    static pixel_shader = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform float u_exposition;
    
        void main() {
            vec4 color = texture2D(u_texture, v_coord);
            gl_FragColor = vec4(color.xyz * u_exposition, color.a);
        }
    `;
}
LiteGraph.registerNodeType("texture/exposition", LGraphExposition);


class LGraphToneMapping {
    static inputProperties = { average_lum: "avg" };

    constructor() {
        this.addInput("in", "Texture");
        this.addInput("avg", "number,Texture");
        this.addOutput("out", "Texture");
        this.properties = {
            enabled: true,
            scale: 1,
            gamma: 1,
            average_lum: 1,
            lum_white: 1,
            precision: LGraphTexture.LOW,
        };

        this._uniforms = {
            u_texture: 0,
            u_lumwhite2: 1,
            u_igamma: 1,
            u_scale: 1,
            u_average_lum: 1,
        };
    }

    static title = "Tone Mapping";
    static def = {
        display_name: "Tone Mapping",
        description: "Bring very bright colours into the range a screen can show.",
        usage: "Connect the average brightness to avg, as a number or a texture. Lum_white is the brightness that becomes white. With enabled off the texture passes through. It works only while an output is connected.",
        search_aliases: ["hdr", "exposure", "reinhard"],
        properties: {
            enabled: { default: true, description: "Apply the effect." },
            scale: { default: 1, description: "How bright the average becomes." },
            gamma: { default: 1, description: "The gamma correction. 1 changes nothing." },
            average_lum: { default: 1, description: "The average brightness while avg is not connected." },
            lum_white: { default: 1, description: "The brightness that becomes white." },
            precision: { default: 3, description: "The result has the number format of the input. Pass through gives the input unchanged." },
        },
        inputs: [
            { name: "in", type: "Texture", tooltip: "The texture to change." },
            { name: "avg", type: "number,Texture", property: "average_lum", widget: false, tooltip: "The average brightness of the scene." },
            { name: "enabled", type: "boolean", optional: true, tooltip: "Applies the effect while true." },
        ],
        outputs: [{ name: "out", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Connect lum of Average Colour to avg so the exposure follows the scene."],
    };

    static widgets_info = {precision: { widget: "combo", values: LGraphTexture.MODE_VALUES }};

    onGetInputs() {
        return [["enabled", "boolean"]];
    }

    onExecute() {
        var tex = this.getInputData(0);
        if (!tex) {
            return;
        }

        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        if (
            this.properties.precision === LGraphTexture.PASS_THROUGH ||
            this.getInputOrProperty("enabled") === false
        ) {
            this.setOutputData(0, tex);
            return;
        }

        var temp = this._temp_texture;

        if (
            !temp ||
            temp.width != tex.width ||
            temp.height != tex.height ||
            temp.type != tex.type
        ) {
            temp = this._temp_texture = new GL.Texture(tex.width, tex.height, {
                type: tex.type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        const avg = this.getInputOrProperty("avg", "average_lum");
        if (avg == null) return this.setOutputData(0, undefined);

        var uniforms = this._uniforms;
        var shader = null;

        if (avg.constructor === Number) {
            uniforms.u_average_lum = avg;
            shader = LGraphToneMapping._shader;
            if (!shader) {
                shader = LGraphToneMapping._shader = new GL.Shader(
                    GL.Shader.SCREEN_VERTEX_SHADER,
                    LGraphToneMapping.pixel_shader,
                );
            }
        } else if (avg.constructor === GL.Texture) {
            uniforms.u_average_texture = avg.bind(1);
            shader = LGraphToneMapping._shader_texture;
            if (!shader) {
                shader = LGraphToneMapping._shader_texture = new GL.Shader(
                    GL.Shader.SCREEN_VERTEX_SHADER,
                    LGraphToneMapping.pixel_shader,
                    { AVG_TEXTURE: "" },
                );
            }
        }

        uniforms.u_lumwhite2 =
            this.properties.lum_white * this.properties.lum_white;
        uniforms.u_scale = this.properties.scale;
        uniforms.u_igamma = 1 / this.properties.gamma;

        // apply shader
        gl.disable(gl.DEPTH_TEST);
        temp.drawTo(function () {
            tex.bind(0);
            shader.uniforms(uniforms).draw(GL.Mesh.getScreenQuad());
        });

        this.setOutputData(0, this._temp_texture);
    }

    static pixel_shader =
        "precision highp float;\n\
    varying vec2 v_coord;\n\
    uniform sampler2D u_texture;\n\
    uniform float u_scale;\n\
    #ifdef AVG_TEXTURE\n\
        uniform sampler2D u_average_texture;\n\
    #else\n\
        uniform float u_average_lum;\n\
    #endif\n\
    uniform float u_lumwhite2;\n\
    uniform float u_igamma;\n\
    vec3 RGB2xyY (vec3 rgb)\n\
    {\n\
            const mat3 RGB2XYZ = mat3(0.4124, 0.3576, 0.1805,\n\
                                    0.2126, 0.7152, 0.0722,\n\
                                    0.0193, 0.1192, 0.9505);\n\
        vec3 XYZ = RGB2XYZ * rgb;\n\
        \n\
        float f = (XYZ.x + XYZ.y + XYZ.z);\n\
        return vec3(XYZ.x / f,\n\
                    XYZ.y / f,\n\
                    XYZ.y);\n\
    }\n\
    \n\
    void main() {\n\
        vec4 color = texture2D( u_texture, v_coord );\n\
        vec3 rgb = color.xyz;\n\
        float average_lum = 0.0;\n\
        #ifdef AVG_TEXTURE\n\
            vec3 pixel = texture2D(u_average_texture,vec2(0.5)).xyz;\n\
            average_lum = (pixel.x + pixel.y + pixel.z) / 3.0;\n\
        #else\n\
            average_lum = u_average_lum;\n\
        #endif\n\
        //Ld - this part of the code is the same for both versions\n\
        float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));\n\
        float L = (u_scale / average_lum) * lum;\n\
        float Ld = (L * (1.0 + L / u_lumwhite2)) / (1.0 + L);\n\
        //first\n\
        //vec3 xyY = RGB2xyY(rgb);\n\
        //xyY.z *= Ld;\n\
        //rgb = xyYtoRGB(xyY);\n\
        //second\n\
        rgb = (rgb / lum) * Ld;\n\
        rgb = max(rgb,vec3(0.001));\n\
        rgb = pow( rgb, vec3( u_igamma ) );\n\
        gl_FragColor = vec4( rgb, color.a );\n\
    }";
}
LiteGraph.registerNodeType("texture/tonemapping", LGraphToneMapping);

class LGraphTexturePerlin {
    constructor() {
        this.addOutput("out", "Texture");
        this.properties = {
            width: 512,
            height: 512,
            seed: 0,
            persistence: 0.1,
            octaves: 8,
            scale: 1,
            offset: [0, 0],
            amplitude: 1,
            precision: LGraphTexture.DEFAULT,
        };
        this._key = 0;
        this._texture = null;
        this._uniforms = {
            u_persistence: 0.1,
            u_seed: 0,
            u_offset: vec2.create(),
            u_scale: 1,
            u_viewport: vec2.create(),
        };
    }

    static title = "Perlin";
    static def = {
        display_name: "Perlin Noise",
        description: "Draw a cloudy noise texture.",
        usage: "Change seed for another pattern and offset to move it. More octaves add detail and take longer. The texture is drawn again only when a value changes. It works only while an output is connected.",
        search_aliases: ["clouds", "random texture", "fractal noise"],
        properties: {
            width: { default: 512, description: "The width in pixels. 0 uses the viewport." },
            height: { default: 512, description: "The height in pixels. 0 uses the viewport." },
            seed: { default: 0, description: "Another number gives another pattern." },
            persistence: { default: 0.1, description: "How strong the finer details are, from 0 to 1." },
            octaves: { default: 8, description: "How many layers of detail to add, from 1 to 50." },
            scale: { default: 1, description: "How small the pattern is." },
            offset: { default: [0, 0], description: "Moves the pattern." },
            amplitude: { default: 1, description: "Multiplies the result." },
            precision: { default: 2, description: "The number format of the result: default and low use 8 bits per channel, high uses more." },
        },
        inputs: [
            { name: "seed", type: "number", optional: true, tooltip: "Another number gives another pattern." },
            { name: "persistence", type: "number", optional: true, tooltip: "How strong the finer details are, from 0 to 1." },
            { name: "octaves", type: "number", optional: true, tooltip: "How many layers of detail to add, from 1 to 50." },
            { name: "scale", type: "number", optional: true, tooltip: "How small the pattern is." },
            { name: "amplitude", type: "number", optional: true, tooltip: "Multiplies the result." },
            { name: "offset", type: "vec2", optional: true, tooltip: "Moves the pattern." },
        ],
        outputs: [{ name: "out", type: "Texture", tooltip: "The noise texture." }],
        examples: ["Connect the time to offset, through a vector, for drifting clouds."],
    };

    static widgets_info = {
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
        width: { type: "number", precision: 0, step: 1 },
        height: { type: "number", precision: 0, step: 1 },
        octaves: { type: "number", precision: 0, step: 1, min: 1, max: 50 },
    };

    onGetInputs() {
        return [
            ["seed", "number"],
            ["persistence", "number"],
            ["octaves", "number"],
            ["scale", "number"],
            ["amplitude", "number"],
            ["offset", "vec2"],
        ];
    }

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var w = this.properties.width | 0;
        var h = this.properties.height | 0;
        if (w == 0) {
            w = gl.viewport_data[2];
        } // 0 means default
        if (h == 0) {
            h = gl.viewport_data[3];
        } // 0 means default
        var type = LGraphTexture.getTextureType(this.properties.precision);

        var temp = this._texture;
        if (!temp || temp.width != w || temp.height != h || temp.type != type) {
            temp = this._texture = new GL.Texture(w, h, {
                type: type,
                format: gl.RGBA,
                filter: gl.LINEAR,
            });
        }

        var persistence = Math.max(0, Math.min(1, this.getInputOrProperty("persistence")));
        var octaves = Math.max(1, Math.min(50, Math.floor(this.getInputOrProperty("octaves"))));
        var offset = this.getInputOrProperty("offset");
        var scale = this.getInputOrProperty("scale");
        var amplitude = this.getInputOrProperty("amplitude");
        var seed = this.getInputOrProperty("seed");

        // reusing old texture
        var key = JSON.stringify([w, h, type, persistence, octaves, scale, seed, offset[0], offset[1], amplitude]);
        if (key == this._key) {
            this.setOutputData(0, temp);
            return;
        }

        // gather uniforms
        var uniforms = this._uniforms;
        uniforms.u_persistence = persistence;
        uniforms.u_octaves = octaves;
        uniforms.u_offset.set(offset);
        uniforms.u_scale = scale;
        uniforms.u_amplitude = amplitude;
        uniforms.u_seed = seed * 128;
        uniforms.u_viewport[0] = w;
        uniforms.u_viewport[1] = h;

        // render
        var shader = LGraphTexturePerlin._shader;
        if (!shader) {
            shader = LGraphTexturePerlin._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTexturePerlin.pixel_shader,
            );
        }

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        temp.drawTo(function () {
            shader.uniforms(uniforms).draw(GL.Mesh.getScreenQuad());
        });

        this._key = key;
        this.setOutputData(0, temp);
    }

    static pixel_shader =
        "precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform vec2 u_offset;\n\
        uniform float u_scale;\n\
        uniform float u_persistence;\n\
        uniform int u_octaves;\n\
        uniform float u_amplitude;\n\
        uniform vec2 u_viewport;\n\
        uniform float u_seed;\n\
        #define M_PI 3.14159265358979323846\n\
        \n\
        float rand(vec2 c){	return fract(sin(dot(c.xy ,vec2( 12.9898 + u_seed,78.233 + u_seed))) * 43758.5453); }\n\
        \n\
        float noise(vec2 p, float freq ){\n\
            float unit = u_viewport.x/freq;\n\
            vec2 ij = floor(p/unit);\n\
            vec2 xy = mod(p,unit)/unit;\n\
            //xy = 3.*xy*xy-2.*xy*xy*xy;\n\
            xy = .5*(1.-cos(M_PI*xy));\n\
            float a = rand((ij+vec2(0.,0.)));\n\
            float b = rand((ij+vec2(1.,0.)));\n\
            float c = rand((ij+vec2(0.,1.)));\n\
            float d = rand((ij+vec2(1.,1.)));\n\
            float x1 = mix(a, b, xy.x);\n\
            float x2 = mix(c, d, xy.x);\n\
            return mix(x1, x2, xy.y);\n\
        }\n\
        \n\
        float pNoise(vec2 p, int res){\n\
            float persistance = u_persistence;\n\
            float n = 0.;\n\
            float normK = 0.;\n\
            float f = 4.;\n\
            float amp = 1.0;\n\
            int iCount = 0;\n\
            for (int i = 0; i<50; i++){\n\
                n+=amp*noise(p, f);\n\
                f*=2.;\n\
                normK+=amp;\n\
                amp*=persistance;\n\
                if (iCount >= res)\n\
                    break;\n\
                iCount++;\n\
            }\n\
            float nf = n/normK;\n\
            return nf*nf*nf*nf;\n\
        }\n\
        void main() {\n\
            vec2 uv = v_coord * u_scale * u_viewport + u_offset * u_scale;\n\
            vec4 color = vec4( pNoise( uv, u_octaves ) * u_amplitude );\n\
            gl_FragColor = vec4(color.rgb, 1.0);\n\
        }";
}
LiteGraph.registerNodeType("texture/perlin", LGraphTexturePerlin);

class LGraphTextureCanvas2D {
    constructor() {
        this.addInput("v");
        this.addOutput("out", "Texture");
        this.properties = {
            code: LGraphTextureCanvas2D.default_code,
            width: 512,
            height: 512,
            clear: true,
            precision: LGraphTexture.DEFAULT,
            use_html_canvas: false,
        };
        this._func = null;
        this._temp_texture = null;
        this.compileCode(this.properties.code);
    }

    static title = "Canvas2D";
    static help = "Set width and height to 0 to match viewport size.";
    static default_code = "//vars: canvas,ctx,time\nctx.fillStyle='red';\nctx.fillRect(0,0,50,50);\n";

    static widgets_info = {
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
        code: { type: "code" },
        width: { type: "number", precision: 0, step: 1 },
        height: { type: "number", precision: 0, step: 1 },
    };

    onPropertyChanged(name, value) {
        if (name == "code") this.compileCode(value);
    }

    compileCode(code) {
        this._func = null;
        if (!LiteGraph.allow_scripts) return;

        this._compiledCode = code;
        try {
            this._func = new Function(
                "canvas",
                "ctx",
                "time",
                "script",
                "v",
                code,
            );
            this.boxcolor = "#00FF00";
        } catch (err) {
            this.boxcolor = "#FF0000";
            LiteGraph.logDiagnostic("error", "texture/canvas2D", "Error parsing script");
            LiteGraph.logDiagnostic("error", "texture/canvas2D", err);
        }
    }

    onExecute() {
        if (!LiteGraph.allow_scripts) {
            this._compiledCode = null;
            this.setOutputData(0, null);
            return;
        }
        if (this._compiledCode !== this.properties.code || (!this._func && !this.boxcolor)) {
            this.compileCode(this.properties.code);
        }
        if (!this._func) this.setOutputData(0, null);
        var func = this._func;
        if (!func || !this.isOutputConnected(0)) {
            return;
        }
        this.executeDraw(func);
    }

    executeDraw(func_context) {
        var width = this.properties.width || gl.canvas.width;
        var height = this.properties.height || gl.canvas.height;
        var temp = this._temp_texture;
        var type = LGraphTexture.getTextureType(this.properties.precision);
        if (
            !temp ||
            temp.width != width ||
            temp.height != height ||
            temp.type != type
        ) {
            temp = this._temp_texture = new GL.Texture(width, height, {
                format: gl.RGBA,
                filter: gl.LINEAR,
                type: type,
            });
        }

        var v = this.getInputData(0);

        var properties = this.properties;
        var that = this;
        var time = this.graph.getTime();
        var ctx = gl;
        var canvas = gl.canvas;
        if (this.properties.use_html_canvas || typeof gl.start2D !== "function") {
            if (!this._canvas) {
                canvas = this._canvas = GL.createCanvas(width, height);
                ctx = this._ctx = canvas.getContext("2d");
            } else {
                canvas = this._canvas;
                ctx = this._ctx;
            }
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
            }
        }

        if (ctx == gl)
            // using Canvas2DtoWebGL
            temp.drawTo(function () {
                gl.start2D();
                if (properties.clear) {
                    gl.clearColor(0, 0, 0, 0);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                }

                try {
                    if (func_context.draw) {
                        func_context.draw.call(
                            that,
                            canvas,
                            ctx,
                            time,
                            func_context,
                            v,
                        );
                    } else {
                        func_context.call(
                            that,
                            canvas,
                            ctx,
                            time,
                            func_context,
                            v,
                        );
                    }
                    that.boxcolor = "#00FF00";
                } catch (err) {
                    that.boxcolor = "#FF0000";
                    LiteGraph.logDiagnostic("error", "texture/canvas2D", "Error executing script");
                    LiteGraph.logDiagnostic("error", "texture/canvas2D", err);
                }
                gl.finish2D();
            });
        // rendering to offscreen canvas and uploading to texture
        else {
            if (properties.clear)
                ctx.clearRect(0, 0, canvas.width, canvas.height);

            ctx.save();
            try {
                if (func_context.draw) {
                    func_context.draw.call(
                        this,
                        canvas,
                        ctx,
                        time,
                        func_context,
                        v,
                    );
                } else {
                    func_context.call(this, canvas, ctx, time, func_context, v);
                }
                this.boxcolor = "#00FF00";
            } catch (err) {
                this.boxcolor = "#FF0000";
                LiteGraph.logDiagnostic("error", "texture/canvas2D", "Error executing script");
                LiteGraph.logDiagnostic("error", "texture/canvas2D", err);
            } finally {
                ctx.restore();
            }
            temp.uploadImage(canvas);
        }

        this.setOutputData(0, temp);
    }

    static def = {
        display_name: "Canvas 2D Texture",
        description: "Executes Canvas2D code inside a texture or the viewport.",
        usage: "Edit code with canvas, ctx, time and v. It runs only while LiteGraph.allow_scripts is on, so use it with code you trust. A width or height of 0 uses the viewport. It works only while an output is connected.",
        search_aliases: ["draw code", "javascript canvas"],
        properties: {
            code: { default: LGraphTextureCanvas2D.default_code, description: "The JavaScript code that draws." },
            width: { default: 512, description: "The width in pixels. 0 uses the viewport." },
            height: { default: 512, description: "The height in pixels. 0 uses the viewport." },
            clear: { default: true, description: "Erase the drawing before each step." },
            precision: { default: 2, description: "The number format of the result: default and low use 8 bits per channel, high uses more." },
            use_html_canvas: { default: false, description: "Draw on a separate canvas of the browser." },
        },
        inputs: [{ name: "v", type: 0, tooltip: "A value the code reads as v." }],
        outputs: [{ name: "out", type: "Texture", tooltip: "The drawing, or null while scripts are off." }],
        examples: ["With LiteGraph.allow_scripts on, ctx.fillText(v, 20, 40) writes the input on the texture."],
    };
}
LiteGraph.registerNodeType("texture/canvas2D", LGraphTextureCanvas2D);


// To do chroma keying *****************
class LGraphTextureMatte {
    constructor() {
        this.addInput("in", "Texture");

        this.addOutput("out", "Texture");
        this.properties = {
            key_color: vec3.fromValues(0, 1, 0),
            threshold: 0.8,
            slope: 0.2,
            precision: LGraphTexture.DEFAULT,
        };
    }

    static title = "Matte";
    static def = {
        display_name: "Remove Background",
        description: "Make the pixels near one colour transparent.",
        usage: "Set key_color to the colour of the background, such as green. Raise threshold to remove more colours and slope for softer edges. It works only while an output is connected.",
        search_aliases: ["green screen", "chroma key", "cut out"],
        properties: {
            key_color: { default: new Float32Array([0, 1, 0]), description: "The colour to remove." },
            threshold: { default: 0.8, description: "How different a colour must be to stay." },
            slope: { default: 0.2, description: "How soft the edge is, from 0 to 1." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, reuse draws into the input and pass through gives the input unchanged." },
        },
        inputs: [{ name: "in", type: "Texture", tooltip: "The texture to change." }],
        outputs: [{ name: "out", type: "Texture", tooltip: "The texture with a transparent background." }],
        examples: ["Film in front of a green wall and mix the result over a landscape."],
    };

    static widgets_info = {
        key_color: { widget: "color" },
        precision: { widget: "combo", values: LGraphTexture.MODE_VALUES },
    };

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var tex = this.getInputData(0);

        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        if (!tex) {
            return;
        }

        const precision = this.properties.precision;
        const target = LGraphTexture.getTargetTexture(
            tex,
            this._tex,
            precision,
        );
        if (precision !== LGraphTexture.REUSE) this._tex = target;

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        if (!this._uniforms) {
            this._uniforms = {
                u_texture: 0,
                u_key_color: this.properties.key_color,
                u_threshold: 1,
                u_slope: 1,
            };
        }
        var uniforms = this._uniforms;

        var mesh = GL.Mesh.getScreenQuad();
        var shader = LGraphTextureMatte._shader;
        if (!shader) {
            shader = LGraphTextureMatte._shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphTextureMatte.pixel_shader,
            );
        }

        uniforms.u_key_color = this.properties.key_color;
        uniforms.u_threshold = this.properties.threshold;
        uniforms.u_slope = this.properties.slope;

        LGraphTexture._drawToTexture(target, [tex], function () {
            tex.bind(0);
            shader.uniforms(uniforms).draw(mesh);
        });

        this.setOutputData(0, target);
    }

    static pixel_shader =
        "precision highp float;\n\
        varying vec2 v_coord;\n\
        uniform sampler2D u_texture;\n\
        uniform vec3 u_key_color;\n\
        uniform float u_threshold;\n\
        uniform float u_slope;\n\
        \n\
        void main() {\n\
            vec3 color = texture2D( u_texture, v_coord ).xyz;\n\
            float diff = length( normalize(color) - normalize(u_key_color) );\n\
            float edge = u_threshold * (1.0 - u_slope);\n\
            float alpha = smoothstep( edge, u_threshold, diff);\n\
            gl_FragColor = vec4( color, alpha );\n\
        }";
}
LiteGraph.registerNodeType("texture/matte", LGraphTextureMatte);


class LGraphCubemapToTexture2D {
    constructor() {
        this.addInput("in", "texture");
        this.addInput("yaw", "number");
        this.addOutput("out", "texture");
        this.properties = { yaw: 0 };
    }

    static title = "CubemapToTexture2D";
    static def = {
        display_name: "Cubemap to Texture",
        description: "Unfold a cubemap into a flat panorama.",
        usage: "Connect a cubemap. Yaw turns the panorama around. Any other kind of texture gives null. It works only while an output is connected.",
        search_aliases: ["panorama", "equirectangular", "environment map"],
        properties: {
            yaw: { default: 0, description: "The turn while its input is not connected." },
        },
        inputs: [
            { name: "in", type: "texture", tooltip: "A cubemap texture." },
            { name: "yaw", type: "number", tooltip: "How far to turn the panorama." },
        ],
        outputs: [{ name: "out", type: "texture", tooltip: "The panorama." }],
        examples: ["Use it to check the six sides of an environment map in one picture."],
    };

    onExecute() {
        if (!this.isOutputConnected(0)) return;
        var tex = this.getInputData(0);
        if (!tex || tex.texture_type !== GL.TEXTURE_CUBE_MAP || !(tex.height > 0)) {
            this.setOutputData(0, null);
            return;
        }
        var size = Math.max(1, Math.min(tex.height, Math.floor(gl.getParameter(gl.MAX_TEXTURE_SIZE) / 2)));
        if (this._last_tex && (this._last_tex.height !== size || this._last_tex.type !== tex.type)) {
            this._last_tex.delete();
            this._last_tex = null;
        }
        var yaw = this.getInputOrProperty("yaw");
        this._last_tex = GL.Texture.cubemapToTexture2D(tex, size, this._last_tex, true, Number.isFinite(yaw) ? yaw : 0);
        this.setOutputData(0, this._last_tex);
    }
}
LiteGraph.registerNodeType("texture/cubemapToTexture2D",LGraphCubemapToTexture2D);

LGraphTexture.guardRegisteredWebGLNodes();

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("texture/", ["browser", "webgl"]);

// declaration pass (flows track), conservative for a media pack: only the frame-history smoothers tick
LiteGraph.declareNodeExecution(["texture/temporal_smooth", "texture/linear_avg_smooth"], { ticks: true });
// The filters (color, gradient, mix, edges, blur, ...) are deterministic but not declared pure until they are
// checked in a browser. Volatile (FLW-02), ALWAYS: texture/operation, texture/shader, texture/canvas2D, texture/average, texture/webcam.

LiteGraph.packs.close("litegraph/gltextures");
