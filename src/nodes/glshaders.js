import { LiteGraph } from "../litegraph.js";
import { LGraphNode } from "../lgraphnode.js";
import { GL } from "../../vendor/litegl.js";
// `gl` is the global WebGL context that litegl's GL.create sets (the bundles use it the same way)
import { LGraphTexture } from "./gltextures.js";

// built-in pack: node types registered below belong to "litegraph/glshaders" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/glshaders", version: LiteGraph.VERSION, title: "WebGL shaders", description: "Shader graph: nodes that generate GLSL code for a texture shader (constants, inputs, math, texture sampling, output).", tags: ["shader", "glsl", "webgl"], tier: "specialist", builtin: true });

var SHADERNODES_COLOR = "#345";

var LGShaders = (LiteGraph.Shaders = {});

var GLSL_types = (LGShaders.GLSL_types = [
    "float",
    "vec2",
    "vec3",
    "vec4",
    "mat3",
    "mat4",
    "sampler2D",
    "samplerCube",
]);
var GLSL_types_const = (LGShaders.GLSL_types_const = [
    "float",
    "vec2",
    "vec3",
    "vec4",
]);

var GLSL_functions_desc = {
    radians: "T radians(T degrees)",
    degrees: "T degrees(T radians)",
    sin: "T sin(T angle)",
    cos: "T cos(T angle)",
    tan: "T tan(T angle)",
    asin: "T asin(T x)",
    acos: "T acos(T x)",
    atan: "T atan(T x)",
    atan2: "T atan(T y,T x)",
    pow: "T pow(T x,T y)",
    exp: "T exp(T x)",
    log: "T log(T x)",
    exp2: "T exp2(T x)",
    log2: "T log2(T x)",
    sqrt: "T sqrt(T x)",
    inversesqrt: "T inversesqrt(T x)",
    abs: "T abs(T x)",
    sign: "T sign(T x)",
    floor: "T floor(T x)",
    round: "T round(T x)",
    ceil: "T ceil(T x)",
    fract: "T fract(T x)",
    mod: "T mod(T x,T y)", // "T mod(T x,float y)"
    min: "T min(T x,T y)",
    max: "T max(T x,T y)",
    clamp: "T clamp(T x,T minVal = 0.0,T maxVal = 1.0)",
    mix: "T mix(T x,T y,T a)", // "T mix(T x,T y,float a)"
    step: "T step(T edge,T x)", // "T step(float edge, T x)"
    smoothstep: "T smoothstep(T edge, T edge2, T x)", // "T smoothstep(float edge, T x)"
    length: "float length(T x)",
    distance: "float distance(T p0, T p1)",
    normalize: "T normalize(T x)",
    dot: "float dot(T x,T y)",
    cross: "vec3 cross(vec3 x,vec3 y)",
    reflect: "T reflect(T V,T N)",
    refract: "T refract(T V,T N,float IOR)",
};

// parse them
var GLSL_functions = {};
var GLSL_functions_name = [];
parseGLSLDescriptions();

LGShaders.ALL_TYPES = "float,vec2,vec3,vec4";

function parseGLSLDescriptions() {
    GLSL_functions_name.length = 0;

    for (var i in GLSL_functions_desc) {
        var op = GLSL_functions_desc[i];
        var index = op.indexOf(" ");
        var return_type = op.substr(0, index);
        var index2 = op.indexOf("(", index);
        var func_name = op.substr(index, index2 - index).trim();
        var params = op
            .substr(index2 + 1, op.length - index2 - 2)
            .split(",");
        for (var j in params) {
            var p = params[j].split(" ").filter(function (a) {
                return a;
            });
            params[j] = { type: p[0].trim(), name: p[1].trim() };
            if (p[2] == "=") params[j].value = p[3].trim();
        }
        GLSL_functions[i] = {
            return_type: return_type,
            func: func_name,
            params: params,
        };
        GLSL_functions_name.push(i);
        // console.log?.( GLSL_functions[i] );
    }
}

// common actions to all shader node classes
function registerShaderNode(type, node_ctor) {
    // static attributes
    node_ctor.color = SHADERNODES_COLOR;
    node_ctor.filter = "shader";

    // common methods
    node_ctor.prototype.clearDestination = function () {
        this.shader_destination = {};
    };
    node_ctor.prototype.propagateDestination =
        function propagateDestination(dest_name) {
            this.shader_destination ??= {};
            if (this.shader_destination[dest_name]) return;
            this.shader_destination[dest_name] = true;
            if (this.inputs)
                for (var i = 0; i < this.inputs.length; ++i) {
                    var origin_node = this.getInputNode(i);
                    if (origin_node)
                        origin_node.propagateDestination?.(dest_name);
                }
        };
    if (!node_ctor.prototype.onPropertyChanged)
        node_ctor.prototype.onPropertyChanged = function () {
            if (this.graph) this.graph._version++;
        };

    /*
    if(!node_ctor.prototype.onGetCode)
        node_ctor.prototype.onGetCode = function()
        {
            //check destination to avoid lonely nodes
            if(!this.shader_destination)
                return;
            //grab inputs with types
            var inputs = [];
            if(this.inputs)
            for(var i = 0; i < this.inputs.length; ++i)
                inputs.push({ type: this.getInputData(i), name: getInputLinkID(this,i) });
            var outputs = [];
            if(this.outputs)
            for(var i = 0; i < this.outputs.length; ++i)
                outputs.push({ name: getOutputLinkID(this,i) });
            //pass to code func
            var results = this.extractCode(inputs);
            //grab output, pass to next
            if(results)
            for(var i = 0; i < results.length; ++i)
            {
                var r = results[i];
                if(!r)
                    continue;
                this.setOutputData(i,r.value);
            }
        }
    */

    LiteGraph.registerNodeType("shader::" + type, node_ctor);
}

function getShaderNodeVarName(node, name) {
    return "VAR_" + (name || "TEMP") + "_" + node.id;
}

function getInputLinkID(node, slot) {
    if (!node.inputs) return null;
    var link = node.getInputLink(slot);
    if (!link) return null;
    var origin_node = node.graph.getNodeById(link.origin_id);
    if (!origin_node) return null;
    if (origin_node.getOutputVarName)
        return origin_node.getOutputVarName(link.origin_slot);
    // generate
    return "link_" + origin_node.id + "_" + link.origin_slot;
}

function getOutputLinkID(node, slot) {
    if (!node.isOutputConnected(slot)) return null;
    return "link_" + node.id + "_" + slot;
}

LGShaders.registerShaderNode = registerShaderNode;
LGShaders.getInputLinkID = getInputLinkID;
LGShaders.getOutputLinkID = getOutputLinkID;
LGShaders.getShaderNodeVarName = getShaderNodeVarName;
LGShaders.parseGLSLDescriptions = parseGLSLDescriptions;

// given a const number, it transform it to a string that matches a type
export function valueToGLSL(
    v,
    type,
    precision,
) {
    var n = 5; // num decimals
    if (precision != null) {
        n = precision;
    }
    if (!type) {
        if (v.constructor === Number) {
            type = "float";
        } else if (v.length) {
            switch (v.length) {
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
                    throw new Error("unknown type for glsl value size");
            }
        } else {
            throw new Error("unknown type for glsl value: " + v.constructor);
        }
    }
    switch (type) {
        case "float":
            return v.toFixed(n);
        case "vec2":
            return `vec2(${v[0].toFixed(n)},${v[1].toFixed(n)})`;
        case "color3":
        case "vec3":
            return `vec3(${v[0].toFixed(n)},${v[1].toFixed(n)},${v[2].toFixed(n)})`;
        case "color4":
        case "vec4":
            return `vec4(${v[0].toFixed(n)},${v[1].toFixed(n)},${v[2].toFixed(n)},${v[3].toFixed(n)})`;
        case "mat3":
            return "mat3(1.0,0.0,0.0,0.0,1.0,0.0,0.0,0.0,1.0)";
        case "mat4":
            return "mat4(1.0,0.0,0.0,0.0,0.0,1.0,0.0,0.0,0.0,0.0,0.0,1.0,0.0,0.0,0.0,0.0,1.0)";
        default:
            throw ("unknown glsl type in valueToGLSL:", type);
    }
}

// makes sure that a var is of a type, and if not, it converts it
var varToTypeGLSL = (LiteGraph.varToTypeGLSL = function varToTypeGLSL(
    v,
    input_type,
    output_type,
) {
    if (input_type == output_type) {
        return v;
    }
    if (v == null) {
        switch (output_type) {
            case "float":
                return "0.0";
            case "vec2":
                return "vec2(0.0)";
            case "vec3":
                return "vec3(0.0)";
            case "vec4":
                return "vec4(0.0,0.0,0.0,1.0)";
            default: // null
                return null;
        }
    }
    if (!output_type) {
        throw new Error("error: no output type specified");
    }
    if (output_type == "float") {
        switch (input_type) {
            // case "float":
            case "vec2":
            case "vec3":
            case "vec4":
                return v + ".x";
            default: // null
                return "0.0";
        }
    } else if (output_type == "vec2") {
        switch (input_type) {
            case "float":
                return "vec2(" + v + ")";
            // case "vec2":
            case "vec3":
            case "vec4":
                return v + ".xy";
            default: // null
                return "vec2(0.0)";
        }
    } else if (output_type == "vec3") {
        switch (input_type) {
            case "float":
                return "vec3(" + v + ")";
            case "vec2":
                return "vec3(" + v + ",0.0)";
            // case "vec3":
            case "vec4":
                return v + ".xyz";
            default: // null
                return "vec3(0.0)";
        }
    } else if (output_type == "vec4") {
        switch (input_type) {
            case "float":
                return "vec4(" + v + ")";
            case "vec2":
                return "vec4(" + v + ",0.0,1.0)";
            case "vec3":
                return "vec4(" + v + ",1.0)";
            default: // null
                return "vec4(0.0,0.0,0.0,1.0)";
        }
    }
    throw new Error("type cannot be converted");
});

