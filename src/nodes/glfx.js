import { LiteGraph } from "../litegraph.js";
import { LGraphTexture } from "./gltextures.js";
import { GL } from "../../vendor/litegl.js";
// `gl` is the global WebGL context that litegl's GL.create sets (the bundles use it the same way)

// built-in pack: node types registered below belong to "litegraph/glfx" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/glfx", version: LiteGraph.VERSION, title: "WebGL effects", description: "WebGL post effects for lens distortion, bokeh, vignetting and common color and pixel filters.", tags: ["webgl", "effect", "image"], tier: "specialist", builtin: true });

// Works with Litegl.js to create WebGL nodes

// Invalid wire values use a finite shader default while the authored property stays intact.
function effectParameter(node, property) {
    const value = node.getInputOrProperty(node.constructor.inputProperties[property], property);
    return Number.isFinite(value) ? value : 1;
}

// Texture Lens
class LGraphFXLens {
    static inputProperties = { aberration: "Aberration", distortion: "Distortion", blur: "Blur" };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addInput("Aberration", "number");
        this.addInput("Distortion", "number");
        this.addInput("Blur", "number");
        this.addOutput("Texture", "Texture");
        this.properties = {
            aberration: 1.0,
            distortion: 1.0,
            blur: 1.0,
            precision: LGraphTexture.DEFAULT,
        };

