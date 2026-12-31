import { LiteGraph } from "./litegraph.js";
import { SubgraphDefs } from "./subgraphdefs.js";

/**
 * Node search without a DOM: query parsing, matching and ranking over node definitions
 * (LiteGraph.getNodeDefinition), plus a registry of definition filters.
 * Plan: agents/plans/2026-12-04-node-search.md.
 *
 * Query syntax (see parseQuery): plain words must all match; `"two words"` is a phrase; prefixes
 * narrow the result: `i:number` / `o:string` (has an input / output of that type; `i:` alone: has
 * inputs), `c:math` (category, or a sub-category), `s:core` (source), `p:strings` (pack), `#pure` or
 * `t:pure` (tag), `is:favorite|recent|deprecated|experimental|all` (flags; the last three also show what
 * the definition filters hide). A leading `-` excludes: `-vec3`, `-"to string"`, `-c:math`.
 * Everything combines freely: `add i:number -c:math3d`. registerQueryPrefix adds prefixes.
 *
 * Matching. Each definition gets a cached search entry (rebuilt when its definition object is
 * replaced): one or more values per field (title; type and its last segment; aliases; tags;
 * keywords; category; pack; description), each normalized (lower case, accents removed), split
 * into tokens (spaces, punctuation, camelCase) and reduced to initials. A query word scores its best
 * tier against every value, times the field weight:
 *
 *   exact value 100 · first word 80 · whole word 65 · value prefix 60 · word prefix 50 ·
 *   initials 48 (prefix of the initials 40; titles, types and aliases) · substring 25 · typo 22 (one edit; 18 for two) ·
 *   subsequence up to 15
 *
 * Typos (Damerau-Levenshtein ≤ 1 from 4 letters, ≤ 2 from 8) and subsequences (from 3 letters) are
 * tried on titles, types, aliases and keywords only, and only when no stronger tier matched. Every
 * word must match somewhere. A result earns a bonus when its words appear in query order inside
 * one value. Results are sorted by score, then how common the node is, then title, then type.
 *
 * Common nodes. A definition's `common` (1: a primitive such as Const Number, 0.25: an everyday node
 * such as Add) earns up to `weights.common` points for the words that match the node's own name,
 * aliases or keywords, so "num" lists Const Number before Length, but never more than an exact title
 * (`LiteGraph.Search.CommonFirst`).
 */

/** default weights; presets and `configure({weights})` override them (also NodeSearch.WEIGHTS) */
const NODE_SEARCH_WEIGHTS = Object.freeze({
    // text: multipliers per field
    title: 1, type: 0.9, aliases: 0.85, tags: 0.8, keywords: 0.7, category: 0.5, pack: 0.4, description: 0.25,
    // operator symbols (`>`, `<=`, `&&`…) and their word aliases ("greater", "not equal"): see NodeSearch.OPERATORS
    operators: 0.8,
    // points per slot grade in a connection context (exact 3 × 8 = 24, wildcard 8)
    context: 8,
    // points from the source node of a connection: same category, same pack
    sameCategory: 4, samePack: 3,
    // usage: a favourite; a recent type (newest gets it all, the oldest of the ring almost none);
    // frequency (frecency f with a half-life, scaled by 1 − e^(−f/3): 28% after one use, 63% after three)
    favorite: 15, recent: 8, frequent: 12,
    // a primitive (def.common 1) found by its own name; less than the habits together, so they can still win
    common: 20,
    // subtracted: deprecated and experimental types (when the filters show them at all)
    deprecated: 30, experimental: 4,
});

/** named weight sets (setting LiteGraph.Search.Weights, configure({preset})); also NodeSearch.PRESETS */
const NODE_SEARCH_PRESETS = Object.freeze({
    /** the defaults */
    balanced: Object.freeze({ weights: Object.freeze({}) }),
    /** close to the 0.18 ranking: no typos or subsequences, no habits, no common or source node bonus */
    strict: Object.freeze({ fuzzy: "off", weights: Object.freeze({ favorite: 0, recent: 0, frequent: 0, common: 0, sameCategory: 0, samePack: 0 }) }),
    /** your own habits weigh more than small text differences */
    habit: Object.freeze({ weights: Object.freeze({ favorite: 35, recent: 25, frequent: 35 }) }),
});

/** sort orders of search results (setting LiteGraph.Search.Sort); also NodeSearch.SORT_MODES */
const NODE_SEARCH_SORT_MODES = Object.freeze(["relevance", "az", "category", "recent", "frequent"]);

/**
 * What the user picks: favourites, recently inserted types and how often each type is inserted
 * (`LiteGraph.nodeSearch.usage`). Favourites and recents are the palette's settings
 * (`LiteGraph.Palette.Favorites`, `LiteGraph.Palette.Recent`), so the palette and the search agree;
 * counts live in the hidden setting `LiteGraph.Search.Usage`. With `LiteGraph.Search.RememberUsage`
 * off nothing is recorded and recents and counts do not rank (favourites still do).
 *
 * Frequency is a frecency: each insertion adds 1 to a score that halves every `halfLife` ms
 * (default 14 days), so a type used daily last month ranks below one used daily this week.
 */
export class NodeSearchUsage {

    static RECENT_LIMIT = 30;
    /** types whose counts are kept (the lowest frecency is dropped first) */
    static COUNT_LIMIT = 500;
    static HALF_LIFE = 14 * 24 * 3600 * 1000;
    static SETTINGS = Object.freeze({
        favorites: "LiteGraph.Palette.Favorites", recent: "LiteGraph.Palette.Recent",
        counts: "LiteGraph.Search.Usage", remember: "LiteGraph.Search.RememberUsage",
    });

    /** @param {() => object|null} [settings] - the settings store (default: LiteGraph.settings) */
    constructor(settings = () => LiteGraph.settings) {
        this._settings = settings;
        this.halfLife = NodeSearchUsage.HALF_LIFE;
        /** without a settings store (or before its settings are defined), values live here */
        this._memory = {};
        this._listeners = new Set();
    }

    /**
     * Calls `listener()` after favourites, recents or counts change through this store, so a view
     * (the Nodes palette) can follow what the search box records.
     * @returns {() => void} disposer
     */
    subscribe(listener) {
        if (typeof listener !== "function") throw new TypeError("listener must be a function");
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    _changed() {
        for (const listener of [...this._listeners]) {
            try { listener(); } catch (error) { LiteGraph.log_warn?.("nodesearch", "usage listener", error); }
        }
    }

    _get(key) {
        const id = NodeSearchUsage.SETTINGS[key];
        const settings = this._settings?.();
        if (settings?.has?.(id)) return settings.get(id);
        return this._memory[id];
    }

    _set(key, value) {
        const id = NodeSearchUsage.SETTINGS[key];
        const settings = this._settings?.();
        if (settings?.has?.(id)) settings.set(id, value);
        else this._memory[id] = value;
    }

    static _types(value) {
        return Array.isArray(value) ? value.filter((type) => typeof type === "string" && type) : [];
    }

    /** false when LiteGraph.Search.RememberUsage is off */
    get remember() {
        return this._get("remember") !== false;
    }

    /** @returns {string[]} */
    favorites() {
        return NodeSearchUsage._types(this._get("favorites"));
    }

    isFavorite(type) {
        return this.favorites().includes(type);
    }

    /** Adds or removes a favourite (`on` defaults to the opposite); returns whether it is one now. */
    toggleFavorite(type, on = !this.isFavorite(type)) {
        if (typeof type !== "string" || !type) return false;
        const list = this.favorites().filter((entry) => entry !== type);
        if (on) list.push(type);
        this._set("favorites", list);
        this._changed();
        return on;
    }

    /** @returns {string[]} recently inserted types, newest first */
    recent() {
        return NodeSearchUsage._types(this._get("recent"));
    }

    _counts() {
        const value = this._get("counts");
        return value && typeof value === "object" && value.types && typeof value.types === "object" ? value.types : {};
    }

    _decayed(entry, now) {
        if (!entry || !(entry.score > 0)) return 0;
        const age = Math.max(0, now - (entry.last ?? now));
        return entry.score * 2 ** (-age / this.halfLife);
    }

    /** how many times a type was inserted */
    count(type) {
        return this._counts()[type]?.count ?? 0;
    }

    /** the type's frecency at `now`: insertions, each halved every halfLife */
    frecency(type, now = Date.now()) {
        return this._decayed(this._counts()[type], now);
    }

    /**
     * Records an insertion: the type moves to the front of the recents and its frecency grows by one.
     * @returns {boolean} false when nothing was recorded (RememberUsage off, or no type)
     */
    record(type, { now = Date.now() } = {}) {
        if (typeof type !== "string" || !type || !this.remember) return false;
        this._set("recent", [type, ...this.recent().filter((entry) => entry !== type)].slice(0, NodeSearchUsage.RECENT_LIMIT));
        const types = { ...this._counts() };
        const previous = types[type];
        types[type] = { count: (previous?.count ?? 0) + 1, score: this._decayed(previous, now) + 1, last: now };
        const names = Object.keys(types);
        if (names.length > NodeSearchUsage.COUNT_LIMIT) {
            names.sort((a, b) => this._decayed(types[a], now) - this._decayed(types[b], now));
            for (const name of names.slice(0, names.length - NodeSearchUsage.COUNT_LIMIT)) if (name !== type) delete types[name];
        }
        this._set("counts", { version: 1, types });
        this._changed();
        return true;
    }

    /** Forgets recents and counts; `favorites: true` forgets the favourites too. */
    clear({ favorites = false } = {}) {
        this._set("recent", []);
        this._set("counts", { version: 1, types: {} });
        if (favorites) this._set("favorites", []);
        this._changed();
    }

    /**
     * Everything ranking needs, read once per search.
     * @returns {{now: number, remember: boolean, favorites: Set<string>, recent: Map<string, number>,
     *   recentLimit: number, frecency(type: string): number}}
     */
    snapshot(now = Date.now()) {
        const counts = this._counts();
        const remember = this.remember;
        return {
            now, remember,
            favorites: new Set(this.favorites()),
            recent: new Map((remember ? this.recent() : []).map((type, index) => [type, index])),
            recentLimit: NodeSearchUsage.RECENT_LIMIT,
            frecency: (type) => (remember ? this._decayed(counts[type], now) : 0),
        };
    }
}

/** tier scores of one word against one value (also NodeSearch.TIERS) */
const NODE_SEARCH_TIERS = Object.freeze({
    exact: 100, firstWord: 80, word: 65, prefix: 60, wordPrefix: 50, initials: 48, initialsPrefix: 40,
    substring: 25, typo: 22, typo2: 18, subsequence: 15, orderBonus: 10, sameValue: 12,
});

/** contextMatch without probing, for a type whose slots nothing declares */
const UNKNOWN_SLOTS = Object.freeze({ grade: 0, slot: null, unknown: true });

/** names of the event slot type (LiteGraph.EVENT / ACTION are -1) */
const EVENT_TYPE_NAMES = new Set(["_event_", "event", "action", "-1"]);

/** fields where typo and subsequence matching applies (the rest are too long or too noisy) */
const FUZZY_FIELDS = new Set(["title", "type", "aliases", "keywords"]);
/** fields whose initials are matched ("tuc" → toUpperCase, "mtn" → math/to_number) */
const INITIALS_FIELDS = new Set(["title", "type", "aliases"]);
/** characters an operator symbol is made of; a run of them is one operator token ("->" is not ">") */
const OPERATOR_RUN = /[=!<>&|+\-*/%^]+/g;
const OPERATOR_ONLY = /^[=!<>&|+\-*/%^]+$/;

/**
 * Words that mean the same thing in a node search. A query word with no direct match is also
 * tried as each word of its group, scored at NodeSearch.SYNONYM_FACTOR. Add groups with
 * NodeSearch.registerSynonyms; LiteGraph.Search.Synonyms switches the expansion off.
 */
const NODE_SEARCH_SYNONYMS = [
    ["string", "text", "str", "multiline", "textarea"],
    ["number", "float", "int", "integer", "num", "numeric", "double"],
    ["boolean", "bool", "toggle", "flag", "checkbox", "switch"],
    ["array", "list", "sequence", "vector"],
    ["object", "dict", "dictionary", "record", "struct"],
    ["concatenate", "concat", "join", "append"],
    ["remove", "delete", "erase"],
    ["print", "log", "console"],
    ["watch", "inspect", "preview", "monitor"],
    ["compare", "equal", "equals"],
    ["image", "picture", "texture"],
    ["random", "rand", "noise"],
];

export class NodeSearch {

    /** how much a synonym match counts against a direct match of the same strength */
    static SYNONYM_FACTOR = 0.6;
    static _synonyms = null;