// used to plug incompatible stuff
var convertVarToGLSLType = (LiteGraph.convertVarToGLSLType =
    function convertVarToGLSLType(varname, type, target_type) {
        if (type == target_type) return varname;
        if (type == "float") return target_type + "(" + varname + ")";
        if (target_type == "vec2")
            // works for vec2,vec3 and vec4
            return "vec2(" + varname + ".xy)";
        if (target_type == "vec3") {
            // works for vec2,vec3 and vec4
            if (type == "vec2") return "vec3(" + varname + ",0.0)";
            if (type == "vec4") return "vec4(" + varname + ".xyz)";
        }
        if (target_type == "vec4") {
            if (type == "vec2") return "vec4(" + varname + ",0.0,0.0)";
            if (target_type == "vec3") return "vec4(" + varname + ",1.0)";
        }
        return null;
    });

// used to host a shader body
// Catalog bundles can run against an older host-provided LiteGL. Programs
// constructed here receive source strings, so their compiled stages are owned.
function releaseShaderProgram(shader) {
    if (!shader) return;
    if (typeof shader.delete === "function") {
        shader.delete();
        return;
    }
    const context = shader.gl;
    if (context?._current_shader === shader) {
        context.useProgram?.(null);
        context._current_shader = null;
    }
    if (shader.program && (!context?.isProgram || context.isProgram(shader.program))) context?.deleteProgram?.(shader.program);
    for (const stage of [shader.vs_shader, shader.fs_shader]) {
        if (stage && (!context?.isShader || context.isShader(stage))) context?.deleteShader?.(stage);
    }
    shader.program = shader.vs_shader = shader.fs_shader = null;
}

export class LGShaderContext {
    constructor() {
        // to store the code template
        this.vs_template = "";
        this.fs_template = "";

        // required so nodes now where to fetch the input data
        this.buffer_names = {uvs: "v_coord"};

        this.extra = {}; // to store custom info from the nodes (like if this shader supports a feature, etc)

        this._functions = {};
        this._stageFunctions = Object.create(null);
        this._uniforms = {};
        this._codeparts = {};
        this._uniform_value = null;
    }

    clear() {
        this._uniforms = {};
        this._functions = {};
        this._stageFunctions = Object.create(null);
        this._codeparts = {};
        this._uniform_value = null;
        this.extra = {};
    }

    addUniform(name, type, value) {
        this._uniforms[name] = type;
        if (value != null) {
            if (!this._uniform_value) this._uniform_value = {};
            this._uniform_value[name] = value;
        }
    }

    addFunction(name, code, destinations) {
        if (!destinations) {
            this._functions[name] = code;
            return;
        }
        for (const stage of Object.keys(destinations)) {
            const functions = this._stageFunctions[stage] ??= new Set();
            if (functions.has(name)) continue;
            functions.add(name);
            this.addCode("functions", code, { [stage]: true });
        }
    }

    addCode(hook, code, destinations) {
        destinations = destinations || { "": "" };
        for (var i in destinations) {
            var h = i ? i + "_" + hook : hook;
            if (!this._codeparts[h]) this._codeparts[h] = code + "\n";
            else this._codeparts[h] += code + "\n";
        }
    }

    // the system works by grabbing code fragments from every node and concatenating them in blocks depending on where must they be attached
    computeCodeBlocks(graph, extra_uniforms) {
        // prepare context
        this.clear();

        // grab output nodes
        var vertexout = graph.findNodesByType("shader::output/vertex");
        vertexout = vertexout && vertexout.length ? vertexout[0] : null;
        var fragmentout = graph.findNodesByType("shader::output/fragcolor");
        fragmentout = fragmentout && fragmentout.length ? fragmentout[0] : null;
        if (!fragmentout)
            // ??
            return null;

        // propagate back destinations
        graph.sendEventToAllNodes("clearDestination");
        if (vertexout) vertexout.propagateDestination("vs");
        if (fragmentout) fragmentout.propagateDestination("fs");

        // gets code from graph
        graph.sendEventToAllNodes("onGetCode", this);

        var uniforms = "";
        for (let i in this._uniforms)
            uniforms += "uniform " + this._uniforms[i] + " " + i + ";\n";
        if (extra_uniforms)
            for (let i in extra_uniforms)
                uniforms += "uniform " + extra_uniforms[i] + " " + i + ";\n";

        var functions = "";
        for (let i in this._functions)
            functions += "//" + i + "\n" + this._functions[i] + "\n";

        var blocks = this._codeparts;
        blocks.uniforms = uniforms;
        blocks.functions = functions;
        return blocks;
    }

    // replaces blocks using the vs and fs template and returns the final codes
    computeShaderCode(graph) {
        const blocks = this.computeCodeBlocks(graph);
        if (!blocks) return null;
        var vs_code = LGraphTexture.replaceCode(
            this.vs_template,
            blocks,
        );
        var fs_code = LGraphTexture.replaceCode(
            this.fs_template,
            blocks,
        );
        return {
            vs_code: vs_code,
            fs_code: fs_code,
        };
    }

    // generates the shader code from the template and the
    computeShader(graph, shader) {
        let finalcode;
        try {
            finalcode = this.computeShaderCode(graph);
            if (!finalcode) throw new Error("Shader graph has no fragment output");
            LiteGraph.logDiagnostic("trace", "litegraph/glshaders", finalcode.vs_code, finalcode.fs_code);
            if (shader) shader.updateShader(finalcode.vs_code, finalcode.fs_code);
            else shader = new GL.Shader(finalcode.vs_code, finalcode.fs_code);
            this._shader_error = false;
            return shader;
        } catch (error) {
            const firstError = !this._shader_error;
            this._shader_error = true;
            if (!LiteGraph.catch_exceptions) throw error;
            if (firstError) {
                LiteGraph.logDiagnostic("error", "litegraph/glshaders", error);
                if (finalcode) {
                    const source = String(error).includes("Fragment shader") ? finalcode.fs_code : finalcode.vs_code;
                    LiteGraph.logDiagnostic("trace", "litegraph/glshaders", source
                        .split("\n").map((line, index) => (index + 1) + ".- " + line).join("\n"));
                }
            }
            return null;
        }
    }

    /** Release the program cached/owned by getShader, not codegen-only host resources. */
    dispose() {
        releaseShaderProgram(this._shader);
        this._shader = null;
        this._shaderGraph = null;
        this._shaderGeneration = null;
    }

    getShader(graph) {
        const context = globalThis.gl;
        if (!context || context.isContextLost?.()) return null;
        const generation = context.context_generation || 0;
        const valid = this._shader?.program && (context.context_generation !== undefined ||
            !context.isProgram || context.isProgram(this._shader.program));
        const current = this._shader?.gl === context && valid &&
            this._shaderGeneration === generation ? this._shader : null;
        if (this._shader && !current) this.dispose();
        if (current && !this._shader_error && this._shaderGraph === graph && current._version === graph._version)
            return current;

        const shader = this.computeShader(graph, this._shader_error ? null : current);
        if (!shader) return null;
        if (shader !== this._shader) this.dispose();
        this._shader = shader;
        this._shaderGraph = graph;
        this._shaderGeneration = generation;
        shader._version = graph._version;
        return shader;
    }

    // some shader nodes could require to fill the box with some uniforms
    fillUniforms(uniforms, param) {
        if (!this._uniform_value) return;

        for (var i in this._uniform_value) {
            var v = this._uniform_value[i];
            if (v == null) continue;
            if (typeof v === "function") uniforms[i] = v.call(this, param);
            else if (GL.Texture && v.constructor === GL.Texture) {
                // todo...
            } else uniforms[i] = v;
        }
    }
}


// Let classic-script hosts compile a shader graph into their own material template.
LGShaders.ShaderContext = LGShaderContext;

const shaderUniformDefaults = {
    number: 0,
    float: 0,
    vec2: new Float32Array(2),
    vec3: new Float32Array(3),
    vec4: new Float32Array(4),
    mat3: new Float32Array(9),
    mat4: new Float32Array(16),
};

function shaderSamplerType(type) {
    if (type === "texture" || type === "sampler2D") return gl.TEXTURE_2D;
    if (type === "cubemap" || type === "samplerCube") return gl.TEXTURE_CUBE_MAP;
    return null;
}

function defaultShaderSample(type) {
    if (type === gl.TEXTURE_2D) return GL.Texture.getWhiteTexture();
    const white = new Uint8Array([255, 255, 255, 255]);
    return gl.textures[":shader-white-cubemap"] ??= new GL.Texture(1, 1, {
        texture_type: type,
        pixel_data: Array(6).fill(white),
    });
}

// Release an owned target through its original context, even when another
// context is current. Native loss has already freed handles from its old epoch.
function releaseShaderTexture(texture) {
    const context = texture?.gl;
    if (!texture?.handler || !context) return;
    if (!context.isTexture || context.isTexture(texture.handler)) context.deleteTexture(texture.handler);
    texture.handler = null;
}

