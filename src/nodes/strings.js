import { LiteGraph } from "../litegraph.js";
import { NodeDefinitions } from "../nodedefs.js";
import { DataProblem, addBoundInput, dataInput, defineDataNode, parsePath, readPath, textOf } from "./datanodes.js";

// Built-in pack: the registrations below belong to litegraph/strings.
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/strings", version: LiteGraph.VERSION, title: "Strings", description: "Text operations: compare, concatenate, split, convert and format strings.", tags: ["text", "string"], tier: "essential", builtin: true });

class ToString {
    static title = "toString"; // the catalog says To String; nodes saved without a title have room for this one
    static def = {
        display_name: "To String",
        description: "Convert a value to text.",
        usage: "Connect any value. Objects become JSON, and a list becomes its items separated by commas; use JSON Stringify for a list as JSON. A missing value gives the text undefined.",
        search_aliases: ["tostring", "number to text"],
        inputs: [{ name: "a", type: 0, tooltip: "The value to convert." }],
        outputs: [{ name: "out", type: "string", tooltip: "The text." }],
        examples: [{ title: "A number", inputs: { a: 12.5 }, outputs: { out: "12.5" } }],
    };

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
    static title = "compare"; // the catalog says Compare Text; nodes saved without a title have room for this one
    static def = {
        display_name: "Compare Text",
        description: "Test whether two texts are the same.",
        usage: "Uppercase and lowercase letters are different. Use Lowercase first to ignore that. The number 1 equals the text 1.",
        search_aliases: ["text equal", "same text"],
        inputs: [
            { name: "a", type: "string", tooltip: "The first text." },
            { name: "b", type: "string", tooltip: "The second text." },
        ],
        outputs: [{ name: "out", type: "boolean", tooltip: "True when they are the same." }],
        examples: [{ title: "The same word", inputs: { a: "red", b: "red" }, outputs: { out: true } }],
    };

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
    static title = "Concatenate";
    static def = {
        display_name: "Concatenate",
        description: "Put two texts together.",
        usage: "Connect a and b. When one has no value, the other passes on alone. Use Join for a list and Format to fill in a sentence.",
        search_aliases: ["concat", "add text"],
        inputs: [
            { name: "a", type: "string", tooltip: "The first text." },
            { name: "b", type: "string", tooltip: "The text after it." },
        ],
        outputs: [{ name: "out", type: "string", tooltip: "Both texts together." }],
        examples: [{ title: "A greeting", inputs: { a: "Hello ", b: "Ada" }, outputs: { out: "Hello Ada" } }],
    };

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
    static title = "Contains";
    static def = {
        display_name: "Contains",
        description: "Test whether a text has a piece of text, or a list has an item.",
        usage: "Connect what to search in to a and what to look for to b. Uppercase and lowercase letters are different.",
        search_aliases: ["has text", "search text"],
        inputs: [
            { name: "a", type: "string", tooltip: "The text or list to search in." },
            { name: "b", type: "string", tooltip: "What to look for." },
        ],
        outputs: [{ name: "out", type: "boolean", tooltip: "True when it is there." }],
        examples: [{ title: "A name", inputs: { a: "Hello Ada", b: "Ada" }, outputs: { out: true } }],
    };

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
    static title = "Uppercase";
    static def = {
        display_name: "Uppercase",
        description: "Change text to uppercase letters.",
        usage: "Connect a text. Any other value passes unchanged.",
        search_aliases: ["touppercase", "capital letters"],
        inputs: [{ name: "a", type: "string", tooltip: "The text." }],
        outputs: [{ name: "out", type: "string", tooltip: "The text in uppercase." }],
        examples: [{ title: "A name", inputs: { a: "ada" }, outputs: { out: "ADA" } }],
    };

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
    static inputProperties = { separator: "separator" };

