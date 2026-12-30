/** A contribution owner. Cleanup is idempotent and runs in reverse registration order. */
class ExtensionScope {
    constructor(name, owner = "extension") {
        this.name = name;
        this.owner = owner;
        this.active = true;
        this.disposers = new Set();
    }

    track(dispose) {
        if (typeof dispose !== "function") return dispose;
        let pending = true;
        const remove = () => {
            if (!pending) return;
            pending = false;
            this.disposers.delete(remove);
            try { dispose(); } catch (error) { console.error?.(`${this.owner} ${this.name}: cleanup failed`, error); }
        };
        if (this.active) this.disposers.add(remove);
        else remove();
        return remove;
    }

    guard(fn) {
        if (typeof fn !== "function") throw new TypeError("extension callback must be a function");
        const scope = this;
        return function (...args) {
            if (scope.active) return fn.apply(this, args);
        };
    }

    dispose() {
        if (!this.active) return;
        this.active = false;
        for (const remove of [...this.disposers].reverse()) remove();
    }
}

/** Extension definitions, activation, and separately owned canvas and graph contributions. */
export class ExtensionRegistry {
    constructor(host) {
        this.host = host;
        this.disabled = new Set();
        this._extensions = new Map();
        this._canvases = new Set();
        this._graphs = new Map();
        this._canvasListeners = new Set();
        this._graphListeners = new Set();
        this._changeListeners = new Set();
    }

    /** Called on construction. A canvas holds its current graph and any enclosing root in use. */
    attachCanvas(canvas) {
        if (!canvas || canvas._disposed || this._canvases.has(canvas)) return;
        this._canvases.add(canvas);
        const graphs = new Map();
        const updateGraphs = () => {
            const next = new Set([canvas.graph, canvas.graph?.rootGraph, canvas.getTopGraph?.()].filter(Boolean));
            for (const [graph, release] of graphs) {
                if (next.has(graph)) continue;
                graphs.delete(graph);
                release();
            }
            for (const graph of next) {
                if (!graphs.has(graph)) graphs.set(graph, this.retainGraph(graph));
            }
        };
        const offChange = canvas.events?.on?.("canvas-graph-changed", updateGraphs);
        const offDispose = canvas.events?.on?.("disposed", () => {
            offDispose?.();
            offChange?.();
            this._canvases.delete(canvas);
            for (const listener of [...this._canvasListeners]) listener(canvas, false);
            for (const release of graphs.values()) release();
        });
        updateGraphs();
        for (const listener of [...this._canvasListeners]) listener(canvas, true);
    }

    /**
     * Keeps a graph in the registry while its owner needs it, including without a viewport.
     * Each caller releases its own reference. Multiple owners share one extension scope per graph.
     */
    retainGraph(graph) {
        const count = this._graphs.get(graph) ?? 0;
        this._graphs.set(graph, count + 1);
        if (!count) {
            for (const listener of [...this._graphListeners]) listener(graph, true);
        }
        let retained = true;
        return () => {
            if (!retained) return;
            retained = false;
            const remaining = this._graphs.get(graph) - 1;
            if (remaining) {
                this._graphs.set(graph, remaining);
                return;
            }
            this._graphs.delete(graph);
            for (const listener of [...this._graphListeners]) listener(graph, false);
        };
    }

    get canvases() { return [...this._canvases]; }
    has(name) { return this._extensions.has(name); }
    list() { return [...this._extensions.keys()]; }
    get(name) { return this._extensions.get(name)?.def ?? null; }
    isEnabled(name) { return this._extensions.get(name)?.scope?.active === true; }

    /** Commands kept for display and shortcut fallback while their extension is inactive. */
    inactiveCommands() {
        return [...this._extensions.values()].filter(entry => !entry.scope?.active)
            .flatMap(entry => [...entry.commands.values()])
            .filter(command => !this.host.commands.has(command.id));
    }

    isCommandInactive(id) {
        if (this.host.commands.has(id)) return false;
        for (const entry of this._extensions.values()) {
            if (!entry.scope?.active && entry.commands.has(id)) return true;
        }
        return false;
    }

    onChange(listener) {
        this._changeListeners.add(listener);
        return () => this._changeListeners.delete(listener);
    }

    _notify(name) {
        for (const listener of [...this._changeListeners]) {
            try { listener(name); } catch (error) { console.error?.(`extension ${name}: listener failed`, error); }
        }
        for (const canvas of this._canvases) canvas.setDirty?.(true, true);
    }

    /** Only extensions that opt in are safe to switch live. Their definitions remain registered. */
    setEnabled(name, enabled) {
        if (typeof enabled !== "boolean") throw new TypeError("enabled must be a boolean");
        const entry = this._extensions.get(name);
        if (!entry?.settingId) return false;
        if (!this._setActive(entry, enabled)) return false;
        this.host.settings.set(entry.settingId, enabled);
        this._notify(name);
        return true;
    }

    _setActive(entry, enabled) {
        const { def } = entry;
        if (entry.transitioning) throw new Error(`extension ${def.name} is already changing activation`);
        if (this.isEnabled(def.name) === enabled) return false;
        entry.transitioning = true;
        try {
            if (enabled) {
                for (const required of def.requires ?? []) {
                    if (!this.isEnabled(required)) throw new Error(`extension ${def.name} requires ${required}`);
                }
                this._activate(entry);
            } else {
                for (const dependent of this._extensions.values()) {
                    if (dependent.scope?.active && dependent.def.requires?.includes(def.name)) {
                        throw new Error(`extension ${dependent.def.name} requires ${def.name}`);
                    }
                }
                entry.scope.dispose();
                entry.scope = null;
            }
        } finally {
            entry.transitioning = false;
        }
        return true;
    }