// Applies a shader graph to a texture.
class LGraphShaderGraph {
    constructor() {
        // before inputs
        this.subgraph = new LiteGraph.LGraph();
        this.subgraph._subgraph_node = this;
        this.subgraph._is_subgraph = true;
        this.subgraph.filter = "shader";

        this.addInput("in", "texture");
        this.addOutput("out", "texture");
        this.properties = {
            width: 0,
            height: 0,
            alpha: false,
            precision:
                typeof LGraphTexture != "undefined" ? LGraphTexture.DEFAULT : 2,
        };

        var inputNode = this.subgraph.findNodesByType("shader::input/uniform")[0];
        inputNode.pos = [200, 300];

        var sampler = LiteGraph.createNode("shader::texture/sampler2D");
        sampler.pos = [400, 300];
        this.subgraph.add(sampler);

        var outnode = LiteGraph.createNode("shader::output/fragcolor");
        outnode.pos = [600, 300];
        this.subgraph.add(outnode);

        inputNode.connect(0, sampler);
        sampler.connect(0, outnode);

        this.size = [180, 60];
        this.redraw_on_mouse = true; // force redraw

        this._uniforms = {};
        this._shader = null;
        this._context = new LGShaderContext();
        this._context.vs_template = LGraphTexture.hasWebGL()
            ? "#define VERTEX\n" + GL.Shader.SCREEN_VERTEX_SHADER
            : "";
        this._context.fs_template = LGraphShaderGraph.template;
    }

    static template = `
        #define FRAGMENT
        precision highp float;
        varying vec2 v_coord;
        {{varying}}
        {{uniforms}}
        {{functions}}
        {{fs_functions}}
        void main() {
    
            vec2 uv = v_coord;
            vec4 fragcolor = vec4(0.0);
            vec4 fragcolor1 = vec4(0.0);
            {{fs_code}}
            gl_FragColor = fragcolor;
        }
    `;

    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    static title = "ShaderGraph";
    static def = {
        display_name: "Shader Graph",
        description: "Render a texture from a nested shader graph.",
        usage: "Edit the shader graph and connect a texture or uniform values. Width and height of 0 use the input texture or viewport.",
        search_aliases: ["node shader", "visual shader", "glsl graph"],
        properties: {
            width: { default: 0, description: "The width in pixels. 0 uses the input or the viewport." },
            height: { default: 0, description: "The height in pixels. 0 uses the input or the viewport." },
            alpha: { default: false, description: "Keep transparency in the result." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more." },
        },
        inputs: [{ name: "in", type: "texture", tooltip: "A texture the inner graph can read." }],
        outputs: [{ name: "out", type: "texture", tooltip: "The resulting texture." }],
        examples: ["Open the inner graph and connect a colour to FragColor to fill the texture."],
    };
    static preserveSlotIndices = true;
    static input_node_type = "input/uniform";
    static output_node_type = "output/fragcolor";
    static title_color = SHADERNODES_COLOR;

    onSerialize(o) {
        o.subgraph = this.subgraph.serialize();
    }

    onConfigure() {
        this.releaseResources();
    }

    onRemoved() {
        this.releaseResources();
    }

    // Internal containing-subgraph detach path; ordinary Stop retains the frame.
    _releaseResources() { this.releaseResources(); }

    releaseResources() {
        releaseShaderTexture(this._texture);
        this._texture = null;
        this._context.dispose();
        this.setOutputData(0, undefined);
    }

    onExecute() {
        if (gl.isContextLost?.()) {
            this.setOutputData(0, undefined);
            return;
        }
        if (!this.isOutputConnected(0)) return;

        // read input texture
        var intex = this.getInputData(0);
        if (intex && intex.constructor != GL.Texture) intex = null;

        var w = this.properties.width | 0;
        var h = this.properties.height | 0;
        if (w == 0) {
            w = intex ? intex.width : gl.viewport_data[2];
        } // 0 means default
        if (h == 0) {
            h = intex ? intex.height : gl.viewport_data[3];
        } // 0 means default

        var type = LGraphTexture.getTextureType(
            this.properties.precision,
            intex,
        );

        const shader = this.getShader();
        if (!shader) {
            this.setOutputData(0, undefined);
            return;
        }

        // three-channel float targets cannot be drawn to
        const format = this.properties.alpha || type !== gl.UNSIGNED_BYTE ? gl.RGBA : gl.RGB;
        var texture = this._texture;
        if (
            !texture ||
            texture.width != w ||
            texture.height != h ||
            texture.type != type ||
            texture.format !== format ||
            texture.gl !== gl ||
            this._textureGeneration !== (gl.context_generation || 0)
        ) {
            const previous = texture;
            texture = this._texture = new GL.Texture(w, h, {
                type: type,
                format,
                filter: gl.LINEAR,
            });
            this._textureGeneration = gl.context_generation || 0;
            releaseShaderTexture(previous);
        }

        const uniforms = this._uniforms = {};
        this._context.fillUniforms(uniforms);

        const samples = [];
        let textureUnit = 0;
        for (const [index, input] of (this.inputs ?? []).entries()) {
            if (LGraphNode.isExecSlot(input) || input.type === LiteGraph.ACTION) continue;
            const name = "u_" + input.name;
            const data = this.getInputData(index);
            const sampleType = shaderSamplerType(input.type);
            if (sampleType) {
                const sample = data?.constructor === GL.Texture && data.texture_type === sampleType
                    ? data : defaultShaderSample(sampleType);
                samples.push(sample);
                uniforms[name] = sample.bind(textureUnit++);
            } else if (data != null) {
                uniforms[name] = data;
            } else if (Object.hasOwn(shaderUniformDefaults, input.type)) {
                uniforms[name] = shaderUniformDefaults[input.type];
            }
        }

        var mesh = GL.Mesh.getScreenQuad();

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);

        LGraphTexture._drawToTexture(texture, samples, () => {
            shader.uniforms(uniforms);
            shader.draw(mesh);
        });

        // use subgraph output
        this.setOutputData(0, texture);
    }

    // add input node inside subgraph
    onInputAdded(slot_info) {
        // Connected slots are reported again by configure. The saved subgraph owns their Uniform nodes.
        if (slot_info.link != null || slot_info.not_subgraph_input || LGraphNode.isExecSlot(slot_info)) return;
        const existing = this.subgraph.findNodesByType("shader::input/uniform");
        if (existing.some(node => node.properties.name === slot_info.name)) return;
        var subnode = LiteGraph.createNode("shader::input/uniform");
        subnode.setProperty("name", slot_info.name);
        subnode.setProperty("type", slot_info.type);
        this.subgraph.add(subnode);
    }

    // remove all
    onInputRemoved(slot, slot_info) {
        if (slot_info.not_subgraph_input || LGraphNode.isExecSlot(slot_info) || this.inputs.some(input => input.name === slot_info.name)) return;
        var nodes = this.subgraph.findNodesByType("shader::input/uniform");
        for (var i = 0; i < nodes.length; ++i) {
            var node = nodes[i];
            if (node.properties.name == slot_info.name)
                this.subgraph.remove(node);
        }
    }

    computeSize() {
        var num_inputs = this.inputs ? this.inputs.length : 0;
        var num_outputs = this.outputs ? this.outputs.length : 0;
        return [
            200,
            Math.max(num_inputs, num_outputs) * LiteGraph.NODE_SLOT_HEIGHT +
                LiteGraph.NODE_TITLE_HEIGHT +
                10,
        ];
    }

    getShader() {
        var shader = this._context.getShader(this.subgraph);
        if (!shader) this.boxcolor = "red";
        else this.boxcolor = null;
        return shader;
    }

    onDrawBackground(ctx, graphcanvas, canvas, pos) {
        if (this.flags.collapsed)
            return;

        // allows to preview the node if the canvas is a webgl canvas
        var tex = this.getOutputData(0);
        var inputs_y = this.inputs
            ? this.inputs.length * LiteGraph.NODE_SLOT_HEIGHT
            : 0;
        if (
            tex &&
            ctx == tex.gl &&
            this.size[1] > inputs_y + LiteGraph.NODE_TITLE_HEIGHT
        ) {
            ctx.drawImage(
                tex,
                10,
                y,
                this.size[0] - 20,
                this.size[1] - inputs_y - LiteGraph.NODE_TITLE_HEIGHT,
            );
        }

        var y = this.size[1] - LiteGraph.NODE_TITLE_HEIGHT + 0.5;

        // button
        var over = LiteGraph.isInsideRectangle(
            pos[0],
            pos[1],
            this.pos[0],
            this.pos[1] + y,
            this.size[0],
            LiteGraph.NODE_TITLE_HEIGHT,
        );
        ctx.fillStyle = over ? "#555" : "#222";
        ctx.beginPath();
        if (this._shape == LiteGraph.BOX_SHAPE)
            ctx.rect(0, y, this.size[0] + 1, LiteGraph.NODE_TITLE_HEIGHT);
        else
            ctx.roundRect(
                0,
                y,
                this.size[0] + 1,
                LiteGraph.NODE_TITLE_HEIGHT,
                0,
                8,
            );
        ctx.fill();

        // button
        ctx.textAlign = "center";
        ctx.font = "24px Arial";
        ctx.fillStyle = over ? "#DDD" : "#999";
        ctx.fillText("+", this.size[0] * 0.5, y + 24);
    }

    onMouseDown(e, localpos, graphcanvas) {
        var y = this.size[1] - LiteGraph.NODE_TITLE_HEIGHT + 0.5;
        if (localpos[1] > y) {
            graphcanvas.showSubgraphPropertiesDialog(this);
        }
    }

    /*
    * @TODO: Either make it or excise it
    * LGraphShaderGraph.prototype.onDrawSubgraphBackground = function () {};
    */
    getExtraMenuOptions() {
        var that = this;
        var options = [
            {
                content: "Print Code",
                callback: function () {
                    const code = that._context.computeShaderCode(that.subgraph);
                    if (code) LiteGraph.logDiagnostic("trace", "texture/shaderGraph", code.vs_code, code.fs_code);
                    else LiteGraph.logDiagnostic("warn", "texture/shaderGraph", "Shader graph has no fragment output");
                },
            },
        ];

        return options;
    }
}
// fills in the vertex template skipped when the node was created before WebGL was on
LGraphShaderGraph.prototype.initWebGL = function () {
    if (!this._context.vs_template)
        this._context.vs_template = "#define VERTEX\n" + GL.Shader.SCREEN_VERTEX_SHADER;
};