    /**
     * Adds a group of words that mean the same thing (merged with the groups they share a word with).
     * @param {string[]} words
     */
    static registerSynonyms(words) {
        const table = NodeSearch._synonymTable();
        const group = new Set();
        for (const word of words ?? []) {
            const key = NodeSearch.normalize(word);
            if (!key) continue;
            group.add(key);
            for (const other of table.get(key) ?? []) group.add(other);
        }
        for (const word of group) table.set(word, group);
        NodeSearch._prepared = new WeakMap(); // prepared queries hold their synonyms
    }

    /** the other words of a word's synonym group (normalized), or [] */
    static synonymsOf(word) {
        const key = NodeSearch.normalize(word);
        const group = NodeSearch._synonymTable().get(key);
        return group ? [...group].filter((other) => other !== key) : [];
    }

    static _synonymTable() {
        if (!NodeSearch._synonyms) {
            NodeSearch._synonyms = new Map();
            for (const group of NODE_SEARCH_SYNONYMS) NodeSearch.registerSynonyms(group);
        }
        return NodeSearch._synonyms;
    }

    /** the 0.18 prefixes (kept for compatibility; see QUERY_PREFIXES for all built-ins) */
    static FILTER_PREFIXES = ["i", "o", "c", "s"];
    /**
     * Operator symbols search knows, with the words that find them. A query made of operator
     * characters matches whole operators only (`>` finds `A>B` and Condition's OP `>`, not `->`);
     * the words are searchable on any node that carries the operator. Add entries to extend it.
     */
    static OPERATORS = {
        "==": ["equal", "equals", "same"], "!=": ["not equal", "different", "unequal"],
        ">": ["greater", "greater than", "more than", "bigger"], ">=": ["greater or equal", "greater equal", "at least"],
        "<": ["less", "less than", "lower", "smaller"], "<=": ["less or equal", "less equal", "lower equal", "at most"],
        "&&": ["and"], "||": ["or"], "!": ["not"],
        "+": ["add", "plus", "sum"], "-": ["subtract", "minus"], "*": ["multiply", "times"], "/": ["divide"],
        "%": ["modulo", "remainder"], "^": ["power"], "->": ["convert"],
    };

    /** the operator tokens in a text: whole runs of operator characters ("A>=B" → [">="], "Data->Tex" → ["->"]) */
    static operatorTokens(text, { free = false } = {}) {
        const out = [];
        const source = String(text ?? "");
        for (const match of source.matchAll(OPERATOR_RUN)) {
            const run = match[0];
            // in free text a lone "-" or "/" between word characters is a hyphen or a path ("Ease-In", "A/B" stays)
            if (free && (run === "-" || run === "/")) {
                const before = source[match.index - 1] ?? "", after = source[match.index + 1] ?? "";
                if (/[a-z0-9]/i.test(before) && /[a-z0-9]/i.test(after) && !(/^[A-Z]$/.test(before) && /^[A-Z]$/.test(after))) continue;
            }
            out.push(run);
        }
        return out;
    }

    /** operators a definition carries: in its title, aliases, keywords and declared slots, and in its enum properties */
    static _definitionOperators(def) {
        const ops = new Set();
        const titleOps = new Set(NodeSearch.operatorTokens(def.title ?? "", { free: true }));
        const free = [...(def.search_aliases ?? []), ...(def.keywords ?? [])];
        if (def.type?.includes("/")) free.push(def.type.slice(def.type.lastIndexOf("/") + 1));
        for (const text of free) for (const op of NodeSearch.operatorTokens(text, { free: true })) ops.add(op);
        for (const slot of [...(def.inputs ?? []), ...(def.outputs ?? [])]) for (const op of NodeSearch.operatorTokens(slot?.label ?? slot?.name)) ops.add(op);
        for (const pair of [...(def.data?.inputs ?? []), ...(def.data?.outputs ?? [])]) for (const op of NodeSearch.operatorTokens(pair?.[0])) ops.add(op);
        const ctor = LiteGraph.registered_node_types?.[def.type];
        if (ctor && !def._searchKey) {
            // inherited descriptors count: a class may take its operators from a base class
            const keys = new Set();
            for (let owner = ctor; owner && owner !== Function.prototype; owner = Object.getPrototypeOf(owner)) {
                for (const key of Object.getOwnPropertyNames(owner)) if (key[0] === "@") keys.add(key);
            }
            for (const key of keys) {
                const values = ctor[key]?.values;
                const list = Array.isArray(values) ? values : (values && typeof values === "object" ? Object.keys(values) : []);
                for (const value of list) if (typeof value === "string" && OPERATOR_ONLY.test(value.trim())) ops.add(value.trim());
            }
        }
        for (const op of titleOps) ops.delete(op);
        return { titleOps, ops };
    }
    static WEIGHTS = NODE_SEARCH_WEIGHTS;
    static TIERS = NODE_SEARCH_TIERS;
    /** capabilities whose nodes a "safe" probe may construct (see mayProbe) */
    static PROBE_SAFE_CAPABILITIES = new Set(["browser", "dom", "webgl"]);

    /**
     * Built-in query prefixes: `match(def, value, context)` with a lower-case value. `empty: true`
     * gives an empty value a meaning (`i:` = has inputs); other prefixes ignore it while typed.
     */
    static QUERY_PREFIXES = Object.freeze({
        i: { describe: "has an input that accepts this type (i: alone: has inputs)", empty: true, match: (def, value, context) => NodeSearch._hasSlotType(context.inputs(), value, "input") },
        o: { describe: "has an output that gives this type (o: alone: has outputs)", empty: true, match: (def, value, context) => NodeSearch._hasSlotType(context.outputs(), value, "output") },
        c: {
            describe: "category, or a sub-category",
            match: (def, value) => { const category = String(def.category ?? "").toLowerCase(); return category === value || category.startsWith(value + "/"); },
            // every category and its parents ("math/trig" also gives "math")
            values: () => NodeSearch._definitionValues((def) => {
                const parts = String(def.category ?? "").replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
                return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
            }),
        },
        s: { describe: "source", match: (def, value) => String(def.source ?? "").toLowerCase().includes(value), values: () => NodeSearch._definitionValues((def) => [def.source]) },
        p: { describe: "pack id or title", match: (def, value) => {
            const id = def.pack?.id;
            if (!id) return false;
            if (String(id).toLowerCase().includes(value)) return true;
            return NodeSearch.normalize(LiteGraph.packs?.get?.(id)?.title ?? "").includes(NodeSearch.normalize(value));
        }, values: () => NodeSearch._definitionValues((def) => [def.pack?.id]) },
        t: { describe: "tag (also #tag)", match: (def, value) => (def.tags ?? []).some((tag) => tag === value || tag.startsWith(value)), values: () => NodeSearch._definitionValues((def) => def.tags ?? []) },
        is: { describe: "flag: favorite, recent, deprecated, experimental, unsupported, all", values: () => Object.keys(NodeSearch.QUERY_FLAGS), match: (def, value, context) => {
            const flag = NodeSearch.resolveFlag(value);
            return flag ? NodeSearch.QUERY_FLAGS[flag](def, context) : false;
        } },
    });

    /** `is:` flags; `is:deprecated` and `is:experimental` also lift the filters that hide those types */
    static QUERY_FLAGS = Object.freeze({
        // provider items are recorded under their key (presets:x), node types under the type
        favorite: (def, context) => context.favorites().has(def._searchKey ?? def.type),
        recent: (def, context) => context.recent().has(def._searchKey ?? def.type),
        deprecated: (def) => !!def.deprecated,
        experimental: (def) => !!def.experimental,
        // needs something this host lacks (see `offering`)
        unsupported: (def) => !LiteGraph.isNodeTypeSupported(def.type),
        // lifts every definition filter: deprecated, experimental, packs outside the flavour
        all: () => true,
    });

    /** words that turn the next query word into a slot type filter: "gives boolean" is o:boolean, "takes number" is i:number */
    static QUERY_ROLE_WORDS = Object.freeze({ gives: "o", returns: "o", outputs: "o", takes: "i", accepts: "i" });
    static QUERY_FLAG_ALIASES = Object.freeze({ favourite: "favorite", favorites: "favorite", favourites: "favorite", fav: "favorite", recents: "recent" });

    /** sorted distinct values `pick(def)` gives over the registered, visible definitions (prefix completion) */
    static _definitionValues(pick) {
        const values = new Set();
        for (const type of Object.keys(LiteGraph.registered_node_types ?? {})) {
            const def = LiteGraph.getNodeDefinition(type);
            if (!def || def.hidden) continue;
            for (const value of pick(def) ?? []) if (value !== null && value !== undefined && value !== "") values.add(String(value));
        }
        return [...values].sort((a, b) => a.localeCompare(b));
    }

    /** true when one of the slot `types` connects with `wanted` (see slotMatch); an empty `wanted` means any slot */
    static _hasSlotType(types, wanted, direction) {
        if (wanted === "") return types.length > 0;
        const search = NodeSearch._instance();
        return types.some((type) => search.slotGrade(wanted, type, direction) > 0);
    }

    // ---- slot types ------------------------------------------------------------------------------

    /** what a slot type is: a wildcard ("*", "", 0), an event (EVENT/ACTION, "_event_"), or a list of names */
    static _slotKind(type) {
        if (type === 0 || type === null || type === undefined) return { wild: true };
        if (type === LiteGraph.EVENT || type === LiteGraph.ACTION) return { event: true };
        const text = String(type).trim().toLowerCase();
        if (text === "" || text === "*" || text === "0") return { wild: true };
        if (EVENT_TYPE_NAMES.has(text) || text === String(LiteGraph.EVENT)) return { event: true };
        const members = [...new Set(text.split(/[|,]/).map((member) => member.trim()).filter(Boolean))];
        return members.includes("*") ? { wild: true } : { members };
    }

    /** a slot type as LiteGraph.isValidConnection expects it */
    static _canonicalSlotType(type, kind = NodeSearch._slotKind(type)) {
        if (kind.wild) return "*";
        if (kind.event) return LiteGraph.EVENT;
        return String(type);
    }

    /**
     * How well a slot of type `slotType` connects with `wanted`, the type at the other end:
     *
     *   3   exact: the same type (also an event to an event)
     *   2   member: they share one member of a multi-type ("number,string")
     *   1.5 related: other names that LiteGraph.isValidConnection still accepts (a host's own rule,
     *       for example value-type aliases)
     *   1   wildcard: either side is "*", "" or 0
     *   0   none
     *
     * `direction` is the side `slotType` is on: "input" (it receives `wanted`) or "output" (it gives
     * `wanted`). LiteGraph.isValidConnection has the final word: a link it refuses grades 0.
     * @param {string|number} wanted
     * @param {string|number} slotType
     * @param {"input"|"output"} [direction]
     * @returns {number}
     */
    static slotMatch(wanted, slotType, direction = "input") {
        return NodeSearch._instance().slotGrade(wanted, slotType, direction);
    }

    /** {@link NodeSearch.slotMatch}, cached per pair while LiteGraph.isValidConnection stays the same */
    slotGrade(wanted, slotType, direction = "input") {
        const check = LiteGraph.isValidConnection;
        if (this._grades?.check !== check) this._grades = { check, map: new Map() };
        const key = `${direction}\u0000${typeof wanted}:${wanted}\u0000${typeof slotType}:${slotType}`;
        let grade = this._grades.map.get(key);
        if (grade !== undefined) return grade;
        const a = NodeSearch._slotKind(wanted);
        const b = NodeSearch._slotKind(slotType);
        if (a.event || b.event) grade = a.event && b.event ? 3 : 0;   // events meet events only
        else if (a.wild || b.wild) grade = 1;
        else if (a.members.join("|") === b.members.join("|")) grade = 3;
        else if (a.members.some((member) => b.members.includes(member))) grade = 2;
        else grade = 1.5;                                              // only if the canvas accepts it (below)
        if (grade > 0) {
            const from = direction === "input" ? wanted : slotType;
            const to = direction === "input" ? slotType : wanted;
            const fromKind = direction === "input" ? a : b;
            const toKind = direction === "input" ? b : a;
            let valid = false;
            try { valid = !!check.call(LiteGraph, NodeSearch._canonicalSlotType(from, fromKind), NodeSearch._canonicalSlotType(to, toKind)); } catch { valid = false; }
            if (!valid) grade = 0;
        }
        if (this._grades.map.size > 4096) this._grades.map.clear();
        this._grades.map.set(key, grade);
        return grade;
    }

    constructor() {
        /** @type {Map<string, {id: string, name: string, predicate: (def: object) => boolean, enabled: () => boolean}>} */
        this._filters = new Map();
        /** @type {Map<string, object>} type → search entry (see entryFor) */
        this._entries = new Map();
        /** configure() choices; `weights` holds overrides only (see the `weights` getter) */
        this._options = { fuzzy: null, weights: {}, preset: null, sort: null };
        this._weights = null;
        /** @type {Map<string, {prefix: string, describe: string, match: Function, values?: Function}>} see registerQueryPrefix */
        this._prefixes = new Map();
        /** @type {Map<string, {id: string, rank: Function, weight: number}>} see registerRanker */
        this._rankers = new Map();
        /** favourites, recents and frequencies (see NodeSearchUsage) */
        this.usage = new NodeSearchUsage();
        /** @type {Map<string, object>} see registerSearchProvider */
        this._providers = new Map();
        /** provider item → its search definition (see providerDefinition) */
        this._itemDefs = new WeakMap();
    }

