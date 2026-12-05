import { LiteGraph } from "./litegraph.js";

/**
 * Node search without a DOM: query parsing, matching and ranking over node definitions
 * (LiteGraph.getNodeDefinition), plus a registry of definition filters.
 * Plan: agents/plans/2026-12-04-node-search.md.
 *
 * Query syntax: plain words must all match; filters narrow the result: `i:number` (has an input of
 * that type), `o:string` (has an output of that type), `c:math` (category, or a sub-category),
 * `s:core` (source). Words and filters combine freely: `add i:number c:math`.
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
 * one value. Results are sorted by score, then title, then type.
 */

/** default field weights; `configure({weights})` overrides them (also NodeSearch.WEIGHTS) */
const NODE_SEARCH_WEIGHTS = Object.freeze({
    title: 1, type: 0.9, aliases: 0.85, tags: 0.8, keywords: 0.7, category: 0.5, pack: 0.4, description: 0.25,
});

/** tier scores of one word against one value (also NodeSearch.TIERS) */
const NODE_SEARCH_TIERS = Object.freeze({
    exact: 100, firstWord: 80, word: 65, prefix: 60, wordPrefix: 50, initials: 48, initialsPrefix: 40,
    substring: 25, typo: 22, typo2: 18, subsequence: 15, orderBonus: 10,
});

/** fields where typo and subsequence matching applies (the rest are too long or too noisy) */
const FUZZY_FIELDS = new Set(["title", "type", "aliases", "keywords"]);
/** fields whose initials are matched ("tuc" → toUpperCase, "mtn" → math/to_number) */
const INITIALS_FIELDS = new Set(["title", "type", "aliases"]);

export class NodeSearch {

    static FILTER_PREFIXES = ["i", "o", "c", "s"];
    static WEIGHTS = NODE_SEARCH_WEIGHTS;
    static TIERS = NODE_SEARCH_TIERS;

    constructor() {
        /** @type {Map<string, {id: string, name: string, predicate: (def: object) => boolean, enabled: () => boolean}>} */
        this._filters = new Map();
        /** @type {Map<string, object>} type → search entry (see entryFor) */
        this._entries = new Map();
        this._options = { fuzzy: null, weights: { ...NODE_SEARCH_WEIGHTS } };
    }

    /**
     * Tunes matching. `fuzzy`: "off" (prefix and substring only), "subsequence" (adds letters in
     * order), "typo" (adds both; the default). Without a `fuzzy` here, the setting
     * `LiteGraph.Search.Fuzzy` decides. `weights`: per-field multipliers (see NodeSearch.WEIGHTS).
     * @param {{fuzzy?: "off"|"subsequence"|"typo"|null, weights?: object}} options
     * @returns {object} the current options
     */
    configure({ fuzzy, weights } = {}) {
        if (fuzzy !== undefined) this._options.fuzzy = fuzzy;
        if (weights) this._options.weights = { ...this._options.weights, ...weights };
        return { fuzzy: this.fuzzy, weights: { ...this._options.weights } };
    }

    /** the fuzzy level in force: configure() first, then the setting, else "typo" */
    get fuzzy() {
        if (this._options.fuzzy) return this._options.fuzzy;
        const settings = LiteGraph.settings;
        const value = settings?.has?.("LiteGraph.Search.Fuzzy") ? settings.get("LiteGraph.Search.Fuzzy") : null;
        return ["off", "subsequence", "typo"].includes(value) ? value : "typo";
    }

    /**
     * Registers a definition filter. `predicate(def)` returns true to keep a definition;
     * `enabled()` (default: always) decides whether the filter applies right now.
     * @returns {() => void} disposer
     */
    registerFilter({ id, name = id, predicate, enabled = () => true }) {
        if (typeof id !== "string" || !id) throw new TypeError("filter id must be a non-empty string");
        if (typeof predicate !== "function") throw new TypeError(`filter ${id}: predicate must be a function`);
        const entry = { id, name, predicate, enabled };
        this._filters.set(id, entry);
        return () => { if (this._filters.get(id) === entry) this._filters.delete(id); };
    }

    /** @returns {Array<{id: string, name: string}>} */
    listFilters() {
        return [...this._filters.values()].map(({ id, name }) => ({ id, name }));
    }