/*
    * @TODO: Either write it or excise it.
    * function shaderNodeFromFunction() {};
    */

// applies a shader graph to a code
class LGraphShaderUniform {
    constructor() {
        this.addOutput("out", "");
        this.properties = { name: "", type: "" };
    }

    static title = "Uniform";
    static def = {
        display_name: "Shader Uniform",
        description: "Read a value that the outer graph passes to the shader.",
        usage: "Set name and type to match an input of the Shader Graph node. An unknown type adds nothing to the shader. Use it inside a Shader Graph.",
        search_aliases: ["shader input", "parameter"],
        properties: {
            name: { default: "", description: "The name of the input, without u_." },
            type: { default: "", description: "The GLSL type. Empty looks it up by name." },
        },
        inputs: [],
        outputs: [{ name: "out", type: "", tooltip: "The value of the uniform." }],
        examples: ["Name it speed with type float to read the input speed."],
    };

    getTitle() {
        if (this.properties.name && this.flags.collapsed)
            return this.properties.type + " " + this.properties.name;
        return "Uniform";
    }

    onPropertyChanged() {
        const { type, name } = this.properties;
        this.outputs[0].name = type || name ? type + " " + name : "out";
        if (this.graph) this.graph._version++;
    }

    onGetCode(context) {
        if (!this.shader_destination) return;

        var type = this.properties.type;
        if (!type) {
            if (!context.onGetPropertyInfo) return;
            var info = context.onGetPropertyInfo(this.properties.name);
            if (!info) return;
            type = info.type;
        }
        if (type == "number") type = "float";
        else if (type == "texture") type = "sampler2D";
        else if (type == "cubemap") type = "samplerCube";
        if (LGShaders.GLSL_types.indexOf(type) == -1) return;

        context.addUniform("u_" + this.properties.name, type);
        this.setOutputData(0, type);
    }

    getOutputVarName() {
        return "u_" + this.properties.name;
    }
}
registerShaderNode("input/uniform", LGraphShaderUniform);


class LGraphShaderAttribute {
    constructor () {
        this.addOutput("out", "vec2");
        this.properties = { name: "coord", type: "vec2" };
    }

    static title = "Attribute";
    static def = {
        display_name: "Shader Attribute",
        description: "Read a value that belongs to each point of the surface.",
        usage: "Keep the name coord for the position on the texture. Other names need geometry that provides them. Use it inside a Shader Graph.",
        search_aliases: ["uv", "texture coordinates", "varying"],
        properties: {
            name: { default: "coord", description: "The name of the attribute." },
            type: { default: "vec2", description: "Its GLSL type." },
        },
        inputs: [],
        outputs: [{ name: "out", type: "vec2", tooltip: "The value at this pixel." }],
        examples: ["Connect coord to uv of Sampler2D to read a texture as it is."],
    };

    getTitle() {
        return "att. " + this.properties.name;
    }

    onGetCode(context) {
        if (!this.shader_destination) return;

        var type = this.properties.type;
        if (!type || LGShaders.GLSL_types.indexOf(type) == -1) return;
        if (type == "number") type = "float";
        if (this.properties.name != "coord") {
            context.addCode(
                "varying",
                " varying " + type + " v_" + this.properties.name + ";",
            );
            // if( !context.varyings[ this.properties.name ] )
            // context.addCode( "vs_code", "v_" + this.properties.name + " = " + input_name + ";" );
        }
        this.setOutputData(0, type);
    }

    getOutputVarName() {
        return "v_" + this.properties.name;
    }
}
registerShaderNode("input/attribute", LGraphShaderAttribute);


class LGraphShaderSampler2D {
    constructor() {
        this.addInput("tex", "sampler2D");
        this.addInput("uv", "vec2");
        this.addOutput("rgba", "vec4");
        this.addOutput("rgb", "vec3");
    }

    static title = "Sampler2D";
    static def = {
        display_name: "Shader Sample Texture",
        description: "Read the colour of a texture at a position.",
        usage: "Connect a texture uniform to tex. Without uv, it reads the position of the current pixel. Use it inside a Shader Graph.",
        search_aliases: ["texture2D", "read pixel"],
        inputs: [
            { name: "tex", type: "sampler2D", tooltip: "The texture to read." },
            { name: "uv", type: "vec2", tooltip: "The position to read, from 0 to 1." },
        ],
        outputs: [
            { name: "rgba", type: "vec4", tooltip: "The colour with alpha." },
            { name: "rgb", type: "vec3", tooltip: "The colour without alpha." },
        ],
        examples: ["Add a small offset to uv to read the pixel beside the current one."],
    };

    onGetCode(context) {
        if (!this.shader_destination) return;

        var texname = getInputLinkID(this, 0);
        var varname = getShaderNodeVarName(this);
        var code = "vec4 " + varname + " = vec4(0.0);\n";
        if (texname) {
            var uvname = getInputLinkID(this, 1) || context.buffer_names.uvs;
            code += varname + " = texture2D(" + texname + "," + uvname + ");\n";
        }

        var link0 = getOutputLinkID(this, 0);
        if (link0)
            code +=
                "vec4 " + getOutputLinkID(this, 0) + " = " + varname + ";\n";

        var link1 = getOutputLinkID(this, 1);
        if (link1)
            code +=
                "vec3 " +
                getOutputLinkID(this, 1) +
                " = " +
                varname +
                ".xyz;\n";

        context.addCode("code", code, this.shader_destination);
        this.setOutputData(0, "vec4");
        this.setOutputData(1, "vec3");
    }
}
registerShaderNode("texture/sampler2D", LGraphShaderSampler2D);


class LGraphShaderConstant {
    constructor() {
        this.addOutput("", "float");

        this.properties = {
            type: "float",
            value: 0,
        };

        this.addWidget("combo", "type", "float", null, {
            values: GLSL_types_const,
            property: "type",
        });
        this.updateWidgets();
    }

    static title = "const";
    static def = {
        display_name: "Shader Constant",
        description: "A shader constant of a chosen GLSL type.",
        usage: "Choose a type and set its value. The output takes that type. Use it inside a Shader Graph.",
        search_aliases: ["fixed value", "shader number"],
        properties: {
            type: { default: "float", description: "The GLSL type of the value." },
            value: { default: 0, description: "The value." },
        },
        inputs: [],
        outputs: [{ name: "", type: "float", tooltip: "The value." }],
        examples: ["A float of 0.5 makes a value for the middle of a range."],
    };

    getTitle() {
        if (this.flags.collapsed)
            return valueToGLSL(this.properties.value, this.properties.type, 2);
        return "Const";
    }

    onPropertyChanged(name, value) {
        if (name == "type") {
            if (this.outputs[0].type != value) {
                this.disconnectOutput(0);
                this.outputs[0].type = value;
            }
            this.widgets.length = 1; // remove extra widgets
            this.updateWidgets();
        }
        if (name == "value" && this.widgets) {
            // widgets[0] is the type combo; value components follow it
            if (value == null || !value.length) {
                if (this.widgets[1]) this.widgets[1].value = value;
            } else {
                for (var i = 0; i < value.length; ++i) {
                    if (this.widgets[i + 1]) this.widgets[i + 1].value = value[i];
                }
            }
        }
    }

    updateWidgets(old_value) {
        var that = this;
        old_value = this.properties.value;
        var options = { step: 0.01 };
        switch (this.properties.type) {
            case "float":
                this.properties.value = 0;
                this.addWidget("number", "v", 0, {
                    step: 0.01,
                    property: "value",
                });
                break;
            case "vec2":
                this.properties.value =
                    old_value && old_value.length == 2
                        ? [old_value[0], old_value[1]]
                        : [0, 0, 0];
                this.addWidget(
                    "number",
                    "x",
                    this.properties.value[0],
                    function (v) {
                        that.properties.value[0] = v;
                    },
                    options,
                );
                this.addWidget(
                    "number",
                    "y",
                    this.properties.value[1],
                    function (v) {
                        that.properties.value[1] = v;
                    },
                    options,
                );
                break;
            case "vec3":
                this.properties.value =
                    old_value && old_value.length == 3
                        ? [old_value[0], old_value[1], old_value[2]]
                        : [0, 0, 0];
                this.addWidget(
                    "number",
                    "x",
                    this.properties.value[0],
                    function (v) {
                        that.properties.value[0] = v;
                    },
                    options,
                );
                this.addWidget(
                    "number",
                    "y",
                    this.properties.value[1],
                    function (v) {
                        that.properties.value[1] = v;
                    },
                    options,
                );
                this.addWidget(
                    "number",
                    "z",
                    this.properties.value[2],
                    function (v) {
                        that.properties.value[2] = v;
                    },
                    options,
                );
                break;
            case "vec4":
                this.properties.value =
                    old_value && old_value.length == 4
                        ? [
                            old_value[0],
                            old_value[1],
                            old_value[2],
                            old_value[3],
                        ]
                        : [0, 0, 0, 0];
                this.addWidget(
                    "number",
                    "x",
                    this.properties.value[0],
                    function (v) {
                        that.properties.value[0] = v;
                    },
                    options,
                );
                this.addWidget(
                    "number",
                    "y",
                    this.properties.value[1],
                    function (v) {
                        that.properties.value[1] = v;
                    },
                    options,
                );
                this.addWidget(
                    "number",
                    "z",
                    this.properties.value[2],
                    function (v) {
                        that.properties.value[2] = v;
                    },
                    options,
                );
                this.addWidget(
                    "number",
                    "w",
                    this.properties.value[3],
                    function (v) {
                        that.properties.value[3] = v;
                    },
                    options,
                );
                break;
            default:
                LiteGraph.logDiagnostic("error", "shader::const/const", "unknown type for constant");
        }
    }

