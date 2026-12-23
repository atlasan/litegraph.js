import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/math3d" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/math3d", version: LiteGraph.VERSION, title: "Math 3D", description: "3D math on gl-matrix: vectors, quaternions, rotations and 4×4 matrices.", tags: ["math", "vector", "matrix", "3d"], tier: "extended", builtin: true });

class Math3DVec2ToXY {

    static title = "Vec2->XY";
    static def = {
        display_name: "Split Vector 2",
        description: "Split a vec2 into numeric components.",
        usage: "Connect a vec2 to publish x, y in order. Missing input clears the component outputs.",
        search_aliases: ["unpack vec2", "vec2 components", "break vector"],
        inputs: [{ name: "vec2", type: "vec2", tooltip: "A vector of 2 numbers." }],
        outputs: [
            { name: "x", type: "number", tooltip: "The first component." },
            { name: "y", type: "number", tooltip: "The second component." },
        ],
        examples: [{ title: "Read the components", inputs: { vec2: [1, 2] }, outputs: { x: 1, y: 2 } }],
    };

    constructor() {
        this.addInput("vec2", "vec2");
        this.addOutput("x", "number");
        this.addOutput("y", "number");
    }

    onExecute() {
        const vector = this.getInputData(0);
        for (let i = 0; i < 2; i++) this.setOutputData(i, vector == null ? vector : vector[i]);
    }
}
LiteGraph.registerNodeType("math3d/vec2-to-xy", Math3DVec2ToXY);


class Math3DXYToVec2 {
    static inputProperties = { x: "x", y: "y" };

    static title = "XY->Vec2";
    static def = {
        display_name: "Make Vector 2",
        description: "Build a vec2 from numeric components.",
        usage: "Connect x, y or use their saved values. The output reuses a Float32Array, so copy it before retaining a snapshot.",
        search_aliases: ["pack vec2", "combine xy", "build vector"],
        properties: {
            x: { default: 0, description: "The first component. Used while its input is not connected." },
            y: { default: 0, description: "The second component. Used while its input is not connected." },
        },
        inputs: [
            { name: "x", type: "number", property: "x", widget: false, tooltip: "The first component." },
            { name: "y", type: "number", property: "y", widget: false, tooltip: "The second component." },
        ],
        outputs: [{ name: "vec2", type: "vec2", tooltip: "The vector of 2 numbers. The next run writes into the same array." }],
        examples: [{ title: "Two components", inputs: { x: 1, y: 2 }, outputs: { vec2: [1, 2] } }],
    };

    constructor() {
        this.addInputs([
            ["x", "number"],
            ["y", "number"],
        ]);
        this.addOutput("vec2", "vec2");
        this.properties = { x: 0, y: 0 };
        this._data = new Float32Array(2);
    }