    static PRESETS = NODE_SEARCH_PRESETS;
    static SORT_MODES = NODE_SEARCH_SORT_MODES;

    static _setting(id) {
        const settings = LiteGraph.settings;
        return settings?.has?.(id) ? settings.get(id) : null;
    }

    /**
     * Tunes matching and ranking. Every option left out keeps its value; `null` goes back to the setting.
     * - `fuzzy`: "off" (prefixes, words, initials, substrings), "subsequence" (adds letters in order),
     *   "typo" (adds both). Order: configure, then the preset, then `LiteGraph.Search.Fuzzy`, else "typo".
     * - `preset`: a name from NodeSearch.PRESETS ("balanced", "strict", "habit"); else
     *   `LiteGraph.Search.Weights`.
     * - `weights`: overrides on top of the preset (see NodeSearch.WEIGHTS); a key set to null drops
     *   its override, `weights: null` drops them all.
     * - `sort`: a mode from NodeSearch.SORT_MODES; else `LiteGraph.Search.Sort`, else "relevance".
     * - `halfLife`: of the usage frecency, in ms.
     * @param {{fuzzy?: "off"|"subsequence"|"typo"|null, preset?: string|null, weights?: object|null, sort?: string|null, halfLife?: number}} options
     * @returns {{fuzzy: string, preset: string, sort: string, weights: object, halfLife: number}} the options in force
     */
    configure({ fuzzy, preset, weights, sort, halfLife } = {}) {
        if (fuzzy !== undefined) this._options.fuzzy = fuzzy;
        if (preset !== undefined) {
            if (preset !== null && !Object.hasOwn(NODE_SEARCH_PRESETS, preset)) throw new RangeError(`unknown node search preset: ${preset}`);
            this._options.preset = preset;
        }
        if (sort !== undefined) {
            if (sort !== null && !NODE_SEARCH_SORT_MODES.includes(sort)) throw new RangeError(`unknown node search sort: ${sort}`);
            this._options.sort = sort;
        }
        if (weights === null) this._options.weights = {};
        else if (weights) {
            const next = { ...this._options.weights, ...weights };
            for (const key of Object.keys(next)) if (next[key] === null || next[key] === undefined) delete next[key];
            this._options.weights = next;
        }
        if (halfLife !== undefined) this.usage.halfLife = halfLife > 0 ? halfLife : NodeSearchUsage.HALF_LIFE;
        this._weights = null;
        this._scoringCache = null;
        return { fuzzy: this.fuzzy, preset: this.preset, sort: this.sortMode, weights: { ...this.weights }, halfLife: this.usage.halfLife };
    }

    /** the preset in force: configure(), then LiteGraph.Search.Weights, else "balanced" */
    get preset() {
        if (this._options.preset) return this._options.preset;
        const value = NodeSearch._setting("LiteGraph.Search.Weights");
        return Object.hasOwn(NODE_SEARCH_PRESETS, value) ? value : "balanced";
    }

    /** the weights in force: defaults, then the preset, then configure() overrides (frozen) */
    get weights() {
        const preset = this.preset;
        if (this._weights?.preset !== preset) {
            this._weights = { preset, value: Object.freeze({ ...NODE_SEARCH_WEIGHTS, ...NODE_SEARCH_PRESETS[preset].weights, ...this._options.weights }) };
        }
        return this._weights.value;
    }

    /** the sort mode in force: configure(), then LiteGraph.Search.Sort, else "relevance" */
    get sortMode() {
        if (this._options.sort) return this._options.sort;
        const value = NodeSearch._setting("LiteGraph.Search.Sort");
        return NODE_SEARCH_SORT_MODES.includes(value) ? value : "relevance";
    }

    /** Grouping used by the search box and palette. */
    get groupBy() {
        const value = NodeSearch._setting("LiteGraph.Search.GroupBy");
        return value === "category" || value === "pack" ? value : "none";
    }

    /** weights, fuzzy level and the best fuzzy score in force (search() keeps one per call in `_frame`) */
    _scoring() {
        const weights = this.weights;
        const fuzzy = this.fuzzy;
        let cached = this._scoringCache;
        if (cached?.weights !== weights || cached.fuzzy !== fuzzy) {
            // the best a fuzzy match can score: tried only when no strict match reaches it
            const fuzzyCeiling = fuzzy === "off" ? 0 : NODE_SEARCH_TIERS.typo * Math.max(...[...FUZZY_FIELDS].map((field) => weights[field] ?? 0));
            cached = this._scoringCache = { weights, fuzzy, fuzzyCeiling };
        }
        return cached;
    }

    /** the fuzzy level in force: configure(), then the preset, then the setting, else "typo" */
    get fuzzy() {
        if (this._options.fuzzy) return this._options.fuzzy;
        const fromPreset = NODE_SEARCH_PRESETS[this.preset].fuzzy;
        if (fromPreset) return fromPreset;
        const value = NodeSearch._setting("LiteGraph.Search.Fuzzy");
        return ["off", "subsequence", "typo"].includes(value) ? value : "typo";
    }

    /**
     * Adds a ranking term. `rank(def, state)` returns points (or a fraction to scale by `weight`);
     * `state` is what rankState() returns (usage snapshot, source definition, query, context, now).
     * A ranker that throws or returns a non-number adds nothing.
     * @param {string} id
     * @param {(def: object, state: object) => number} rank
     * @param {{weight?: number}} [options]
     * @returns {() => void} disposer
     */
    registerRanker(id, rank, { weight = 1 } = {}) {
        if (typeof id !== "string" || !id) throw new TypeError("ranker id must be a non-empty string");
        if (typeof rank !== "function") throw new TypeError(`ranker ${id}: rank must be a function`);
        const entry = { id, rank, weight };
        this._rankers.set(id, entry);
        return () => { if (this._rankers.get(id) === entry) this._rankers.delete(id); };
    }

    /** @returns {Array<{id: string, weight: number}>} */
    listRankers() {
        return [...this._rankers.values()].map(({ id, weight }) => ({ id, weight }));
    }

    /**
     * What the non-text ranking terms need, computed once per search.
     * @param {{context?: object|null, node?: object|null, query?: object|null, now?: number}} [options]
     *   `node`: the node a link is dragged from (its category and pack earn a bonus)
     */
    rankState({ context = null, node = null, query = null, now = Date.now() } = {}) {
        const sourceType = node?.type ?? context?.node?.type ?? null;
        return {
            weights: this.weights, now, query, context,
            source: sourceType ? LiteGraph.getNodeDefinition(sourceType) : null,
            usage: this.usage.snapshot(now),
            rankers: [...this._rankers.values()],
            // points of a primitive; 0 (LiteGraph.Search.CommonFirst off, or the weight): `common` does not rank
            common: NodeSearch._setting("LiteGraph.Search.CommonFirst") === false ? 0 : this.weights.common ?? 0,
        };
    }

    /**
     * Points beyond the text and the slot grade: favourite, recent, frequency, the source node's
     * category and pack, registered rankers, minus the deprecated / experimental penalties.
     * @param {object} def
     * @param {object} [state] - from rankState()
     */
    rankBonus(def, state = this.rankState()) {
        const weights = state.weights;
        const usage = state.usage;
        const type = def._searchKey ?? def.type;
        let points = 0;
        if (usage.favorites.has(type)) points += weights.favorite ?? 0;
        if (usage.remember) {
            const index = usage.recent.get(type);
            if (index !== undefined) points += (weights.recent ?? 0) * (1 - index / usage.recentLimit);
            const frecency = usage.frecency(type);
            if (frecency > 0) points += (weights.frequent ?? 0) * (1 - Math.exp(-frecency / 3));
        }
        if (def.deprecated) points -= weights.deprecated ?? 0;
        if (def.experimental) points -= weights.experimental ?? 0;
        const source = state.source;
        if (source) {
            if (source.category && def.category === source.category) points += weights.sameCategory ?? 0;
            if (source.pack?.id && def.pack?.id === source.pack.id) points += weights.samePack ?? 0;
        }
        for (const ranker of state.rankers) {
            let value = 0;
            try { value = Number(ranker.rank(def, state)); } catch { value = 0; }
            if (Number.isFinite(value)) points += value * ranker.weight;
        }
        return points;
    }

    /**
     * Sorts results in place: `relevance` (score, then `common`, then title, then type), `az` (title), `category`
     * (category path, then relevance), `recent` (newest recent first, the rest by relevance),
     * `frequent` (frecency, then relevance). In the last four, results whose name is or holds the
     * words typed come first (`LiteGraph.Search.StrongFirst`; `text`, set by search()); by title and by
     * category, primitives lead the names that hold them. Results need `type`, `score` and `def`; `id` (the
     * usage key, a provider item's key) defaults to `type`.
     * @param {Array<{type: string, id?: string, score: number, def?: object}>} results
     * @param {string} [mode]
     * @param {object} [state] - from rankState(), for the usage modes
     */
    sortResults(results, mode = this.sortMode, state = null) {
        const title = (result) => String(result.def?.title ?? result.type);
        const id = (result) => String(result.id ?? result.type);
        const relevance = (a, b) => b.score - a.score || (b.common ?? 0) - (a.common ?? 0) || title(a).localeCompare(title(b)) || id(a).localeCompare(id(b));
        let compare = relevance;
        if (mode === "az") {
            compare = (a, b) => title(a).localeCompare(title(b)) || id(a).localeCompare(id(b));
        } else if (mode === "category") {
            compare = (a, b) => String(a.def?.category ?? "").localeCompare(String(b.def?.category ?? "")) || relevance(a, b);
        } else if (mode === "recent" || mode === "frequent") {
            const usage = (state ?? this.rankState()).usage;
            const key = new Map(results.map((result) => [result, mode === "recent"
                ? usage.recent.get(id(result)) ?? Infinity
                : -usage.frecency(id(result))]));
            compare = (a, b) => (key.get(a) - key.get(b)) || relevance(a, b);
        }
        if (mode !== "relevance" && NodeSearch._setting("LiteGraph.Search.StrongFirst") !== false) {
            // what was typed comes before the order: the exact name, then names that hold it, then the rest
            // a primitive found by its own name leads the names that hold the words (your own habits decide in the usage orders)
            const primitives = mode === "az" || mode === "category";
            const grade = ({ text, common, named }) => (text >= 85 ? 0 : text >= 42 ? (primitives && common >= 1 && named === 1 ? 1 : 2) : 3);
            const ordered = compare;
            compare = (a, b) => (a.text === undefined || b.text === undefined ? 0 : grade(a) - grade(b)) || ordered(a, b);
        }
        return results.sort(compare);
    }

    /**
     * Groups already sorted results, keeping the order of the first match for each group and the
     * order of matches within it. A flat list has a single group with a blank label.
     * @template {{def: object, kind?: string}} T
     * @param {T[]} results
     * @param {"none"|"category"|"pack"} [by]
     * @returns {Array<{key: string, label: string, items: T[]}>}
     */
    groupResults(results, by = this.groupBy) {
        if (by !== "category" && by !== "pack") {
            return results.length ? [{ key: "", label: "", items: results }] : [];
        }
        const groups = new Map();
        for (const result of results) {
            const { pack, category } = result.def;
            const root = String(category ?? "").split("/")[0];
            const providerKind = result.kind === "node" ? null : result.kind;
            const key = by === "pack"
                ? (pack?.id ? `pack:${pack.id}` : providerKind ? `provider:${providerKind}` : "pack:")
                : `category:${root}`;
            const label = by === "pack" ? (NodeSearch.packTitle(pack) ?? providerKind ?? "Other") : (root || "Other");
            if (!groups.has(key)) groups.set(key, { key, label, items: [] });
            groups.get(key).items.push(result);
        }
        return [...groups.values()];
    }

    /**
     * Registers a definition filter. `predicate(def)` returns true to keep a definition;
     * `enabled()` (default: always) decides whether the filter applies right now. `lift` names an
     * `is:` flag that switches the filter off for that query (`is:deprecated` shows deprecated types).
     * @returns {() => void} disposer
     */
    registerFilter({ id, name = id, predicate, enabled = () => true, lift = null }) {
        if (typeof id !== "string" || !id) throw new TypeError("filter id must be a non-empty string");
        if (typeof predicate !== "function") throw new TypeError(`filter ${id}: predicate must be a function`);
        const entry = { id, name, predicate, enabled, lift };
        this._filters.set(id, entry);
        return () => { if (this._filters.get(id) === entry) this._filters.delete(id); };
    }

