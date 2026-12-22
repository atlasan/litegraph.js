/**
 * Declared, persistent settings.
 *
 * `define({id, default, type?, name?, tooltip?, category?, options?, migrate?, onChange?, bind?})`
 * - `id` is dotted ("LiteGraph.Canvas.SnapToGrid"); its first segments give a default category.
 * - `migrate(storedValue)` upgrades a value saved by an older version; the result is saved back.
 * - `onChange(value, previous)` runs on every change (and once at define time with the loaded value).
 * - `bind: {target, key}` mirrors the value onto an existing property (e.g. a `LiteGraph.*` flag):
 *   the property's current value is the default unless `default` is given, and set() writes it.
 *
 * Values are kept even for settings not defined yet, so a stored value can be loaded before the
 * extension that defines it. Persistence goes through a storage adapter `{load(): object, save(values)}`.
 *
 * Settings files: `toJSON()` writes `{litegraph_settings: 1, values}` and `load(file)` applies one,
 * checking every value against its definition (`check`). A file holds data only; loading it never
 * runs code. A definition with `fromFile: false` is never set from a file.
 *
 * Editing: Options → Settings shows a `json` setting as a JSON box. `editor: "map"` (an object of
 * text values, a table of key and value rows) or `editor: "list"` (an array of text items, in order)
 * shows a table instead, with "Edit as JSON" as the fallback; `editorOptions` tunes it (labels,
 * `choices`, `warnUnknown`, `keyCase`, `validateKey`, `validateValue`; see `panelStructuredEditor` in
 * panels.js). The stored value and the settings file stay the same JSON.
 */

/**
 * Table editors for settings the core defines (an extension names its own in its definitions).
 * Choices are named sources the panel resolves when it opens (`nodeTypes`, `linkStyles`, `slotTypes`).
 */
const EDITOR_HINTS = Object.freeze({
    "LiteGraph.Canvas.LinkStyles": Object.freeze({
        editor: "list",
        editorOptions: Object.freeze({
            itemLabel: "Link style", itemPlaceholder: "link style name", choices: "linkStyles", warnUnknown: true,
            addLabel: "Add link style", addTooltip: "Adds a link style at the end; styles apply in the order listed",
            itemTooltip: "A link style: spotlight, dim-by-type, hidden, labelled, or one an extension registers",
        }),
    }),
    "LiteGraph.Canvas.HiddenLinkTypes": Object.freeze({
        editor: "list",
        editorOptions: Object.freeze({
            itemLabel: "Slot type", itemPlaceholder: "slot type, e.g. number", choices: "slotTypes",
            addLabel: "Add slot type", addTooltip: "Adds a slot type whose links the hidden link style does not draw",
            itemTooltip: "A slot type such as number or string; its links are not drawn with the hidden style",
        }),
    }),
});

export class SettingsRegistry {

    constructor(storage = null) {
        /** @type {Map<string, object>} */
        this._defs = new Map();
        /** @type {Record<string, *>} */
        this._values = {};
        this._storage = null;
        if (storage) this.setStorage(storage);
    }

    /** An adapter over `localStorage` (no-op when storage is unavailable). */
    static localStorageAdapter(key = "litegraph.settings") {
        return {
            load() {
                try { return JSON.parse(globalThis.localStorage?.getItem(key) ?? "null") ?? {}; } catch { return {}; }
            },
            save(values) {
                try { globalThis.localStorage?.setItem(key, JSON.stringify(values)); } catch { /* unavailable: keep in memory */ }
            },
        };
    }

    /** Uses a storage adapter and loads its values (defined settings are re-applied). */
    setStorage(storage) {
        this._storage = storage;
        // values as they were before the switch, so onChange reports what actually changed
        const before = [...this._defs.values()].map((def) => [def, this.get(def.id)]);
        const loaded = storage?.load?.() ?? {};
        this._values = (loaded && typeof loaded === "object") ? { ...loaded } : {};
        for (const [def, previous] of before) {
            if (this._defs.get(def.id) === def) this._applyLoaded(def, previous);
        }
    }

    _save() {
        this._storage?.save?.({ ...this._values });
    }

    _applyLoaded(def, previousValue) {
        // the first application reports no previous value; a storage switch passes the old value
        const previous = arguments.length > 1 ? previousValue : (def._initialized === true ? this.get(def.id) : undefined);
        if (Object.hasOwn(this._values, def.id) && typeof def.migrate === "function") {
            const migrated = def.migrate(this._values[def.id]);
            if (migrated !== this._values[def.id]) {
                this._values[def.id] = migrated;
                this._save();
            }
        }
        const value = this.get(def.id);
        if (def.bind) def.bind.target[def.bind.key] = value;
        if (value !== previous || def._initialized !== true) {
            def._initialized = true;
            this._notify(def, value, previous);
        }
    }