    /** Registers and activates by default. Names in the legacy disabled set are skipped. */
    register(def) {
        if (!def || typeof def.name !== "string" || !def.name) throw new TypeError("extension name must be a non-empty string");
        if (this.has(def.name)) throw new Error(`extension ${def.name} is already registered`);
        if (this.disabled.has(def.name)) return () => {};

        const settingId = def.toggleable ? `LiteGraph.Extensions.${def.name}.Enabled` : null;
        const entry = { def, settingId, scope: null, commands: new Map((def.commands ?? []).map(command => [command.id, command])) };
        this._extensions.set(def.name, entry);
        try {
            if (!settingId || this.host.settings.get(settingId) !== false) this._setActive(entry, true);
            if (settingId) {
                entry.removeSetting = this.host.settings.define({
                    id: settingId, category: ["Extensions"], name: def.label ?? def.name, default: true, type: "boolean",
                    tooltip: def.description ?? `Turns the ${def.label ?? def.name} extension on or off.`,
                    onChange: (value) => {
                        try {
                            if (this._setActive(entry, value !== false)) this._notify(def.name);
                        } catch (error) {
                            this.host.settings.set(settingId, this.isEnabled(def.name));
                            throw error;
                        }
                    },
                });
            }
        } catch (error) {
            entry.scope?.dispose();
            this._extensions.delete(def.name);
            throw error;
        }
        return () => {
            if (this._extensions.get(def.name) === entry) this.unregister(def.name);
        };
    }

    _activate(entry) {
        const { def } = entry;
        const host = this.host;
        const scope = new ExtensionScope(def.name);
        entry.scope = scope;
        const onHook = (owner, target, name, fn, opts) => {
            const id = target.registerCallbackHandler(name, owner.guard(fn), opts);
            if (id === false || id === undefined) throw new Error(`extension ${def.name}: could not register ${name}`);
            return owner.track(() => target.unregisterCallbackHandler(name, id));
        };
        const onEvent = (owner, target, type, fn, opts) => {
            if (!target?.events?.on) throw new Error(`extension ${def.name}: target has no typed events`);
            return owner.track(target.events.on(type, owner.guard(fn), opts));
        };
        const watch = (targets, listeners, fn) => {
            const mounted = new Map();
            const apply = (target, added) => {
                if (!added) {
                    mounted.get(target)?.();
                    mounted.delete(target);
                } else if (scope.active && !mounted.has(target)) {
                    const child = new ExtensionScope(def.name);
                    const remove = scope.track(() => child.dispose());
                    mounted.set(target, remove);
                    try {
                        child.track(fn(target, {
                            on: (name, handler, opts) => onHook(child, target, name, handler, opts),
                            onEvent: (type, handler, opts) => onEvent(child, target, type, handler, opts),
                            addDisposer: (dispose) => child.track(dispose),
                        }));
                    } catch (error) {
                        remove();
                        mounted.delete(target);
                        throw error;
                    }
                }
            };
            const onTargetChange = (target, added) => {
                try { apply(target, added); } catch (error) { console.error?.(`extension ${def.name}: target setup failed`, error); }
            };
            listeners.add(onTargetChange);
            scope.track(() => { listeners.delete(onTargetChange); mounted.clear(); });
            for (const target of targets) apply(target, true);
        };
        const ctx = {
            name: def.name,
            host,
            commands: {
                register: (command) => {
                    const remove = scope.track(host.commands.register(command));
                    entry.commands.set(command.id, command);
                    return remove;
                },
            },
            keybindings: { add: (binding) => scope.track(host.keybindings.add(binding)) },
            settings: {
                define: (setting) => scope.track(host.settings.define(setting)),
                get: (id) => host.settings.get(id),
                set: (id, value) => host.settings.set(id, value),
            },
            on: (name, fn, opts) => onHook(scope, host, name, fn, opts),
            onTarget: (target, name, fn, opts) => onHook(scope, target, name, fn, opts),
            onEvent: (target, type, fn, opts) => onEvent(scope, target, type, fn, opts),
            listen: (target, name, fn, opts) => /^(on|get)[A-Z_]/.test(name)
                ? onHook(scope, target, name, fn, opts) : onEvent(scope, target, name, fn, opts),
            panels: {
                registerSection: (section) => scope.track(host.registerPanelSection(section)),
                registerEditor: (name, editor) => scope.track(host.registerPanelEditor(name, editor)),
            },
            valueTypes: { register: (name, definition, options) => scope.track(host.registerValueType(name, definition, options)) },
            menus: { register: (location, provider) => scope.track(host.menus.register(location, provider)) },
            onCanvas: (fn) => watch(this._canvases, this._canvasListeners, fn),
            onGraph: (fn) => watch(this._graphs.keys(), this._graphListeners, fn),
            addDisposer: (dispose) => scope.track(dispose),
        };
        try {
            for (const setting of def.settings ?? []) ctx.settings.define(setting);
            for (const command of def.commands ?? []) ctx.commands.register(command);
            for (const binding of def.keybindings ?? []) ctx.keybindings.add(binding);
            for (const [location, provider] of Object.entries(def.menus ?? {})) ctx.menus.register(location, provider);
            if (typeof def.setup === "function") scope.track(def.setup(ctx));
        } catch (error) {
            scope.dispose();
            entry.scope = null;
            throw error;
        }
    }

    unregister(name) {
        const entry = this._extensions.get(name);
        if (!entry) return false;
        if (entry.transitioning) throw new Error(`extension ${name} is already changing activation`);
        entry.scope?.dispose();
        entry.removeSetting?.();
        this._extensions.delete(name);
        this._notify(name);
        return true;
    }
}

// used by the pack registry too (a static keeps the bundles' export list as it is)
ExtensionRegistry.Scope = ExtensionScope;