        if (LGraphTexture.hasWebGL()) LGraphFXLens.initShader();
    }

    static initShader() {
        if (LGraphFXLens._shader) return;
        LGraphFXLens._shader = new GL.Shader(
            GL.Shader.SCREEN_VERTEX_SHADER,
            LGraphFXLens.pixel_shader,
        );
    }

    static title = "Lens";
    static def = {
        display_name: "Lens Distortion",
        description: "Apply lens distortion, chromatic aberration and blur to a texture.",
        usage: "Set or wire the three amounts. A value of 0 turns that part off.",
        search_aliases: ["chromatic aberration", "barrel distortion"],
        properties: {
            aberration: { default: 1, description: "How far the colours split." },
            distortion: { default: 1, description: "How far the picture bends." },
            blur: { default: 1, description: "How strong the blur is." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "The texture to change." },
            { name: "Aberration", type: "number", property: "aberration", widget: false, tooltip: "How far the colours split." },
            { name: "Distortion", type: "number", property: "distortion", widget: false, tooltip: "How far the picture bends." },
            { name: "Blur", type: "number", property: "blur", widget: false, tooltip: "How strong the blur is." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Raise only aberration for coloured edges without a bend."],
    };
    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    onExecute() {
        var tex = this.getInputData(0);
        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        if (!tex) {
            this.setOutputData(0, null);
            return;
        }

        this._tex = LGraphTexture.getTargetTexture(
            tex,
            this._tex,
            this.properties.precision === LGraphTexture.REUSE ? LGraphTexture.DEFAULT : this.properties.precision,
        );

        const aberration = effectParameter(this, "aberration");

        const distortion = effectParameter(this, "distortion");

        const blur = effectParameter(this, "blur");

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        var mesh = GL.Mesh.getScreenQuad();
        var shader = LGraphFXLens._shader;
        // var camera = LS.Renderer._current_camera;

        LGraphTexture._drawToTexture(this._tex, [tex], function () {
            tex.bind(0);
            shader
                .uniforms({
                    u_texture: 0,
                    u_aberration: aberration,
                    u_distortion: distortion,
                    u_blur: blur,
                })
                .draw(mesh);
        });

        this.setOutputData(0, this._tex);
    }

    static pixel_shader = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform vec2 u_camera_planes;
        uniform float u_aberration;
        uniform float u_distortion;
        uniform float u_blur;
        
        void main() {
            vec2 coord = v_coord;
            float dist = distance(vec2(0.5), coord);
            vec2 dist_coord = coord - vec2(0.5);
            float percent = 1.0 + ((0.5 - dist) / 0.5) * u_distortion;
            dist_coord *= percent;
            coord = dist_coord + vec2(0.5);
            vec4 color = texture2D(u_texture, coord, u_blur * dist);
            color.r = texture2D(u_texture, vec2(0.5) + dist_coord * (1.0 + 0.01 * u_aberration), u_blur * dist).r;
            color.b = texture2D(u_texture, vec2(0.5) + dist_coord * (1.0 - 0.01 * u_aberration), u_blur * dist).b;
            gl_FragColor = color;
        }
    `;

/*
    float normalized_tunable_sigmoid(float xs, float k)\n\
    {\n\
        xs = xs * 2.0 - 1.0;\n\
        float signx = sign(xs);\n\
        float absx = abs(xs);\n\
        return signx * ((-k - 1.0)*absx)/(2.0*(-2.0*k*absx+k-1.0)) + 0.5;\n\
    }\n\
*/
}
LiteGraph.registerNodeType("fx/lens", LGraphFXLens);

/* not working yet
function LGraphDepthOfField()
{
this.addInput("Color","Texture");
this.addInput("Linear Depth","Texture");
this.addInput("Camera","camera");
this.addOutput("Texture","Texture");
this.properties = { high_precision: false };
}

LGraphDepthOfField.title = "Depth Of Field";
LGraphDepthOfField.desc = "Applies a depth of field effect";

LGraphDepthOfField.prototype.onExecute = function()
{
var tex = this.getInputData(0);
var depth = this.getInputData(1);
var camera = this.getInputData(2);

if(!tex || !depth || !camera)
{
    this.setOutputData(0, tex);
    return;
}

var precision = gl.UNSIGNED_BYTE;
if(this.properties.high_precision)
    precision = gl.half_float_ext ? gl.HALF_FLOAT_OES : gl.FLOAT;
if(!this._temp_texture || this._temp_texture.type != precision ||
    this._temp_texture.width != tex.width || this._temp_texture.height != tex.height)
    this._temp_texture = new GL.Texture( tex.width, tex.height, { type: precision, format: gl.RGBA, filter: gl.LINEAR });

var shader = LGraphDepthOfField._shader = new GL.Shader( GL.Shader.SCREEN_VERTEX_SHADER, LGraphDepthOfField._pixel_shader );

var screen_mesh = GL.Mesh.getScreenQuad();

gl.disable( gl.DEPTH_TEST );
gl.disable( gl.BLEND );

var camera_position = camera.getEye();
var focus_point = camera.getCenter();
var distance = vec3.distance( camera_position, focus_point );
var far = camera.far;
var focus_range = distance * 0.5;

this._temp_texture.drawTo( function() {
    tex.bind(0);
    depth.bind(1);
    shader.uniforms({u_texture:0, u_depth_texture:1, u_resolution: [1/tex.width, 1/tex.height], u_far: far, u_focus_point: distance, u_focus_scale: focus_range }).draw(screen_mesh);
});

this.setOutputData(0, this._temp_texture);
}

//from http://tuxedolabs.blogspot.com.es/2018/05/bokeh-depth-of-field-in-single-pass.html
LGraphDepthOfField._pixel_shader = "\n\
precision highp float;\n\
varying vec2 v_coord;\n\
uniform sampler2D u_texture; //Image to be processed\n\
uniform sampler2D u_depth_texture; //Linear depth, where 1.0 == far plane\n\
uniform vec2 u_iresolution; //The size of a pixel: vec2(1.0/width, 1.0/height)\n\
uniform float u_far; // Far plane\n\
uniform float u_focus_point;\n\
uniform float u_focus_scale;\n\
\n\
const float GOLDEN_ANGLE = 2.39996323;\n\
const float MAX_BLUR_SIZE = 20.0;\n\
const float RAD_SCALE = 0.5; // Smaller = nicer blur, larger = faster\n\
\n\
float getBlurSize(float depth, float focusPoint, float focusScale)\n\
{\n\
    float coc = LiteGraph.clamp((1.0 / focusPoint - 1.0 / depth)*focusScale, -1.0, 1.0);\n\
    return abs(coc) * MAX_BLUR_SIZE;\n\
}\n\
\n\
vec3 depthOfField(vec2 texCoord, float focusPoint, float focusScale)\n\
{\n\
    float centerDepth = texture2D(u_depth_texture, texCoord).r * u_far;\n\
    float centerSize = getBlurSize(centerDepth, focusPoint, focusScale);\n\
    vec3 color = texture2D(u_texture, v_coord).rgb;\n\
    float tot = 1.0;\n\
\n\
    float radius = RAD_SCALE;\n\
    for (float ang = 0.0; ang < 100.0; ang += GOLDEN_ANGLE)\n\
    {\n\
    vec2 tc = texCoord + vec2(cos(ang), sin(ang)) * u_iresolution * radius;\n\
    \n\
    vec3 sampleColor = texture2D(u_texture, tc).rgb;\n\
    float sampleDepth = texture2D(u_depth_texture, tc).r * u_far;\n\
    float sampleSize = getBlurSize( sampleDepth, focusPoint, focusScale );\n\
    if (sampleDepth > centerDepth)\n\
    sampleSize = LiteGraph.clamp(sampleSize, 0.0, centerSize*2.0);\n\
    \n\
    float m = smoothstep(radius-0.5, radius+0.5, sampleSize);\n\
    color += mix(color/tot, sampleColor, m);\n\
    tot += 1.0;\n\
    radius += RAD_SCALE/radius;\n\
    if(radius>=MAX_BLUR_SIZE)\n\
        return color / tot;\n\
    }\n\
    return color / tot;\n\
}\n\
void main()\n\
{\n\
    gl_FragColor = vec4( depthOfField( v_coord, u_focus_point, u_focus_scale ), 1.0 );\n\
    //gl_FragColor = vec4( texture2D(u_depth_texture, v_coord).r );\n\
}\n\
";

LiteGraph.registerNodeType("fx/DOF", LGraphDepthOfField );
*/

//* ******************************************************

class LGraphFXBokeh {
    static inputProperties = { threshold: "Threshold" };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addInput("Blurred", "Texture");
        this.addInput("Mask", "Texture");
        this.addInput("Threshold", "number");
        this.addOutput("Texture", "Texture");
        this.properties = {
            shape: "",
            size: 10,
            alpha: 1.0,
            threshold: 1.0,
            high_precision: false,
        };
    }

    static title = "Bokeh";
    static def = {
        display_name: "Bokeh",
        description: "Blend a blurred texture through a mask and add shaped highlights.",
        usage: "Connect the image and mask. Choose a shape asset or connect Shape. Blurred defaults to the input image.",
        search_aliases: ["depth of field", "lens blur", "out of focus"],
        properties: {
            shape: { default: "", description: "The name of the shape texture. Without one the picture passes through." },
            size: { default: 10, description: "The size of the shapes." },
            alpha: { default: 1, description: "How strong the shapes are." },
            threshold: { default: 1, description: "How bright a point must be to become a shape." },
            high_precision: { default: false, description: "Use a more precise number format." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "The sharp picture." },
            { name: "Blurred", type: "Texture", tooltip: "A blurred version of it." },
            { name: "Mask", type: "Texture", tooltip: "Where to blur: bright parts are out of focus." },
            { name: "Threshold", type: "number", property: "threshold", widget: false, tooltip: "How bright a point must be to become a shape." },
            { name: "Shape", type: "Texture", optional: true, tooltip: "The picture of the shape." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Connect Depth Range to Mask and Blur Texture to Blurred to blur the background."],
    };
    static widgets_info = { shape: { widget: "texture" } };

    onExecute() {
        if (!this.isOutputConnected(0)) return;
        var tex = this.getInputData(0);
        var mask_tex = this.getInputData(2);
        if (!tex || !mask_tex) {
            this.setOutputData(0, tex || null);
            return;
        }
        const shapeSlot = this.findInputSlot("Shape");
        const shape_tex = shapeSlot >= 0 && this.isInputConnected(shapeSlot) ? this.getInputData(shapeSlot) :
            this.properties.shape && LGraphTexture.getTexture(this.properties.shape);
        if (!shape_tex || shape_tex.texture_type !== gl.TEXTURE_2D) {
            this.setOutputData(0, tex);
            return;
        }
        var blurred_tex = this.getInputData(1) || tex;
        const threshold = effectParameter(this, "threshold");

        var precision = gl.UNSIGNED_BYTE;
        if (this.properties.high_precision) {
            if (gl.webgl_version > 1 && gl.getExtension("EXT_color_buffer_float")) precision = gl.HALF_FLOAT;
            else if (gl.getExtension("EXT_color_buffer_half_float") && gl.getExtension("OES_texture_half_float")) {
                precision = GL.HALF_FLOAT_OES;
            }
        }
        var first_shader = LGraphFXBokeh._first_shader;
        if (!first_shader) {
            first_shader = LGraphFXBokeh._first_shader = new GL.Shader(
                GL.Shader.SCREEN_VERTEX_SHADER,
                LGraphFXBokeh._first_pixel_shader,
            );
        }

        var second_shader = LGraphFXBokeh._second_shader;
        if (!second_shader) {
            second_shader = LGraphFXBokeh._second_shader = new GL.Shader(
                LGraphFXBokeh._second_vertex_shader,
                LGraphFXBokeh._second_pixel_shader,
            );
        }

        var points_mesh = this._points_mesh;
        if (
            !points_mesh ||
            points_mesh._width != tex.width ||
            points_mesh._height != tex.height ||
            points_mesh._spacing != 2
        ) {
            points_mesh = this.createPointsMesh(tex.width, tex.height, 2);
        }

        var screen_mesh = GL.Mesh.getScreenQuad();

        var point_size = Math.max(1, Number.isFinite(this.properties.size) ? this.properties.size : 10);
        var alpha = Number.isFinite(this.properties.alpha) ? this.properties.alpha : 1;
        var blend = gl.isEnabled(gl.BLEND);
        var depth = gl.isEnabled(gl.DEPTH_TEST);
        var blendParams = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map(function(p) { return gl.getParameter(p); });
        var blendEquations = [gl.getParameter(gl.BLEND_EQUATION_RGB), gl.getParameter(gl.BLEND_EQUATION_ALPHA)];

        const previous = this._temp_texture;
        const replaceTarget = !previous || previous.type !== precision ||
            previous.width !== tex.width || previous.height !== tex.height;
        const target = replaceTarget ? new GL.Texture(tex.width, tex.height, {
            type: precision,
            format: gl.RGBA,
            filter: gl.LINEAR,
        }) : previous;

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        try {
            LGraphTexture._drawToTexture(target, [tex, blurred_tex, mask_tex, shape_tex], function () {
                tex.bind(0);
                blurred_tex.bind(1);
                mask_tex.bind(2);
                first_shader.uniforms({u_texture: 0, u_texture_blur: 1, u_mask: 2}).draw(screen_mesh);
                if (alpha === 0) return;
                gl.enable(gl.BLEND);
                gl.blendEquation(gl.FUNC_ADD);
                gl.blendFunc(gl.ONE, gl.ONE);
                shape_tex.bind(3);
                second_shader.uniforms({
                    u_texture: 0, u_mask: 2, u_shape: 3, u_alpha: alpha, u_threshold: threshold,
                    u_pointSize: point_size, u_itexsize: [1 / tex.width, 1 / tex.height]
                }).draw(points_mesh, gl.POINTS);
            });
        } catch (error) {
            if (replaceTarget) target.delete();
            throw error;
        } finally {
            gl.blendEquationSeparate.apply(gl, blendEquations);
            gl.blendFuncSeparate.apply(gl, blendParams);
            if (!blend) gl.disable(gl.BLEND);
            else gl.enable(gl.BLEND);
            if (depth) gl.enable(gl.DEPTH_TEST);
        }

        this._temp_texture = target;
        this.setOutputData(0, target);
        if (replaceTarget) previous?.delete();
    }

    onGetInputs() {
        return [["Shape", "Texture"]];
    }

    onRemoved() {
        if (this._temp_texture) this._temp_texture.delete();
        if (this._points_mesh) this._points_mesh.delete();
        this._temp_texture = this._points_mesh = null;
    }

    createPointsMesh(width, height, spacing) {
        var nwidth = Math.round(width / spacing);
        var nheight = Math.round(height / spacing);

        var vertices = new Float32Array(nwidth * nheight * 2);

        var ny = -1;
        var dx = (2 / width) * spacing;
        var dy = (2 / height) * spacing;
        for (var y = 0; y < nheight; ++y) {
            var nx = -1;
            for (var x = 0; x < nwidth; ++x) {
                var pos = y * nwidth * 2 + x * 2;
                vertices[pos] = nx;
                vertices[pos + 1] = ny;
                nx += dx;
            }
            ny += dy;
        }

        if (this._points_mesh) this._points_mesh.delete();
        this._points_mesh = GL.Mesh.load({ vertices2D: vertices });
        this._points_mesh._width = width;
        this._points_mesh._height = height;
        this._points_mesh._spacing = spacing;

        return this._points_mesh;
    }

    /*
    LGraphTextureBokeh._pixel_shader = "precision highp float;\n\
            varying vec2 a_coord;\n\
            uniform sampler2D u_texture;\n\
            uniform sampler2D u_shape;\n\
            \n\
            void main() {\n\
                vec4 color = texture2D( u_texture, gl_PointCoord );\n\
                color *= v_color * u_alpha;\n\
                gl_FragColor = color;\n\
            }\n";
    */

    static _first_pixel_shader = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform sampler2D u_texture_blur;
        uniform sampler2D u_mask;

        void main() {
            vec4 color = texture2D(u_texture, v_coord);
            vec4 blurred_color = texture2D(u_texture_blur, v_coord);
            float mask = texture2D(u_mask, v_coord).x;
            gl_FragColor = mix(color, blurred_color, mask);
        }
    `;


    static _second_vertex_shader = `
        precision highp float;
        attribute vec2 a_vertex2D;
        varying vec4 v_color;
        uniform sampler2D u_texture;
        uniform sampler2D u_mask;
        uniform vec2 u_itexsize;
        uniform float u_pointSize;
        uniform float u_threshold;
        
        void main() {
            vec2 coord = a_vertex2D * 0.5 + 0.5;
            v_color = texture2D(u_texture, coord);
            v_color += texture2D(u_texture, coord + vec2(u_itexsize.x, 0.0));
            v_color += texture2D(u_texture, coord + vec2(0.0, u_itexsize.y));
            v_color += texture2D(u_texture, coord + u_itexsize);
            v_color *= 0.25;
            float mask = texture2D(u_mask, coord).x;
            float luminance = length(v_color) * mask;
            // luminance /= (u_pointSize * u_pointSize) * 0.01;
            luminance -= u_threshold;
            if (luminance < 0.0) {
                gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);
                return;
            }
            gl_PointSize = u_pointSize;
            gl_Position = vec4(a_vertex2D, 0.0, 1.0);
        }
    `;


    static _second_pixel_shader = `
        precision highp float;
        varying vec4 v_color;
        uniform sampler2D u_shape;
        uniform float u_alpha;
        
        void main() {
            vec4 color = texture2D(u_shape, gl_PointCoord);
            color *= v_color * u_alpha;
            gl_FragColor = color;
        }
    `;
}
LiteGraph.registerNodeType("fx/bokeh", LGraphFXBokeh);


class LGraphFXGeneric {
    static inputProperties = { value1: "value1", value2: "value2" };

    constructor() {
        this.addInput("Texture", "Texture");
        this.addInput("value1", "number");
        this.addInput("value2", "number");
        this.addOutput("Texture", "Texture");
        this.properties = {
            fx: "halftone",
            value1: 1,
            value2: 1,
            precision: LGraphTexture.DEFAULT,
        };
    }

    static title = "FX";
    static def = {
        display_name: "Texture Effect",
        description: "Apply halftone, pixelation, palette reduction, noise or gamma correction.",
        usage: "Choose fx. Halftone reads value1 as the angle and value2 as the size, pixelate as columns and rows; the others read only value1. Unknown effects pass the texture through.",
        search_aliases: ["halftone", "pixelate", "posterize", "film grain", "gamma"],
        properties: {
            fx: { default: "halftone", description: "The effect: halftone, pixelate, lowpalette, noise or gamma." },
            value1: { default: 1, description: "The first amount while its input is not connected." },
            value2: { default: 1, description: "The second amount while its input is not connected." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "Texture", type: "Texture", tooltip: "The texture to change." },
            { name: "value1", type: "number", property: "value1", widget: false, tooltip: "The first amount of the effect." },
            { name: "value2", type: "number", property: "value2", widget: false, tooltip: "The second amount of the effect." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["Choose pixelate with 64 and 64 for a picture of 64 by 64 blocks."],
    };
    static widgets_info = {
        fx: {
            widget: "combo",
            values: ["halftone", "pixelate", "lowpalette", "noise", "gamma"],
        },
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    static shaders = {};

    onExecute() {
        if (!this.isOutputConnected(0)) {
            return;
        } // saves work

        var tex = this.getInputData(0);
        var fx = this.properties.fx;
        var fragment = LGraphFXGeneric["pixel_shader_" + fx];
        var precision = this.properties.precision;
        if (!tex || precision === LGraphTexture.PASS_THROUGH || typeof fragment !== "string") {
            this.setOutputData(0, tex || null);
            return;
        }

        this._tex = LGraphTexture.getTargetTexture(tex, this._tex,
            precision === LGraphTexture.REUSE ? LGraphTexture.DEFAULT : precision);
        let value1 = effectParameter(this, "value1");
        let value2 = effectParameter(this, "value2");
        if (fx !== "halftone" && fx !== "noise" && value1 === 0) value1 = 1;
        if (fx === "pixelate" && value2 === 0) value2 = 1;

        var shader = LGraphFXGeneric.shaders[fx];
        if (!shader) {
            shader = LGraphFXGeneric.shaders[fx] = new GL.Shader(GL.Shader.SCREEN_VERTEX_SHADER, fragment);
        }
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        var mesh = GL.Mesh.getScreenQuad();
        var noise = fx === "noise" ? LGraphTexture.getNoiseTexture() : null;

        LGraphTexture._drawToTexture(this._tex, [tex, noise], function () {
            tex.bind(0);
            if (noise) {
                noise.bind(1);
            }

            shader
                .uniforms({
                    u_texture: 0,
                    u_noise: 1,
                    u_size: [tex.width, tex.height],
                    u_rand: noise ? [Math.random(), Math.random()] : [0, 0],
                    u_value1: value1,
                    u_value2: value2,
                })
                .draw(mesh);
        });

        this.setOutputData(0, this._tex);
    }

    static pixel_shader_halftone = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform vec2 u_camera_planes;
        uniform vec2 u_size;
        uniform float u_value1;
        uniform float u_value2;
        
        float pattern() {
            float s = sin(u_value1 * 3.1415), c = cos(u_value1 * 3.1415);
            vec2 tex = v_coord * u_size.xy;
            vec2 point = vec2(
                c * tex.x - s * tex.y ,
                s * tex.x + c * tex.y
            ) * u_value2;
            return (sin(point.x) * sin(point.y)) * 4.0;
        }
        
        void main() {
            vec4 color = texture2D(u_texture, v_coord);
            float average = (color.r + color.g + color.b) / 3.0;
            gl_FragColor = vec4(vec3(average * 10.0 - 5.0 + pattern()), color.a);
        }
    `;

    static pixel_shader_pixelate = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform vec2 u_camera_planes;
        uniform vec2 u_size;
        uniform float u_value1;
        uniform float u_value2;
        
        void main() {
            vec2 coord = vec2(floor(v_coord.x * u_value1) / u_value1, floor(v_coord.y * u_value2) / u_value2);
            vec4 color = texture2D(u_texture, coord);
            gl_FragColor = color;
        }
    `;

    static pixel_shader_lowpalette = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform vec2 u_camera_planes;
        uniform vec2 u_size;
        uniform float u_value1;
        uniform float u_value2;
        
        void main() {
            vec4 color = texture2D(u_texture, v_coord);
            gl_FragColor = floor(color * u_value1) / u_value1;
        }
    `;

    static pixel_shader_noise = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform sampler2D u_noise;
        uniform vec2 u_size;
        uniform float u_value1;
        uniform float u_value2;
        uniform vec2 u_rand;
        
        void main() {
            vec4 color = texture2D(u_texture, v_coord);
            vec3 noise = texture2D(u_noise, v_coord * vec2(u_size.x / 512.0, u_size.y / 512.0) + u_rand).xyz - vec3(0.5);
            gl_FragColor = vec4(color.xyz + noise * u_value1, color.a);
        }
    `;

    static pixel_shader_gamma = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform float u_value1;
        
        void main() {
            vec4 color = texture2D(u_texture, v_coord);
            float gamma = 1.0 / u_value1;
            gl_FragColor = vec4(pow(color.xyz, vec3(gamma)), color.a);
        }
    `;
}
LiteGraph.registerNodeType("fx/generic", LGraphFXGeneric);


class LGraphFXVigneting {
    static inputProperties = { intensity: "intensity" };

    constructor() {
        this.addInput("Tex.", "Texture");
        this.addInput("intensity", "number");

        this.addOutput("Texture", "Texture");
        this.properties = {
            intensity: 1,
            invert: false,
            precision: LGraphTexture.DEFAULT,
        };

        if (LGraphTexture.hasWebGL()) LGraphFXVigneting.initShader();
    }

    static initShader() {
        if (LGraphFXVigneting._shader) return;
        LGraphFXVigneting._shader = new GL.Shader(
            GL.Shader.SCREEN_VERTEX_SHADER,
            LGraphFXVigneting.pixel_shader,
        );
    }

    static title = "Vigneting";
    static def = {
        display_name: "Vignette",
        description: "Darken the edges of a texture or invert the vignette to darken its center.",
        usage: "Set or wire intensity. Turn invert on to darken the middle instead of the edges.",
        search_aliases: ["dark corners", "edge shade"],
        properties: {
            intensity: { default: 1, description: "The strength while its input is not connected." },
            invert: { default: false, description: "Darken the middle instead of the edges." },
            precision: { default: 2, description: "The number format of the result: default is that of the input, low uses 8 bits per channel, high uses more, and pass through gives the input unchanged." },
        },
        inputs: [
            { name: "Tex.", type: "Texture", tooltip: "The texture to change." },
            { name: "intensity", type: "number", property: "intensity", widget: false, tooltip: "How strong the shade is." },
        ],
        outputs: [{ name: "Texture", type: "Texture", tooltip: "The resulting texture." }],
        examples: ["An intensity of 1 darkens the corners of the picture."],
    };
    static widgets_info = {
        precision: {
            widget: "combo",
            values: LGraphTexture.MODE_VALUES,
        },
    };

    onExecute() {
        var tex = this.getInputData(0);

        if (this.properties.precision === LGraphTexture.PASS_THROUGH) {
            this.setOutputData(0, tex);
            return;
        }

        if (!tex) {
            this.setOutputData(0, null);
            return;
        }

        this._tex = LGraphTexture.getTargetTexture(
            tex,
            this._tex,
            this.properties.precision === LGraphTexture.REUSE ? LGraphTexture.DEFAULT : this.properties.precision,
        );

        const intensity = effectParameter(this, "intensity");

        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        var mesh = GL.Mesh.getScreenQuad();
        var shader = LGraphFXVigneting._shader;
        var invert = this.properties.invert;

        LGraphTexture._drawToTexture(this._tex, [tex], function () {
            tex.bind(0);
            shader
                .uniforms({
                    u_texture: 0,
                    u_intensity: intensity,
                    u_isize: [1 / tex.width, 1 / tex.height],
                    u_invert: invert ? 1 : 0,
                })
                .draw(mesh);
        });

        this.setOutputData(0, this._tex);
    }

    static pixel_shader = `
        precision highp float;
        varying vec2 v_coord;
        uniform sampler2D u_texture;
        uniform float u_intensity;
        uniform int u_invert;
        
        void main() {
            float luminance = 1.0 - length(v_coord - vec2(0.5)) * 1.414;
            vec4 color = texture2D(u_texture, v_coord);
            
            if (u_invert == 1) {
                luminance = 1.0 - luminance;
            }
            
            luminance = mix(1.0, luminance, u_intensity);
            gl_FragColor = vec4(luminance * color.xyz, color.a);
        }
    `;
}
LiteGraph.registerNodeType("fx/vigneting", LGraphFXVigneting);

LGraphTexture.guardRegisteredWebGLNodes();

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("fx/", ["browser", "webgl"]);

LiteGraph.packs.close("litegraph/glfx");
