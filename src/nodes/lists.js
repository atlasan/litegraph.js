import { LiteGraph } from "../litegraph.js";
import { DataProblem, dataInput, defineDataNode, growingInputs, parsePath, readPath } from "./datanodes.js";

// Built-in pack: the registrations below belong to litegraph/lists.
// Every node here returns a new list and leaves its input alone. Items are not copied.
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/lists", version: LiteGraph.VERSION, title: "Lists", description: "Make, cut, search, sort and filter lists. Every node returns a new list and leaves its input unchanged.", tags: ["list", "array"], tier: "essential", builtin: true });

const LIST = { name: "list", type: "array", tooltip: "The list. It is not changed." };
const RESULT_LIST = { name: "list", type: "array", tooltip: "A new list." };
const ANY_VALUE = { name: "value", type: 0, nullable: true };
const fieldInput = (tooltip) => dataInput("field", "string", "", tooltip);
/** a position from the start, or from the end when it is negative */
const fromEnd = (index, length) => index < 0 ? length + index : index;
const spliced = (list, ...change) => {
    const copy = [...list];
    copy.splice(...change);
    return copy;
};

defineDataNode("list/make", {
    display_name: "Make List", search_aliases: ["create list", "new array", "collect"],
    description: "Put values together in a list.",
    usage: "Wire the values in order. A free input appears when the last one is wired, and free inputs are not part of the list. A wire without a value gives null.",
    inputs: [{ name: "item 1", type: 0, nullable: true, tooltip: "The first item." }, { name: "item 2", type: 0, nullable: true, tooltip: "The next item." }],
    outputs: [RESULT_LIST],
    dynamic: { inputs: { type: 0, pattern: "item #", min: 2 } },
    examples: [{ title: "Two items", inputs: { "item 1": "a", "item 2": "b" }, outputs: { list: ["a", "b"] } }],
}, function () {
    return this.wiredValues();
}, growingInputs({ name: (index) => `item ${index + 1}` }));

defineDataNode("list/concat", {
    display_name: "Join Lists", search_aliases: ["concat", "combine lists", "append list"], validates: true,
    description: "Put lists one after the other in a new list.",
    usage: "Wire the lists in order. A free input appears when the last one is wired. A wire without a value counts as an empty list. Join, in Strings, makes text from a list instead.",
    inputs: [{ name: "list 1", type: "array", nullable: true, tooltip: "The first list." }, { name: "list 2", type: "array", nullable: true, tooltip: "The next list." }],
    outputs: [RESULT_LIST],
    dynamic: { inputs: { type: "array", pattern: "list #", min: 2 } },
    examples: [{ title: "Two lists", inputs: { "list 1": [1], "list 2": [2, 3] }, outputs: { list: [1, 2, 3] } }],
}, function () {
    const lists = this.wiredValues().filter((list) => list !== null);
    if (!lists.every(Array.isArray)) throw new DataProblem("an input is not a list");
    return lists.flat();
}, growingInputs({ type: "array", name: (index) => `list ${index + 1}` }));

defineDataNode("list/insert", {
    display_name: "Insert Item", search_aliases: ["add item", "push", "append item"],
    description: "Add an item to a list at a position.",
    usage: "Index 0 adds it at the start, and -1 at the end. A position past the end adds it at the end. The input list is not changed; Array Append changes it.",
    inputs: [LIST, { ...ANY_VALUE, tooltip: "The item to add. A missing value adds null." }, dataInput("index", "number", -1, "Where to add it: 0 is the start, -1 the end.", { step: 10, precision: 0 })],
    outputs: [RESULT_LIST],
    examples: [{ title: "At the end", inputs: { list: [1, 2], value: 3, index: -1 }, outputs: { list: [1, 2, 3] } }],
}, (list, value, index) => {
    const at = Math.floor(index);
    return spliced(list, at < 0 ? Math.max(0, list.length + 1 + at) : at, 0, value ?? null);
});

defineDataNode("list/remove_at", {
    display_name: "Remove Item", search_aliases: ["delete item", "remove at"],
    description: "Remove the item at a position from a list.",
    usage: "Index 0 is the first item and -1 the last. A position outside the list removes nothing.",
    inputs: [LIST, dataInput("index", "number", 0, "Which item to remove: 0 is the first, -1 the last.", { step: 10, precision: 0 })],
    outputs: [RESULT_LIST, { name: "removed", type: 0, tooltip: "The removed item, or no value." }],
    examples: [{ title: "The first item", inputs: { list: ["a", "b"], index: 0 }, outputs: { list: ["b"], removed: "a" } }],
}, (list, index) => {
    const at = fromEnd(Math.floor(index), list.length);
    return at >= 0 && at < list.length ? [spliced(list, at, 1), list[at]] : [[...list], undefined];
});

