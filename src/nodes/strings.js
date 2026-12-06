import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/strings" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/strings", version: LiteGraph.VERSION, title: "Strings", description: "Text operations: compare, concatenate, split, convert and format strings.", tags: ["text", "string"], builtin: true });

function toString(a) {
    if (a && a.constructor === Object) {
        try {
            return JSON.stringify(a);
        } catch (err) {
            return String(a);
        }
    }
    return String(a);
}
LiteGraph.wrapFunctionAsNode("string/toString", toString, [""], "string");


function compare(a, b) {
    return a == b;
}
LiteGraph.wrapFunctionAsNode(
    "string/compare",
    compare,
    ["string", "string"],
    "boolean",
);


function concatenate(a, b) {
    if (a === undefined) {
        return b;
    }
    if (b === undefined) {
        return a;
    }
    return a + "" + b;
}
LiteGraph.wrapFunctionAsNode(
    "string/concatenate",
    concatenate,
    ["string", "string"],
    "string",
);


function contains(a, b) {
    if (b == null) {
        return false;
    }
    if (Array.isArray(a)) {
        return a.includes(b);
    }
    if (typeof a !== "string") {
        return false;
    }
    return a.indexOf(String(b)) != -1;
}
LiteGraph.wrapFunctionAsNode(
    "string/contains",
    contains,
    ["string", "string"],
    "boolean",
);


function toUpperCase(a) {
    if (a != null && a.constructor === String) {
        return a.toUpperCase();
    }
    return a;
}
LiteGraph.wrapFunctionAsNode(
    "string/toUpperCase",
    toUpperCase,
    ["string"],
    "string",
);


function split(str, separator) {
    if (separator == null) separator = this.properties.separator;
    if (str == null) return [];
    if (str.constructor === String) return str.split(separator || " ");
    else if (str.constructor === Array) {
        var r = [];
        for (var i = 0; i < str.length; ++i) {
            if (typeof str[i] == "string")
                r[i] = str[i].split(separator || " ");
        }
        return r;
    }
    return null;
}
LiteGraph.wrapFunctionAsNode(
    "string/split",
    split,
    ["string,array", "string"],
    "array",
    { separator: "," },
);


function toFixed(a) {
    if (a != null && a.constructor === Number) {
        return a.toFixed(this.properties.precision);
    }
    return a;
}
LiteGraph.wrapFunctionAsNode("string/toFixed", toFixed, ["number"], "string", { precision: 0 });


class StringToTable {

    static title = "toTable";
    static desc = "Splits a string to table";

    constructor() {
        this.addInput("", "string");
        this.addOutput("table", "table");
        this.addOutput("rows", "number");
        this.addProperty("value", "");
        this.addProperty("separator", ",");
        this._table = null;
    }

    onExecute() {
        var input = this.getInputData(0);
        if (!input || typeof input !== "string") return;
        var separator = this.properties.separator || ",";
        if (input != this._str || separator != this._last_separator) {
            this._last_separator = separator;
            this._str = input;
            this._table = input.split("\n").map(function (a) {
                return a.trim().split(separator);
            });
        }
        this.setOutputData(0, this._table);
        this.setOutputData(1, this._table ? this._table.length : 0);
    }
}
LiteGraph.registerNodeType("string/toTable", StringToTable);

// execution needs (Wave 6): every string node is pure
LiteGraph.declareNodeExecution(Object.keys(LiteGraph.registered_node_types).filter((type) => type.startsWith("string/")), { pure: true });

// search synonyms for the wrapped functions (they have no class to carry static keywords)
LiteGraph.declareNodeSearch("string/concatenate", { keywords: ["join", "append", "combine"] });
LiteGraph.declareNodeSearch("string/split", { keywords: ["tokenize", "explode"] });
LiteGraph.declareNodeSearch("string/toUpperCase", { keywords: ["upper", "capitalize"] });
LiteGraph.declareNodeSearch("string/contains", { keywords: ["includes", "find"] });
LiteGraph.declareNodeSearch("string/toString", { keywords: ["text", "stringify"] });

LiteGraph.packs.close("litegraph/strings");