    onGetCode(context) {
        if (!this.shader_destination) return;

        var value = valueToGLSL(this.properties.value, this.properties.type);
        var link_name = getOutputLinkID(this, 0);
        if (!link_name)
            // not connected
            return;

        var code =
            "	" + this.properties.type + " " + link_name + " = " + value + ";";
        context.addCode("code", code, this.shader_destination);

        this.setOutputData(0, this.properties.type);
    }
}
registerShaderNode("const/const", LGraphShaderConstant);


class LGraphShaderVec2 {
    constructor() {
        this.addInput("xy", "vec2");
        this.addInput("x", "float");
        this.addInput("y", "float");
        this.addOutput("xy", "vec2");
        this.addOutput("x", "float");
        this.addOutput("y", "float");

        this.properties = { x: 0, y: 0 };
    }

    static title = "vec2";
    static def = {
        display_name: "Shader Vector 2",
        description: "Builds or splits a vec2 in the shader graph.",
        usage: "Connect whole vectors or single components; later inputs replace earlier ones. Components without a connection use the settings. Use it inside a Shader Graph.",
        search_aliases: ["make vec2", "split vec2"],
        properties: {
            x: { default: 0, description: "The first component while nothing sets it." },
            y: { default: 0, description: "The second component while nothing sets it." },
        },
        inputs: [
            { name: "xy", type: "vec2", tooltip: "Both components." },
            { name: "x", type: "float", tooltip: "The first component." },
            { name: "y", type: "float", tooltip: "The second component." },
        ],
        outputs: [
            { name: "xy", type: "vec2", tooltip: "Both components." },
            { name: "x", type: "float", tooltip: "The first component." },
            { name: "y", type: "float", tooltip: "The second component." },
        ],
        examples: ["Connect a value to x and read xy to build a position."],
    };
    static varmodes = ["xy", "x", "y"];

    onPropertyChanged() {
        if (this.graph)
            this.graph._version++;
    }

    onGetCode(context) {
        if (!this.shader_destination) return;

        var props = this.properties;

        var varname = getShaderNodeVarName(this);
        var code =
            "	vec2 " + varname + " = " + valueToGLSL([props.x, props.y]) + ";\n";

        for (let i = 0; i < LGraphShaderVec2.varmodes.length; ++i) {
            let varmode = LGraphShaderVec2.varmodes[i];
            var inlink = getInputLinkID(this, i);
            if (!inlink) continue;
            code += "	" + varname + "." + varmode + " = " + inlink + ";\n";
        }

        for (let i = 0; i < LGraphShaderVec2.varmodes.length; ++i) {
            let varmode = LGraphShaderVec2.varmodes[i];
            var outlink = getOutputLinkID(this, i);
            if (!outlink) continue;
            var type = GLSL_types_const[varmode.length - 1];
            code +=
                "	" +
                type +
                " " +
                outlink +
                " = " +
                varname +
                "." +
                varmode +
                ";\n";
            this.setOutputData(i, type);
        }

        context.addCode("code", code, this.shader_destination);
    }
}
registerShaderNode("const/vec2", LGraphShaderVec2);


class LGraphShaderVec3 {
    constructor() {
        this.addInput("xyz", "vec3");
        this.addInput("x", "float");
        this.addInput("y", "float");
        this.addInput("z", "float");
        this.addInput("xy", "vec2");
        this.addInput("xz", "vec2");
        this.addInput("yz", "vec2");
        this.addOutput("xyz", "vec3");
        this.addOutput("x", "float");
        this.addOutput("y", "float");
        this.addOutput("z", "float");
        this.addOutput("xy", "vec2");
        this.addOutput("xz", "vec2");
        this.addOutput("yz", "vec2");

        this.properties = { x: 0, y: 0, z: 0 };
    }

    static title = "vec3";
    static def = {
        display_name: "Shader Vector 3",
        description: "Builds or splits a vec3 in the shader graph.",
        usage: "Connect whole vectors or single components; later inputs replace earlier ones. Components without a connection use the settings. Use it inside a Shader Graph.",
        search_aliases: ["make vec3", "split vec3"],
        properties: {
            x: { default: 0, description: "The first component while nothing sets it." },
            y: { default: 0, description: "The second component while nothing sets it." },
            z: { default: 0, description: "The third component while nothing sets it." },
        },
        inputs: [
            { name: "xyz", type: "vec3", tooltip: "All components." },
            { name: "x", type: "float", tooltip: "The first component." },
            { name: "y", type: "float", tooltip: "The second component." },
            { name: "z", type: "float", tooltip: "The third component." },
            { name: "xy", type: "vec2", tooltip: "The first two components." },
            { name: "xz", type: "vec2", tooltip: "The first and third components." },
            { name: "yz", type: "vec2", tooltip: "The second and third components." },
        ],
        outputs: [
            { name: "xyz", type: "vec3", tooltip: "All components." },
            { name: "x", type: "float", tooltip: "The first component." },
            { name: "y", type: "float", tooltip: "The second component." },
            { name: "z", type: "float", tooltip: "The third component." },
            { name: "xy", type: "vec2", tooltip: "The first two components." },
            { name: "xz", type: "vec2", tooltip: "The first and third components." },
            { name: "yz", type: "vec2", tooltip: "The second and third components." },
        ],
        examples: ["Set the components to a colour and connect xyz to FragColor."],
    };
    static varmodes = ["xyz", "x", "y", "z", "xy", "xz", "yz"];

    onPropertyChanged() {
        if (this.graph) {
            this.graph._version++;
        }
    }

    onGetCode(context) {
        if (!this.shader_destination) {
            return;
        }

        var props = this.properties;

        var varname = getShaderNodeVarName(this);
        var code =
            "vec3 " +
            varname +
            " = " +
            valueToGLSL([props.x, props.y, props.z]) +
            ";\n";

        for (let i = 0; i < LGraphShaderVec3.varmodes.length; ++i) {
            let varmode = LGraphShaderVec3.varmodes[i];
            let inlink = getInputLinkID(this, i);
            if (!inlink) continue;
            code += "	" + varname + "." + varmode + " = " + inlink + ";\n";
        }

        for (let i = 0; i < LGraphShaderVec3.varmodes.length; ++i) {
            let varmode = LGraphShaderVec3.varmodes[i];
            let outlink = getOutputLinkID(this, i);
            if (!outlink) continue;
            var type = GLSL_types_const[varmode.length - 1];
            code +=
                "	" +
                type +
                " " +
                outlink +
                " = " +
                varname +
                "." +
                varmode +
                ";\n";
            this.setOutputData(i, type);
        }

        context.addCode("code", code, this.shader_destination);
    }
}
registerShaderNode("const/vec3", LGraphShaderVec3);


class LGraphShaderVec4 {
    constructor() {
        this.addInput("xyzw", "vec4");
        this.addInput("xyz", "vec3");
        this.addInput("x", "float");
        this.addInput("y", "float");
        this.addInput("z", "float");
        this.addInput("w", "float");
        this.addInput("xy", "vec2");
        this.addInput("yz", "vec2");
        this.addInput("zw", "vec2");
        this.addOutput("xyzw", "vec4");
        this.addOutput("xyz", "vec3");
        this.addOutput("x", "float");
        this.addOutput("y", "float");
        this.addOutput("z", "float");
        this.addOutput("xy", "vec2");
        this.addOutput("yz", "vec2");
        this.addOutput("zw", "vec2");

        this.properties = { x: 0, y: 0, z: 0, w: 0 };
    }

    static title = "vec4";
    static def = {
        display_name: "Shader Vector 4",
        description: "Builds or splits a vec4 in the shader graph.",
        usage: "Connect whole vectors or single components; later inputs replace earlier ones. Components without a connection use the settings. Read w through zw. Use it inside a Shader Graph.",
        search_aliases: ["make vec4", "split vec4"],
        properties: {
            x: { default: 0, description: "The first component while nothing sets it." },
            y: { default: 0, description: "The second component while nothing sets it." },
            z: { default: 0, description: "The third component while nothing sets it." },
            w: { default: 0, description: "The fourth component while nothing sets it." },
        },
        inputs: [
            { name: "xyzw", type: "vec4", tooltip: "All components." },
            { name: "xyz", type: "vec3", tooltip: "The first three components." },
            { name: "x", type: "float", tooltip: "The first component." },
            { name: "y", type: "float", tooltip: "The second component." },
            { name: "z", type: "float", tooltip: "The third component." },
            { name: "w", type: "float", tooltip: "The fourth component." },
            { name: "xy", type: "vec2", tooltip: "The first two components." },
            { name: "yz", type: "vec2", tooltip: "The second and third components." },
            { name: "zw", type: "vec2", tooltip: "The last two components." },
        ],
        outputs: [
            { name: "xyzw", type: "vec4", tooltip: "All components." },
            { name: "xyz", type: "vec3", tooltip: "The first three components." },
            { name: "x", type: "float", tooltip: "The first component." },
            { name: "y", type: "float", tooltip: "The second component." },
            { name: "z", type: "float", tooltip: "The third component." },
            { name: "xy", type: "vec2", tooltip: "The first two components." },
            { name: "yz", type: "vec2", tooltip: "The second and third components." },
            { name: "zw", type: "vec2", tooltip: "The last two components." },
        ],
        examples: ["Set the components to a colour and connect xyzw to FragColor."],
    };
    static varmodes = [
        "xyzw",
        "xyz",
        "x",
        "y",
        "z",
        "w",
        "xy",
        "yz",
        "zw",
    ];