    /** true when no enabled definition filter rejects the definition */
    passesFilters(def) {
        for (const filter of this._filters.values()) {
            let active = true;
            try { active = filter.enabled(); } catch { active = true; }
            if (active && !filter.predicate(def)) return false;
        }
        return true;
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
            text, tokens, starts, initials: tokens.map((token) => token[0]).join(""),
            mask: NodeSearch.letterMask(text), tokenMasks: tokens.map((token) => NodeSearch.letterMask(token)),
        };
    }

    // ---- entries ---------------------------------------------------------------------------------

    /**
     * The cached search entry of a definition, rebuilt when the definition object changes
     * (registration, refreshNodeDefinition, pack changes all replace it).
     */
    entryFor(def) {
        const cached = this._entries.get(def.type);
        if (cached && cached.def === def) return cached;
        const value = NodeSearch._value;
        const lastSegment = def.type.includes("/") ? def.type.slice(def.type.lastIndexOf("/") + 1) : null;
        const entry = {
            def,
            fields: {
                title: [value(def.title ?? def.type)],
                type: [value(def.type), ...(lastSegment ? [value(lastSegment)] : [])],
                aliases: (def.search_aliases ?? []).map(value),
                tags: (def.tags ?? []).map(value),
                keywords: (def.keywords ?? []).map(value),
                category: def.category ? [value(def.category)] : [],
                pack: def.pack?.id ? [value(def.pack.id)] : [],
                description: def.description ? [value(def.description)] : [],
            },
            slots: null, // {version, registries, inputs, outputs}: see _entrySlots
        };
        this._entries.set(def.type, entry);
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
        entry.slots = {
            version, in: LiteGraph.registered_slot_in_types, out: LiteGraph.registered_slot_out_types,
            inputs: NodeSearch._slotTypes(entry.def, true), outputs: NodeSearch._slotTypes(entry.def, false),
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
            const positions = [];
            let from = 0;
            for (const ch of term) {
                const found = text.indexOf(ch, from);
                if (found < 0) return null;
                positions.push(found);
                from = found + 1;
            }
            const span = positions[positions.length - 1] - positions[0] + 1;
            if (term.length / span < 0.4) return null; // letters too scattered to mean anything
            return { score: T.subsequence * (term.length / span), token: 0, range: null, ranges: positions.map((p) => [p, p + 1]) };
        }
        return null;
    }

    /**
     * Scores a definition for the query's words.
     * @param {object} def - from LiteGraph.getNodeDefinition
     * @param {{terms: string[]}} query
     * @returns {{score: number, ranges: Array<[number, number]>}|null} null when a word matches nothing;
     *   `ranges` are the matched character ranges of the title
     */
    scoreDefinition(def, query) {
        const terms = NodeSearch._prepareTerms(query);
        if (!terms.length) return { score: 0, ranges: [] };
        const entry = this.entryFor(def);
        const weights = this._options.weights;
        const fuzzy = this.fuzzy;
        // the best a fuzzy match can score: tried only when no strict match reaches it
        const fuzzyCeiling = fuzzy === "off" ? 0 : NODE_SEARCH_TIERS.typo * Math.max(...[...FUZZY_FIELDS].map((field) => weights[field] ?? 0));
        let total = 0;
        const ranges = [];
        // per value (field + index): the token each word matched, for the word-order bonus
        const hits = terms.length > 1 ? new Map() : null;
        for (const { term, mask } of terms) {
            let best = null;
            const consider = (field, valueIndex, match, weight) => {
                if (hits) {
                    const key = `${field}:${valueIndex}`;
                    if (!hits.has(key)) hits.set(key, []);
                    hits.get(key).push({ term, token: match.token });
                }
                const score = match.score * weight;
                if (!best || score > best.score) best = { score, field, valueIndex, match };
            };
            for (const field in entry.fields) {
                const weight = weights[field] ?? 0;
                if (!weight) continue;
                const values = entry.fields[field];
                const initialsToo = INITIALS_FIELDS.has(field);
                for (let i = 0; i < values.length; i++) {
                    const match = NodeSearch._matchStrict(term, values[i], initialsToo);
                    if (match) consider(field, i, match, weight);
                }
            }
            if ((!best || best.score < fuzzyCeiling) && term.length >= 3) {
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
            if (best.field === "title") {
                if (best.match.range) ranges.push(best.match.range);
                if (best.match.ranges) ranges.push(...best.match.ranges);
            } else {
                // still highlight the word in the title when it appears there
                const title = entry.fields.title[0];
                const match = NodeSearch._matchValue(term, title, "off");
                if (match?.range) ranges.push(match.range);
            }
        }
        // words in query order inside one value (title or type): "xyz to vec3" prefers XYZ->Vec3
        if (hits) {
            for (const list of hits.values()) {
                const tokens = terms.map(({ term }) => list.find((hit) => hit.term === term)?.token);
                if (tokens.every((token, i) => token !== undefined && (i === 0 || token > tokens[i - 1]))) {
                    total += NODE_SEARCH_TIERS.orderBonus;
                    break;
                }
            }
        }
        return { score: total, ranges: NodeSearch._mergeRanges(ranges) };
    }

    /** normalized words of a query with their letter masks, cached per query object */
    static _prepareTerms(query) {
        NodeSearch._prepared ??= new WeakMap();
        let prepared = NodeSearch._prepared.get(query);
        if (!prepared || prepared.source !== query.terms) {
            const terms = (query.terms ?? []).map((term) => NodeSearch.normalize(term)).filter(Boolean)
                .map((term) => ({ term, mask: NodeSearch.letterMask(term) }));
            prepared = { source: query.terms, terms };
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
     * @param {string} text
     * @returns {{terms: string[], filters: {i: string[], o: string[], c: string[], s: string[]}}}
     */
    static parseQuery(text) {
        const query = { terms: [], filters: { i: [], o: [], c: [], s: [] } };
        for (const token of String(text ?? "").trim().split(/\s+/)) {
            if (!token) continue;
            const match = /^([ioIOcCsS]):(.+)$/.exec(token);
            if (match) query.filters[match[1].toLowerCase()].push(match[2].toLowerCase());
            else query.terms.push(token.toLowerCase());
        }
        return query;
    }

    /**
     * Slot types of a registered type: from its definition, else from the slot-type registry, else from
     * a probe instance (`new Class()`, cached per class) for types that declare no slots and were never
     * created (outputs reach the registry only with `auto_load_slot_types`). A constructor that throws
     * leaves the type without slot types.
     */
    static _slotTypes(def, input) {
        const declared = input ? def.inputs : def.outputs;
        if (declared) return declared.map((slot) => String(slot.type ?? "").toLowerCase());
        const registry = input ? LiteGraph.registered_slot_in_types : LiteGraph.registered_slot_out_types;
        const types = [];
        for (const [slotType, entry] of Object.entries(registry ?? {})) {
            if (entry?.nodes?.includes?.(def.type)) types.push(String(slotType).toLowerCase());
        }
        if (types.length) return types;
        const probed = NodeSearch._probeSlots(def.type);
        return probed ? (input ? probed.inputs : probed.outputs) : types;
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
            probed = { inputs: list(node.inputs), outputs: list(node.outputs) };
        } catch {
            probed = null;
        }
        NodeSearch._probes.set(Class, probed);
        return probed;
    }

    /** true when slot types, category and source pass the query's i:/o:/c:/s: filters */
    static _passesQueryFilters(def, filters, inputs, outputs) {
        const typeMatch = (types, wanted) => types().some((type) => type === wanted || type.split(",").includes(wanted));
        for (const wanted of filters.i) if (!typeMatch(inputs, wanted)) return false;
        for (const wanted of filters.o) if (!typeMatch(outputs, wanted)) return false;
        const category = String(def.category ?? "").toLowerCase();
        for (const wanted of filters.c) if (category !== wanted && !category.startsWith(wanted + "/")) return false;
        const source = String(def.source ?? "").toLowerCase();
        for (const wanted of filters.s) if (!source.includes(wanted)) return false;
        return true;
    }

    /** true when a definition passes the query's i:/o:/c:/s: filters (uncached; see matchesQueryFilters) */
    static matchesFilters(def, filters) {
        return NodeSearch._passesQueryFilters(def, filters, () => NodeSearch._slotTypes(def, true), () => NodeSearch._slotTypes(def, false));
    }

    /** {@link matchesFilters} with the slot types cached in the definition's search entry */
    matchesQueryFilters(def, filters) {
        if (!filters.i.length && !filters.o.length) return NodeSearch._passesQueryFilters(def, filters, () => [], () => []);
        const entry = this.entryFor(def);
        return NodeSearch._passesQueryFilters(def, filters, () => this._entrySlots(entry).inputs, () => this._entrySlots(entry).outputs);
    }

    /**
     * Score of a definition for the query's words: -1 when a word does not match at all.
     * Uses LiteGraph.nodeSearch (its cache and options) when there is one.
     * @param {object} def - from LiteGraph.getNodeDefinition
     * @param {{terms: string[]}} query
     */
    static score(def, query) {
        const search = LiteGraph.nodeSearch instanceof NodeSearch ? LiteGraph.nodeSearch : (NodeSearch._default ??= new NodeSearch());
        return search.scoreDefinition(def, query)?.score ?? -1;
    }

    /**
     * Searches registered node types.
     * @param {string|object} text - query text, or a parsed query
     * @param {{types?: string[], limit?: number, applyFilters?: boolean}} [options]
     * @returns {Array<{type: string, score: number, def: object, ranges: Array<[number, number]>}>}
     */
    search(text, { types = Object.keys(LiteGraph.registered_node_types), limit = -1, applyFilters = true } = {}) {
        const query = typeof text === "string" ? NodeSearch.parseQuery(text) : text;
        const results = [];
        for (const type of types) {
            const def = LiteGraph.getNodeDefinition(type);
            if (!def) continue;
            if (applyFilters && !this.passesFilters(def)) continue;
            if (!this.matchesQueryFilters(def, query.filters)) continue;
            const scored = this.scoreDefinition(def, query);
            if (!scored) continue;
            results.push({ type, score: scored.score, def, ranges: scored.ranges });
        }
        results.sort((a, b) => b.score - a.score || String(a.def.title).localeCompare(String(b.def.title)) || a.type.localeCompare(b.type));
        return limit >= 0 ? results.slice(0, limit) : results;
    }
}