    _notify(def, value, previous) {
        if (typeof def.onChange !== "function") return;
        try { def.onChange(value, previous); } catch (error) { console.error?.(`setting ${def.id}: onChange failed`, error); }
    }

    /**
     * @param {object} def
     * @returns {() => void} disposer removing the definition (a stored value is kept)
     */
    define(def) {
        if (!def || typeof def.id !== "string" || !def.id) throw new TypeError("setting id must be a non-empty string");
        if (this._defs.has(def.id)) throw new Error(`setting ${def.id} is already defined`);
        if (def.bind && (typeof def.bind.target !== "object" && typeof def.bind.target !== "function" || !def.bind.key)) {
            throw new TypeError(`setting ${def.id}: bind needs {target, key}`);
        }
        const defaultValue = def.default !== undefined ? def.default : def.bind ? def.bind.target[def.bind.key] : undefined;
        const entry = {
            type: typeof defaultValue === "boolean" ? "boolean" : typeof defaultValue === "number" ? "number" : "text",
            name: def.id,
            category: def.id.split(".").slice(0, -1),
            ...def,
            default: defaultValue,
        };
        const hint = EDITOR_HINTS[def.id];
        if (hint && entry.editor === undefined) Object.assign(entry, hint);
        this._defs.set(def.id, entry);
        if (this._pendingDefaults?.has(def.id)) {
            // a default a startup file gave before the setting existed: checked now
            const value = this._pendingDefaults.get(def.id);
            this._pendingDefaults.delete(def.id);
            const reason = this.check(def.id, value);
            if (reason) console.warn?.(`setting ${def.id}: the default from a settings file is ignored (${reason})`);
            else entry.default = value;
        }
        if (this._fromFile?.has(def.id)) {
            // a value a settings file gave before the setting existed: checked now
            this._fromFile.delete(def.id);
            const reason = this.check(def.id, this._values[def.id]);
            if (reason) {
                console.warn?.(`setting ${def.id}: the value from a settings file is dropped (${reason})`);
                delete this._values[def.id];
                this._save();
            }
        }
        this._applyLoaded(entry);
        return () => {
            if (this._defs.get(def.id) === entry) this._defs.delete(def.id);
        };
    }

    has(id) {
        return this._defs.has(id);
    }

    /** @returns {object|null} definition */
    getDefinition(id) {
        return this._defs.get(id) ?? null;
    }

    /** @returns {object[]} definitions, optionally only those whose id starts with a prefix */
    list(prefix = "") {
        return [...this._defs.values()].filter((def) => def.id.startsWith(prefix));
    }

    /** Current value: stored value if any, else the default. */
    get(id) {
        if (Object.hasOwn(this._values, id)) return this._values[id];
        const def = this._defs.get(id);
        if (!def) return undefined;
        return typeof def.default === "function" ? def.default() : def.default;
    }

    /**
     * Sets and persists a value. Combo settings refuse values outside their options.
     * @returns {boolean} true when the value changed
     */
    set(id, value) {
        const def = this._defs.get(id);
        if (def?.type === "combo" && Array.isArray(def.options)) {
            const allowed = def.options.map((option) => (option && typeof option === "object" ? option.value : option));
            if (!allowed.includes(value)) throw new RangeError(`setting ${id}: ${JSON.stringify(value)} is not an option`);
        }
        const previous = this.get(id);
        this._values[id] = value;
        this._save();
        if (def?.bind) def.bind.target[def.bind.key] = value;
        if (def && previous !== value) this._notify(def, value, previous);
        return previous !== value;
    }

    /**
     * Why a value is not valid for a setting, or null when it is.
     * @param {string} id
     * @param {*} value
     * @returns {string|null} the reason, naming what is allowed
     */
    check(id, value) {
        const def = this._defs.get(id);
        if (!def) return "unknown setting";
        switch (def.type) {
            case "boolean":
                return typeof value === "boolean" ? null : "must be true or false";
            case "number": {
                if (value === null && def.default === null) return null;
                if (typeof value !== "number" || !Number.isFinite(value)) return "must be a number";
                const range = `${def.min ?? "-∞"} to ${def.max ?? "∞"}`;
                if ((def.min !== undefined && value < def.min) || (def.max !== undefined && value > def.max)) return `must be from ${range}`;
                return null;
            }
            case "text":
            case "color":
                return typeof value === "string" ? null : "must be text";
            case "combo": {
                const allowed = (def.options ?? []).map((option) => (option && typeof option === "object" ? option.value : option));
                return allowed.includes(value) ? null : `must be one of ${allowed.map((v) => JSON.stringify(v)).join(", ")}`;
            }
            case "json":
                try {
                    return value === undefined || JSON.stringify(value) === undefined ? "must be JSON data" : null;
                } catch {
                    return "must be JSON data";
                }
            default:
                return value === undefined || typeof value === "function" ? "must be data" : null;
        }
    }