defineDataNode("list/slice", {
    display_name: "Slice List", search_aliases: ["sublist", "part of list", "take", "skip"],
    description: "Take a part of a list.",
    usage: "Start 0 is the first item; a negative start counts from the end. Length -1 takes everything that is left.",
    inputs: [LIST, dataInput("start", "number", 0, "The first item to take. -2 starts two items before the end.", { step: 10, precision: 0 }), dataInput("length", "number", -1, "How many items to take. -1 takes the rest.", { min: -1, step: 10, precision: 0 })],
    outputs: [RESULT_LIST],
    examples: [{ title: "Two items from the second", inputs: { list: [1, 2, 3, 4], start: 1, length: 2 }, outputs: { list: [2, 3] } }],
}, (list, start, length) => {
    const from = Math.max(0, fromEnd(Math.floor(start), list.length));
    return list.slice(from, length < 0 ? undefined : from + Math.floor(length));
});

defineDataNode("list/includes", {
    display_name: "List Includes", search_aliases: ["in list", "has item"],
    description: "Test whether a list has a value.",
    usage: "Texts and numbers match when they are the same: 1 does not match the text 1. Objects match only the same object, not an equal copy.",
    inputs: [LIST, { ...ANY_VALUE, tooltip: "The value to look for." }],
    outputs: [{ name: "result", type: "boolean", tooltip: "True when the list has it." }],
    examples: [{ title: "2 is in the list", inputs: { list: [1, 2], value: 2 }, outputs: { result: true } }],
}, (list, value) => list.includes(value));

defineDataNode("list/index_of", {
    display_name: "Index in List", search_aliases: ["find in list", "position", "index of"],
    description: "Find the position of a value in a list.",
    usage: "The result is the first position, counted from 0, or -1 when the list does not have it. Objects match only the same object.",
    inputs: [LIST, { ...ANY_VALUE, tooltip: "The value to look for." }],
    outputs: [{ name: "index", type: "number", tooltip: "The position from 0, or -1." }],
    examples: [{ title: "The second item", inputs: { list: ["a", "b"], value: "b" }, outputs: { index: 1 } }],
}, (list, value) => list.indexOf(value));

defineDataNode("list/reverse", {
    display_name: "Reverse List", search_aliases: ["backwards", "flip order"],
    description: "Put the items of a list in the opposite order.",
    usage: "Connect a list. To sort from high to low, use Sort List with descending order.",
    inputs: [LIST], outputs: [RESULT_LIST],
    examples: [{ title: "Three items", inputs: { list: [1, 2, 3] }, outputs: { list: [3, 2, 1] } }],
}, (list) => [...list].reverse());

for (const [type, title, index, which] of [["first", "First Item", 0, "first"], ["last", "Last Item", -1, "last"]]) {
    defineDataNode(`list/${type}`, {
        display_name: title, search_aliases: [`${which} of list`, "get item"],
        description: `Get the ${which} item of a list.`,
        usage: "An empty list gives no value. Use Array[i] to read any other position.",
        inputs: [LIST], outputs: [{ name: "item", type: 0, tooltip: `The ${which} item, or no value.` }],
        examples: [{ title: "Three items", inputs: { list: [1, 2, 3] }, outputs: { item: index ? 3 : 1 } }],
    }, (list) => list[fromEnd(index, list.length)]);
}

const SORT_ORDERS = ["ascending", "descending"];
const SORT_KINDS = { Automatic: "auto", "As numbers": "number", "As text": "text" };
const sortRank = (value) => typeof value === "number" ? 0 : typeof value === "string" ? 1 : 2;

defineDataNode("list/sort", {
    display_name: "Sort List", search_aliases: ["order", "sort by field", "rank"], validates: true,
    description: "Sort a list, by its items or by one of their fields.",
    usage: "Leave field empty to sort the items themselves, or write a field such as price or address.city. Automatic sorts numbers by size and texts by character code, with numbers first; choose As numbers when numbers are stored as text. Items without a value come last in both orders, and equal items keep their order.",
    properties: { compare: { default: "auto", type: "enum", values: SORT_KINDS, description: "How to compare: by type, as numbers or as text." } },
    inputs: [LIST, fieldInput("The field to sort by. Empty sorts the items themselves."), dataInput("order", "string", "ascending", "Ascending is low to high and A to Z.", { type: "enum", values: SORT_ORDERS })],
    outputs: [RESULT_LIST],
    examples: [{ title: "Numbers", inputs: { list: [10, 9, 1] }, outputs: { list: [1, 9, 10] } }],
}, function (list, field, order) {
    if (!SORT_ORDERS.includes(order)) throw new DataProblem("order must be ascending or descending");
    const parts = parsePath(field), direction = order === "descending" ? -1 : 1, { compare } = this.properties;
    const keys = list.map((item) => {
        const key = readPath(item, parts);
        if (key === undefined || key === null || Number.isNaN(key)) return undefined;
        if (compare === "text") return String(key);
        if (compare !== "number") return key;
        const number = typeof key === "string" && !key.trim() ? NaN : Number(key);
        return Number.isNaN(number) ? undefined : number;
    });
    return list.map((_, index) => index).sort((a, b) => {
        const x = keys[a], y = keys[b];
        if (x === undefined || y === undefined) return (x === undefined) - (y === undefined);
        const by = sortRank(x) - sortRank(y) || (x < y ? -1 : x > y ? 1 : 0);
        return by * direction;
    }).map((index) => list[index]);
});

