import { LiteGraph } from "../litegraph.js";

// Built-in pack: the registrations below belong to litegraph/strings.
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/strings", version: LiteGraph.VERSION, title: "Strings", description: "Text operations: compare, concatenate, split, convert and format strings.", tags: ["text", "string"], tier: "essential", builtin: true });

class ToString {
    static title = "toString";
    static desc = "Convert a value to text.";
    static usage = "Connect a value to a. Plain objects use JSON when possible. Other values use JavaScript string conversion.";

    constructor() {
        this.addInput("a", 0);
        this.addOutput("out", "string");
    }

    onExecute() {
        const value = this.getInputData(0);
        let text;
        if (value && value.constructor === Object) {
            try {
                text = JSON.stringify(value);
            } catch {
                text = String(value);
            }
        } else {
            text = String(value);
        }
        this.setOutputData(0, text);
    }
}
LiteGraph.registerNodeType("string/toString", ToString);

class StringCompare {
    static title = "compare";
    static desc = "Compare two values for equality.";
    static usage = "Connect a and b. The comparison uses JavaScript loose equality and is case-sensitive for text.";

    constructor() {
        this.addInput("a", "string");
        this.addInput("b", "string");
        this.addOutput("out", "boolean");
    }

    onExecute() {
        this.setOutputData(0, this.getInputData(0) == this.getInputData(1));
    }
}
LiteGraph.registerNodeType("string/compare", StringCompare);

class StringConcatenate {
    static title = "concatenate";
    static desc = "Join two values in input order.";
    static usage = "Connect a and b. If a wire carries undefined, the other value passes through. With both values present, the result is text.";

    constructor() {
        this.addInput("a", "string");
        this.addInput("b", "string");
        this.addOutput("out", "string");
    }

    onExecute() {
        const a = this.getInputData(0);
        const b = this.getInputData(1);
        this.setOutputData(0, a === undefined ? b : b === undefined ? a : a + "" + b);
    }
}
LiteGraph.registerNodeType("string/concatenate", StringConcatenate);

class StringContains {
    static title = "contains";
    static desc = "Test whether text or a list contains a value.";
    static usage = "Connect the value to search as a and the query as b. Text matching is case-sensitive. Arrays use element membership.";

    constructor() {
        this.addInput("a", "string");
        this.addInput("b", "string");
        this.addOutput("out", "boolean");
    }

    onExecute() {
        const value = this.getInputData(0);
        const query = this.getInputData(1);
        if (query == null) {
            this.setOutputData(0, false);
        } else if (Array.isArray(value)) {
            this.setOutputData(0, value.includes(query));
        } else {
            this.setOutputData(0, typeof value === "string" && value.includes(String(query)));
        }
    }
}
LiteGraph.registerNodeType("string/contains", StringContains);

class ToUpperCase {
    static title = "toUpperCase";
    static desc = "Convert text to uppercase.";
    static usage = "Connect text to a. Values other than strings pass through.";

    constructor() {
        this.addInput("a", "string");
        this.addOutput("out", "string");
    }

    onExecute() {
        const value = this.getInputData(0);
        this.setOutputData(0, value != null && value.constructor === String ? value.toUpperCase() : value);
    }
}
LiteGraph.registerNodeType("string/toUpperCase", ToUpperCase);

class StringSplit {
    static title = "split";
    static desc = "Split text into fields.";
    static usage = "Connect str to text or a list of strings. Wire separator or edit its saved value. A blank separator uses a space.";

    constructor() {
        this.addInput("str", "string,array");
        this.addInput("separator", "string");
        this.addOutput("out", "array");
        this.addProperty("separator", ",", "string");
    }

    onExecute() {
        const value = this.getInputData(0);
        // Keep the historical nullish-wire fallback and blank-means-space behavior.
        const separator = (this.getInputData(1) ?? this.properties.separator) || " ";
        let result = null;
        if (value == null) {
            result = [];
        } else if (value.constructor === String) {
            result = value.split(separator);
        } else if (value.constructor === Array) {
            result = [];
            for (let i = 0; i < value.length; i++) {
                if (typeof value[i] === "string") result[i] = value[i].split(separator);
            }
        }
        this.setOutputData(0, result);
    }
}
LiteGraph.registerNodeType("string/split", StringSplit);

class ToFixed {
    static title = "toFixed";
    static desc = "Format a number with a fixed number of decimal places.";
    static usage = "Connect a number and set precision from 0 to 100. Out-of-range precision uses the nearest limit. Other values pass through.";

    constructor() {
        this.addInput("a", "number");
        this.addOutput("out", "string");
        this.addProperty("precision", 0, "number", { min: 0, max: 100 });
    }

    onExecute() {
        const value = this.getInputData(0);
        if (value != null && value.constructor === Number) {
            const precision = Math.max(0, Math.min(100, Number(this.properties.precision) || 0));
            this.setOutputData(0, value.toFixed(precision));
        } else {
            this.setOutputData(0, value);
        }
    }
}
LiteGraph.registerNodeType("string/toFixed", ToFixed);

class StringToTable {
    static title = "toTable";
    static desc = "Split text into rows and fields.";
    static usage = "Connect multiline text. Each trimmed line becomes one row and separator divides its fields. This is delimiter splitting without CSV quote handling.";

    constructor() {
        this.addInput("", "string");
        this.addOutput("table", "table");
        this.addOutput("rows", "number");
        this.addProperty("value", "", "string");
        this.addProperty("separator", ",", "string");
        this._table = null;
    }

    onExecute() {
        const input = this.getInputData(0);
        if (typeof input !== "string" || input.length === 0) {
            this.setOutputData(0, null);
            this.setOutputData(1, 0);
            return;
        }

        const separator = this.properties.separator || ",";
        if (input !== this._str || separator !== this._last_separator) {
            this._str = input;
            this._last_separator = separator;
            this._table = input.split("\n").map(line => line.trim().split(separator));
        }
        this.setOutputData(0, this._table);
        this.setOutputData(1, this._table.length);
    }
}
LiteGraph.registerNodeType("string/toTable", StringToTable);

LiteGraph.declareNodeExecution([
    "string/toString", "string/compare", "string/concatenate", "string/contains",
    "string/toUpperCase", "string/split", "string/toFixed", "string/toTable",
], { pure: true });

// search synonyms for the wrapped functions (they have no class to carry static keywords)
LiteGraph.declareNodeSearch("string/concatenate", { keywords: ["join", "append", "combine"] });
LiteGraph.declareNodeSearch("string/split", { keywords: ["tokenize", "explode"] });
LiteGraph.declareNodeSearch("string/toUpperCase", { keywords: ["upper", "capitalize"] });
LiteGraph.declareNodeSearch("string/contains", { keywords: ["includes", "find"] });
LiteGraph.declareNodeSearch("string/toString", { keywords: ["text", "stringify"] });

LiteGraph.packs.close("litegraph/strings");