    /**
     * The values as a settings file: `{litegraph_settings: 1, values: {id: value}}`.
     * @param {{prefix?: string, changed?: boolean, includeHidden?: boolean, about?: string}} [options]
     *   `changed` (default true) leaves out values equal to their default; hidden settings (stored
     *   state such as favourites) are left out unless `includeHidden`.
     */
    toJSON({ prefix = "", changed = true, includeHidden = false, about } = {}) {
        const values = {};
        for (const def of this._defs.values()) {
            if (!def.id.startsWith(prefix) || (def.hidden && !includeHidden) || def.fromFile === false) continue;
            const value = this.get(def.id);
            const defaultValue = typeof def.default === "function" ? def.default() : def.default;
            if (changed && JSON.stringify(value) === JSON.stringify(defaultValue)) continue;
            values[def.id] = value === undefined ? null : JSON.parse(JSON.stringify(value));
        }
        const file = { litegraph_settings: 1 };
        if (about) file.about = String(about);
        file.values = values;
        return file;
    }

    /**
     * Applies a settings file (an object or its JSON text). Each value is checked against its
     * definition; refused values are reported with their reason and change nothing. A value for a
     * setting not defined yet (an extension that loads later) is kept and applied when it is
     * defined, unless `pending` is false.
     * @param {object|string} file - `{litegraph_settings: 1, about?, values: {id: value}}`
     * @param {{strict?: boolean, prefix?: string, pending?: boolean, asDefaults?: boolean}} [options] -
     *   `strict` throws on the first refusal before anything is applied. `asDefaults` makes the
     *   values the defaults instead (a host's startup file): what the user changed still wins, and
     *   nothing is stored.
     * @returns {{applied: string[], unchanged: string[], pending: string[], refused: {id: string, value: *, reason: string}[]}}
     */
    load(file, { strict = false, prefix = "", pending = true, asDefaults = false } = {}) {
        let data = file;
        if (typeof data === "string") {
            try { data = JSON.parse(data); } catch (error) { throw new SyntaxError(`settings file: not JSON (${error.message})`); }
        }
        if (!data || typeof data !== "object" || data.litegraph_settings !== 1) {
            throw new TypeError("settings file: expected {litegraph_settings: 1, values: {...}}");
        }
        if (!data.values || typeof data.values !== "object" || Array.isArray(data.values)) {
            throw new TypeError("settings file: values must be an object of setting ids");
        }
        const result = { applied: [], unchanged: [], pending: [], refused: [] };
        const plan = [];
        for (const [id, value] of Object.entries(data.values)) {
            let reason = null;
            const def = this._defs.get(id);
            if (!id.startsWith(prefix)) reason = `outside ${prefix}`;
            else if (def?.fromFile === false || def?.bind?.key === "allow_scripts") reason = "cannot be set from a file";
            else if (!def) reason = pending && !strict ? null : "unknown setting";
            else reason = this.check(id, value);
            if (reason) {
                if (strict) throw new RangeError(`settings file: ${id}: ${reason}`);
                result.refused.push({ id, value, reason });
            } else {
                plan.push([id, value, !!def]);
            }
        }
        for (const [id, value, defined] of plan) {
            if (asDefaults) {
                if (defined) {
                    const before = this.get(id);
                    this._setDefault(this._defs.get(id), value);
                    (JSON.stringify(before) === JSON.stringify(this.get(id)) ? result.unchanged : result.applied).push(id);
                } else {
                    (this._pendingDefaults ??= new Map()).set(id, value);
                    result.pending.push(id);
                }
            } else if (!defined) {
                this._values[id] = value;
                (this._fromFile ??= new Set()).add(id);
                result.pending.push(id);
            } else if (JSON.stringify(this.get(id)) !== JSON.stringify(value) && this.set(id, value)) {
                result.applied.push(id);
            } else {
                result.unchanged.push(id);
            }
        }
        if (result.pending.length && !asDefaults) this._save();
        return result;
    }

    /** replaces a definition's default; a value the user stored still wins */
    _setDefault(def, value) {
        const previous = this.get(def.id);
        def.default = value;
        if (Object.hasOwn(this._values, def.id)) return;
        if (def.bind) def.bind.target[def.bind.key] = value;
        if (previous !== value) this._notify(def, value, previous);
    }

    /**
     * Forgets every stored value (or those under a prefix), going back to the defaults.
     * @returns {string[]} the ids that were reset
     */
    resetAll(prefix = "") {
        return Object.keys(this._values).filter((id) => id.startsWith(prefix) && this.reset(id));
    }

    /** Forgets the stored value, going back to the default. */
    reset(id) {
        if (!Object.hasOwn(this._values, id)) return false;
        const previous = this.get(id);
        delete this._values[id];
        this._save();
        const def = this._defs.get(id);
        const value = this.get(id);
        if (def?.bind) def.bind.target[def.bind.key] = value;
        if (def && value !== previous) this._notify(def, value, previous);
        return true;
    }
}