    onPropertyChanged() {
        if (this.graph) {
            this.graph._version++;
        }
    }

    onGetCode(context) {
        if (!this.shader_destination) {
            return;
        }

        var props = this.properties;

        var varname = getShaderNodeVarName(this);
        var code =
            "vec4 " +
            varname +
            " = " +
            valueToGLSL([props.x, props.y, props.z, props.w]) +
            ";\n";

        for (let i = 0; i < LGraphShaderVec4.varmodes.length; ++i) {
            let varmode = LGraphShaderVec4.varmodes[i];
            let inlink = getInputLinkID(this, i);
            if (!inlink) continue;
            code += "	" + varname + "." + varmode + " = " + inlink + ";\n";
        }

        for (let i = 0; i < LGraphShaderVec4.varmodes.length; ++i) {
            let varmode = LGraphShaderVec4.varmodes[i];
            let outlink = getOutputLinkID(this, i);
            if (!outlink) continue;
            var type = GLSL_types_const[varmode.length - 1];
            code +=
                "	" +
                type +
                " " +
                outlink +
                " = " +
                varname +
                "." +
                varmode +
                ";\n";
            this.setOutputData(i, type);
        }
        context.addCode("code", code, this.shader_destination);
    }
}
registerShaderNode("const/vec4", LGraphShaderVec4);


class LGraphShaderFragColor {
    constructor() {
        this.addInput("color", LGShaders.ALL_TYPES);
        this.block_delete = true;
    }

    static title = "FragColor";
    static def = {
        display_name: "Shader Output Colour",
        description: "Set the colour of the pixel.",
        usage: "Connect the final value of the shader. A number gives a grey, and a vec3 gets full alpha. Every shader needs one. Use it inside a Shader Graph.",
        search_aliases: ["output", "pixel color", "fragment color"],
        inputs: [{ name: "color", type: "float,vec2,vec3,vec4", tooltip: "The colour of the pixel." }],
        outputs: [],
        examples: ["Connect rgba of Sampler2D to copy a texture."],
    };

    onGetCode(context) {
        var link_name = getInputLinkID(this, 0);
        if (!link_name) {
            return;
        }
        var type = this.getInputData(0);
        var code = varToTypeGLSL(link_name, type, "vec4");
        context.addCode("fs_code", "fragcolor = " + code + ";");
    }
}
registerShaderNode("output/fragcolor", LGraphShaderFragColor);


/*
function LGraphShaderDiscard()
{
    this.addInput("v","T");
    this.addInput("min","T");
    this.properties = { min_value: 0.0 };
    this.addWidget("number","min",0,{ step: 0.01, property: "min_value" });
}

LGraphShaderDiscard.title = "Discard";

LGraphShaderDiscard.prototype.onGetCode = function( context )
{
    if(!this.isOutputConnected(0))
        return;

    var inlink = getInputLinkID(this,0);
    var inlink1 = getInputLinkID(this,1);

    if(!inlink && !inlink1) //not connected
        return;
    context.addCode("code", return_type + " " + outlink + " = ( (" + inlink + " - "+minv+") / ("+ maxv+" - "+minv+") ) * ("+ maxv2+" - "+minv2+") + " + minv2 + ";", this.shader_destination );
    this.setOutputData( 0, return_type );
}

registerShaderNode( "output/discard", LGraphShaderDiscard );
*/


class LGraphShaderOperation {
    constructor() {
        this.addInput("A", LGShaders.ALL_TYPES);
        this.addInput("B", LGShaders.ALL_TYPES);
        this.addOutput("out", "");
        this.properties = {operation: "*"};
        this.addWidget("combo", "op.", this.properties.operation, {
            property: "operation",
            values: LGraphShaderOperation.operations,
        });
    }

    static title = "Operation";
    static def = {
        display_name: "Shader Operation",
        description: "An arithmetic operation between two values in the shader graph.",
        usage: "Choose the operation. Both values should have the same type, or one of them can be a float. Use it inside a Shader Graph.",
        search_aliases: ["add", "multiply", "shader math"],
        properties: {
            operation: { default: "*", description: "The operation between A and B." },
        },
        inputs: [
            { name: "A", type: "float,vec2,vec3,vec4", tooltip: "The first value." },
            { name: "B", type: "float,vec2,vec3,vec4", tooltip: "The second value." },
        ],
        outputs: [{ name: "out", type: "", tooltip: "The result." }],
        examples: ["Multiply a colour by 0.5 to darken it."],
    };
    static operations = ["+", "-", "*", "/"];

    getTitle() {
        if (this.flags.collapsed)
            return "A" + this.properties.operation + "B";
        else
            return "Operation";
    }

    onGetCode(context) {
        if (!this.shader_destination)
            return;

        if (!this.isOutputConnected(0))
            return;

        var inlinks = [];
        for (let i = 0; i < 3; ++i)
            inlinks.push({
                name: getInputLinkID(this, i),
                type: this.getInputData(i) || "float",
            });

        var outlink = getOutputLinkID(this, 0);
        if (!outlink)
            // not connected
            return;

        // func_desc
        var base_type = inlinks[0].type;
        var return_type = base_type;
        var op = this.properties.operation;

        var params = [];
        for (let i = 0; i < 2; ++i) {
            var param_code = inlinks[i].name;
            if (param_code == null) {
                // not plugged
                param_code = "(1.0)";
                inlinks[i].type = "float";
            }

            // convert
            if (inlinks[i].type != base_type) {
                if (inlinks[i].type == "float" && (op == "*" || op == "/")) {
                    // I find hard to create the opposite condition now, so I prefeer an else
                } else
                    param_code = convertVarToGLSLType(
                        param_code,
                        inlinks[i].type,
                        base_type,
                    );
            }
            params.push(param_code);
        }

        context.addCode(
            "code",
            return_type +
                " " +
                outlink +
                " = " +
                params[0] +
                op +
                params[1] +
                ";",
            this.shader_destination,
        );
        this.setOutputData(0, return_type);
    }
}
registerShaderNode("math/operation", LGraphShaderOperation);