    static title = "Split";
    static def = {
        display_name: "Split",
        description: "Cut a text into a list.",
        usage: "Set separator to what stands between the parts, such as a comma. Two separators in a row give an empty part. An empty separator cuts at spaces. A list of texts gives a list per text. Join does the opposite.",
        search_aliases: ["text to list", "separate"],
        properties: {
            separator: { default: ",", type: "string", description: "What stands between the parts." },
        },
        inputs: [
            { name: "str", type: "string,array", tooltip: "The text to cut." },
            { name: "separator", type: "string", property: "separator", tooltip: "What stands between the parts." },
        ],
        outputs: [{ name: "out", type: "array", tooltip: "The parts." }],
        examples: [{ title: "Values separated by commas", inputs: { str: "a,b,,c", separator: "," }, outputs: { out: ["a", "b", "", "c"] } }],
    };

    constructor() {
        this.addInput("str", "string,array");
        this.addInput("separator", "string");
        this.addOutput("out", "array");
        this.addProperty("separator", ",", "string");
        addBoundInput(this, "separator", { type: "string" });
    }

    onConfigure() {
        // graphs saved before these settings had controls keep their layout
        NodeDefinitions.dropLooseControls(this);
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
    static inputProperties = { precision: "precision" };

    static title = "toFixed"; // the catalog says To Fixed; nodes saved without a title have room for this one
    static def = {
        display_name: "To Fixed",
        description: "Write a number with a fixed number of decimals.",
        usage: "Set precision to 2 to write 5 as 5.00. The result is text; use Round to keep a number. Anything that is not a number passes unchanged.",
        search_aliases: ["tofixed", "format number", "decimals"],
        properties: {
            precision: { default: 0, type: "number", description: "How many decimals, from 0 to 100." },
        },
        inputs: [
            { name: "a", type: "number", tooltip: "The number." },
            { name: "precision", type: "number", property: "precision", tooltip: "How many decimals, from 0 to 100." },
        ],
        outputs: [{ name: "out", type: "string", tooltip: "The number as text." }],
        examples: [{ title: "Two decimals", inputs: { a: 3.14159, precision: 2 }, outputs: { out: "3.14" } }],
    };

    constructor() {
        this.addInput("a", "number");
        this.addOutput("out", "string");
        this.addProperty("precision", 0, "number", { min: 0, max: 100 });
        addBoundInput(this, "precision", { min: 0, max: 100, step: 10, precision: 0 });
    }

    onConfigure() {
        // graphs saved before these settings had controls keep their layout
        NodeDefinitions.dropLooseControls(this);
    }

    onExecute() {
        const value = this.getInputData(0);
        if (value != null && value.constructor === Number) {
            const precision = Math.max(0, Math.min(100, Number(this.getInputOrProperty("precision")) || 0));
            this.setOutputData(0, value.toFixed(precision));
        } else {
            this.setOutputData(0, value);
        }
    }
}
LiteGraph.registerNodeType("string/toFixed", ToFixed);

class StringToTable {
    static title = "toTable"; // the catalog says To Table; nodes saved without a title have room for this one
    static def = {
        display_name: "To Table",
        description: "Cut a text into rows and columns.",
        usage: "Each line becomes a row, and separator in Details cuts it into cells. Quotes have no special meaning, so a cell cannot hold the separator.",
        search_aliases: ["totable", "csv", "parse table"],
        properties: {
            value: { default: "", type: "string", description: "Not used. Kept for older graphs." },
            separator: { default: ",", type: "string", description: "What stands between two cells." },
        },
        inputs: [{ name: "", type: "string", tooltip: "The text, one row per line." }],
        outputs: [
            { name: "table", type: "table", tooltip: "The table: a list of rows." },
            { name: "rows", type: "number", tooltip: "How many rows it has." },
        ],
        examples: ["The lines a,b and c,d give a table with two rows of two cells."],
    };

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

// ---- operations on one text, or on every text of a list ---------------------------------------

const TEXT = { name: "text", type: "string", tooltip: "The text." };
const TEXT_OR_LIST = { name: "text", type: "string,array", tooltip: "A text, or a list of texts." };
const TEXT_RESULT = { name: "text", type: "string,array", tooltip: "The new text, or a new list of texts." };

/** applies `change` to a text or to each text of a list */
function eachText(text, change) {
    if (!Array.isArray(text)) return change(text);
    if (!text.every((item) => typeof item === "string")) throw new DataProblem("an item of the list is not text");
    return text.map(change);
}

defineDataNode("string/lowercase", {
    display_name: "Lowercase", search_aliases: ["tolowercase", "lower", "small letters"], validates: true,
    description: "Change text to lowercase letters.",
    usage: "Connect a text, or a list of texts to change each one.",
    inputs: [TEXT_OR_LIST], outputs: [TEXT_RESULT],
    examples: [{ title: "A name", inputs: { text: "ADA" }, outputs: { text: "ada" } }],
}, (text) => eachText(text, (item) => item.toLowerCase()));

const TRIM_SIDES = { both: "trim", start: "trimStart", end: "trimEnd" };
defineDataNode("string/trim", {
    display_name: "Trim", search_aliases: ["strip", "remove spaces", "clean text"], validates: true,
    description: "Remove spaces and line breaks from the ends of a text.",
    usage: "Connect a text, or a list of texts to trim each one. Spaces inside the text stay. Set side in Details to trim only the start or the end.",
    properties: { side: { default: "both", type: "enum", values: Object.keys(TRIM_SIDES), description: "Which end to trim." } },
    inputs: [TEXT_OR_LIST], outputs: [TEXT_RESULT],
    examples: [{ title: "Each text of a list", inputs: { text: [" Ada ", "Bo "] }, outputs: { text: ["Ada", "Bo"] } }],
}, function (text) {
    const method = Object.hasOwn(TRIM_SIDES, this.properties.side) ? TRIM_SIDES[this.properties.side] : "trim";
    return eachText(text, (item) => item[method]());
});

defineDataNode("string/replace", {
    display_name: "Replace", search_aliases: ["substitute", "find and replace", "swap text"], validates: true,
    description: "Replace a piece of text with another.",
    usage: "Every match is replaced; turn all off to replace only the first. The search is literal and tells uppercase from lowercase. An empty find changes nothing. Leave with empty to remove the matches.",
    inputs: [
        TEXT_OR_LIST, dataInput("find", "string", "", "The text to look for."), dataInput("with", "string", "", "What to put in its place."),
        dataInput("all", "boolean", true, "Replace every match, or only the first."),
    ],
    outputs: [TEXT_RESULT],
    examples: [{ title: "Every match", inputs: { text: "a-b-c", find: "-", with: "+" }, outputs: { text: "a+b+c" } }],
}, (text, find, replacement, all) => eachText(text, (item) => {
    if (find === "") return item;
    // a function, so $& and other patterns in the replacement stay literal
    return all ? item.replaceAll(find, () => replacement) : item.replace(find, () => replacement);
}));

for (const [type, title, method, where] of [["starts_with", "Starts With", "startsWith", "starts"], ["ends_with", "Ends With", "endsWith", "ends"]]) {
    defineDataNode(`string/${type}`, {
        display_name: title, search_aliases: [where === "starts" ? "prefix" : "suffix", "begins with"].slice(0, where === "starts" ? 2 : 1),
        description: `Test whether a text ${where} with another.`,
        usage: "The test tells uppercase from lowercase. Use Lowercase first to ignore the difference. Empty text always matches.",
        inputs: [TEXT, dataInput("find", "string", "", `What the text should ${where.slice(0, -1)} with.`)],
        outputs: [{ name: "result", type: "boolean", tooltip: `True when the text ${where} with it.` }],
        examples: [{ title: "A file name", inputs: { text: "photo.png", find: where === "starts" ? "photo" : ".png" }, outputs: { result: true } }],
    }, (text, find) => text[method](find));
}

defineDataNode("string/index_of", {
    display_name: "Index in Text", search_aliases: ["find text", "position of", "index of"],
    description: "Find the position of a piece of text.",
    usage: "The result is the first position, counted from 0, or -1 when it is not there. Positions count UTF-16 units, as in Slice Text and Length: most letters are one, most emoji are two.",
    inputs: [TEXT, dataInput("find", "string", "", "The text to look for.")],
    outputs: [{ name: "index", type: "number", tooltip: "The position from 0, or -1." }],
    examples: [{ title: "Find the @", inputs: { text: "ada@example.com", find: "@" }, outputs: { index: 3 } }],
}, (text, find) => text.indexOf(find));

defineDataNode("string/slice", {
    display_name: "Slice Text", search_aliases: ["substring", "part of text", "cut", "left", "right"],
    description: "Take a part of a text.",
    usage: "Start 0 is the first character; a negative start counts from the end. Length -1 takes everything that is left. Positions count UTF-16 units: most letters are one, most emoji are two.",
    inputs: [
        TEXT, dataInput("start", "number", 0, "The first character to take. -3 starts three before the end.", { step: 10, precision: 0 }),
        dataInput("length", "number", -1, "How many characters to take. -1 takes the rest.", { min: -1, step: 10, precision: 0 }),
    ],
    outputs: [{ name: "text", type: "string", tooltip: "The part." }],
    examples: [{ title: "The last three", inputs: { text: "photo.png", start: -3 }, outputs: { text: "png" } }],
}, (text, start, length) => {
    const from = Math.max(0, start < 0 ? text.length + Math.floor(start) : Math.floor(start));
    return text.slice(from, length < 0 ? undefined : from + Math.floor(length));
});

defineDataNode("string/join", {
    display_name: "Join", search_aliases: ["implode", "list to text"], validates: true,
    description: "Put the items of a list together in one text.",
    usage: "Set separator to what goes between the items, such as a comma. Null items give empty text, and objects are written as JSON. Split does the opposite.",
    inputs: [{ name: "list", type: "array", tooltip: "The items to join." }, dataInput("separator", "string", ", ", "The text between two items. It can be empty.")],
    outputs: [{ name: "text", type: "string", tooltip: "The joined text." }],
    examples: [{ title: "Names", inputs: { list: ["Ada", "Bo"], separator: ", " }, outputs: { text: "Ada, Bo" } }],
}, (list, separator) => list.map(textOf).join(separator));

defineDataNode("string/format", {
    display_name: "Format", search_aliases: ["template", "fill in", "message", "interpolate text"], validates: true,
    description: "Fill in the names between braces in a text.",
    usage: "Connect an object and write its fields in braces, such as Hello {name} or {address.city}. A list uses positions, {0}. Any other value is {value}. Write {{ and }} for real braces. A name without a value stays as it is written; set missing to empty text in Details to remove it.",
    properties: { missing: { default: "keep", type: "enum", values: { "Keep the name": "keep", "Empty text": "empty" }, description: "What to write for a name without a value." } },
    inputs: [{ name: "values", type: 0, nullable: true, tooltip: "An object, a list or one value." }, dataInput("template", "string", "Hello {name}", "The text, with names in braces.")],
    outputs: [{ name: "text", type: "string", tooltip: "The filled-in text." }],
    examples: [{ title: "A greeting", inputs: { values: { name: "Ada" }, template: "Hello {name}" }, outputs: { text: "Hello Ada" } }],
}, function (values, template) {
    const source = values !== null && typeof values === "object" ? values : { value: values };
    return template.replace(/\{\{|\}\}|\{([^{}]+)\}/g, (match, name) => {
        if (name === undefined) return match[0];
        const value = readPath(source, parsePath(name.trim()));
        return value === undefined || value === null ? (this.properties.missing === "empty" ? "" : match) : textOf(value);
    });
});

const MAX_TEXT = 1000000;
const PATTERN_INPUTS = [
    dataInput("pattern", "string", "", "The regular expression, without slashes, such as [0-9]+."),
    dataInput("ignore_case", "boolean", false, "Treat uppercase and lowercase as the same."),
];
/** the compiled pattern of a node, kept until the text changes */
function patternOf(node, pattern, ignoreCase) {
    const flags = ignoreCase ? "gi" : "g";
    if (node._pattern?.source !== pattern || node._pattern.flags !== flags) {
        let expression;
        try { expression = new RegExp(pattern, flags); } catch { throw new DataProblem("the pattern is not a valid regular expression"); }
        node._pattern = { source: pattern, flags, expression };
    }
    node._pattern.expression.lastIndex = 0;
    return node._pattern.expression;
}

defineDataNode("string/match_pattern", {
    display_name: "Match Pattern", search_aliases: ["regex", "regular expression", "extract text", "find pattern"], validates: true,
    description: "Find the parts of a text that fit a regular expression.",
    usage: "Write a pattern such as [0-9]+ for digits. match is the first part that fits, groups what its parentheses found, and all every part that fits. An empty pattern finds nothing. A complicated pattern on a long text can take very long.",
    inputs: [TEXT, ...PATTERN_INPUTS],
    outputs: [
        { name: "found", type: "boolean", tooltip: "True when some part fits." }, { name: "match", type: "string", tooltip: "The first part that fits, or an empty text." },
        { name: "groups", type: "array", tooltip: "What the parentheses found in the first match." }, { name: "all", type: "array", tooltip: "Every part that fits." },
    ],
    examples: [{ title: "Numbers in a text", inputs: { text: "12 cats, 5 dogs", pattern: "([0-9]+) (cat|dog)s" }, outputs: { found: true, match: "12 cats", groups: ["12", "cat"], all: ["12 cats", "5 dogs"] } }],
}, function (text, pattern, ignoreCase) {
    if (pattern === "") return [false, "", [], []];
    const matches = [...text.matchAll(patternOf(this, pattern, ignoreCase))];
    const [first] = matches;
    return first ? [true, first[0], first.slice(1).map((group) => group ?? null), matches.map((match) => match[0])] : [false, "", [], []];
});

defineDataNode("string/replace_pattern", {
    display_name: "Replace Pattern", search_aliases: ["regex replace", "regular expression replace"], validates: true,
    description: "Replace the parts of a text that fit a regular expression.",
    usage: "Every match is replaced. In with, $1 is what the first parentheses found and $& the whole match; write $$ for a real dollar sign. An empty pattern changes nothing. Use Replace for a plain text.",
    inputs: [TEXT_OR_LIST, ...PATTERN_INPUTS, dataInput("with", "string", "", "What to put in its place.")],
    outputs: [TEXT_RESULT],
    examples: [{ title: "Swap two words", inputs: { text: "Lovelace Ada", pattern: "([A-Za-z]+) ([A-Za-z]+)", with: "$2 $1" }, outputs: { text: "Ada Lovelace" } }],
}, function (text, pattern, ignoreCase, replacement) {
    const expression = pattern === "" ? null : patternOf(this, pattern, ignoreCase);
    return eachText(text, (item) => expression ? item.replace(expression, replacement) : item);
});

defineDataNode("string/repeat", {
    display_name: "Repeat", search_aliases: ["repeat text", "duplicate text", "times"], validates: true,
    description: "Repeat a text a number of times.",
    usage: "Count 0 gives an empty text. A result of more than a million characters is invalid data.",
    inputs: [TEXT, dataInput("count", "number", 2, "How many times.", { min: 0, step: 10, precision: 0 })],
    outputs: [{ name: "text", type: "string", tooltip: "The repeated text." }],
    examples: [{ title: "A line", inputs: { text: "-", count: 5 }, outputs: { text: "-----" } }],
}, (text, count) => {
    const times = Math.max(0, Math.floor(count)) || 0;
    if (text.length * times > MAX_TEXT || times > MAX_TEXT) throw new DataProblem("the result has more than a million characters");
    return text.repeat(times);
});

defineDataNode("string/pad", {
    display_name: "Pad", search_aliases: ["pad text", "leading zeros", "align text", "fill"], validates: true,
    description: "Fill a text up to a length.",
    usage: "The fill goes before the text, so 7 becomes 007; choose end in Details to put it after. A longer text stays as it is.",
    properties: { side: { default: "start", type: "enum", values: ["start", "end"], description: "Where the fill goes." } },
    inputs: [TEXT, dataInput("length", "number", 3, "The length to reach.", { min: 0, step: 10, precision: 0 }), dataInput("fill", "string", "0", "The text to fill with.")],
    outputs: [{ name: "text", type: "string", tooltip: "The filled text." }],
    examples: [{ title: "Leading zeros", inputs: { text: "7", length: 3, fill: "0" }, outputs: { text: "007" } }],
}, function (text, length, fill) {
    if (length > MAX_TEXT) throw new DataProblem("the result has more than a million characters");
    return this.properties.side === "end" ? text.padEnd(length, fill) : text.padStart(length, fill);
});

defineDataNode("string/title_case", {
    display_name: "Title Case", search_aliases: ["capitalize words", "uppercase first letter"], validates: true,
    description: "Start each word of a text with a capital letter.",
    usage: "The other letters become lowercase; turn lower_rest off in Details to leave them. Set each to first to change only the first word.",
    properties: {
        each: { default: "word", type: "enum", values: { "Every word": "word", "First word": "first" }, description: "Which words get a capital." },
        lower_rest: { default: true, type: "boolean", description: "Change the other letters to lowercase." },
    },
    inputs: [TEXT_OR_LIST], outputs: [TEXT_RESULT],
    examples: [{ title: "A name", inputs: { text: "ada LOVELACE" }, outputs: { text: "Ada Lovelace" } }],
}, function (text) {
    const { each, lower_rest } = this.properties;
    return eachText(text, (item) => (lower_rest ? item.toLowerCase() : item)
        .replace(each === "first" ? /^(\P{L}*)(\p{L})/u : /(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase()));
});

defineDataNode("string/base64_encode", {
    display_name: "Base64 Encode", search_aliases: ["to base64", "btoa"],
    description: "Write a text as Base64.",
    usage: "The text is taken as UTF-8, so every character works. Base64 is a way to write data, not a protection.",
    inputs: [TEXT], outputs: [{ name: "text", type: "string", tooltip: "The Base64 text." }],
    examples: [{ title: "A word", inputs: { text: "Zoë" }, outputs: { text: "Wm/Dqw==" } }],
}, (text) => {
    let binary = "";
    for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
    return btoa(binary);
});

defineDataNode("string/base64_decode", {
    display_name: "Base64 Decode", search_aliases: ["from base64", "atob"], validates: true,
    description: "Read a text written as Base64.",
    usage: "Connect Base64 made from UTF-8 text. Anything else is invalid data.",
    inputs: [TEXT], outputs: [{ name: "text", type: "string", tooltip: "The text." }],
    examples: [{ title: "A word", inputs: { text: "Wm/Dqw==" }, outputs: { text: "Zoë" } }],
}, (text) => {
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(text), (char) => char.charCodeAt(0)));
    } catch {
        throw new DataProblem("the text is not Base64 of UTF-8 text");
    }
});

