import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/math3d" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/math3d", version: LiteGraph.VERSION, title: "Math 3D", description: "3D math on gl-matrix: vectors, quaternions, rotations and 4×4 matrices.", tags: ["math", "vector", "matrix", "3d"], builtin: true });

const MATH3D_DEG2RAD = Math.PI / 180;
const MATH3D_RAD2DEG = 180 / Math.PI;

function isNumberArray(value, minLength) {
    if (!value || typeof value.length !== "number" || value.length < minLength) return false;
    for (var i = 0; i < minLength; ++i) {
        if (typeof value[i] !== "number") return false;
    }
    return true;
}

class Math3DMat4 {
    static desc = "Builds a 4×4 matrix from translation, rotation (Euler, in degrees by default) and scale.";

    static title = "mat4";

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
            mat4.identity(M);
            mat4.translate(M, M, T);
            if (this.properties.R_in_degrees) {
                temp_vec3.set(R);
                vec3.scale(temp_vec3, temp_vec3, this.DEG2RAD);
                quat.fromEuler(Q, temp_vec3);
            } else quat.fromEuler(Q, R);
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
    static desc = "Easy math 3D operators";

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
    static desc = "scales the components of a vec3";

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
    static desc = "returns the module of a vector";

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
    static desc = "returns the vector normalized";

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
        data[0] = v[0] / dist;
        data[1] = v[1] / dist;
        data[2] = v[2] / dist;

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/vec3-normalize", Math3DVec3Normalize);


class Math3DVec3Lerp {
    static inputProperties = { f: "f" };

    static title = "vec3_lerp";
    static desc = "returns the interpolated vector";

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
    static desc = "returns the dot product";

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
        static desc = "quaternion";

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
        static desc = "quaternion rotation";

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
        static desc = "Converts euler angles (in degrees) to quaternion";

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
            if (typeof quat.fromEuler !== "function") return;
            vec3.scale(this._degs, euler, MATH3D_DEG2RAD);
            if (this.properties.use_yaw_pitch_roll)
                this._degs = [this._degs[2], this._degs[0], this._degs[1]];
            var R = quat.fromEuler(this._value, this._degs);
            this.setOutputData(0, R);
        }
    }
    LiteGraph.registerNodeType("math3d/euler_to_quat", MathEulerToQuat);


    class MathQuatToEuler {

        static title = "Quat->Euler";
        static desc = "Converts a quat to euler angles (rotX,rotY,rotZ) in degrees";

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
        static desc = "rotate a point";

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
                this.setOutputData(vec);
            } else {
                this.setOutputData(0, vec3.transformQuat(vec3.create(), vec, quat));
            }
        }
    }
    LiteGraph.registerNodeType("math3d/rotate_vec3", Math3DRotateVec3);


    class Math3DMultQuat {

        static title = "Mult. Quat";
        static desc = "rotate quaternion";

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
        static desc = "quaternion spherical interpolation";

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
        static desc = "remap a 3D range";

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
            this._value = vec3.create();
            this._clamped = vec3.create();
        }

        onExecute() {
            var vec = this.getInputData(0);
            if (isNumberArray(vec, 3)) this._value.set(vec);
            var range_min = this.properties.range_min;
            var range_max = this.properties.range_max;
            var target_min = this.properties.target_min;
            var target_max = this.properties.target_max;

            // swap to avoid errors
            /*
            if(range_min > range_max)
            {
                range_min = range_max;
                range_max = this.properties.range_min;
            }

            if(target_min > target_max)
            {
                target_min = target_max;
                target_max = this.properties.target_min;
            }
            */

            for (var i = 0; i < 3; ++i) {
                var r = range_max[i] - range_min[i];
                this._clamped[i] = LiteGraph.clamp(
                    this._value[i],
                    range_min[i],
                    range_max[i],
                );
                if (r == 0) {
                    this._value[i] = (target_min[i] + target_max[i]) * 0.5;
                    continue;
                }

                var n = (this._value[i] - range_min[i]) / r;
                if (this.properties.clamp) n = LiteGraph.clamp(n, 0, 1);
                var t = target_max[i] - target_min[i];
                this._value[i] = target_min[i] + n * t;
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
    "math3d/mat4", "math3d/operation", "math3d/vec3-scale", "math3d/vec3-length", "math3d/vec3-normalize", "math3d/vec3-lerp",
    "math3d/vec3-dot", "math3d/quaternion", "math3d/rotation", "math3d/euler_to_quat", "math3d/quat_to_euler",
    "math3d/rotate_vec3", "math3d/mult-quat", "math3d/quat-slerp", "math3d/remap_range",
], { pure: true });

LiteGraph.packs.close("litegraph/math3d");