class LGraphShaderFunc {
    static title = "Func";
    static def = {
        display_name: "Shader Function",
        description: "Apply a GLSL function to scalar or vector inputs.",
        usage: "Select a function to see its arguments. Unwired inputs use the defaults shown in the graph.",
        search_aliases: ["sin", "floor", "mix", "glsl function"],
        properties: {
            func: { default: "floor", type: "enum", values: ["radians", "degrees", "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "pow", "exp", "log", "exp2", "log2", "sqrt", "inversesqrt", "abs", "sign", "floor", "round", "ceil", "fract", "mod", "min", "max", "clamp", "mix", "step", "smoothstep", "length", "distance", "normalize", "dot", "cross", "reflect", "refract"], description: "The GLSL function." },
        },
        inputs: [{ name: "x", type: "float,vec2,vec3,vec4", tooltip: "The first argument of the function." }],
        outputs: [{ name: "out", type: "", tooltip: "The result." }],
        examples: ["Choose fract to keep the part of a number after the point."],
    };
    static preserveSlotIndices = true;

    constructor() {
        this.addOutput("out", "");
        this.addProperty("func", "floor", "enum", { values: GLSL_functions_name });
        this.addWidget("combo", "func", this.properties.func, {
            property: "func",
            values: GLSL_functions_name,
        });
        this._syncInputs();
    }

    _hasLegacyStepValue() {
        return this.properties.func === "step" && this.inputs?.[2]?.link != null;
    }

    _syncInputs(preserveLinks = false) {
        const name = this.properties.func;
        if (!Object.hasOwn(GLSL_functions, name)) return;
        const { params } = GLSL_functions[name];
        while (this.inputs?.length > params.length) {
            const index = this.inputs.length - 1;
            if (preserveLinks && this.inputs[index].link != null) break;
            this.removeInput(index);
        }
        for (const [index, param] of params.entries()) {
            const label = param.name + (param.value != null ? ` (${param.value})` : "");
            if (this.inputs?.[index]) this.inputs[index].name = label;
            else this.addInput(label, LGShaders.ALL_TYPES);
        }
        if (this._hasLegacyStepValue()) {
            this.inputs[1].name = "unused legacy input";
            this.inputs[2].name = "x";
        }
    }

    configure(info) {
        // Both property assignment and restored ports belong to the same hydration pass.
        this._configuringFunction = true;
        try {
            return LGraphNode.prototype.configure.call(this, info);
        } finally {
            this._configuringFunction = false;
            this._syncInputs(true);
        }
    }

    onPropertyChanged(name, value) {
        if (name !== "func") return;
        if (this._configuringFunction) return;
        if (!Object.hasOwn(GLSL_functions, value)) return false;
        this._syncInputs();
        if (this.graph) this.graph._version++;
    }

    getTitle() {
        return this.flags.collapsed ? this.properties.func : "Func";
    }

    onGetCode(context) {
        const output = getOutputLinkID(this, 0);
        if (!output || !this.shader_destination) return;
        const name = this.properties.func;
        if (!Object.hasOwn(GLSL_functions, name)) throw new Error(`Unsupported GLSL function: ${name}`);
        const { params, func, return_type: result } = GLSL_functions[name];
        const legacyStep = this._hasLegacyStepValue();
        const inputs = params.map((param, index) => {
            const slot = legacyStep && index === 1 ? 2 : index;
            return { code: getInputLinkID(this, slot), type: this.getInputData(slot) || "float", param };
        });
        const preferred = inputs[name === "step" || name === "smoothstep" ? params.length - 1 : 0];
        const genericType = (preferred?.code && preferred.type) ||
            inputs.find(input => input.code && input.param.type === "T")?.type || "float";
        const args = inputs.map(({ code, type, param }) => {
            const target = param.type === "T" ? genericType : param.type;
            if (!code) return target === "float" ? param.value ?? "1.0" : `${target}(${param.value ?? "1.0"})`;
            return varToTypeGLSL(code, type, target);
        });
        const resultType = result === "T" ? genericType : result;
        const functionName = name === "round" ? "lgRound" : func;
        if (name === "round") context.addFunction(functionName, LGraphShaderFunc.roundSource, this.shader_destination);
        context.addCode("code", `${resultType} ${output} = ${functionName}(${args.join(", ")});`, this.shader_destination);
        this.setOutputData(0, resultType);
    }

    static roundSource = GLSL_types_const.map(type =>
        `${type} lgRound(${type} v) { return floor(v + ${type}(0.5)); }`).join("\n");
}
registerShaderNode("math/func", LGraphShaderFunc);


class LGraphShaderSnippet {
    constructor() {
        this.addInput("A", LGShaders.ALL_TYPES);
        this.addInput("B", LGShaders.ALL_TYPES);
        this.addOutput("C", "vec4");
        this.properties = {
            code: "C = A+B",
            type: "vec4",
        };
        this.addWidget("text", "code", this.properties.code, {property: "code"});
        this.addWidget("combo", "type", this.properties.type, {
            values: ["float", "vec2", "vec3", "vec4"],
            property: "type",
        });
    }

    static title = "Snippet";
    static def = {
        display_name: "Shader Snippet",
        description: "Runs a short GLSL expression on inputs A and B and writes C.",
        usage: "Write a GLSL statement that sets C, and choose the type of C. A and B are 1.0 while not connected. Use it inside a Shader Graph.",
        search_aliases: ["glsl code", "custom shader"],
        properties: {
            code: { default: "C = A+B", description: "The GLSL code." },
            type: { default: "vec4", description: "The type of C." },
        },
        inputs: [
            { name: "A", type: "float,vec2,vec3,vec4", tooltip: "The first value." },
            { name: "B", type: "float,vec2,vec3,vec4", tooltip: "The second value." },
        ],
        outputs: [{ name: "C", type: "vec4", tooltip: "The value of C." }],
        examples: ["The code C = A * A squares the input."],
    };

    onPropertyChanged(name, value) {
        if (this.graph)
            this.graph._version++;

        if (name == "type" && this.outputs[0].type != value) {
            this.disconnectOutput(0);
            this.outputs[0].type = value;
        }
    }

    getTitle() {
        if (this.flags.collapsed)
            return this.properties.code;
        else
            return "Snippet";
    }

    onGetCode(context) {
        if (!this.shader_destination || !this.isOutputConnected(0))
            return;

        var inlinkA = getInputLinkID(this, 0);
        if (!inlinkA)
            inlinkA = "1.0";
        var inlinkB = getInputLinkID(this, 1);
        if (!inlinkB)
            inlinkB = "1.0";
        var outlink = getOutputLinkID(this, 0);
        if (!outlink)
            // not connected
            return;

        var inA_type = this.getInputData(0) || "float";
        var inB_type = this.getInputData(1) || "float";
        var return_type = this.properties.type;

        // cannot resolve input
        if (inA_type == "T" || inB_type == "T") {
            return null;
        }

        var funcname = "funcSnippet" + this.id;

        var func_code =
            "\n" +
            return_type +
            " " +
            funcname +
            "( " +
            inA_type +
            " A, " +
            inB_type +
            " B) {\n";
        func_code += "	" + return_type + " C = " + return_type + "(0.0);\n";
        func_code += "	" + this.properties.code + ";\n";
        func_code += "	return C;\n}\n";

        context.addCode("functions", func_code, this.shader_destination);
        context.addCode(
            "code",
            return_type +
                " " +
                outlink +
                " = " +
                funcname +
                "(" +
                inlinkA +
                "," +
                inlinkB +
                ");",
            this.shader_destination,
        );

        this.setOutputData(0, return_type);
    }
}
registerShaderNode("utils/snippet", LGraphShaderSnippet);


class LGraphShaderRand {
    constructor() {
        this.addOutput("out", "float");
    }

    static title = "Rand";
    static def = {
        display_name: "Shader Random",
        description: "A random number that changes on every draw.",
        usage: "All pixels of one draw get the same number, from 0 to 1. Use Shader Noise for a value that differs per pixel. Use it inside a Shader Graph.",
        search_aliases: ["random", "flicker"],
        inputs: [],
        outputs: [{ name: "out", type: "float", tooltip: "The random number." }],
        examples: ["Multiply a colour by it for a flickering light."],
    };

    onGetCode(context) {
        if (!this.shader_destination || !this.isOutputConnected(0))
            return;

        var outlink = getOutputLinkID(this, 0);

        context.addUniform("u_rand" + this.id, "float", function () {
            return Math.random();
        });
        context.addCode(
            "code",
            "float " + outlink + " = u_rand" + this.id + ";",
            this.shader_destination,
        );
        this.setOutputData(0, "float");
    }
}
registerShaderNode("input/rand", LGraphShaderRand);


// noise
// https://gist.github.com/patriciogonzalezvivo/670c22f3966e662d2f83
class LGraphShaderNoise {
    constructor() {
        this.addInput("out", LGShaders.ALL_TYPES);
        this.addInput("scale", "float");
        this.addOutput("out", "float");
        this.properties = {
            type: "noise",
            scale: 1,
        };
        this.addWidget("combo", "type", this.properties.type, {
            property: "type",
            values: LGraphShaderNoise.NOISE_TYPES,
        });
        this.addWidget("number", "scale", this.properties.scale, {property: "scale"});
    }

    static NOISE_TYPES = ["noise", "rand"];

    static title = "noise";
    static def = {
        display_name: "Shader Noise",
        description: "A smooth noise value for each position.",
        usage: "The first input is the position, by default that of the pixel. A larger scale gives a finer pattern. The type setting is saved but does not change the result. Use it inside a Shader Graph.",
        search_aliases: ["simplex noise", "random pattern"],
        properties: {
            type: { default: "noise", description: "Saved for old graphs. Both choices give simplex noise." },
            scale: { default: 1, description: "How fine the pattern is." },
        },
        inputs: [
            { name: "out", type: "float,vec2,vec3,vec4", tooltip: "The position to sample." },
            { name: "scale", type: "float", tooltip: "How fine the pattern is. The shader uses the setting instead of this input." },
        ],
        outputs: [{ name: "out", type: "float", tooltip: "The noise." }],
        examples: ["A scale of 10 gives about ten blobs across the texture."],
    };

    onGetCode(context) {
        if (!this.shader_destination || !this.isOutputConnected(0))
            return;

        var inlink = getInputLinkID(this, 0);
        var outlink = getOutputLinkID(this, 0);

        var intype = this.getInputData(0);
        if (!inlink) {
            intype = "vec2";
            inlink = context.buffer_names.uvs;
        }

        context.addFunction("noise", LGraphShaderNoise.shader_functions);
        context.addUniform(
            "u_noise_scale" + this.id,
            "float",
            this.properties.scale,
        );
        if (intype == "float")
            context.addCode(
                "code",
                "float " +
                    outlink +
                    " = snoise( vec2(" +
                    inlink +
                    ") * u_noise_scale" +
                    this.id +
                    ");",
                this.shader_destination,
            );
        else if (intype == "vec2" || intype == "vec3")
            context.addCode(
                "code",
                "float " +
                    outlink +
                    " = snoise(" +
                    inlink +
                    " * u_noise_scale" +
                    this.id +
                    ");",
                this.shader_destination,
            );
        else if (intype == "vec4")
            context.addCode(
                "code",
                "float " +
                    outlink +
                    " = snoise(" +
                    inlink +
                    ".xyz * u_noise_scale" +
                    this.id +
                    ");",
                this.shader_destination,
            );
        this.setOutputData(0, "float");
    }

    static shader_functions = `
        vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }

        float snoise(vec2 v) {
            const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
            vec2 i = floor(v + dot(v, C.yy));
            vec2 x0 = v - i + dot(i, C.xx);
            vec2 i1;
            i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
            vec4 x12 = x0.xyxy + C.xxzz;
            x12.xy -= i1;
            i = mod(i, 289.0);
            vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
            vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
            m = m * m ;
            m = m * m ;
            vec3 x = 2.0 * fract(p * C.www) - 1.0;
            vec3 h = abs(x) - 0.5;
            vec3 ox = floor(x + 0.5);
            vec3 a0 = x - ox;
            m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
            vec3 g;
            g.x = a0.x  * x0.x + h.x  * x0.y;
            g.yz = a0.yz * x12.xz + h.yz * x12.yw;
            return 130.0 * dot(m, g);
        }

        vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }

        vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

        float snoise(vec3 v) {
            const vec2 C = vec2(1.0/6.0, 1.0/3.0);
            const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

            vec3 i  = floor(v + dot(v, C.yyy));
            vec3 x0 = v - i + dot(i, C.xxx);

            vec3 g = step(x0.yzx, x0.xyz);
            vec3 l = 1.0 - g;
            vec3 i1 = min(g.xyz, l.zxy);
            vec3 i2 = max(g.xyz, l.zxy);

            vec3 x1 = x0 - i1 + 1.0 * C.xxx;
            vec3 x2 = x0 - i2 + 2.0 * C.xxx;
            vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;

            i = mod(i, 289.0);
            vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));

            float n_ = 1.0 / 7.0;
            vec3 ns = n_ * D.wyz - D.xzx;

            vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

            vec4 x_ = floor(j * ns.z);
            vec4 y_ = floor(j - 7.0 * x_);
            
            vec4 x = x_ * ns.x + ns.yyyy;
            vec4 y = y_ * ns.x + ns.yyyy;
            vec4 h = 1.0 - abs(x) - abs(y);
            
            vec4 b0 = vec4(x.xy, y.xy);
            vec4 b1 = vec4(x.zw, y.zw);
            
            vec4 s0 = floor(b0) * 2.0 + 1.0;
            vec4 s1 = floor(b1) * 2.0 + 1.0;
            vec4 sh = -step(h, vec4(0.0));
            
            vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
            vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
            
            vec3 p0 = vec3(a0.xy, h.x);
            vec3 p1 = vec3(a0.zw, h.y);
            vec3 p2 = vec3(a1.xy, h.z);
            vec3 p3 = vec3(a1.zw, h.w);
            
            vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
            p0 *= norm.x;
            p1 *= norm.y;
            p2 *= norm.z;
            p3 *= norm.w;
            
            vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
            m = m * m;
            
            return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
        }

        vec3 hash3(vec2 p) {
            vec3 q = vec3(dot(p, vec2(127.1, 311.7)),
                        dot(p, vec2(269.5, 183.3)),
                        dot(p, vec2(419.2, 371.9)));
            return fract(sin(q) * 43758.5453);
        }

        vec4 hash4(vec3 p) {
            vec4 q = vec4(dot(p, vec3(127.1, 311.7, 257.3)),
                        dot(p, vec3(269.5, 183.3, 335.1)),
                        dot(p, vec3(314.5, 235.1, 467.3)),
                        dot(p, vec3(419.2, 371.9, 114.9)));
            return fract(sin(q) * 43758.5453);
        }

        float iqnoise(in vec2 x, float u, float v) {
            vec2 p = floor(x);
            vec2 f = fract(x);
            
            float k = 1.0 + 63.0 * pow(1.0 - v, 4.0);
            
            float va = 0.0;
            float wt = 0.0;
            for (int j = -2; j <= 2; j++)
                for (int i = -2; i <= 2; i++) {
                    vec2 g = vec2(float(i), float(j));
                    vec3 o = hash3(p + g) * vec3(u, u, 1.0);
                    vec2 r = g - f + o.xy;
                    float d = dot(r, r);
                    float ww = pow(1.0 - smoothstep(0.0, 1.414, sqrt(d)), k);
                    va += o.z * ww;
                    wt += ww;
                }
            
            return va / wt;
        }
    `;
}
registerShaderNode("math/noise", LGraphShaderNoise);


class LGraphShaderTime {
    constructor() {
        this.addOutput("out", "float");
    }

    static title = "Time";
    static def = {
        display_name: "Shader Time",
        description: "The time in seconds, for animated shaders.",
        usage: "It counts from when the page opened and keeps running. Use it inside a Shader Graph.",
        search_aliases: ["animate", "clock"],
        inputs: [],
        outputs: [{ name: "out", type: "float", tooltip: "The time in seconds." }],
        examples: ["Connect it to Shader Function with sin for a value that moves up and down."],
    };

    onGetCode(context) {
        if (!this.shader_destination || !this.isOutputConnected(0))
            return;

        var outlink = getOutputLinkID(this, 0);

        context.addUniform("u_time" + this.id, "float", function () {
            return performance.now() * 0.001;
        });
        context.addCode(
            "code",
            "float " + outlink + " = u_time" + this.id + ";",
            this.shader_destination,
        );
        this.setOutputData(0, "float");
    }
}
registerShaderNode("input/time", LGraphShaderTime);


class LGraphShaderDither {
    constructor() {
        this.addInput("in", "T");
        this.addOutput("out", "float");
    }

    static title = "Dither";
    static def = {
        display_name: "Shader Dither",
        description: "Turn a grey value into a pattern of black and white pixels.",
        usage: "Connect a value from 0 to 1. The result is 0 or 1, in an 8 by 8 pattern that looks grey from a distance. Use it inside a Shader Graph.",
        search_aliases: ["bayer", "halftone", "pattern"],
        inputs: [{ name: "in", type: "T", tooltip: "The value, from 0 to 1." }],
        outputs: [{ name: "out", type: "float", tooltip: "0 or 1." }],
        examples: ["A value of 0.5 gives a checked pattern."],
    };

    onGetCode(context) {
        if (!this.shader_destination || !this.isOutputConnected(0))
            return;

        var inlink = getInputLinkID(this, 0);
        var return_type = "float";
        var outlink = getOutputLinkID(this, 0);
        var intype = this.getInputData(0);
        inlink = varToTypeGLSL(inlink, intype, "float");
        context.addFunction("dither8x8", LGraphShaderDither.dither_func);
        context.addCode(
            "code",
            return_type + " " + outlink + " = dither8x8(" + inlink + ");",
            this.shader_destination,
        );
        this.setOutputData(0, return_type);
    }

    static dither_values = [
        0.515625, 0.140625, 0.640625, 0.046875, 0.546875, 0.171875, 0.671875,
        0.765625, 0.265625, 0.890625, 0.390625, 0.796875, 0.296875, 0.921875,
        0.421875, 0.203125, 0.703125, 0.078125, 0.578125, 0.234375, 0.734375,
        0.109375, 0.609375, 0.953125, 0.453125, 0.828125, 0.328125, 0.984375,
        0.484375, 0.859375, 0.359375, 0.0625, 0.5625, 0.1875, 0.6875, 0.03125,
        0.53125, 0.15625, 0.65625, 0.8125, 0.3125, 0.9375, 0.4375, 0.78125,
        0.28125, 0.90625, 0.40625, 0.25, 0.75, 0.125, 0.625, 0.21875, 0.71875,
        0.09375, 0.59375, 1.0001, 0.5, 0.875, 0.375, 0.96875, 0.46875, 0.84375,
        0.34375,
    ];

    static dither_func = `
        float dither8x8(float brightness) {
            vec2 position = vec2(0.0);
            #ifdef FRAGMENT
            position = gl_FragCoord.xy;
            #endif
            int x = int(mod(position.x, 8.0));
            int y = int(mod(position.y, 8.0));
            int index = x + y * 8;
            float limit = 0.0;
            if (x < 8) {
                if (index == 0) limit = 0.015625;
                // Add more conditions or code here if needed
                // Example: if (condition) { ... }
            }
            ${LGraphShaderDither.dither_values.map((v, i) => `else if (index == ${i + 1}) limit = ${v};`).join("\n")}
            return brightness < limit ? 0.0 : 1.0;
        }
    `;
}
registerShaderNode("math/dither", LGraphShaderDither);


class LGraphShaderRemap {
    constructor() {
        this.addInput("", LGShaders.ALL_TYPES);
        this.addOutput("", "");
        this.properties = {
            min_value: 0,
            max_value: 1,
            min_value2: 0,
            max_value2: 1,
        };
        this.addWidget("number", "min", 0, {
            step: 0.1,
            property: "min_value",
        });
        this.addWidget("number", "max", 1, {
            step: 0.1,
            property: "max_value",
        });
        this.addWidget("number", "min2", 0, {
            step: 0.1,
            property: "min_value2",
        });
        this.addWidget("number", "max2", 1, {
            step: 0.1,
            property: "max_value2",
        });
    }

    static title = "Remap";
    static def = {
        display_name: "Shader Remap",
        description: "Remaps a value from one range to another in the shader graph.",
        usage: "Set the range of the input and the range of the result. Values outside are not limited. Use it inside a Shader Graph.",
        search_aliases: ["map range", "scale range"],
        properties: {
            min_value: { default: 0, description: "The low end of the input range." },
            max_value: { default: 1, description: "The high end of the input range." },
            min_value2: { default: 0, description: "The low end of the result range." },
            max_value2: { default: 1, description: "The high end of the result range." },
        },
        inputs: [{ name: "", type: "float,vec2,vec3,vec4", tooltip: "The value to map." }],
        outputs: [{ name: "", type: "", tooltip: "The value in the new range." }],
        examples: ["Map -1 to 1 onto 0 to 1 to show a sine wave as a brightness."],
    };

    onPropertyChanged() {
        if (this.graph)
            this.graph._version++;
    }

    onConnectionsChange() {
        var return_type = this.getInputDataType(0);
        this.outputs[0].type = return_type || "T";
    }

    onGetCode(context) {
        if (!this.shader_destination || !this.isOutputConnected(0))
            return;

        var inlink = getInputLinkID(this, 0);
        var outlink = getOutputLinkID(this, 0);
        if (!inlink && !outlink)
            // not connected
            return;

        var return_type = this.getInputDataType(0);
        this.outputs[0].type = return_type;
        if (return_type == "T") {
            LiteGraph.logDiagnostic("warn", "shader::math/remap", "node type is T and cannot be resolved");
            return;
        }

        if (!inlink) {
            context.addCode(
                "code",
                "	" +
                    return_type +
                    " " +
                    outlink +
                    " = " +
                    return_type +
                    "(0.0);\n",
            );
            return;
        }

        var minv = valueToGLSL(this.properties.min_value);
        var maxv = valueToGLSL(this.properties.max_value);
        var minv2 = valueToGLSL(this.properties.min_value2);
        var maxv2 = valueToGLSL(this.properties.max_value2);

        context.addCode(
            "code",
            `${return_type} ${outlink} = ( (${inlink} - ${minv}) / (${maxv} - ${minv}) ) * (${maxv2} - ${minv2}) + ${minv2};`,
            this.shader_destination,
        );

        this.setOutputData(0, return_type);
    }
}
registerShaderNode("math/remap", LGraphShaderRemap);

// registered last: its constructor builds a subgraph out of the shader:: nodes above
LiteGraph.registerNodeType("texture/shaderGraph", LGraphShaderGraph);

LGraphTexture.guardRegisteredWebGLNodes();

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities(["shader::", "texture/"], ["browser", "webgl"]);

LiteGraph.packs.close("litegraph/glshaders");