    onExecute() {
        const x = this.getInputOrProperty("x");
        const y = this.getInputOrProperty("y");

        var data = this._data;
        data[0] = x;
        data[1] = y;

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/xy-to-vec2", Math3DXYToVec2);


class Math3DVec3ToXYZ {

    static title = "Vec3->XYZ";
    static def = {
        display_name: "Split Vector 3",
        description: "Split a vec3 into numeric components.",
        usage: "Connect a vec3 to publish x, y, z in order. Missing input clears the component outputs.",
        search_aliases: ["unpack vec3", "vec3 components", "break vector"],
        inputs: [{ name: "vec3", type: "vec3", tooltip: "A vector of 3 numbers." }],
        outputs: [
            { name: "x", type: "number", tooltip: "The first component." },
            { name: "y", type: "number", tooltip: "The second component." },
            { name: "z", type: "number", tooltip: "The third component." },
        ],
        examples: [{ title: "Read the components", inputs: { vec3: [1, 2, 3] }, outputs: { x: 1, y: 2, z: 3 } }],
    };

    constructor() {
        this.addInput("vec3", "vec3");
        this.addOutput("x", "number");
        this.addOutput("y", "number");
        this.addOutput("z", "number");
    }

    onExecute() {
        const vector = this.getInputData(0);
        for (let i = 0; i < 3; i++) this.setOutputData(i, vector == null ? vector : vector[i]);
    }
}
LiteGraph.registerNodeType("math3d/vec3-to-xyz", Math3DVec3ToXYZ);


class Math3DXYZToVec3 {
    static inputProperties = { x: "x", y: "y", z: "z" };

    static title = "XYZ->Vec3";
    static def = {
        display_name: "Make Vector 3",
        description: "Build a vec3 from numeric components.",
        usage: "Connect x, y, z or use their saved values. The output reuses a Float32Array, so copy it before retaining a snapshot.",
        search_aliases: ["pack vec3", "combine xyz", "build vector"],
        properties: {
            x: { default: 0, description: "The first component. Used while its input is not connected." },
            y: { default: 0, description: "The second component. Used while its input is not connected." },
            z: { default: 0, description: "The third component. Used while its input is not connected." },
        },
        inputs: [
            { name: "x", type: "number", property: "x", widget: false, tooltip: "The first component." },
            { name: "y", type: "number", property: "y", widget: false, tooltip: "The second component." },
            { name: "z", type: "number", property: "z", widget: false, tooltip: "The third component." },
        ],
        outputs: [{ name: "vec3", type: "vec3", tooltip: "The vector of 3 numbers. The next run writes into the same array." }],
        examples: [{ title: "Three components", inputs: { x: 1, y: 2, z: 3 }, outputs: { vec3: [1, 2, 3] } }],
    };

    constructor() {
        this.addInputs([
            ["x", "number"],
            ["y", "number"],
            ["z", "number"],
        ]);
        this.addOutput("vec3", "vec3");
        this.properties = { x: 0, y: 0, z: 0 };
        this._data = new Float32Array(3);
    }

    onExecute() {
        const x = this.getInputOrProperty("x");
        const y = this.getInputOrProperty("y");
        const z = this.getInputOrProperty("z");

        var data = this._data;
        data[0] = x;
        data[1] = y;
        data[2] = z;

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/xyz-to-vec3", Math3DXYZToVec3);


class Math3DVec4ToXYZW {

    static title = "Vec4->XYZW";
    static def = {
        display_name: "Split Vector 4",
        description: "Split a vec4 into numeric components.",
        usage: "Connect a vec4 to publish x, y, z, w in order. Missing input clears the component outputs.",
        search_aliases: ["unpack vec4", "vec4 components", "break vector"],
        inputs: [{ name: "vec4", type: "vec4", tooltip: "A vector of 4 numbers." }],
        outputs: [
            { name: "x", type: "number", tooltip: "The first component." },
            { name: "y", type: "number", tooltip: "The second component." },
            { name: "z", type: "number", tooltip: "The third component." },
            { name: "w", type: "number", tooltip: "The fourth component." },
        ],
        examples: [{ title: "Read the components", inputs: { vec4: [1, 2, 3, 4] }, outputs: { x: 1, y: 2, z: 3, w: 4 } }],
    };

    constructor() {
        this.addInput("vec4", "vec4");
        this.addOutput("x", "number");
        this.addOutput("y", "number");
        this.addOutput("z", "number");
        this.addOutput("w", "number");
    }

    onExecute() {
        const vector = this.getInputData(0);
        for (let i = 0; i < 4; i++) this.setOutputData(i, vector == null ? vector : vector[i]);
    }
}
LiteGraph.registerNodeType("math3d/vec4-to-xyzw", Math3DVec4ToXYZW);


class Math3DXYZWToVec4 {
    static inputProperties = { x: "x", y: "y", z: "z", w: "w" };

    static title = "XYZW->Vec4";
    static def = {
        display_name: "Make Vector 4",
        description: "Build a vec4 from numeric components.",
        usage: "Connect x, y, z, w or use their saved values. The output reuses a Float32Array, so copy it before retaining a snapshot.",
        search_aliases: ["pack vec4", "combine xyzw", "build vector"],
        properties: {
            x: { default: 0, description: "The first component. Used while its input is not connected." },
            y: { default: 0, description: "The second component. Used while its input is not connected." },
            z: { default: 0, description: "The third component. Used while its input is not connected." },
            w: { default: 0, description: "The fourth component. Used while its input is not connected." },
        },
        inputs: [
            { name: "x", type: "number", property: "x", widget: false, tooltip: "The first component." },
            { name: "y", type: "number", property: "y", widget: false, tooltip: "The second component." },
            { name: "z", type: "number", property: "z", widget: false, tooltip: "The third component." },
            { name: "w", type: "number", property: "w", widget: false, tooltip: "The fourth component." },
        ],
        outputs: [{ name: "vec4", type: "vec4", tooltip: "The vector of 4 numbers. The next run writes into the same array." }],
        examples: [{ title: "Four components", inputs: { x: 1, y: 2, z: 3, w: 4 }, outputs: { vec4: [1, 2, 3, 4] } }],
    };

    constructor() {
        this.addInputs([
            ["x", "number"],
            ["y", "number"],
            ["z", "number"],
            ["w", "number"],
        ]);
        this.addOutput("vec4", "vec4");
        this.properties = { x: 0, y: 0, z: 0, w: 0 };
        this._data = new Float32Array(4);
    }

    onExecute() {
        const x = this.getInputOrProperty("x");
        const y = this.getInputOrProperty("y");
        const z = this.getInputOrProperty("z");
        const w = this.getInputOrProperty("w");

        var data = this._data;
        data[0] = x;
        data[1] = y;
        data[2] = z;
        data[3] = w;

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/xyzw-to-vec4", Math3DXYZWToVec4);

const MATH3D_DEG2RAD = Math.PI / 180;
const MATH3D_RAD2DEG = 180 / Math.PI;

function isNumberArray(value, minLength) {
    if (!value || typeof value.length !== "number" || value.length < minLength) return false;
    for (var i = 0; i < minLength; ++i) {
        if (typeof value[i] !== "number") return false;
    }
    return true;
}

// The bundled gl-matrix takes three degree scalars. LiteGL replaces it with a radians-vector helper.
function quaternionFromRadians(out, angles) {
    const convert = quat.fromEuler;
    if (typeof convert !== "function") return false;
    if (convert.length >= 4) {
        const x = angles[0] * MATH3D_RAD2DEG;
        const y = angles[1] * MATH3D_RAD2DEG;
        const z = angles[2] * MATH3D_RAD2DEG;
        convert.call(quat, out, x, y, z);
    } else {
        convert.call(quat, out, angles);
    }
    return true;
}

class Math3DMat4 {

    static title = "mat4";
    static def = {
        display_name: "Transform Matrix",
        description: "Builds a 4×4 matrix from translation, rotation (Euler, in degrees by default) and scale.",
        usage: "Connect T, R and S or edit the saved vectors. R is in degrees by default. Requires gl-matrix and uses the host Euler convention.",
        search_aliases: ["transformation", "trs", "model matrix"],
        properties: {
            T: { default: [0, 0, 0], description: "The translation while its input is not connected." },
            R: { default: [0, 0, 0], description: "The rotation while its input is not connected." },
            S: { default: [1, 1, 1], description: "The scale while its input is not connected." },
            R_in_degrees: { default: true, description: "Read R in degrees instead of radians." },
        },
        inputs: [
            { name: "T", type: "vec3", tooltip: "The translation." },
            { name: "R", type: "vec3", tooltip: "The rotation as Euler angles." },
            { name: "S", type: "vec3", tooltip: "The scale of each axis." },
        ],
        outputs: [{ name: "mat4", type: "mat4", tooltip: "The 4×4 matrix. The next run writes into the same array." }],
        examples: ["Set T to [1, 2, 3] and leave R and S as they are: the matrix moves a point by 1, 2 and 3."],
    };

    DEG2RAD = 0.0174532925;

    constructor() {
        this.addInput("T", "vec3");
        this.addInput("R", "vec3");
        this.addInput("S", "vec3");
        this.addOutput("mat4", "mat4");
        this.properties = {
            T: [0, 0, 0],
            R: [0, 0, 0],
            S: [1, 1, 1],
            R_in_degrees: true,
        };
        this._result = mat4.create();
        this._must_update = true;
    }

    onPropertyChanged(_name, _value) {
        this._must_update = true;
    }

    onExecute() {
        var M = this._result;
        var Q = Math3DMat4.temp_quat;
        var temp_mat4 = Math3DMat4.temp_mat4;
        var temp_vec3 = Math3DMat4.temp_vec3;

        var T = this.getInputData(0);
        var R = this.getInputData(1);
        var S = this.getInputData(2);

        if (this._must_update || T || R || S) {
            T = isNumberArray(T, 3) ? T : this.properties.T;
            R = isNumberArray(R, 3) ? R : this.properties.R;
            S = isNumberArray(S, 3) ? S : this.properties.S;
            const angleScale = this.properties.R_in_degrees ? this.DEG2RAD : 1;
            vec3.scale(temp_vec3, R, angleScale);
            if (!quaternionFromRadians(Q, temp_vec3)) return;
            mat4.identity(M);
            mat4.translate(M, M, T);
            mat4.fromQuat(temp_mat4, Q);
            mat4.multiply(M, M, temp_mat4);
            mat4.scale(M, M, S);
        }

        this.setOutputData(0, M);
    }

    static temp_quat = new Float32Array([0, 0, 0, 1]);
    static temp_mat4 = new Float32Array(16);
    static temp_vec3 = new Float32Array(3);
}
LiteGraph.registerNodeType("math3d/mat4", Math3DMat4);


// Math 3D operation
class Math3DOperation {

    static title = "Operation";
    static def = {
        display_name: "Vector Operation",
        description: "Apply arithmetic to vectors or scalar operands.",
        usage: "Choose OP. Scalars are repeated across all three components. Dot returns a number and other operators return a vector. Requires gl-matrix.",
        search_aliases: ["add vectors", "subtract vectors", "cross product", "vector math"],
        properties: {
            OP: { default: "+", type: "enum", values: ["+", "-", "*", "/", "%", "^", "max", "min", "dot", "cross"], description: "The operation: +, -, *, /, %, ^, max, min, dot or cross." },
        },
        inputs: [
            { name: "A", type: "number,vec3", tooltip: "A vector, or a number for all three components." },
            { name: "B", type: "number,vec3", tooltip: "A vector, or a number for all three components." },
        ],
        outputs: [{ name: "=", type: "number,vec3", tooltip: "A vector, or a number when OP is dot." }],
        examples: [{ title: "Add two vectors", inputs: { A: [1, 2, 3], B: [4, 5, 6] }, outputs: { "=": [5, 7, 9] } }],
    };

    constructor() {
        this.addInput("A", "number,vec3");
        this.addInput("B", "number,vec3");
        this.addOutput("=", "number,vec3");
        this.addProperty("OP", "+", "enum", { values: Math3DOperation.values });
        this._result = vec3.create();
    }

    getTitle() {
        if (this.properties.OP == "max" || this.properties.OP == "min")
            return this.properties.OP + "(A,B)";
        return "A " + this.properties.OP + " B";
    }

    onExecute() {
        var A = this.getInputData(0);
        var B = this.getInputData(1);
        if (A == null || B == null) return;
        if (A.constructor === Number) A = [A, A, A];
        if (B.constructor === Number) B = [B, B, B];

        var result = this._result;
        switch (this.properties.OP) {
            case "+":
                result = vec3.add(result, A, B);
                break;
            case "-":
                result = vec3.sub(result, A, B);
                break;
            case "x":
            case "X":
            case "*":
                result = vec3.mul(result, A, B);
                break;
            case "/":
                result = vec3.div(result, A, B);
                break;
            case "%":
                result[0] = A[0] % B[0];
                result[1] = A[1] % B[1];
                result[2] = A[2] % B[2];
                break;
            case "^":
                result[0] = Math.pow(A[0], B[0]);
                result[1] = Math.pow(A[1], B[1]);
                result[2] = Math.pow(A[2], B[2]);
                break;
            case "max":
                result[0] = Math.max(A[0], B[0]);
                result[1] = Math.max(A[1], B[1]);
                result[2] = Math.max(A[2], B[2]);
                break;
            case "min":
                result[0] = Math.min(A[0], B[0]);
                result[1] = Math.min(A[1], B[1]);
                result[2] = Math.min(A[2], B[2]);
                break;
            case "dot":
                result = vec3.dot(A, B);
                break;
            case "cross":
                vec3.cross(result, A, B);
                break;
            default:
                LiteGraph.logDiagnostic("warn", "math3d/operation", "Unknown operation: " + this.properties.OP);
        }
        this.setOutputData(0, result);
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed) {
            return;
        }

        ctx.font = "40px Arial";
        ctx.fillStyle = "#666";
        ctx.textAlign = "center";
        ctx.fillText(
            this.properties.OP,
            this.size[0] * 0.5,
            (this.size[1] + LiteGraph.NODE_TITLE_HEIGHT) * 0.5,
        );
        ctx.textAlign = "left";
    }

    static values = [
        "+",
        "-",
        "*",
        "/",
        "%",
        "^",
        "max",
        "min",
        "dot",
        "cross",
    ];

    static "@OP" = {
        type: "enum",
        title: "operation",
        values: Math3DOperation.values,
    };

    static size = [100, 60];
}
LiteGraph.registerSearchboxExtra("math3d/operation", "CROSS()", {
    properties: { OP: "cross" },
    title: "CROSS()",
});
LiteGraph.registerSearchboxExtra("math3d/operation", "DOT()", {
    properties: { OP: "dot" },
    title: "DOT()",
});
LiteGraph.registerNodeType("math3d/operation", Math3DOperation);


class Math3DVec3Scale {
    static inputProperties = { f: "f" };

    static title = "vec3_scale";
    static def = {
        display_name: "Scale Vector",
        description: "Scale each component of a vector.",
        usage: "Connect in and set or wire f. The result uses a reusable vector buffer.",
        search_aliases: ["multiply vector"],
        properties: {
            f: { default: 1, description: "The number to multiply by while f is not connected." },
        },
        inputs: [
            { name: "in", type: "vec3", tooltip: "The vector to scale." },
            { name: "f", type: "number", property: "f", widget: false, tooltip: "The number to multiply by." },
        ],
        outputs: [{ name: "out", type: "vec3", tooltip: "The scaled vector. The next run writes into the same array." }],
        examples: [{ title: "Twice as long", inputs: { in: [1, 2, 3], f: 2 }, outputs: { out: [2, 4, 6] } }],
    };

    constructor() {
        this.addInput("in", "vec3");
        this.addInput("f", "number");
        this.addOutput("out", "vec3");
        this.properties = { f: 1 };
        this._data = new Float32Array(3);
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            return;
        }
        var f = this.getInputOrProperty("f");
        if (f == null) return this.setOutputData(0, f);

        var data = this._data;
        data[0] = v[0] * f;
        data[1] = v[1] * f;
        data[2] = v[2] * f;
        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/vec3-scale", Math3DVec3Scale);


class Math3DVec3Length {

    static title = "vec3_length";
    static def = {
        display_name: "Vector Length",
        description: "Measure the Euclidean length of a vector.",
        usage: "Connect a vec3 to in. The number output is the distance from the origin.",
        search_aliases: ["magnitude", "distance from origin", "norm"],
        inputs: [{ name: "in", type: "vec3", tooltip: "The vector to measure." }],
        outputs: [{ name: "out", type: "number", tooltip: "Its length." }],
        examples: [{ title: "Length of a vector", inputs: { in: [2, 3, 6] }, outputs: { out: 7 } }],
    };

    constructor() {
        this.addInput("in", "vec3");
        this.addOutput("out", "number");
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            return;
        }
        var dist = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
        this.setOutputData(0, dist);
    }
}
LiteGraph.registerNodeType("math3d/vec3-length", Math3DVec3Length);


class Math3DVec3Normalize {

    static title = "vec3_normalize";
    static def = {
        display_name: "Normalize Vector",
        description: "Scale a vector to unit length.",
        usage: "Connect a vec3 to in. A zero vector stays zero. The result uses a reusable vector buffer.",
        search_aliases: ["unit vector", "direction"],
        inputs: [{ name: "in", type: "vec3", tooltip: "The vector to normalize." }],
        outputs: [{ name: "out", type: "vec3", tooltip: "A vector of length 1 in the same direction. The next run writes into the same array." }],
        examples: [{ title: "A direction", inputs: { in: [0, 4, 0] }, outputs: { out: [0, 1, 0] } }],
    };

    constructor() {
        this.addInput("in", "vec3");
        this.addOutput("out", "vec3");
        this._data = new Float32Array(3);
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            return;
        }
        var dist = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
        var data = this._data;
        if (dist === 0) data.fill(0);
        else {
            data[0] = v[0] / dist;
            data[1] = v[1] / dist;
            data[2] = v[2] / dist;
        }

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/vec3-normalize", Math3DVec3Normalize);


class Math3DVec3Lerp {
    static inputProperties = { f: "f" };

    static title = "vec3_lerp";
    static def = {
        display_name: "Mix Vectors",
        description: "Interpolate two vectors component by component.",
        usage: "Connect A and B. Set or wire f with 0 for A and 1 for B. Values outside that range extrapolate.",
        search_aliases: ["interpolate vectors", "blend positions"],
        properties: {
            f: { default: 0.5, description: "How far to go from A to B while f is not connected." },
        },
        inputs: [
            { name: "A", type: "vec3", tooltip: "The vector at f 0." },
            { name: "B", type: "vec3", tooltip: "The vector at f 1." },
            { name: "f", type: "number", property: "f", widget: false, tooltip: "How far to go from A to B." },
        ],
        outputs: [{ name: "out", type: "vec3", tooltip: "The vector between A and B. The next run writes into the same array." }],
        examples: [{ title: "Halfway", inputs: { A: [0, 0, 0], B: [2, 4, 6], f: 0.5 }, outputs: { out: [1, 2, 3] } }],
    };

    constructor() {
        this.addInput("A", "vec3");
        this.addInput("B", "vec3");
        this.addInput("f", "number");
        this.addOutput("out", "vec3");
        this.properties = { f: 0.5 };
        this._data = new Float32Array(3);
    }

    onExecute() {
        var A = this.getInputData(0);
        if (A == null) {
            return;
        }
        var B = this.getInputData(1);
        if (B == null) {
            return;
        }
        var f = this.getInputOrProperty("f");
        if (f == null) return this.setOutputData(0, f);

        var data = this._data;
        data[0] = A[0] * (1 - f) + B[0] * f;
        data[1] = A[1] * (1 - f) + B[1] * f;
        data[2] = A[2] * (1 - f) + B[2] * f;

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/vec3-lerp", Math3DVec3Lerp);


class Math3DVec3Dot {

    static title = "vec3_dot";
    static def = {
        display_name: "Dot Product",
        description: "Compute the dot product of two vectors.",
        usage: "Connect two vec3 values to A and B. The output is the sum of their corresponding component products.",
        search_aliases: ["scalar product", "angle between"],
        inputs: [
            { name: "A", type: "vec3", tooltip: "The first vector." },
            { name: "B", type: "vec3", tooltip: "The second vector." },
        ],
        outputs: [{ name: "out", type: "number", tooltip: "The sum of the products of their components." }],
        examples: [{ title: "Two vectors", inputs: { A: [1, 2, 3], B: [4, 5, 6] }, outputs: { out: 32 } }],
    };

    constructor() {
        this.addInput("A", "vec3");
        this.addInput("B", "vec3");
        this.addOutput("out", "number");
    }

    onExecute() {
        var A = this.getInputData(0);
        if (A == null) {
            return;
        }
        var B = this.getInputData(1);
        if (B == null) {
            return;
        }

        var dot = A[0] * B[0] + A[1] * B[1] + A[2] * B[2];
        this.setOutputData(0, dot);
    }
}
LiteGraph.registerNodeType("math3d/vec3-dot", Math3DVec3Dot);


// if glMatrix is installed...
if (typeof(glMatrix)!=="undefined") {
    class Math3DQuaternion {

        static title = "Quaternion";
        static def = {
            display_name: "Quaternion",
            description: "Build a quaternion from four components.",
            usage: "Set x, y, z and w or add their optional inputs. Enable normalize for a unit quaternion. Requires gl-matrix.",
            search_aliases: ["orientation", "rotation"],
            properties: {
                x: { default: 0, description: "The x component while its input is not connected." },
                y: { default: 0, description: "The y component while its input is not connected." },
                z: { default: 0, description: "The z component while its input is not connected." },
                w: { default: 1, description: "The w component while its input is not connected." },
                normalize: { default: false, description: "Scale the result to length 1." },
            },
            inputs: [
                { name: "x", type: "number", optional: true, tooltip: "The x component." },
                { name: "y", type: "number", optional: true, tooltip: "The y component." },
                { name: "z", type: "number", optional: true, tooltip: "The z component." },
                { name: "w", type: "number", optional: true, tooltip: "The w component." },
            ],
            outputs: [{ name: "quat", type: "quat", tooltip: "A quaternion, as x, y, z and w." }],
            examples: [{ title: "No rotation", outputs: { quat: [0, 0, 0, 1] } }],
        };

        constructor() {
            this.addOutput("quat", "quat");
            this.properties = { x: 0, y: 0, z: 0, w: 1, normalize: false };
            this._value = quat.create();
        }

        onExecute() {
            this._value[0] = this.getInputOrProperty("x");
            this._value[1] = this.getInputOrProperty("y");
            this._value[2] = this.getInputOrProperty("z");
            this._value[3] = this.getInputOrProperty("w");
            if (this.properties.normalize) {
                quat.normalize(this._value, this._value);
            }
            this.setOutputData(0, this._value);
        }

        onGetInputs() {
            return [
                ["x", "number"],
                ["y", "number"],
                ["z", "number"],
                ["w", "number"],
            ];
        }
    }
    LiteGraph.registerNodeType("math3d/quaternion", Math3DQuaternion);


    class Math3DRotation {
        static inputProperties = { angle: "degrees", axis: "axis" };

        static title = "Rotation";
        static def = {
            display_name: "Rotation from Axis",
            description: "Build a quaternion from an angle and axis.",
            usage: "Set angle in degrees or connect degrees. Supply a unit vec3 axis. Requires gl-matrix.",
            search_aliases: ["axis angle", "angle to quaternion"],
            properties: {
                angle: { default: 90, description: "The angle in degrees while its input is not connected." },
                axis: { default: new Float32Array([0, 1, 0]), description: "The axis while its input is not connected." },
            },
            inputs: [
                { name: "degrees", type: "number", property: "angle", widget: false, tooltip: "The angle in degrees." },
                { name: "axis", type: "vec3", property: "axis", widget: false, tooltip: "The axis to turn around, with length 1." },
            ],
            outputs: [{ name: "quat", type: "quat", tooltip: "The rotation as a quaternion." }],
            examples: [{ title: "No turn", inputs: { degrees: 0, axis: [0, 1, 0] }, outputs: { quat: [0, 0, 0, 1] } }],
        };

        constructor() {
            this.addInputs([
                ["degrees", "number"],
                ["axis", "vec3"],
            ]);
            this.addOutput("quat", "quat");
            this.properties = { angle: 90.0, axis: vec3.fromValues(0, 1, 0) };

            this._value = quat.create();
        }

        onExecute() {
            var angle = this.getInputOrProperty("degrees", "angle");
            var axis = this.getInputOrProperty("axis");
            if (angle == null) return this.setOutputData(0, angle);
            if (axis == null) return this.setOutputData(0, axis);

            var R = quat.setAxisAngle(this._value, axis, angle * 0.0174532925);
            this.setOutputData(0, R);
        }
    }
    LiteGraph.registerNodeType("math3d/rotation", Math3DRotation);


    class MathEulerToQuat {

        static title = "Euler->Quat";
        static def = {
            display_name: "Euler to Quaternion",
            description: "Convert Euler angles in degrees to a quaternion.",
            usage: "Connect euler or use the saved angles. The yaw, pitch and roll option keeps its existing component order. Requires a host Euler conversion.",
            search_aliases: ["angles to quaternion"],
            properties: {
                euler: { default: [0, 0, 0], description: "The angles while the input is not connected." },
                use_yaw_pitch_roll: { default: false, description: "Read the angles as yaw, pitch and roll." },
            },
            inputs: [{ name: "euler", type: "vec3", tooltip: "Three angles in degrees." }],
            outputs: [{ name: "quat", type: "quat", tooltip: "The rotation as a quaternion." }],
            examples: ["Three angles of 0 give the quaternion [0, 0, 0, 1], which does not rotate."],
        };

        constructor() {
            this.addInput("euler", "vec3");
            this.addOutput("quat", "quat");
            this.properties = { euler: [0, 0, 0], use_yaw_pitch_roll: false };
            this._degs = vec3.create();
            this._value = quat.create();
        }

        onExecute() {
            var euler = this.getInputData(0);
            if (!isNumberArray(euler, 3)) {
                euler = this.properties.euler;
            }
            const angles = this._degs;
            vec3.scale(angles, euler, MATH3D_DEG2RAD);
            if (this.properties.use_yaw_pitch_roll) {
                const z = angles[2];
                angles[2] = angles[1];
                angles[1] = angles[0];
                angles[0] = z;
            }
            if (quaternionFromRadians(this._value, angles)) this.setOutputData(0, this._value);
        }
    }
    LiteGraph.registerNodeType("math3d/euler_to_quat", MathEulerToQuat);


    class MathQuatToEuler {

        static title = "Quat->Euler";
        static def = {
            display_name: "Quaternion to Euler",
            description: "Convert a quaternion to Euler angles in degrees.",
            usage: "Connect quat. This node uses the host quat.toEuler helper, such as the one supplied by LiteGL.",
            search_aliases: ["quaternion to angles"],
            inputs: [{ name: "quat", type: "quat", tooltip: "A quaternion, as x, y, z and w." }],
            outputs: [{ name: "euler", type: "vec3", tooltip: "Three angles in degrees." }],
            examples: ["The quaternion [0, 0, 0, 1] gives three angles of 0."],
        };

        constructor() {
            this.addInput("quat", "quat");
            this.addOutput("euler", "vec3");
            this._value = vec3.create();
        }

        onExecute() {
            var q = this.getInputData(0);
            if (!isNumberArray(q, 4)) return;
            if (typeof quat.toEuler !== "function") return; // provided by litegl
            quat.toEuler(this._value, q); // radians
            vec3.scale(this._value, this._value, MATH3D_RAD2DEG);
            this.setOutputData(0, this._value);
        }
    }
    LiteGraph.registerNodeType("math3d/quat_to_euler", MathQuatToEuler);


    // Math3D rotate vec3
    class Math3DRotateVec3 {

        static title = "Rot. Vec3";
        static def = {
            display_name: "Rotate Vector",
            description: "Rotate a vector using a quaternion.",
            usage: "Connect vec3 and quat. Without a quaternion, the vector passes through unchanged. Requires gl-matrix.",
            search_aliases: ["turn vector", "apply rotation"],
            properties: {
                vec: { default: [0, 0, 1], description: "The vector while its input is not connected." },
            },
            inputs: [
                { name: "vec3", type: "vec3", tooltip: "The vector to rotate." },
                { name: "quat", type: "quat", tooltip: "The rotation. Without it the vector passes through." },
            ],
            outputs: [{ name: "result", type: "vec3", tooltip: "The rotated vector." }],
            examples: [{ title: "Half a turn around Z", inputs: { vec3: [1, 0, 0], quat: [0, 0, 1, 0] }, outputs: { result: [-1, 0, 0] } }],
        };

        constructor() {
            this.addInputs([
                ["vec3", "vec3"],
                ["quat", "quat"],
            ]);
            this.addOutput("result", "vec3");
            this.properties = { vec: [0, 0, 1] };
        }

        onExecute() {
            var vec = this.getInputData(0);
            if (vec == null) {
                vec = this.properties.vec;
            }
            var quat = this.getInputData(1);
            if (quat == null) {
                this.setOutputData(0, vec);
            } else {
                this.setOutputData(0, vec3.transformQuat(vec3.create(), vec, quat));
            }
        }
    }
    LiteGraph.registerNodeType("math3d/rotate_vec3", Math3DRotateVec3);


    class Math3DMultQuat {

        static title = "Mult. Quat";
        static def = {
            display_name: "Combine Rotations",
            description: "Multiply two quaternions in A × B order.",
            usage: "Connect A and B. The result is a quaternion and the order of the inputs matters. Requires gl-matrix.",
            search_aliases: ["multiply quaternions"],
            inputs: [
                { name: "A", type: "quat", tooltip: "The rotation applied last." },
                { name: "B", type: "quat", tooltip: "The rotation applied first." },
            ],
            outputs: [{ name: "A*B", type: "quat", tooltip: "Both rotations as one quaternion." }],
            examples: [{ title: "No rotation, then half a turn", inputs: { A: [0, 0, 0, 1], B: [0, 1, 0, 0] }, outputs: { "A*B": [0, 1, 0, 0] } }],
        };

        constructor() {
            this.addInputs([
                ["A", "quat"],
                ["B", "quat"],
            ]);
            this.addOutput("A*B", "quat");

            this._value = quat.create();
        }

        onExecute() {
            var A = this.getInputData(0);
            if (A == null) {
                return;
            }
            var B = this.getInputData(1);
            if (B == null) {
                return;
            }

            var R = quat.multiply(this._value, A, B);
            this.setOutputData(0, R);
        }
    }
    LiteGraph.registerNodeType("math3d/mult-quat", Math3DMultQuat);


    class Math3DQuatSlerp {
        static inputProperties = { factor: "factor" };

        static title = "Quat Slerp";
        static def = {
            display_name: "Mix Rotations",
            description: "Interpolate two quaternions along a spherical path.",
            usage: "Connect A and B. Wire factor or use its saved value. A factor of 0 selects A and 1 selects B. Requires gl-matrix.",
            search_aliases: ["slerp", "interpolate rotation", "blend quaternions"],
            properties: {
                factor: { default: 0.5, description: "How far to turn while its input is not connected." },
            },
            inputs: [
                { name: "A", type: "quat", tooltip: "The rotation at factor 0." },
                { name: "B", type: "quat", tooltip: "The rotation at factor 1." },
                { name: "factor", type: "number", property: "factor", widget: false, tooltip: "How far to turn from A to B." },
            ],
            outputs: [{ name: "slerp", type: "quat", tooltip: "The rotation between A and B." }],
            examples: [{ title: "The start of the turn", inputs: { A: [0, 0, 0, 1], B: [0, 1, 0, 0], factor: 0 }, outputs: { slerp: [0, 0, 0, 1] } }],
        };

        constructor() {
            this.addInputs([
                ["A", "quat"],
                ["B", "quat"],
                ["factor", "number"],
            ]);
            this.addOutput("slerp", "quat");
            this.addProperty("factor", 0.5);

            this._value = quat.create();
        }

        onExecute() {
            var A = this.getInputData(0);
            if (A == null) {
                return;
            }
            var B = this.getInputData(1);
            if (B == null) {
                return;
            }
            var factor = this.getInputOrProperty("factor");
            if (factor == null) return this.setOutputData(0, factor);

            var R = quat.slerp(this._value, A, B, factor);
            this.setOutputData(0, R);
        }
    }
    LiteGraph.registerNodeType("math3d/quat-slerp", Math3DQuatSlerp);


    class Math3DRemapRange {

        static title = "Remap Range";
        static def = {
            display_name: "Remap Vector",
            description: "Map each vector component between two intervals.",
            usage: "Set the source and target bounds per axis. remap maps the last valid source sample and clamped reports that source limited to its bounds. Requires gl-matrix.",
            search_aliases: ["map range", "scale range", "normalize position"],
            properties: {
                clamp: { default: true, description: "Limit the vector to the source range before mapping it." },
                range_min: { default: [-1, -1, 0], description: "The low end of the source range, per axis." },
                range_max: { default: [1, 1, 0], description: "The high end of the source range, per axis." },
                target_min: { default: [-1, -1, 0], description: "The low end of the target range, per axis." },
                target_max: { default: [1, 1, 0], description: "The high end of the target range, per axis." },
            },
            inputs: [{ name: "vec3", type: "vec3", tooltip: "The vector to map." }],
            outputs: [
                { name: "remap", type: "vec3", tooltip: "The vector mapped to the target range." },
                { name: "clamped", type: "vec3", tooltip: "The vector limited to the source range." },
            ],
            examples: ["A source range from 0 to 10 and a target range from 0 to 1 turn a 5 into 0.5 on each axis."],
        };

        constructor() {
            this.addInput("vec3", "vec3");
            this.addOutput("remap", "vec3");
            this.addOutput("clamped", "vec3");
            this.properties = {
                clamp: true,
                range_min: [-1, -1, 0],
                range_max: [1, 1, 0],
                target_min: [-1, -1, 0],
                target_max: [1, 1, 0],
            };
            this._source = vec3.create();
            this._value = vec3.create();
            this._clamped = vec3.create();
        }

        onExecute() {
            const vector = this.getInputData(0);
            const source = this._source;
            if (isNumberArray(vector, 3)) vec3.copy(source, vector);
            const { range_min, range_max, target_min, target_max } = this.properties;

            for (let i = 0; i < 3; i++) {
                const low = range_min[i];
                const high = range_max[i];
                const span = high - low;
                this._clamped[i] = LiteGraph.clamp(source[i], Math.min(low, high), Math.max(low, high));
                if (span === 0) {
                    this._value[i] = (target_min[i] + target_max[i]) * 0.5;
                    continue;
                }

                let fraction = (source[i] - low) / span;
                if (this.properties.clamp) fraction = LiteGraph.clamp(fraction, 0, 1);
                this._value[i] = target_min[i] + fraction * (target_max[i] - target_min[i]);
            }

            this.setOutputData(0, this._value);
            this.setOutputData(1, this._clamped);
        }
    }
    LiteGraph.registerNodeType("math3d/remap_range", Math3DRemapRange);

// glMatrix
} else if (LiteGraph.debug) {
    LiteGraph.logDiagnostic("warn", "litegraph/math3d", "No glmatrix found, some Math3D nodes may not work");
}

// declaration pass (flows track): vector, quaternion and matrix math is pure (the gl-matrix types
// exist only when glMatrix is loaded; declareNodeExecution skips unregistered types)
LiteGraph.declareNodeExecution([
    "math3d/vec2-to-xy", "math3d/xy-to-vec2", "math3d/vec3-to-xyz", "math3d/xyz-to-vec3", "math3d/vec4-to-xyzw", "math3d/xyzw-to-vec4",
    "math3d/mat4", "math3d/operation", "math3d/vec3-scale", "math3d/vec3-length", "math3d/vec3-normalize", "math3d/vec3-lerp",
    "math3d/vec3-dot", "math3d/quaternion", "math3d/rotation", "math3d/euler_to_quat", "math3d/quat_to_euler",
    "math3d/rotate_vec3", "math3d/mult-quat", "math3d/quat-slerp", "math3d/remap_range",
], { pure: true });

LiteGraph.packs.close("litegraph/math3d");