    /** @returns {Array<{id: string, name: string}>} */
    listFilters() {
        return [...this._filters.values()].map(({ id, name }) => ({ id, name }));
    }

    /**
     * true when no enabled definition filter rejects the definition
     * @param {object} def
     * @param {object} [query] - a parsed query: its `is:` flags lift filters registered with `lift`
     */
    passesFilters(def, query) {
        if (def.hidden) return false;
        const asked = query ? this._queryPlan(query).asked : null;
        for (const filter of this._filters.values()) {
            if (asked?.has("all") || (filter.lift && asked?.has(filter.lift))) continue;
            let active = true;
            try { active = filter.enabled(); } catch { active = true; }
            if (active && !filter.predicate(def)) return false;
        }
        return true;
    }

    /**
     * The one rule for what an editor offers when a node is added: the search box, the palette, the
     * Add Node menu and the wire suggestions all use it. A type is offered when it is not hidden,
     * passes the definition filters (deprecated, experimental, the pack flavour), can run in this
     * host (setting `LiteGraph.Search.ShowUnsupported`), belongs in the graph (its `filter`) and is
     * allowed by the node profile and the host policy. `is:` flags of `query` lift what they name.
     * @param {{graph?: object|null, canvas?: object|null, query?: object, anyGraph?: boolean}} [context]
     *   `query` is a parsed query; `anyGraph` skips the check that the type belongs in the graph
     * @returns {(type: string|object) => boolean} takes a type or a definition
     */
    offering({ graph = null, canvas = null, query, anyGraph = false } = {}) {
        const root = graph ?? canvas?.graph ?? null;
        const filter = canvas?.filter || root?.filter || null;
        const asked = query ? this._queryPlan(query).asked : null;
        const all = !!asked?.has("all");
        const runtime = all || asked?.has("unsupported") || LiteGraph.settings?.get("LiteGraph.Search.ShowUnsupported") ? null : LiteGraph.getRuntimeCapabilities();
        const profiles = LiteGraph.profiles?.active ? LiteGraph.profiles : null;
        return (type) => {
            const def = typeof type === "string" ? LiteGraph.getNodeDefinition(type) : type;
            const ctor = LiteGraph.registered_node_types[def?.type];
            // an item of a search provider without a node type of its own, such as a document's subgraph
            if (!ctor) return !!def?._searchKey && (!profiles || profiles.offers(def.type, { graph: root, canvas, all }));
            return this.passesFilters(def, query)
                && (anyGraph || (ctor.filter ?? null) === filter)
                && (!runtime || LiteGraph.isNodeTypeSupported(def.type, runtime))
                && (!profiles || profiles.offers(def.type, { graph: root, canvas, all }));
        };
    }

    /** Whether an editor offers one type here (see `offering`; use that for a list). */
    offers(type, context) {
        return this.offering(context)(type);
    }

    // ---- text ------------------------------------------------------------------------------------

    /** lower case without accents ("Café" → "cafe"); keeps one character per character for ASCII */
    static normalize(text) {
        return String(text ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    }

    /**
     * Words of a text, normalized: split on anything that is not a letter or a digit, and on
     * camelCase ("toUpperCase" → to, upper, case; "JSONParse" → json, parse). Digits stay with
     * their word ("vec3").
     * @returns {string[]}
     */
    static tokenize(text) {
        const spaced = String(text ?? "")
            .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
            .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
        return NodeSearch.normalize(spaced).split(/[^a-z0-9]+/).filter(Boolean);
    }

    /** Damerau-Levenshtein distance (optimal string alignment), stopping early above `max` */
    static editDistance(a, b, max = Infinity) {
        if (Math.abs(a.length - b.length) > max) return max + 1;
        const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
        for (let i = 1; i <= a.length; i++) {
            const row = [i];
            let best = i;
            for (let j = 1; j <= b.length; j++) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                let d = Math.min(rows[i - 1][j] + 1, row[j - 1] + 1, rows[i - 1][j - 1] + cost);
                if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, rows[i - 2][j - 2] + 1);
                row.push(d);
                if (d < best) best = d;
            }
            if (best > max) return max + 1;
            rows.push(row);
        }
        return rows[a.length][b.length];
    }