const FILTER_TESTS = {
    "==": (field, value) => field === value,
    "!=": (field, value) => field !== value,
    ">": (field, value) => field > value,
    ">=": (field, value) => field >= value,
    "<": (field, value) => field < value,
    "<=": (field, value) => field <= value,
    contains: (field, value) => Array.isArray(field) ? field.includes(value) : typeof field === "string" && field.includes(String(value)),
};
const FILTER_CHOICES = [...Object.keys(FILTER_TESTS), "exists", "is missing"];
/** the value to compare with, as the type of the field: a value typed on the node is always text */
function filterValueFor(field, value) {
    if (typeof value !== "string") return value;
    if (typeof field === "number") return value.trim() === "" ? NaN : Number(value);
    if (typeof field === "boolean") return value === "true" ? true : value === "false" ? false : value;
    return value;
}

defineDataNode("list/filter_by_field", {
    display_name: "Filter by Field", search_aliases: ["where", "select items", "find items", "filter list"], validates: true,
    description: "Keep the items of a list whose field passes a test.",
    usage: "Set field, operator and value, for example price >= 10. Leave field empty to test the items themselves, and write address.city for a nested field. A value typed on the node is compared as a number or as true and false when the field holds one. Items without the field match only is missing.",
    inputs: [
        LIST, fieldInput("The field to test. Empty tests the items themselves."),
        dataInput("operator", "string", "==", "The test.", { type: "enum", values: FILTER_CHOICES }),
        // any type can be wired; typed on the node it is text
        { name: "value", type: 0, property: "value", widget: "text", nullable: true, tooltip: "What to compare the field with." },
    ],
    properties: { value: { default: "", type: "string", description: "What to compare the field with." } },
    outputs: [RESULT_LIST],
    examples: [{ title: "Adults", inputs: { list: [{ age: 20 }, { age: 9 }], field: "age", operator: ">=", value: 18 }, outputs: { list: [{ age: 20 }] } }],
}, (list, field, operator, value) => {
    if (!FILTER_CHOICES.includes(operator)) throw new DataProblem("the operator is unknown");
    const parts = parsePath(field), test = FILTER_TESTS[operator];
    return list.filter((item) => {
        const found = readPath(item, parts);
        if (!test) return (found !== undefined) === (operator === "exists");
        return found !== undefined && test(found, filterValueFor(found, value));
    });
});

defineDataNode("list/pluck_field", {
    display_name: "Pluck Field", search_aliases: ["get field of each", "column", "map field"],
    description: "Get one field of every item, as a list.",
    usage: "Write the field, such as name or address.city. The result has one value per item, in the same order; an item without the field gives null.",
    inputs: [LIST, fieldInput("The field to read.")],
    outputs: [{ name: "values", type: "array", tooltip: "One value per item." }],
    examples: [{ title: "Names", inputs: { list: [{ name: "Ada" }, {}], field: "name" }, outputs: { values: ["Ada", null] } }],
}, (list, field) => {
    const parts = parsePath(field);
    return list.map((item) => readPath(item, parts) ?? null);
});

defineDataNode("list/unique", {
    display_name: "Unique Items", search_aliases: ["distinct", "remove duplicates", "deduplicate"],
    description: "Remove repeated items from a list.",
    usage: "The first of equal items stays, in its place. Leave field empty to compare the items themselves, or write a field such as id to keep one item per value. Texts and numbers are equal when they are the same; objects only when they are the same object.",
    inputs: [LIST, fieldInput("The field to compare. Empty compares the items themselves.")],
    outputs: [RESULT_LIST],
    examples: [{ title: "Repeated numbers", inputs: { list: [1, 2, 1, 3, 2] }, outputs: { list: [1, 2, 3] } }],
}, (list, field) => {
    const parts = parsePath(field), seen = new Set();
    return list.filter((item) => {
        const key = readPath(item, parts);
        return !seen.has(key) && seen.add(key);
    });
});