defineDataNode("string/url_encode", {
    display_name: "URL Encode", search_aliases: ["encode uri", "percent encoding", "escape url"], validates: true,
    description: "Make a text safe to use as a part of a web address.",
    usage: "Use it on one part, such as a search word, not on a whole address: / and ? are written as codes too.",
    inputs: [TEXT], outputs: [{ name: "text", type: "string", tooltip: "The encoded text." }],
    examples: [{ title: "Two words", inputs: { text: "cats & dogs" }, outputs: { text: "cats%20%26%20dogs" } }],
}, (text) => {
    try { return encodeURIComponent(text); } catch { throw new DataProblem("the text has half of a character"); }
});

defineDataNode("string/url_decode", {
    display_name: "URL Decode", search_aliases: ["decode uri", "unescape url"], validates: true,
    description: "Read a text taken from a web address.",
    usage: "Codes such as %20 become characters again. A plus sign stays a plus sign.",
    inputs: [TEXT], outputs: [{ name: "text", type: "string", tooltip: "The text." }],
    examples: [{ title: "Two words", inputs: { text: "cats%20%26%20dogs" }, outputs: { text: "cats & dogs" } }],
}, (text) => {
    try { return decodeURIComponent(text); } catch { throw new DataProblem("a code after % is wrong"); }
});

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

// basic nodes come first in search (def.common)
LiteGraph.declareNodeSearch(["string/concatenate", "string/toString", "string/format"], { common: 0.25 });