    /** bit set of the letters (a–z) and digits (folded onto 6 bits) of a normalized text */
    static letterMask(text) {
        let mask = 0;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            if (c >= 97 && c <= 122) mask |= 1 << (c - 97);
            else if (c >= 48 && c <= 57) mask |= 1 << (26 + ((c - 48) % 6));
        }
        return mask;
    }

    /** number of set bits */
    static _bits(mask) {
        let n = 0;
        for (let m = mask >>> 0; m; m &= m - 1) n++;
        return n;
    }

    /** a value of an entry field: its text, tokens, initials and where each token starts in `text` */
    static _value(raw) {
        const original = String(raw ?? "");
        const text = NodeSearch.normalize(original);
        const tokens = NodeSearch.tokenize(original);
        const starts = [];
        let from = 0;
        for (const token of tokens) {
            const at = text.indexOf(token, from);
            starts.push(at);
            if (at >= 0) from = at + token.length;
        }
        return {
            text, tokens, starts, joined: tokens.join(" "), initials: tokens.map((token) => token[0]).join(""),
            mask: NodeSearch.letterMask(text), tokenMasks: tokens.map((token) => NodeSearch.letterMask(token)),
        };
    }

    // ---- entries ---------------------------------------------------------------------------------

    /**
     * The cached search entry of a definition, rebuilt when the definition object changes
     * (registration, refreshNodeDefinition, pack changes all replace it).
     */
    entryFor(def) {
        // provider items share their node type with the plain node: they have their own key
        const key = def._searchKey ?? def.type;
        const cached = this._entries.get(key);
        if (cached && cached.def === def) return cached;
        const value = NodeSearch._value;
        const lastSegment = def.type.includes("/") ? def.type.slice(def.type.lastIndexOf("/") + 1) : null;
        // the title a node shows on the canvas also finds it when the listed name differs
        const canvasTitle = def._searchKey ? null : LiteGraph.registered_node_types[def.type]?.title;
        const oldName = typeof canvasTitle === "string" && canvasTitle && canvasTitle !== def.title ? [canvasTitle] : [];
        const entry = {
            def,
            fields: {
                title: [value(def.title ?? def.type)],
                type: [value(def.type), ...(lastSegment ? [value(lastSegment)] : [])],
                aliases: [...(def.search_aliases ?? []), ...oldName].map(value),
                tags: (def.tags ?? []).map(value),
                keywords: (def.keywords ?? []).map(value),
                category: def.category ? [value(def.category)] : [],
                pack: def.pack?.id ? [value(def.pack.id)] : [],
                description: def.description ? [value(def.description)] : [],
                operators: [],
            },
            titleOps: null, ops: null,
            slots: null, // {version, registries, inputs, outputs}: see _entrySlots
            // tokens of the full type that belong to its path ("string" in string/toFixed): they score as the category
            typePathTokens: lastSegment ? NodeSearch.tokenize(def.type.slice(0, def.type.lastIndexOf("/"))).length : 0,
        };
        const { titleOps, ops } = NodeSearch._definitionOperators(def);
        entry.titleOps = titleOps;
        entry.ops = ops;
        const words = new Set();
        for (const op of [...titleOps, ...ops]) for (const word of NodeSearch.OPERATORS[op] ?? []) words.add(word);
        entry.fields.operators = [...words].map(value);
        this._entries.set(key, entry);
        return entry;
    }

    /** forgets cached entries (all, or one type) */
    invalidate(type) {
        if (type === undefined) this._entries.clear();
        else this._entries.delete(type);
    }

    /** slot types of an entry, resolved once per slot-type registry version (see _slotTypes) */
    _entrySlots(entry) {
        const version = LiteGraph.slot_types_version ?? 0;
        const cached = entry.slots;
        if (cached && cached.version === version && cached.in === LiteGraph.registered_slot_in_types && cached.out === LiteGraph.registered_slot_out_types) return cached;
        const def = entry.def;
        let inputs, outputs, knownInputs, knownOutputs, inputList, outputList;
        entry.slots = {
            version, in: LiteGraph.registered_slot_in_types, out: LiteGraph.registered_slot_out_types,
            // lower-case slot types for i:/o: (may probe), resolved on first use
            get inputs() { return (inputs ??= NodeSearch._slotTypes(def, true)); },
            get outputs() { return (outputs ??= NodeSearch._slotTypes(def, false)); },
            get knownInputs() { return (knownInputs ??= NodeSearch._slotTypes(def, true, false)); },
            get knownOutputs() { return (knownOutputs ??= NodeSearch._slotTypes(def, false, false)); },
            // slots with index and name, resolved on first use (connection contexts)
            get inputList() { return (inputList ??= NodeSearch._slotList(def, true)); },
            get outputList() { return (outputList ??= NodeSearch._slotList(def, false)); },
            // the same without probing: null when neither the definition nor the registry knows the slots
            get knownInputList() { return inputList ?? NodeSearch._slotList(def, true, false); },
            get knownOutputList() { return outputList ?? NodeSearch._slotList(def, false, false); },
        };
        return entry.slots;
    }

    // ---- matching --------------------------------------------------------------------------------

    /**
     * Best tier of one query word against one value.
     * @returns {{score: number, token: number, range: [number, number]|null, ranges?: Array<[number, number]>}|null}
     */
    static _matchValue(term, value, fuzzy, initialsToo = true) {
        return NodeSearch._matchStrict(term, value, initialsToo) ?? NodeSearch._matchFuzzy(term, value, fuzzy, NodeSearch.letterMask(term));
    }

    /** the tiers down to substring (no typos, no subsequences) */
    static _matchStrict(term, value, initialsToo = true) {
        const T = NODE_SEARCH_TIERS;
        const { text, tokens, starts, initials } = value;
        if (!text) return null;
        if (text === term) return { score: T.exact, token: 0, range: [0, text.length] };
        let index = tokens.indexOf(term);
        if (index === 0) return { score: T.firstWord, token: 0, range: [starts[0], starts[0] + term.length] };
        if (index > 0) return { score: T.word, token: index, range: [starts[index], starts[index] + term.length] };
        if (text.startsWith(term)) return { score: T.prefix, token: 0, range: [0, term.length] };
        index = tokens.findIndex((token) => token.startsWith(term));
        if (index >= 0) return { score: T.wordPrefix, token: index, range: [starts[index], starts[index] + term.length] };
        if (initialsToo && term.length >= 2 && tokens.length >= 2 && /^[a-z0-9]+$/.test(term)) {
            const initialsRanges = () => term.split("").map((_, i) => [starts[i], starts[i] + 1]);
            if (initials === term) return { score: T.initials, token: 0, range: null, ranges: initialsRanges() };
            if (initials.startsWith(term)) return { score: T.initialsPrefix, token: 0, range: null, ranges: initialsRanges() };
        }
        const at = text.indexOf(term);
        if (at >= 0) {
            const token = starts.findLastIndex((start) => start >= 0 && start <= at);
            return { score: T.substring, token: Math.max(token, 0), range: [at, at + term.length] };
        }
        return null;
    }

    /**
     * The typo and subsequence tiers. `termMask` (letterMask of the term) rejects values early: each
     * edit brings at most one letter the value lacks, and a subsequence needs every letter.
     */
    static _matchFuzzy(term, value, fuzzy, termMask) {
        if (!fuzzy || fuzzy === "off" || term.length < 3) return null;
        const T = NODE_SEARCH_TIERS;
        const { text, tokens, starts } = value;
        const missing = NodeSearch._bits(termMask & ~value.mask);
        if (fuzzy === "typo" && term.length >= 4 && missing <= (term.length >= 8 ? 2 : 1)) {
            const max = term.length >= 8 ? 2 : 1;
            let best = null;
            tokens.forEach((token, i) => {
                if (NodeSearch._bits(termMask & ~value.tokenMasks[i]) > max) return;
                const d = NodeSearch.editDistance(term, token, max);
                if (d <= max && (!best || d < best.d)) best = { d, i };
            });
            if (best) {
                const start = starts[best.i];
                return { score: best.d <= 1 ? T.typo : T.typo2, token: best.i, range: [start, start + tokens[best.i].length] };
            }
        }
        if (missing === 0) {
            // letters in order: the tighter they sit, the higher the score
            const positions = NodeSearch._tightestSubsequence(term, text);
            if (!positions) return null;
            const span = positions[positions.length - 1] - positions[0] + 1;
            // letters too scattered to mean anything; short terms must sit closer ("add" is not a·u·d·io d·elay)
            if (term.length / span < (term.length <= 4 ? 0.6 : 0.4)) return null;
            return { score: T.subsequence * (term.length / span), token: 0, range: null, ranges: positions.map((p) => [p, p + 1]) };
        }
        return null;
    }

    /**
     * Positions of the letters of `term` in order in `text` with the smallest span (a greedy scan
     * from each occurrence of the first letter, then pulled tight from the end); null when absent.
     */
    static _tightestSubsequence(term, text) {
        let best = null;
        for (let start = text.indexOf(term[0]); start >= 0; start = text.indexOf(term[0], start + 1)) {
            let end = start;
            for (let i = 1; i < term.length && end >= 0; i++) end = text.indexOf(term[i], end + 1);
            if (end < 0) break; // no later start can complete either
            // walk back from the end so each letter sits as late as it can
            const positions = new Array(term.length);
            positions[term.length - 1] = end;
            for (let i = term.length - 2; i >= 0; i--) positions[i] = text.lastIndexOf(term[i], positions[i + 1] - 1);
            const span = end - positions[0];
            if (!best || span < best[best.length - 1] - best[0]) best = positions;
            if (span === term.length - 1) break; // contiguous: cannot be tighter
        }
        return best;
    }

    /** a quoted phrase ready to match: its normalized text and its tokens joined by spaces; null when empty */
    static _preparePhrase(phrase) {
        const text = NodeSearch.normalize(phrase).trim().replace(/\s+/g, " ");
        if (!text) return null;
        return { text, joined: NodeSearch.tokenize(phrase).join(" "), compact: text.replace(/ /g, "") };
    }

    /**
     * Best tier of a phrase against one value: whole value, whole words (first or later), words
     * starting the phrase, else anywhere. No typos: a phrase is meant literally.
     */
    static _matchPhrase(phrase, value) {
        const T = NODE_SEARCH_TIERS;
        const { text, joined, starts } = value;
        if (!text) return null;
        if (text === phrase.text || (phrase.joined && joined === phrase.joined)) return { score: T.exact, token: 0, range: [0, text.length] };
        let best = null;
        if (phrase.joined) {
            const words = phrase.joined.split(" ");
            for (let at = joined.indexOf(phrase.joined); at >= 0; at = joined.indexOf(phrase.joined, at + 1)) {
                const startsWord = at === 0 || joined[at - 1] === " ";
                const end = at + phrase.joined.length;
                const endsWord = end === joined.length || joined[end] === " ";
                const token = joined.slice(0, at).split(" ").length - 1;
                const score = startsWord && endsWord ? (token === 0 ? T.firstWord : T.word)
                    : startsWord ? (token === 0 ? T.prefix : T.wordPrefix) : T.substring;
                if (best && score <= best.score) continue;
                const first = starts[token], last = starts[token + words.length - 1];
                best = { score, token, range: startsWord && first >= 0 && last >= 0 ? [first, last + words[words.length - 1].length] : null };
            }
        }
        if (!best) {
            const at = text.indexOf(phrase.text);
            if (at >= 0) best = { score: T.substring, token: Math.max(starts.findLastIndex((start) => start >= 0 && start <= at), 0), range: [at, at + phrase.text.length] };
        }
        return best;
    }

    /** where a phrase sits in a title, for highlighting ("to upper" in "toUpperCase" too) */
    static _phraseRange(phrase, title) {
        const match = NodeSearch._matchPhrase(phrase, title);
        if (match?.range) return match.range;
        const at = title.text.indexOf(phrase.compact);
        return at >= 0 ? [at, at + phrase.compact.length] : null;
    }

    /**
     * Scores a definition for the query's words.
     * @param {object} def - from LiteGraph.getNodeDefinition
     * @param {{terms: string[]}} query
     * @returns {{score: number, ranges: Array<[number, number]>, named: number}|null} null when a word matches nothing;
     *   `ranges` are the matched character ranges of the title; `named` is the share of the words
     *   that start a word of the node's own title, type, aliases or keywords
     */
    scoreDefinition(def, query) {
        const terms = NodeSearch._prepareTerms(query);
        if (!terms.length) return { score: 0, ranges: [], named: 0 };
        const entry = this.entryFor(def);
        const { weights, fuzzy, fuzzyCeiling } = this._frame ?? this._scoring();
        let total = 0;
        let named = 0;
        const ranges = [];
        // per value (field + index): the token each word matched, for the word-order bonus
        const hits = terms.length > 1 ? new Map() : null;
        for (const item of terms) {
            const { term, mask, phrase } = item;
            let best = null;
            let byName = false;
            if (item.operator) {
                // operator symbols match whole operators only: an alias that is the operator, the title's, then the others (enum values, slots, presets)
                const title = entry.fields.title[0];
                if (entry.fields.aliases.some((alias) => alias.text === term)) {
                    total += NODE_SEARCH_TIERS.exact * (weights.aliases ?? 0);
                } else if (entry.titleOps.has(term)) {
                    const at = NodeSearch.operatorTokens(title.text).indexOf(term) >= 0 ? title.text.indexOf(term) : -1;
                    total += NODE_SEARCH_TIERS.word * (weights.title ?? 0);
                    if (at >= 0) ranges.push([at, at + term.length]);
                } else if (entry.ops.has(term)) total += NODE_SEARCH_TIERS.word * (weights.operators ?? 0);
                else return null;
                continue;
            }
            const consider = (field, valueIndex, match, weight) => {
                // a word on the type's path ("string" in string/toFixed) counts as the category
                const onPath = field === "type" && valueIndex === 0 && match.token < entry.typePathTokens;
                if (onPath) weight = Math.min(weight, weights.category ?? 0);
                if (hits) {
                    const key = onPath ? "typePath:0" : `${field}:${valueIndex}`;
                    if (!hits.has(key)) hits.set(key, []);
                    hits.get(key).push({ item, token: match.token });
                }
                if (!onPath && match.score >= NODE_SEARCH_TIERS.wordPrefix && FUZZY_FIELDS.has(field)) byName = true;
                const score = match.score * weight;
                if (!best || score > best.score) best = { score, field, valueIndex, match };
            };
            for (const field in entry.fields) {
                const weight = weights[field] ?? 0;
                if (!weight) continue;
                const values = entry.fields[field];
                const initialsToo = INITIALS_FIELDS.has(field);
                for (let i = 0; i < values.length; i++) {
                    const match = phrase ? NodeSearch._matchPhrase(phrase, values[i]) : NodeSearch._matchStrict(term, values[i], initialsToo);
                    if (match) consider(field, i, match, weight);
                }
            }
            // no direct match: the word's synonyms ("text" finds string nodes), whole words only
            if (!best && item.synonyms?.length) {
                for (const field in entry.fields) {
                    const weight = (weights[field] ?? 0) * NodeSearch.SYNONYM_FACTOR;
                    if (!weight || field === "description") continue;
                    const values = entry.fields[field];
                    for (let i = 0; i < values.length; i++) {
                        for (const synonym of item.synonyms) {
                            const match = NodeSearch._matchStrict(synonym, values[i], false);
                            if (match && values[i].tokens?.includes(synonym)) consider(field, i, match, weight);
                        }
                    }
                }
            }
            if (!phrase && (!best || best.score < fuzzyCeiling) && term.length >= 3) {
                for (const field of FUZZY_FIELDS) {
                    const weight = weights[field] ?? 0;
                    const values = entry.fields[field];
                    if (!weight || !values) continue;
                    for (let i = 0; i < values.length; i++) {
                        const match = NodeSearch._matchFuzzy(term, values[i], fuzzy, mask);
                        if (match) consider(field, i, match, weight);
                    }
                }
            }
            if (!best) return null;
            total += best.score;
            if (byName) named++;
            if (best.field === "title" && (best.match.range || best.match.ranges)) {
                if (best.match.range) ranges.push(best.match.range);
                if (best.match.ranges) ranges.push(...best.match.ranges);
            } else {
                // still highlight the word in the title when it appears there
                const title = entry.fields.title[0];
                const range = phrase ? NodeSearch._phraseRange(phrase, title) : NodeSearch._matchValue(term, title, "off")?.range;
                if (range) ranges.push(range);
            }
        }
        // every word inside one title, type or alias: "to string" prefers toString to toFixed (tagged "string")
        if (hits) {
            for (const [key, list] of hits) {
                if (!INITIALS_FIELDS.has(key.slice(0, key.indexOf(":")))) continue;
                if (terms.every((item) => list.some((hit) => hit.item === item))) {
                    total += NODE_SEARCH_TIERS.sameValue;
                    break;
                }
            }
        }
        // words in query order inside one value (title or type): "xyz to vec3" prefers XYZ->Vec3
        if (hits) {
            for (const list of hits.values()) {
                const tokens = terms.map((item) => list.find((hit) => hit.item === item)?.token);
                if (tokens.every((token, i) => token !== undefined && (i === 0 || token > tokens[i - 1]))) {
                    total += NODE_SEARCH_TIERS.orderBonus;
                    break;
                }
            }
        }
        return { score: total, ranges: NodeSearch._toOriginalRanges(NodeSearch._mergeRanges(ranges), entry), named: named / terms.length };
    }

    /**
     * Ranges in the normalized title mapped to the title as written. Normalizing can change the
     * length (Hangul syllables and kana with a voicing mark decompose, "ﬁ" becomes "fi"), so the
     * offsets the matcher found would mark the wrong letters.
     */
    static _toOriginalRanges(ranges, entry) {
        if (!ranges.length) return ranges;
        const map = (entry.titleOffsets ??= NodeSearch._offsetMap(String(entry.def.title ?? "")) ?? false);
        if (!map) return ranges;
        // an end inside a decomposed letter takes the whole letter
        const after = (end) => {
            let k = end;
            while (k < map.length - 1 && map[k] === map[end - 1]) k++;
            return map[k];
        };
        return ranges.map(([start, end]) => [map[start], end > start ? after(end) : map[start]]);
    }

    /**
     * For each offset of normalize(text) (and its end), the offset in `text`; null when they are the
     * same or when normalizing letter by letter does not give the same text.
     */
    static _offsetMap(text) {
        const normalized = NodeSearch.normalize(text);
        let built = "";
        const map = [];
        let at = 0;
        for (const ch of text) {
            const part = NodeSearch.normalize(ch);
            for (let i = 0; i < part.length; i++) map.push(at);
            built += part;
            at += ch.length;
        }
        map.push(at);
        if (built !== normalized) return null;
        if (normalized.length === text.length && map.every((offset, index) => offset === index)) return null;
        return map;
    }

    /**
     * The words and phrases a query must match, in the order typed (`tokens` when parsed, else
     * `terms` then `phrases`), normalized, with letter masks; cached per query object.
     */
    static _prepareTerms(query) {
        NodeSearch._prepared ??= new WeakMap();
        const source = query.tokens ?? query.terms;
        let prepared = NodeSearch._prepared.get(query);
        if (!prepared || prepared.source !== source || prepared.terms0 !== query.terms) {
            const pieces = query.tokens
                ? query.tokens.filter((token) => !token.negate && (token.kind === "term" || token.kind === "phrase"))
                : [...(query.terms ?? []).map((value) => ({ kind: "term", value })), ...(query.phrases ?? []).map((value) => ({ kind: "phrase", value }))];
            const terms = [];
            for (const piece of pieces) {
                if (piece.kind === "phrase") {
                    const phrase = NodeSearch._preparePhrase(piece.value);
                    if (phrase) terms.push({ term: phrase.text, mask: 0, phrase });
                } else {
                    const term = NodeSearch.normalize(piece.value);
                    if (!term) continue;
                    // an operator ("<=") or a formula of one-letter operands ("a>b") matches whole operators;
                    // any other word with operator characters ("ease-in", "data->tex") is searched as text, as before
                    if (NodeSearch._setting("LiteGraph.Search.Operators") !== false && (OPERATOR_ONLY.test(term) || /^[a-z]?(?:[=!<>&|+\-*/%^]+[a-z]?)+$/.test(term))) {
                        for (const op of NodeSearch.operatorTokens(term)) terms.push({ term: op, mask: 0, phrase: null, operator: true });
                    } else {
                        const synonyms = NodeSearch._setting("LiteGraph.Search.Synonyms") !== false ? NodeSearch.synonymsOf(term) : [];
                        terms.push({ term, mask: NodeSearch.letterMask(term), phrase: null, synonyms });
                    }
                }
            }
            prepared = { source, terms0: query.terms, terms };
            NodeSearch._prepared.set(query, prepared);
        }
        return prepared.terms;
    }

    static _mergeRanges(ranges) {
        const sorted = ranges.filter((r) => r && r[0] >= 0).sort((a, b) => a[0] - b[0]);
        const merged = [];
        for (const [start, end] of sorted) {
            const last = merged[merged.length - 1];
            if (last && start <= last[1]) last[1] = Math.max(last[1], end);
            else merged.push([start, end]);
        }
        return merged;
    }

    // ---- query -----------------------------------------------------------------------------------

    /**
     * Adds a query prefix: `prefix:value` (and `-prefix:value`) then keeps or drops definitions by
     * `match(def, value, context)`, where `value` is lower case and `context` gives `inputs()`,
     * `outputs()` (slot types) and `search` (this instance). An empty value is ignored while it is
     * being typed. Built-in prefixes cannot be replaced.
     * @param {string} prefix - letters, digits, `_` or `-`, starting with a letter
     * @param {{describe?: string, match: (def: object, value: string, context: object) => boolean, values?: () => string[]}} spec
     * @returns {() => void} disposer
     */
    registerQueryPrefix(prefix, { describe = "", match, values } = {}) {
        const key = String(prefix ?? "").toLowerCase();
        if (!/^[a-z][a-z0-9_-]*$/.test(key)) throw new TypeError(`query prefix "${prefix}": use letters, digits, _ or -, starting with a letter`);
        if (NodeSearch.QUERY_PREFIXES[key]) throw new Error(`query prefix "${key}" is built in`);
        if (typeof match !== "function") throw new TypeError(`query prefix ${key}: match must be a function`);
        const entry = { prefix: key, describe: String(describe), match, values };
        this._prefixes.set(key, entry);
        return () => { if (this._prefixes.get(key) === entry) this._prefixes.delete(key); };
    }

    /**
     * Every prefix the parser knows, built-ins first, for help text, chips and completion.
     * @returns {Array<{prefix: string, describe: string, builtin: boolean, values: string[]|null}>}
     */
    listQueryPrefixes() {
        const out = Object.entries(NodeSearch.QUERY_PREFIXES).map(([prefix, spec]) => ({
            prefix, describe: spec.describe, builtin: true, values: spec.values ? spec.values() : null,
        }));
        for (const entry of this._prefixes.values()) {
            let values = null;
            try { values = entry.values ? [...entry.values()] : null; } catch { values = null; }
            out.push({ prefix: entry.prefix, describe: entry.describe, builtin: false, values });
        }
        return out;
    }

    /** the spec of a prefix (built-in or registered), or null */
    _prefixSpec(prefix) {
        return NodeSearch.QUERY_PREFIXES[prefix] ?? this._prefixes.get(prefix) ?? null;
    }

    /** the search whose registered prefixes and caches the static helpers use */
    static _instance() {
        return typeof LiteGraph.nodeSearch?.scoreDefinition === "function" ? LiteGraph.nodeSearch : (NodeSearch._default ??= new NodeSearch());
    }

    /**
     * Parses query text. Plain words go to `terms` and known prefixes to `filters`, exactly as
     * before; the rest is new:
     *
     *   "two words"  phrase (`phrases`)        -word, -"a b", -c:math  exclusion (`exclude`)
     *   p:pack       pack id or title          #tag, t:tag             tag (prefix of a tag)
     *   is:favorite|recent|deprecated|experimental|all                 flags
     *   i: / o:      with no type: has inputs / outputs
     *
     * Unknown prefixes stay plain words (`http:x` is a word). `tokens` keeps each piece with its
     * position in the text (`start`, `end`), for chips and completion.
     * @param {string} text
     * @param {NodeSearch} [search] - whose registered prefixes count (default LiteGraph.nodeSearch)
     * @returns {{terms: string[], phrases: string[], filters: Object<string, string[]>,
     *   exclude: {terms: string[], phrases: string[], filters: Object<string, string[]>},
     *   tokens: Array<{kind: "term"|"phrase"|"filter", raw: string, value: string, prefix?: string, negate: boolean, start: number, end: number}>}}
     */
    static parseQuery(text, search = NodeSearch._instance()) {
        const source = String(text ?? "");
        const emptyFilters = () => Object.fromEntries(Object.keys(NodeSearch.QUERY_PREFIXES).map((key) => [key, []]));
        const query = { terms: [], phrases: [], filters: emptyFilters(), exclude: { terms: [], phrases: [], filters: emptyFilters() }, tokens: [] };
        const known = (prefix) => !!(search?._prefixSpec ? search._prefixSpec(prefix) : NodeSearch.QUERY_PREFIXES[prefix]);
        const isSpace = (ch) => /\s/.test(ch);
        // a quoted run from `at` (on the opening quote): its text and where it ends (after the closing quote, or the end)
        const quoted = (at) => {
            const close = source.indexOf('"', at + 1);
            return close < 0 ? { value: source.slice(at + 1), end: source.length } : { value: source.slice(at + 1, close), end: close + 1 };
        };
        const word = (at) => { let end = at; while (end < source.length && !isSpace(source[end])) end++; return end; };
        let pos = 0;
        while (pos < source.length) {
            if (isSpace(source[pos])) { pos++; continue; }
            const start = pos;
            const negate = source[pos] === "-" && pos + 1 < source.length && /[\p{L}#"_]/u.test(source[pos + 1]);
            const body = negate ? pos + 1 : pos;
            const target = negate ? query.exclude : query;
            let token;
            const prefixed = /^([A-Za-z][A-Za-z0-9_-]*):/.exec(source.slice(body, word(body)));
            if (source[body] === '"') {
                const { value, end } = quoted(body);
                token = { kind: "phrase", value: value.toLowerCase().trim(), end };
            } else if (source[body] === "#" && body + 1 < source.length && !isSpace(source[body + 1])) {
                const end = word(body);
                token = { kind: "filter", prefix: "t", value: source.slice(body + 1, end).toLowerCase(), end };
            } else if (prefixed && known(prefixed[1].toLowerCase())) {
                const at = body + prefixed[0].length;
                const { value, end } = source[at] === '"' ? quoted(at) : { value: source.slice(at, word(at)), end: word(at) };
                token = { kind: "filter", prefix: prefixed[1].toLowerCase(), value: value.toLowerCase().trim(), end };
            } else {
                const end = word(body);
                const value = source.slice(body, end).toLowerCase();
                // "gives boolean", "returns number", "takes string": the next word is an output (o:) or input (i:) type
                const role = negate || NodeSearch._setting("LiteGraph.Search.TypeWords") === false ? null : NodeSearch.QUERY_ROLE_WORDS[value];
                let next = end;
                while (next < source.length && isSpace(source[next])) next++;
                const typeEnd = role && next < source.length && /[\p{L}_*]/u.test(source[next]) ? word(next) : -1;
                if (typeEnd > 0 && known(role)) {
                    token = { kind: "filter", prefix: role, value: source.slice(next, typeEnd).toLowerCase(), end: typeEnd };
                } else token = { kind: "term", value, end };
            }
            pos = token.end;
            if (token.kind === "phrase" && !token.value) continue; // "" while typing
            if (token.kind === "term") target.terms.push(token.value);
            else if (token.kind === "phrase") target.phrases.push(token.value);
            else (target.filters[token.prefix] ??= []).push(token.value);
            query.tokens.push({ kind: token.kind, ...(token.prefix ? { prefix: token.prefix } : {}), value: token.value, negate, raw: source.slice(start, token.end), start, end: token.end });
        }
        return query;
    }

    /** a parsed query, or a bare filters object (the 0.18 shape) wrapped as one */
    static _asQuery(queryOrFilters) {
        if (queryOrFilters?.filters) return queryOrFilters;
        return { terms: [], phrases: [], filters: queryOrFilters ?? {}, exclude: null };
    }

    /**
     * Slot types of a registered type: from its definition, else from the slot-type registry, else from
     * a probe instance (`new Class()`, cached per class) for types that declare no slots and were never
     * created (outputs reach the registry only with `auto_load_slot_types`). A constructor that throws
     * leaves the type without slot types.
     */
    static _slotTypes(def, input, probe = true) {
        const declared = input ? def.inputs : def.outputs;
        if (declared) return declared.map((slot) => String(slot.type ?? "").toLowerCase());
        const registry = input ? LiteGraph.registered_slot_in_types : LiteGraph.registered_slot_out_types;
        const types = [];
        for (const [slotType, entry] of Object.entries(registry ?? {})) {
            if (entry?.nodes?.includes?.(def.type)) types.push(String(slotType).toLowerCase());
        }
        if (types.length || !probe) return types;
        const probed = NodeSearch._probeSlots(def.type);
        return probed ? (input ? probed.inputs : probed.outputs) : types;
    }

    /**
     * The slots of a registered type with index, name and type (as declared, not lower-cased), in the
     * order _slotTypes uses: its definition, else the slot-type registry (index -1: only the type is
     * known), else a probe instance. A probe constructs a node, which may have side effects (a MIDI
     * node asks for device access), so it stays the last resort.
     * @returns {Array<{index: number, name: string|null, type: *}>}
     */
    static _slotList(def, input, probe = true) {
        const declared = input ? def.inputs : def.outputs;
        if (declared) return declared.map((slot, index) => ({ index, name: slot.name ?? null, type: slot.type ?? 0 }));
        const registry = input ? LiteGraph.registered_slot_in_types : LiteGraph.registered_slot_out_types;
        const known = [];
        for (const [slotType, entry] of Object.entries(registry ?? {})) {
            if (entry?.nodes?.includes?.(def.type)) known.push({ index: -1, name: null, type: slotType });
        }
        if (known.length) return known;
        if (!probe) return null;
        const probed = NodeSearch._probeSlots(def.type);
        return probed ? (input ? probed.inputSlots : probed.outputSlots) : [];
    }

    /**
     * The best slot of a node instance for a connection context (the search box uses it when the
     * search only knew the slot's type): highest grade, first on ties.
     * @param {object} node
     * @param {{from: "output"|"input", type: *}} context
     * @returns {{index: number, name: string|null, type: *, grade: number}|null}
     */
    bestNodeSlot(node, context) {
        const input = context?.from !== "input";
        let best = null;
        (input ? node?.inputs : node?.outputs)?.forEach((slot, index) => {
            const grade = this.slotGrade(context.type, slot?.type ?? 0, input ? "input" : "output");
            if (grade > (best?.grade ?? 0)) best = { index, name: slot?.name ?? null, type: slot?.type ?? 0, grade };
        });
        return best;
    }

    /**
     * Whether a probe may construct a node of this definition to learn its slots. `probe` is true
     * (always), false (never) or "safe": only when every capability the definition declares is in
     * PROBE_SAFE_CAPABILITIES. Audio, MIDI, network and unknown capabilities are never probed in
     * "safe" mode, since their constructors may open an audio context, a device or a connection.
     * @param {object} def
     * @param {boolean|"safe"} probe
     * @returns {boolean}
     */
    static mayProbe(def, probe) {
        if (probe !== "safe") return !!probe;
        return (def?.capabilities ?? []).every((capability) => NodeSearch.PROBE_SAFE_CAPABILITIES.has(capability));
    }

    /** the probe mode of the setting LiteGraph.Search.ProbeSlots: "safe" (default), true ("all") or false ("off") */
    static probeSetting() {
        const value = NodeSearch._setting("LiteGraph.Search.ProbeSlots");
        return value === "all" ? true : value === "off" ? false : "safe";
    }

    /** the slot types of one instance of a type, cached per class; null when it cannot be built */
    static _probeSlots(type) {
        const Class = LiteGraph.registered_node_types?.[type];
        if (typeof Class !== "function") return null;
        NodeSearch._probes ??= new WeakMap();
        if (NodeSearch._probes.has(Class)) return NodeSearch._probes.get(Class);
        let probed = null;
        try {
            const node = new Class();
            const list = (slots) => (slots ?? []).flatMap((slot) => String(slot?.type ?? "").toLowerCase().split(","));
            const detail = (slots) => (slots ?? []).map((slot, index) => ({ index, name: slot?.name ?? null, type: slot?.type ?? 0 }));
            probed = { inputs: list(node.inputs), outputs: list(node.outputs), inputSlots: detail(node.inputs), outputSlots: detail(node.outputs) };
        } catch {
            probed = null;
        }
        NodeSearch._probes.set(Class, probed);
        return probed;
    }

    /** the flag an `is:` value names (exact, alias, or the only flag it starts), else null */
    static resolveFlag(value) {
        const flags = NodeSearch.QUERY_FLAGS;
        const v = String(value ?? "").toLowerCase();
        if (flags[v]) return v;
        if (NodeSearch.QUERY_FLAG_ALIASES[v]) return NodeSearch.QUERY_FLAG_ALIASES[v];
        const candidates = Object.keys(flags).filter((flag) => flag.startsWith(v));
        return candidates.length === 1 ? candidates[0] : null;
    }

    /** the flags a query asks for with `is:` (not `-is:`): they lift the matching definition filters */
    static _askedFlags(query) {
        const asked = new Set();
        for (const value of query?.filters?.is ?? []) {
            const flag = NodeSearch.resolveFlag(value);
            if (flag) asked.add(flag);
        }
        return asked;
    }

    /**
     * What a query checks besides its words, resolved once per query object: the prefix filters to
     * pass and the filters, words and phrases that exclude (empty values dropped, except i: and o:).
     */
    _queryPlan(query) {
        const q = NodeSearch._asQuery(query);
        this._plans ??= new WeakMap();
        const cached = this._plans.get(q);
        if (cached && cached.filters === q.filters && cached.exclude === q.exclude && cached.prefixCount === this._prefixes.size) return cached.plan;
        const pairs = (filters) => {
            const out = [];
            for (const prefix in filters ?? {}) {
                const spec = this._prefixSpec(prefix);
                if (!spec) continue;
                for (const value of filters[prefix] ?? []) if (value !== "" || spec.empty) out.push({ spec, value });
            }
            return out;
        };
        const exclude = q.exclude ?? {};
        const plan = {
            require: pairs(q.filters),
            excludeFilters: pairs(exclude.filters),
            excludeWords: (exclude.terms ?? []).map((term) => NodeSearch.normalize(term)).filter(Boolean),
            excludePhrases: (exclude.phrases ?? []).map((phrase) => NodeSearch._preparePhrase(phrase)).filter(Boolean),
            asked: NodeSearch._askedFlags(q),
        };
        plan.empty = !plan.require.length && !plan.excludeFilters.length && !plan.excludeWords.length && !plan.excludePhrases.length;
        this._plans.set(q, { filters: q.filters, exclude: q.exclude, prefixCount: this._prefixes.size, plan });
        return plan;
    }

    /** a context for prefix matchers: lazy slot types, favourites and recents */
    static _matchContext(search, inputs, outputs) {
        let favorites, recent;
        const usage = search?.usage ?? new NodeSearchUsage();
        return {
            search, inputs, outputs,
            favorites: () => (favorites ??= new Set(usage.favorites())),
            recent: () => (recent ??= new Set(usage.recent())),
        };
    }

    /** true when an excluded word or phrase matches a field other than the description */
    _excludedByText(def, plan) {
        const { excludeWords: words, excludePhrases: phrases } = plan;
        if (!words.length && !phrases.length) return false;
        const entry = this.entryFor(def);
        const weights = this.weights;
        for (const field in entry.fields) {
            // descriptions are prose: "-sum" should not drop Add for "sum of two numbers"
            if (field === "description" || !(weights[field] ?? 0)) continue;
            for (const value of entry.fields[field]) {
                for (const term of words) {
                    const match = NodeSearch._matchStrict(term, value, false);
                    if (match && match.score >= NODE_SEARCH_TIERS.wordPrefix) return true;
                }
                for (const phrase of phrases) if (NodeSearch._matchPhrase(phrase, value)) return true;
            }
        }
        return false;
    }

    /**
     * true when a definition passes the query's prefix filters and exclusions.
     * @param {object} def
     * @param {object} query - a parsed query (or, as in 0.18, its `filters` alone)
     * @param {() => string[]} inputs - lazy slot types
     * @param {() => string[]} outputs
     */
    _passesQuery(def, query, inputs, outputs) {
        const plan = this._queryPlan(query);
        if (plan.empty) return true;
        const context = NodeSearch._matchContext(this, inputs, outputs);
        for (const { spec, value } of plan.require) if (!spec.match(def, value, context)) return false;
        for (const { spec, value } of plan.excludeFilters) if (spec.match(def, value, context)) return false;
        return !this._excludedByText(def, plan);
    }

    /** true when a definition passes the query's filters and exclusions (uncached; see matchesQueryFilters) */
    static matchesFilters(def, query) {
        return NodeSearch._instance()._passesQuery(def, query, () => NodeSearch._slotTypes(def, true), () => NodeSearch._slotTypes(def, false));
    }

    /** {@link matchesFilters} with the slot types cached in the definition's search entry */
    matchesQueryFilters(def, query, { probe = true } = {}) {
        probe = NodeSearch.mayProbe(def, probe);
        let slots = null;
        const resolve = () => (slots ??= this._entrySlots(this.entryFor(def)));
        return this._passesQuery(def, query,
            () => probe ? resolve().inputs : resolve().knownInputs,
            () => probe ? resolve().outputs : resolve().knownOutputs);
    }

    /**
     * The best slot of a definition for a connection context.
     * @param {object} def
     * @param {{from: "output"|"input", type: *}} context - `from: "output"`: a link dragged from an
     *   output of `type`, so the node needs an input that accepts it; `from: "input"`: the other way
     * @param {{probe?: boolean|"safe"}} [options] - `probe: false` never constructs a node to learn its
     *   slots: a type whose definition and registry say nothing gets `unknown: true`; `"safe"` constructs
     *   only types that {@link NodeSearch.mayProbe} allows (the search box and the palette)
     * @returns {{grade: number, slot: {index: number, name: string|null, type: *, grade: number}|null}}
     *   (frozen, cached per definition and context) grade 0 and slot null when no slot connects;
     *   `slot.index` is -1 when only the type is known
     */
    contextMatch(def, context, { probe = true } = {}) {
        probe = NodeSearch.mayProbe(def, probe);
        const input = context?.from !== "input";
        const slots = this._entrySlots(this.entryFor(def));
        if (!probe) {
            const known = input ? slots.knownInputList : slots.knownOutputList;
            if (!known) return UNKNOWN_SLOTS;
        }
        // the same context repeats on every keystroke: cache per entry (slots are rebuilt with the registry)
        const check = LiteGraph.isValidConnection;
        if (slots.contexts?.check !== check) slots.contexts = { check, map: new Map() };
        const key = `${input ? "i" : "o"}${typeof context.type}:${context.type}`;
        const cached = slots.contexts.map.get(key);
        if (cached) return cached;
        const list = input ? slots.inputList : slots.outputList;
        let best = null;
        for (const slot of list) {
            const grade = this.slotGrade(context.type, slot.type, input ? "input" : "output");
            if (grade > (best?.grade ?? 0)) best = { ...slot, grade };
        }
        const result = Object.freeze({ grade: best?.grade ?? 0, slot: best && Object.freeze(best) });
        slots.contexts.map.set(key, result);
        return result;
    }

    /** a pack's display title: its manifest title (LiteGraph.packs), else its id; null without a pack */
    static packTitle(pack) {
        if (!pack?.id) return null;
        return pack.title ?? LiteGraph.packs?.get?.(pack.id)?.title ?? pack.id;
    }

    /** the group of a result in a connection context: "match" (typed), "generic" (wildcard), "other" (fallback) */
    static groupOf(grade) {
        return grade > 1 ? "match" : grade > 0 ? "generic" : "other";
    }

    /**
     * Score of a definition for the query's words: -1 when a word does not match at all.
     * Uses LiteGraph.nodeSearch (its cache and options) when there is one.
     * @param {object} def - from LiteGraph.getNodeDefinition
     * @param {{terms: string[]}} query
     */
    static score(def, query) {
        const search = typeof LiteGraph.nodeSearch?.scoreDefinition === "function" ? LiteGraph.nodeSearch : (NodeSearch._default ??= new NodeSearch());
        return search.scoreDefinition(def, query)?.score ?? -1;
    }

    /**
     * Searches registered node types, and with `providers` the items of search providers.
     *
     * score = text + slot grade × `weights.context` + rankBonus (favourite, recent, frequency,
     * source node, rankers, penalties) + `def.common` × `weights.common` × the share of the words that
     * match the node's own name; see NodeSearch.WEIGHTS and the presets.
     *
     * With a connection `context` ({from, type, node?}, see contextMatch), only nodes with a
     * compatible slot are kept, each result carries that `slot` and its `group`, and exact types
     * rank above multi-types above wildcards. `fallback: true` returns the other matches (group
     * "other", no slot) when nothing connects. `i:` / `o:` filters rank the same way when there is no
     * context. An empty query lists everything the filters keep, favourites and recents first.
     *
     * Every result has `kind` ("node", or the provider's kind such as "preset" or "subgraph") and
     * `id` (the node type, or the item key `provider:item`, also its usage key). A provider result's
     * `type` is the node type it makes (a subgraph's is "graph/subgraph"), plus `provider` and
     * `item`; insert it with insertItem.
     * Options for hosts with their own UI (the search box): `context` may be an array (splicing a
     * node into a link needs both an input and an output; every context must connect, the grades
     * add up, `slot` is the first context's and `slots` has one per context); `contextMode: "rank"`
     * keeps the nodes that do not connect (group "other", after the rest) instead of dropping them;
     * `generic: false` drops wildcard-only matches; `probe: false` never constructs a node to learn
     * its slots while evaluating connection contexts or slot filters (a type whose slots nothing
     * declares is kept unranked, group "other", in rank mode), and `probe: "safe"` constructs only the
     * types {@link NodeSearch.mayProbe} allows;
     * `accept(def)` rejects definitions (node types and provider items alike).
     * @param {string|object} text - query text, or a parsed query
     * @param {{types?: string[], limit?: number, applyFilters?: boolean, context?: object|object[]|null,
     *   fallback?: boolean, sort?: string, node?: object|null, now?: number, providers?: boolean|string[], graph?: object|null,
     *   contextMode?: "filter"|"rank", generic?: boolean, probe?: boolean|"safe", accept?: (def: object) => boolean}} [options]
     *   `providers`: true for every provider, or their ids (default: none); `graph`: what providers list from (subgraphs)
     * @returns {Array<{kind: string, id: string, type: string, score: number, def: object, ranges: Array<[number, number]>, favorite: boolean, slot?: object|null, slots?: Array<object|null>, group?: string, provider?: string, item?: object}>}
     */
    search(text, { types = Object.keys(LiteGraph.registered_node_types), limit = -1, applyFilters = true, context = null, fallback = false, sort = this.sortMode, node = null, now, providers = false, graph = null,
        contextMode = "filter", generic = true, probe = true, accept = null } = {}) {
        const query = typeof text === "string" ? NodeSearch.parseQuery(text) : text;
        const contexts = (Array.isArray(context) ? context : context ? [context] : []).filter(Boolean);
        const state = this.rankState({ context: contexts[0] ?? null, node, query, now });
        const contextWeight = state.weights.context ?? 0;
        const rankAll = contextMode === "rank";
        // i:/o: filter values rank like a context when there is none
        const implied = contexts.length ? [] : [
            ...(query.filters?.i ?? []).filter(Boolean).map((type) => ({ from: "output", type })),
            ...(query.filters?.o ?? []).filter(Boolean).map((type) => ({ from: "input", type })),
        ];
        const words = NodeSearch._prepareTerms(query).length;
        const results = [];
        const others = [];
        const consider = (def, extra) => {
            if (accept && !accept(def)) return;
            if (applyFilters && !this.passesFilters(def, query)) return;
            if (!this.matchesQueryFilters(def, query, { probe })) return;
            const scored = this.scoreDefinition(def, query);
            if (!scored) return;
            const id = extra.id;
            const result = { kind: extra.kind, id, type: def.type, score: scored.score + this.rankBonus(def, state), def, ranges: scored.ranges, favorite: state.usage.favorites.has(id) };
            if (state.common && def.common) {
                result.common = def.common;
                result.named = scored.named;
                // an exact title (100 a word) stays ahead: "switch" is Switch before Toggle
                const room = Math.max(0, words * NODE_SEARCH_TIERS.exact - 1 - scored.score);
                result.score += Math.min(def.common * state.common * scored.named, room);
            }
            if (words) result.text = scored.score / words; // how well the words match, 100: the exact title
            if (extra.provider) { result.provider = extra.provider; result.item = extra.item; }
            if (contexts.length) {
                let lowest = Infinity;
                let total = 0;
                const slots = [];
                for (const wanted of contexts) {
                    const match = this.contextMatch(def, wanted, { probe });
                    lowest = Math.min(lowest, match.grade);
                    total += match.grade;
                    slots.push(match.slot);
                }
                const connects = lowest > 0 && (generic || lowest > 1);
                if (!connects) {
                    const other = { ...result, slot: null, slots: slots.map(() => null), group: "other" };
                    if (rankAll) results.push(other);
                    else if (fallback) others.push(other);
                    return;
                }
                result.score += total * contextWeight;
                result.slot = slots[0];
                result.slots = slots;
                result.group = NodeSearch.groupOf(lowest);
            } else {
                for (const wanted of implied) result.score += this.contextMatch(def, wanted, { probe }).grade * contextWeight;
            }
            results.push(result);
        };
        const outer = this._frame;
        this._frame = this._scoring(); // settings read once per search, not per definition
        try {
            for (const type of types) {
                const def = LiteGraph.getNodeDefinition(type);
                if (def) consider(def, { kind: "node", id: type });
            }
            if (providers) {
                for (const entry of this.providerItems({ graph, query, context: contexts[0] ?? null }, providers)) {
                    consider(entry.def, { kind: entry.provider.kind, id: entry.key, provider: entry.provider.id, item: entry.item });
                }
            }
        } finally {
            this._frame = outer;
        }
        const list = results.length || !contexts.length ? results : others;
        this.sortResults(list, sort, state);
        // rank mode: the nodes that do not connect come after the rest (the others keep score order:
        // a generic match with a better text, such as toString for "to string", may lead)
        if (rankAll && contexts.length) {
            const position = new Map(list.map((result, index) => [result, index]));
            list.sort((a, b) => (a.group === "other") - (b.group === "other") || position.get(a) - position.get(b));
        }
        return limit >= 0 ? list.slice(0, limit) : list;
    }

    /**
     * The slots of a definition as far as they are known without constructing a node: its
     * declared slots, else the slot-type registry (index -1), else null. With `probe` (true or
     * "safe", see mayProbe) a node may be constructed once to learn the slots nothing declares.
     * @param {object} def
     * @param {{probe?: boolean|"safe"}} [options]
     * @returns {{inputs: Array<{index: number, name: string|null, type: *}>|null, outputs: Array<{index: number, name: string|null, type: *}>|null}}
     */
    knownSlots(def, { probe = false } = {}) {
        const slots = this._entrySlots(this.entryFor(def));
        if (NodeSearch.mayProbe(def, probe)) return { inputs: slots.inputList, outputs: slots.outputList };
        return { inputs: slots.knownInputList, outputs: slots.knownOutputList };
    }

    // ---- providers -------------------------------------------------------------------------------

    /**
     * Adds a source of searchable items besides node types: presets, subgraph definitions, a
     * host's templates. Items are ranked with node types (text, slots, usage, sort).
     * - `items(ctx)` returns `{id, title, type?, description?, aliases?, tags?, keywords?, category?,
     *   inputs?, outputs?}` objects; `ctx` is `{graph, query, context}`. `type` is the node type the
     *   item makes: the item inherits its definition (slots, flags, pack) and is left out while that
     *   type is not registered. `inputs` / `outputs` (`{name, type}`) describe its slots when they differ.
     * - `create(item, ctx)` returns a node not yet in a graph, or `insert(item, ctx)` adds it itself
     *   (`ctx.graph`, `ctx.pos`) and returns it. One of them is required.
     * - `kind` (default: the id) labels the results and is added to the item's tags.
     * - `enabled(ctx)` (default: always) can switch the provider off.
     * Item keys are `provider:item` (NodeSearch.itemKey); usage is recorded under them.
     * @returns {() => void} disposer
     */
    registerSearchProvider({ id, kind = id, title = kind, items, create = null, insert = null, enabled = () => true } = {}) {
        if (typeof id !== "string" || !id || id.includes(":")) throw new TypeError("search provider id must be a non-empty string without ':'");
        if (typeof items !== "function") throw new TypeError(`search provider ${id}: items must be a function`);
        if (typeof create !== "function" && typeof insert !== "function") throw new TypeError(`search provider ${id}: needs create or insert`);
        const entry = { id, kind, title, items, create, insert, enabled };
        this._providers.set(id, entry);
        return () => { if (this._providers.get(id) === entry) this._providers.delete(id); };
    }

    /**
     * The registered providers. `detachable`: it can create a node outside a graph (`create`), which
     * splicing into a link needs; a provider with only `insert` cannot.
     * @returns {Array<{id: string, kind: string, title: string, detachable: boolean}>}
     */
    listSearchProviders() {
        return [...this._providers.values()].map(({ id, kind, title, create }) => ({ id, kind, title, detachable: typeof create === "function" }));
    }

    /** the key of a provider item: `provider:item` */
    static itemKey(providerId, itemId) {
        return `${providerId}:${itemId}`;
    }

    /**
     * The items of the enabled providers with their search definitions. A provider that throws is skipped.
     * @param {{graph?: object|null, query?: object|null, context?: object|null}} [ctx]
     * @param {boolean|string[]} [which] - true for all, or provider ids
     * @returns {Array<{provider: object, item: object, key: string, def: object}>}
     */
    providerItems(ctx = {}, which = true) {
        const out = [];
        for (const provider of this._providers.values()) {
            if (which !== true && !(Array.isArray(which) && which.includes(provider.id))) continue;
            let list;
            try {
                if (provider.enabled(ctx) === false) continue;
                list = provider.items(ctx) ?? [];
                if (typeof list[Symbol.iterator] !== "function") throw new TypeError("items() must return an array or an iterable");
            } catch (error) {
                LiteGraph.log_warn?.("nodesearch", "providerItems", provider.id, error);
                continue;
            }
            for (const item of list) {
                if (!item || item.id === undefined || item.id === null || item.id === "") continue;
                const def = this.providerDefinition(provider, item);
                if (def) out.push({ provider, item, key: def._searchKey, def });
            }
        }
        return out;
    }

    /**
     * The search definition of a provider item (frozen, cached per item object): its node type's
     * definition (if any) with the item's title, description, aliases, tags, keywords, category and
     * slots, plus `kind`, `provider` and `_searchKey`. null when its node type is not registered.
     */
    providerDefinition(provider, item) {
        const base = item.type ? LiteGraph.getNodeDefinition(item.type) : null;
        if (item.type && !base) return null;
        const cached = this._itemDefs.get(item);
        if (cached && cached.base === base && cached.provider === provider) return cached.def;
        const key = NodeSearch.itemKey(provider.id, item.id);
        const strings = (value) => (Array.isArray(value) ? value.filter((v) => v !== null && v !== undefined).map(String) : []);
        const slots = (value) => (Array.isArray(value) ? Object.freeze(value.map((slot) => Object.freeze({ name: slot?.name ?? "", type: slot?.type ?? 0 }))) : undefined);
        const def = Object.freeze({
            ...(base ?? {}),
            type: item.type ?? key,
            title: String(item.title ?? base?.title ?? item.id),
            description: item.description ?? base?.description ?? "",
            search_aliases: Object.freeze(strings(item.aliases)),
            tags: Object.freeze([...new Set([...strings(item.tags).map((tag) => tag.toLowerCase()), String(provider.kind).toLowerCase()])]),
            keywords: Object.freeze(strings(item.keywords)),
            common: LiteGraph.normalizeCommon(item.common), // a preset or a variable is not the primitive it makes
            category: item.category ?? base?.category ?? "",
            inputs: slots(item.inputs) ?? base?.inputs,
            outputs: slots(item.outputs) ?? base?.outputs,
            kind: provider.kind,
            provider: provider.id,
            _searchKey: key,
        });
        this._itemDefs.set(item, { base, provider, def });
        return def;
    }

    /**
     * Finds a provider item by key (`provider:item`).
     * @returns {{provider: object, item: object, key: string, def: object}|null}
     */
    resolveItem(key, ctx = {}) {
        const at = typeof key === "string" ? key.indexOf(":") : -1;
        if (at < 1) return null;
        const provider = this._providers.get(key.slice(0, at));
        if (!provider) return null;
        return this.providerItems(ctx, [provider.id]).find((entry) => entry.key === key) ?? null;
    }

    /**
     * Inserts a provider item: through its provider's `insert`, else `create` plus `graph.add` at
     * `pos`; one undo step unless `transact: false` (the caller has its own). Records the usage
     * unless `record: false`. With `detached: true`, calls only `create` and leaves insertion and
     * usage to the caller, for example when splicing into a link.
     * @param {string|{provider: object, item: object, key: string}} keyOrEntry - an item key, a
     *   providerItems entry, or a search result with `provider` and `item`
     * @param {{graph: object, pos?: number[], canvas?: object, transact?: boolean, record?: boolean, detached?: boolean}} ctx
     * @returns {object|null} the node
     */
    insertItem(keyOrEntry, ctx = {}) {
        let entry = keyOrEntry;
        if (typeof keyOrEntry === "string") entry = this.resolveItem(keyOrEntry, ctx);
        else if (typeof keyOrEntry?.provider === "string") entry = { provider: this._providers.get(keyOrEntry.provider), item: keyOrEntry.item, key: keyOrEntry.id };
        const provider = entry?.provider;
        if (!provider || !entry.item) return null;
        const { graph, pos = [0, 0], transact = true, record = true, detached = false } = ctx;
        if (detached) return provider.create?.(entry.item, { ...ctx, pos }) ?? null;
        let node = null;
        const run = () => {
            if (provider.insert) {
                node = provider.insert(entry.item, { ...ctx, pos }) ?? null;
            } else {
                node = provider.create(entry.item, { ...ctx, pos }) ?? null;
                if (node && graph) {
                    node.pos = [pos[0], pos[1]];
                    if (!graph.add(node)) node = null; // refused by the node profile or the host policy
                }
            }
        };
        if (transact && graph?.transact) graph.transact("insertSearchItem", run);
        else run();
        if (node && record) this.usage.record(entry.key ?? NodeSearch.itemKey(provider.id, entry.item.id));
        return node;
    }

    /**
     * Applies a search box extra's `data` to a new node (as `registerSearchboxExtra` documents):
     * `properties` (added), `inputs` / `outputs` ([name, type] pairs, replacing the slots), `title`, `json` (configure).
     */
    static applyPresetData(node, data) {
        if (!node || !data) return node;
        for (const name in data.properties) {
            // a property the node has goes through its own checks, so its control follows
            if (Object.hasOwn(node.properties ?? {}, name)) node.setProperty(name, data.properties[name]);
            else node.addProperty(name, data.properties[name]);
        }
        if (data.inputs) {
            node.inputs = [];
            for (const i in data.inputs) node.addInput(data.inputs[i][0], data.inputs[i][1]);
        }
        if (data.outputs) {
            node.outputs = [];
            for (const i in data.outputs) node.addOutput(data.outputs[i][0], data.outputs[i][1]);
        }
        if (data.title) node.title = data.title;
        if (data.json) node.configure(data.json);
        return node;
    }

    /**
     * The built-in `presets` provider: LiteGraph.searchbox_extras (registerSearchboxExtra), read live.
     * An extra's description is its title; the node type it configures gives its slots and flags.
     */
    static presetsProvider() {
        const items = new WeakMap();
        const pairs = (list) => (Array.isArray(list) ? list.map((pair) => ({ name: pair?.[0] ?? "", type: pair?.[1] ?? 0 })) : undefined);
        return {
            id: "presets", kind: "preset", title: "Presets",
            items: () => Object.entries(LiteGraph.searchbox_extras ?? {}).map(([key, extra]) => {
                if (!extra || typeof extra !== "object" || !extra.type) return null;
                const cached = items.get(extra);
                if (cached?.key === key) return cached.item;
                const title = extra.title ?? extra.desc ?? key;
                const item = {
                    id: key, title, type: extra.type, data: extra.data, extra,
                    aliases: extra.desc && extra.desc !== title ? [extra.desc] : [],
                    inputs: pairs(extra.data?.inputs), outputs: pairs(extra.data?.outputs),
                };
                items.set(extra, { key, item });
                return item;
            }),
            create: (item) => NodeSearch.applyPresetData(LiteGraph.createNode(item.type), item.data),
        };
    }

    /**
     * The built-in `subgraphs` provider: the subgraph definitions of the graph's document, inserted
     * as linked instances (graph.insertDefinition). Component definitions (registerSubgraphType) are
     * node types already and are left out, and so are definitions that would contain the graph being
     * edited (inserting one would nest it in itself).
     */
    static subgraphsProvider() {
        const slots = (list) => (Array.isArray(list) ? list.map((slot) => ({ name: slot?.label ?? slot?.name ?? "", type: slot?.type ?? 0 })) : []);
        return {
            id: "subgraphs", kind: "subgraph", title: "Subgraphs",
            items: ({ graph } = {}) => {
                const root = graph?.rootGraph;
                if (!root?.subgraphs?.size) return [];
                const components = new Set([...(LiteGraph.subgraph_components?.values?.() ?? [])].map((entry) => entry.id));
                const blocked = NodeSearch._enclosingDefinitions(graph, root);
                const out = [];
                for (const definition of root.subgraphs.values()) {
                    if (!definition?.id || components.has(definition.id) || blocked.has(definition.id)) continue;
                    out.push({
                        id: definition.id, title: definition.name || "Subgraph", type: "graph/subgraph",
                        description: definition.description ?? "", category: definition.category ?? "subgraphs",
                        keywords: ["blueprint"], inputs: slots(definition.inputs), outputs: slots(definition.outputs),
                    });
                }
                return out;
            },
            insert: (item, { graph, pos }) => graph.insertDefinition(item.id, { pos, linked: true }),
        };
    }

    /** ids of definitions that contain `graph` (it is open inside them), directly or through nesting */
    static _enclosingDefinitions(graph, root) {
        const open = new Set();
        for (let current = graph; current && current !== root; current = current._subgraph_node?.graph) {
            const id = current._subgraph_node?.properties?.subgraph_id ?? current.id;
            if (id) open.add(id);
        }
        const blocked = new Set();
        if (!open.size) return blocked;
        const contains = new Map();
        const reaches = (id, seen = new Set()) => {
            if (contains.has(id)) return contains.get(id);
            if (seen.has(id)) return false;
            seen.add(id);
            let found = open.has(id);
            for (const next of SubgraphDefs.directDefinitionIds(root.subgraphs.get(id))) if (!found && reaches(next, seen)) found = true;
            contains.set(id, found);
            return found;
        };
        for (const id of root.subgraphs.keys()) if (reaches(id)) blocked.add(id);
        return blocked;
    }
}