defineDataNode("list/flatten", {
    display_name: "Flatten List", search_aliases: ["flat", "unnest", "merge lists"],
    description: "Turn a list of lists into one list.",
    usage: "The items of inner lists take the place of the list. Depth says how many levels to open; -1 opens them all.",
    inputs: [LIST, dataInput("depth", "number", 1, "How many levels of lists to open. -1 opens them all.", { min: -1, step: 10, precision: 0 })],
    outputs: [RESULT_LIST],
    examples: [{ title: "One level", inputs: { list: [1, [2, [3]]], depth: 1 }, outputs: { list: [1, 2, [3]] } }],
}, (list, depth) => list.flat(depth < 0 ? Infinity : Math.floor(depth)));

const MAX_RANGE = 1000000;
defineDataNode("list/range", {
    display_name: "Number Range", search_aliases: ["sequence of numbers", "count from to", "series"], validates: true,
    description: "Make a list of evenly spaced numbers.",
    usage: "The list starts at start and goes up or down to end by step, whatever the sign of step. End is included when a step lands on it. A step of 0, or more than a million numbers, is invalid data.",
    inputs: [
        dataInput("start", "number", 0, "The first number."), dataInput("end", "number", 9, "The last number, when a step lands on it."),
        dataInput("step", "number", 1, "The distance between two numbers."),
    ],
    outputs: [{ name: "list", type: "array", tooltip: "The numbers." }],
    examples: [{ title: "Tens", inputs: { start: 0, end: 30, step: 10 }, outputs: { list: [0, 10, 20, 30] } }],
}, (start, end, step) => {
    const size = Math.abs(step), direction = end < start ? -1 : 1;
    if (!(size > 0) || !Number.isFinite(size)) throw new DataProblem("the step must be a number other than 0");
    // a hair of tolerance: 0 to 0.3 by 0.1 has four numbers
    const count = Math.floor(Math.abs(end - start) / size + 1e-9) + 1;
    if (!(count <= MAX_RANGE)) throw new DataProblem("the range has more than a million numbers");
    return Array.from({ length: count }, (_, index) => start + index * size * direction);
});

for (const [type, title, aliases, description, usage, compute, result] of [
    ["sum", "Sum List", ["total", "add all", "add up"], "Add the numbers of a list.", "An empty list gives 0.", (list) => list.reduce((sum, value) => sum + value, 0), 9],
    ["average", "Average of List", ["mean"], "Get the average of the numbers of a list.", "An empty list gives no value.", (list) => list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : undefined, 3],
    ["minimum", "Smallest in List", ["min of list", "lowest"], "Get the smallest number of a list.", "An empty list gives no value.", (list) => list.length ? list.reduce((a, b) => Math.min(a, b)) : undefined, 1],
    ["maximum", "Largest in List", ["max of list", "highest"], "Get the largest number of a list.", "An empty list gives no value.", (list) => list.length ? list.reduce((a, b) => Math.max(a, b)) : undefined, 6],
]) {
    defineDataNode(`list/${type}`, {
        display_name: title, search_aliases: aliases, description, validates: true,
        usage: `${usage} Every item must be a number; use Pluck Field first for a list of objects.`,
        inputs: [LIST], outputs: [{ name: "result", type: "number", tooltip: description }],
        examples: [{ title: "Three numbers", inputs: { list: [2, 6, 1] }, outputs: { result } }],
    }, (list) => {
        if (!list.every((item) => typeof item === "number")) throw new DataProblem("an item of the list is not a number");
        return compute(list);
    });
}

defineDataNode("list/shuffle", {
    display_name: "Shuffle List", search_aliases: ["random order", "mix"],
    description: "Put the items of a list in a random order.",
    usage: "There is a new order on every step in which it runs. To keep one, send it through Sample and Hold.",
    inputs: [LIST], outputs: [RESULT_LIST], execution: { pure: "volatile" },
    examples: ["Shuffle a list of names and take the First Item: it draws a winner."],
}, (list) => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
});

defineDataNode("list/pick_random", {
    display_name: "Pick Random", search_aliases: ["random item", "choose one", "draw"],
    description: "Get a random item of a list.",
    usage: "There is a new choice on every step in which it runs. To keep one, send it through Sample and Hold. An empty list gives no value and index -1.",
    inputs: [LIST], outputs: [{ name: "item", type: 0, tooltip: "The chosen item." }, { name: "index", type: "number", tooltip: "Its position, from 0." }],
    execution: { pure: "volatile" },
    examples: ["Connect a list of greetings: each step gives one of them."],
}, (list) => {
    const index = list.length ? Math.floor(Math.random() * list.length) : -1;
    return [list[index], index];
});

LiteGraph.packs.close("litegraph/lists");
