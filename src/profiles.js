import { InvalidData } from "./invaliddata.js";

/**
 * Node profiles and host policy (`LiteGraph.profiles`): which packs a graph or a canvas may use,
 * which of them it offers, and what the host locks.
 *
 * - A **profile** is data: `{id, title, enabled, visible, extends}`. `enabled` and `visible` list
 *   pack selectors. An omitted field inherits (from `extends`, else every pack); an empty list stays empty.
 * - A **host policy** is an immutable upper bound: `{enabled, visible, locked, actions, profile, invalidData, reason}`.
 *   Nothing a profile, a setting or a document says goes past it.
 * - A type of a pack that is not enabled is never created. When a document has one, it loads as an
 *   inactive placeholder that keeps its values and links, and comes back when the pack is enabled.
 * - A pack that is enabled and not visible still loads and runs; it is left out of the creation menus.
 *
 * Nothing changes, and nothing is checked, until a host calls `attach` or `setHostPolicy`.
 *
 * ```js
 * LiteGraph.profiles.attach(graph, {
 *     profile: "essential",
 *     policy: { enabled: ["*", "!litegraph/network"], locked: ["litegraph/audio"], actions: { delete: false } },
 * });
 * LiteGraph.profiles.canPerform("create", { graph, type: "network/http" }); // {allowed: false, reason: "..."}
 * ```
 *
 * Selectors: `*`, a pack id, a prefix (`"acme/"`), `tier:essential` (also `extended`, `specialist`,
 * `development`), `unpacked` (types registered outside any pack), and any of them after `!` to
 * leave out. Order does not matter: `!` wins.
 *
 * `invalidData: {allow, default}` in a policy bounds what nodes do with data they cannot use (see
 * InvalidData); one allowed choice is a lock.
 *
 * Profiles govern LiteGraph's actions. They do not isolate JavaScript the page already runs, and
 * the runner's own checks (Origin, Host, node policy, script lockdown) do not depend on them.
 */

/** The actions `canPerform` knows. */
const PROFILE_ACTIONS = Object.freeze([
    "setup", "profile", "create", "delete", "clone", "connect", "edit", "expose",
    "paste", "drop", "import", "export", "template", "run", "trigger",
]);

/** Pack of subgraphs and their inputs and outputs: a graph needs it to load at all. */
const PROFILE_INFRASTRUCTURE = "litegraph/core";
const PROFILE_UNPACKED = "unpacked";
const PROFILE_ALLOWED = Object.freeze({ allowed: true, code: null, reason: "" });

/** `edit: false` makes the graph read-only, so it denies these too. */
const PROFILE_EDITS = new Set(["create", "delete", "clone", "connect", "expose", "paste", "drop", "template"]);

const PROFILE_VERBS = Object.freeze({
    setup: "setting up this pack", profile: "changing the node profile", create: "adding nodes", delete: "deleting nodes",
    clone: "duplicating nodes", connect: "changing links", edit: "editing the graph", expose: "exposing values as slots",
    paste: "pasting", drop: "dropping items on the canvas", import: "opening graphs", export: "exporting graphs",
    template: "inserting templates", run: "running the graph", trigger: "triggering actions",
});

/** @returns {ReadonlyArray<string>|undefined} a checked copy of a selector list; undefined stays undefined */
function profileSelectors(list, label) {
    if (list === undefined) return undefined;
    if (!Array.isArray(list) || list.some((item) => typeof item !== "string" || !item || item === "!")) {
        throw new TypeError(`${label} must be a list of pack selectors`);
    }
    return Object.freeze([...new Set(list)]);
}

/** true when a selector (without "!") names the pack */
function profileSelects(selector, id, manifest) {
    if (selector === "*") return true;
    if (selector.startsWith("tier:")) return !!manifest?.tier && manifest.tier === selector.slice(5);
    if (id === PROFILE_UNPACKED) return selector === PROFILE_UNPACKED;
    return selector === id || (selector.endsWith("/") && id.startsWith(selector));
}

/** true when a list includes the pack; an undefined list includes every pack */
function profileIncludes(list, id, manifest) {
    if (list === undefined) return true;
    let included = false;
    for (const selector of list) {
        if (selector[0] === "!") {
            if (profileSelects(selector.slice(1), id, manifest)) return false;
        } else if (!included) included = profileSelects(selector, id, manifest);
    }
    return included;
}

function normalizeProfile(profile) {
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) throw new TypeError("a profile must be an object or a registered id");
    const id = profile.id ?? "custom";
    if (typeof id !== "string" || !id) throw new TypeError("a profile id must be a non-empty string");
    if (profile.extends !== undefined && typeof profile.extends !== "string") throw new TypeError(`profile ${id}: extends must be a profile id`);
    return Object.freeze({
        id,
        title: typeof profile.title === "string" ? profile.title : id,
        description: typeof profile.description === "string" ? profile.description : "",
        extends: profile.extends,
        enabled: profileSelectors(profile.enabled, `profile ${id}: enabled`),
        visible: profileSelectors(profile.visible, `profile ${id}: visible`),
    });
}

function normalizeHostPolicy(policy, fallbackProfile) {
    if (!policy || typeof policy !== "object" || Array.isArray(policy)) throw new TypeError("a host policy must be an object");
    const known = ["enabled", "visible", "locked", "actions", "profile", "invalidData", "reason"];
    // a misspelt restriction must not pass as "no restriction"
    for (const key of Object.keys(policy)) if (!known.includes(key)) throw new TypeError(`host policy: unknown field "${key}" (known: ${known.join(", ")})`);
    if (policy.actions !== undefined && (!policy.actions || typeof policy.actions !== "object" || Array.isArray(policy.actions))) {
        throw new TypeError("host policy: actions must be an object of action: boolean");
    }
    const actions = {};
    for (const [action, allowed] of Object.entries(policy.actions ?? {})) {
        if (!PROFILE_ACTIONS.includes(action)) throw new TypeError(`host policy: unknown action "${action}" (known: ${PROFILE_ACTIONS.join(", ")})`);
        if (typeof allowed !== "boolean") throw new TypeError(`host policy: actions.${action} must be true or false`);
        actions[action] = allowed;
    }
    const profile = policy.profile ?? fallbackProfile;
    const { invalidData } = policy;
    if (invalidData !== undefined) {
        const choices = [...InvalidData.POLICIES, "keep"];
        const isList = Array.isArray(invalidData?.allow);
        if (!invalidData || typeof invalidData !== "object" || Object.keys(invalidData).some((key) => key !== "allow" && key !== "default") ||
            (invalidData.allow !== undefined && (!isList || !invalidData.allow.some((choice) => InvalidData.POLICIES.includes(choice)) || invalidData.allow.some((choice) => !choices.includes(choice)))) ||
            (invalidData.default !== undefined && (!InvalidData.POLICIES.includes(invalidData.default) || (isList && !invalidData.allow.includes(invalidData.default))))) {
            throw new TypeError(`host policy: invalidData must be {allow, default}: allow lists some of ${choices.join(", ")} (not only keep), and default is one it allows`);
        }
    }
    return Object.freeze({
        enabled: profileSelectors(policy.enabled, "host policy: enabled"),
        visible: profileSelectors(policy.visible, "host policy: visible"),
        locked: typeof policy.locked === "boolean" ? policy.locked : profileSelectors(policy.locked, "host policy: locked") ?? false,
        actions: Object.freeze(actions),
        profile: profile === undefined || typeof profile === "string" ? profile : normalizeProfile(profile),
        invalidData: invalidData && Object.freeze({ allow: invalidData.allow && Object.freeze([...invalidData.allow]), default: invalidData.default }),
        reason: typeof policy.reason === "string" ? policy.reason : "",
    });
}

/** The node profiles of a LiteGraph (`LiteGraph.profiles`). */
export class NodeProfiles {

    static ACTIONS = PROFILE_ACTIONS;

    constructor(host) {
        this.host = host;
        /** true once a policy or a profile is in use; every check starts with it, so it costs nothing before */
        this.active = false;
        this._profiles = new Map();
        this._policy = null;
        /** graph or canvas -> {profile, policy, resolved}; kept here, so a document cannot carry one */
        this._attached = new WeakMap();
        /** what a graph without its own profile gets */
        this._default = { profile: undefined, policy: null, resolved: null };
        this._revision = 0;
        this._trusted = 0;
        for (const profile of BUILTIN_NODE_PROFILES) this._profiles.set(profile.id, normalizeProfile(profile));
        host.packs?.subscribeOffers(() => { this._revision++; });
    }

    // ---- profiles ---------------------------------------------------------------------------------

    /**
     * Registers a profile by id. Built in: `standard` (every pack runs; Essential and Extended
     * packs, and packs without a tier, are offered), `essential`, `all` and `empty`.
     * @returns {() => void} disposer
     */
    define(profile) {
        const entry = normalizeProfile(profile);
        if (typeof profile.id !== "string") throw new TypeError("define: a registered profile needs an id");
        const previous = this._profiles.get(entry.id);
        this._profiles.set(entry.id, entry);
        try { this._expand(entry); } catch (error) {
            if (previous) this._profiles.set(entry.id, previous);
            else this._profiles.delete(entry.id);
            throw error;
        }
        this._changed();
        return () => {
            if (this._profiles.get(entry.id) !== entry) return;
            this._profiles.delete(entry.id);
            this._changed();
        };
    }

    get(id) {
        return this._profiles.get(id) ?? null;
    }

    list() {
        return [...this._profiles.values()];
    }

    _changed() {
        this._revision++;
        this.host.packs?._offersChanged();
    }

    /** a profile with its `extends` chain applied */
    _expand(profile, seen = new Set()) {
        const entry = typeof profile === "string" ? this._profiles.get(profile) : normalizeProfile(profile);
        if (!entry) throw new Error(`unknown node profile "${profile}"; known: ${[...this._profiles.keys()].join(", ")}`);
        if (!entry.extends) return entry;
        // a custom profile may extend the registered one of the same id
        const mark = this._profiles.get(entry.id) === entry ? entry.id : entry;
        if (seen.has(mark)) throw new Error(`node profile "${entry.id}" extends itself`);
        const base = this._expand(entry.extends, new Set([...seen, mark]));
        return { ...entry, enabled: entry.enabled ?? base.enabled, visible: entry.visible ?? base.visible };
    }

    // ---- resolution -------------------------------------------------------------------------------

    /**
     * What a profile means here, under a host policy: per pack, whether it is enabled and visible,
     * whether the host locked it, and why it is off. A pack whose requirement is off is off too;
     * nothing is switched on to satisfy it.
     * @param {string|object} [profile] - an id or a profile; default: the policy's own, else every pack
     * @param {object|object[]} [hostPolicy]
     * @returns {{profile: object, enabled: Set<string>, visible: Set<string>, locked: Set<string>,
     *   reasons: Map<string, {code: string, message: string}>, missing: object[], packs: Map<string, object>}}
     */
    resolveProfile(profile, hostPolicy) {
        const policies = [hostPolicy].flat().filter(Boolean).map((policy) => Object.isFrozen(policy) && "actions" in policy ? policy : normalizeHostPolicy(policy));
        const own = policies.map((policy) => policy.profile).filter((value) => value !== undefined).pop();
        const hosted = this._expand(own ?? "all");
        const chosen = this._expand(profile ?? own ?? "all");
        const registry = this.host.packs;
        const tunings = registry?._tunings() ?? {};
        const packs = new Map();
        const add = (id, manifest, state, error) => {
            const locked = policies.some((policy) => policy.locked === true || (policy.locked && profileIncludes(policy.locked, id, manifest)));
            const source = locked ? hosted : chosen;
            const title = manifest?.title ?? (id === PROFILE_UNPACKED ? "types outside any pack" : id);
            const named = id === PROFILE_UNPACKED ? title : `the pack "${title}" (${id})`;
            const bound = policies.find((policy) => id === PROFILE_INFRASTRUCTURE
                ? policy.enabled?.includes(`!${id}`) : !profileIncludes(policy.enabled, id, manifest));
            let off = null;
            if (bound) off = { code: "host", message: `The host does not allow ${named}.${bound.reason ? ` ${bound.reason}` : ""}` };
            else if (state !== "active") off = { code: state, message: error || `${named[0].toUpperCase()}${named.slice(1)} is ${state}.` };
            else if (id !== PROFILE_INFRASTRUCTURE && !profileIncludes(source.enabled, id, manifest)) {
                off = { code: "profile", message: `The node profile "${source.title}" leaves out ${named}.` };
            }
            const hostHidden = policies.some((policy) => !profileIncludes(policy.visible, id, manifest));
            const tuned = !locked && typeof tunings[id] === "boolean" ? tunings[id] : null;
            packs.set(id, { id, title, manifest: manifest ?? null, enabled: !off, visible: !hostHidden && (tuned ?? profileIncludes(source.visible, id, manifest)), hostHidden, locked, off });
        };
        for (const { manifest, state, error } of registry?._packs.values() ?? []) add(manifest.id, manifest, state, error);
        add(PROFILE_UNPACKED, null, "active");

        // requirements between packs (manifest.requires.packs): off spreads until nothing changes
        const missing = [];
        for (let again = true; again;) {
            again = false;
            for (const entry of packs.values()) {
                if (!entry.enabled) continue;
                const unmet = NodeProfiles.requirementsOf(entry.manifest).find(({ id, range }) => {
                    const other = packs.get(id);
                    return !other?.enabled || !registry.constructor.satisfiesVersion(other.manifest.version, range);
                });
                if (!unmet) continue;
                const other = packs.get(unmet.id);
                const why = !other ? "is not installed" : other.enabled ? `is version ${other.manifest.version}` : "is off here";
                entry.enabled = false;
                entry.off = { code: "requires", message: `The pack "${entry.title}" (${entry.id}) needs ${unmet.id}${unmet.range === "*" ? "" : ` ${unmet.range}`}, which ${why}.` };
                missing.push({ pack: entry.id, requires: unmet.id, range: unmet.range, reason: entry.off.message, forbidden: other?.off?.code === "host" });
                again = true;
            }
        }
        const resolved = { profile: chosen, enabled: new Set(), visible: new Set(), locked: new Set(), reasons: new Map(), missing, packs };
        for (const entry of packs.values()) {
            entry.visible &&= entry.enabled; // visibility cannot switch a pack on
            if (entry.enabled) resolved.enabled.add(entry.id);
            if (entry.visible) resolved.visible.add(entry.id);
            if (entry.locked) resolved.locked.add(entry.id);
            if (entry.off) resolved.reasons.set(entry.id, entry.off);
        }
        return resolved;
    }

    /** `manifest.requires.packs` as `[{id, range}]`: a list of ids, or an object of id: version range */
    static requirementsOf(manifest) {
        const packs = manifest?.requires?.packs;
        if (Array.isArray(packs)) return packs.filter((id) => typeof id === "string" && id).map((id) => ({ id, range: "*" }));
        if (packs && typeof packs === "object") return Object.entries(packs).map(([id, range]) => ({ id, range: typeof range === "string" && range ? range : "*" }));
        return [];
    }

    // ---- host -------------------------------------------------------------------------------------

    /**
     * Sets the policy of every graph and canvas on this page. It is copied, frozen and final: a
     * second call throws. Call it before packs are set up and graphs load.
     * @returns {object} the frozen policy
     */
    setHostPolicy(policy) {
        if (this._policy) throw new Error("setHostPolicy: the host policy is already set and cannot be changed");
        const normalized = normalizeHostPolicy(policy);
        if (normalized.profile !== undefined) this._expand(normalized.profile);
        this._policy = normalized;
        this.active = true;
        this._changed();
        return normalized;
    }

    get hostPolicy() {
        return this._policy;
    }

    /**
     * Gives a graph (its subgraphs included) or a canvas a profile, and optionally a policy of its
     * own that adds to the page's. A canvas can only narrow its graph. Attaching again keeps the
     * first policy. Nodes the graph already has follow at once.
     * @param {object} target - a root LGraph or an LGraphCanvas
     * @param {{profile?: string|object, policy?: object}} [options]
     * @returns {object} the change report (see preview)
     */
    attach(target, { profile, policy } = {}) {
        const isCanvas = NodeProfiles.isCanvas(target);
        if (!target || (!isCanvas && !Array.isArray(target._nodes))) throw new TypeError("attach: expected a graph or a canvas");
        if (target._subgraph_node) throw new Error("attach: a subgraph follows its root graph; attach the profile there");
        const previous = this._attached.get(target);
        if (previous?.policy && policy) throw new Error("attach: this target already has a host policy, which cannot be changed");
        if (profile !== undefined) this._expand(profile);
        const normalized = policy ? normalizeHostPolicy(policy, profile) : previous?.policy ?? null;
        if (normalized?.profile !== undefined) this._expand(normalized.profile);
        const entry = { profile: this._keep(profile ?? previous?.profile), policy: normalized, resolved: null };
        const wasActive = this.active;
        this.active = true;
        try {
            return this._apply(target, entry, this._plan(target, entry));
        } catch (error) {
            this.active = wasActive;
            throw error;
        }
    }

    /**
     * Runs host code without the action locks (`policy.actions` and `locked`). Node types that are
     * not enabled stay unavailable. `fn` must be synchronous.
     */
    asHost(fn) {
        this._trusted++;
        try { return fn(); } finally { this._trusted--; }
    }

    static isCanvas(target) {
        return !!target && "graph" in target && "ds" in target;
    }

    /** a custom profile is copied, so changing the caller's object later changes nothing */
    _keep(profile) {
        return profile === undefined || typeof profile === "string" ? profile : normalizeProfile(profile);
    }

    // ---- live changes -----------------------------------------------------------------------------

    /**
     * What changing to a profile would do, without doing it.
     * @returns {{allowed: boolean, reason: string, profile: object, enable: string[], disable: string[],
     *   deactivate: object[], restore: object[], missing: object[], running: boolean, applied: boolean}}
     *   `deactivate` and `restore` list the nodes that would become placeholders or come back;
     *   `missing` lists packs the profile asks for whose requirements are off
     */
    preview(target, profile) {
        const current = this._attached.get(target);
        return this._plan(target, { profile: this._keep(profile ?? current?.profile), policy: current?.policy ?? null, resolved: null }, true);
    }

    /**
     * Changes the profile for the user: refused when the host locked it, and when the profile
     * leaves a pack it asks for without its requirements (pass `partial: true` to go ahead without
     * those packs). A running graph is stopped first when its nodes are affected, and stays
     * stopped. Undo history is kept.
     * @returns {object} the report of `preview`, with `applied`
     */
    change(target, profile, { partial = false } = {}) {
        const plan = this.preview(target, profile);
        const graph = this._graphOf(target);
        if (!plan.allowed) this._report(graph, target, { action: "profile", allowed: false, code: "host", reason: plan.reason });
        if (!plan.allowed) return plan;
        if (plan.missing.length && !partial) {
            return { ...plan, allowed: false, reason: plan.missing.map((item) => item.reason).join(" ") };
        }
        const current = this._attached.get(target);
        this.active = true;
        return this._apply(target, { profile: this._keep(profile ?? current?.profile), policy: current?.policy ?? null, resolved: null }, plan);
    }

    /**
     * Applies the current profile again: brings back placeholders whose pack was enabled or
     * registered since, and deactivates nodes whose pack went away.
     */
    refresh(target) {
        const current = this._attached.get(target) ?? this._default;
        const entry = { ...current, resolved: null };
        return this._apply(target, entry, this._plan(target, entry));
    }

    _graphOf(target) {
        return (NodeProfiles.isCanvas(target) ? target.graph : target)?.rootGraph ?? null;
    }

    _plan(target, entry, asUser = false) {
        const before = this._attached.get(target) ?? this._default;
        const old = this._resolved(before);
        const next = this._resolved(entry);
        const denied = asUser ? this._profileLock(target) : null;
        const plan = {
            allowed: !denied, reason: denied?.reason ?? "", profile: next.profile,
            enable: [...next.enabled].filter((id) => !old.enabled.has(id)),
            disable: [...old.enabled].filter((id) => !next.enabled.has(id)),
            deactivate: [], restore: [], missing: next.missing, running: false, applied: false,
        };
        // a canvas narrows what can be added through it; the nodes of its graph are not touched
        if (NodeProfiles.isCanvas(target)) return plan;
        const { registered_node_types: types, packs } = this.host;
        plan.running = target.status === target.constructor.STATUS_RUNNING;
        target.visitNodes((node) => {
            const placeholder = packs.constructor.isMissingNodePlaceholder(node);
            const type = packs.constructor.storedNodeType(node);
            const off = this._typeOff(next, type);
            const item = () => ({ id: node.id, path: node.getPath(), type, reason: off?.message ?? "" });
            if (off && !placeholder) plan.deactivate.push(item());
            else if (!off && placeholder && types[type]) plan.restore.push(item());
        }, { descend: "all" });
        return plan;
    }

    _profileLock(target) {
        const lock = this._policiesOf(target).find((policy) => policy.locked === true || policy.actions.profile === false);
        if (!lock || this._trusted) return null;
        return { reason: `The host locked the node profile.${lock.reason ? ` ${lock.reason}` : ""}` };
    }

    _apply(target, entry, plan) {
        const previous = this._attached.get(target);
        const store = (value) => { if (value) this._attached.set(target, value); else this._attached.delete(target); };
        if (!plan.deactivate.length && !plan.restore.length) {
            store(entry);
            this._changed();
            return { ...plan, applied: true };
        }
        // the document is loaded again under the new profile: load is what makes and restores placeholders
        const graph = target;
        if (plan.running) graph.stop();
        const views = this._viewsInside(graph);
        const { history } = graph;
        const wasModified = graph._modifiedExtra;
        const snapshot = graph._historySnapshot();
        const load = () => {
            const reason = graph._configureReason;
            graph._configureReason = "profile";
            try { return graph._configureHistorySnapshot(snapshot); } finally {
                graph._configureReason = reason;
                graph.history = history;
            }
        };
        store(entry);
        try {
            const cancelled = load() === null;
            // after a cancelled reload the nodes are those of the old profile
            if (cancelled || this._plan(target, entry).deactivate.length) throw new Error("the profile change was cancelled while the graph reloaded");
        } catch (error) {
            store(previous);
            load();
            throw error;
        }
        graph._modifiedExtra = wasModified;
        graph._updateModified?.();
        this._reopenViews(graph, views);
        this._changed();
        return { ...plan, applied: true };
    }

    /** the canvases showing a subgraph of this graph, with the path they show */
    _viewsInside(graph) {
        const views = [];
        graph.visitNodes((node) => {
            for (const canvas of [...(node.subgraph?.list_of_graphcanvas ?? [])]) views.push({ canvas, path: node.getPath() });
        }, { descend: "all" });
        return views;
    }

    _reopenViews(graph, views) {
        for (const { canvas, path } of views) {
            canvas.setGraph?.(graph);
            const steps = String(path).split(":");
            for (let i = 1; i <= steps.length; i++) {
                const inner = graph.resolvePath(steps.slice(0, i).join(":"))?.subgraph;
                if (!inner) break;
                canvas.openSubgraph?.(inner);
            }
        }
    }

    // ---- decisions --------------------------------------------------------------------------------

    /** the current resolution of an attachment, computed again after packs, tunings or profiles change */
    _resolved(entry) {
        const revision = this._revision + (this.host.packs?._revision ?? 0);
        if (entry.resolved?.revision !== revision) {
            const policies = [this._policy, entry.policy].filter(Boolean);
            entry.resolved = Object.assign(this.resolveProfile(entry.profile, policies), { revision });
        }
        return entry.resolved;
    }

    /** the resolved profile in use for a graph or a canvas (the page default when none is attached) */
    resolvedFor(target) {
        return this._resolved(this._attached.get(target?.rootGraph ?? target) ?? this._default);
    }

    _policiesOf(target) {
        return [this._policy, this._attached.get(target?.rootGraph ?? target)?.policy].filter(Boolean);
    }

    _packId(type) {
        return this.host.packs?._typeToPack.get(type) ?? PROFILE_UNPACKED;
    }

    /** why a type is off, or null */
    _typeOff(resolved, type) {
        // a type nobody registered is a missing type, not a type the profile leaves out
        if (!this.host.registered_node_types[type]) return null;
        return resolved.reasons.get(this._packId(type)) ?? null;
    }

    /**
     * Whether an action is allowed for a graph and, when given, the canvas it goes through.
     * @param {string} action - one of `NodeProfiles.ACTIONS`
     * @param {{graph?: object, canvas?: object, type?: string}} [context] - `type`: the node type involved
     * @returns {{allowed: boolean, code: string|null, reason: string, action?: string, type?: string}}
     *   `reason` is a sentence for the user
     */
    canPerform(action, { graph = null, canvas = null, type } = {}) {
        if (!PROFILE_ACTIONS.includes(action)) throw new TypeError(`canPerform: unknown action "${action}" (known: ${PROFILE_ACTIONS.join(", ")})`);
        if (!this.active) return PROFILE_ALLOWED;
        const targets = [graph ?? canvas?.graph ?? null, ...(canvas ? [canvas] : [])];
        for (const target of targets) {
            if (action === "profile") {
                const lock = this._profileLock(target);
                if (lock) return { allowed: false, code: "host", action, reason: lock.reason };
            }
            const denied = this._trusted ? null : this._policiesOf(target).find(({ actions }) => actions[action] === false || (actions.edit === false && PROFILE_EDITS.has(action)));
            if (denied) return { allowed: false, code: "host", action, type, reason: `The host does not allow ${PROFILE_VERBS[action]}.${denied.reason ? ` ${denied.reason}` : ""}` };
            const off = type === undefined ? null : this._typeOff(this.resolvedFor(target), type);
            if (off) return { allowed: false, code: off.code, action, type, reason: off.message };
        }
        return PROFILE_ALLOWED;
    }

    /**
     * Whether the creation menus list a type. `all: true` (a search with `is:all`) also lists what
     * the profile hides, never what is off or what the host hides.
     */
    offers(type, { graph = null, canvas = null, all = false } = {}) {
        if (!this.active) return true;
        const root = graph ?? canvas?.graph ?? null;
        for (const target of [root, ...(canvas ? [canvas] : [])]) {
            const pack = this.resolvedFor(target).packs.get(this._packId(type));
            if (pack && (!pack.enabled || (all ? pack.hostHidden : !pack.visible))) return false;
        }
        return this.canPerform("create", { graph: root, canvas, type }).allowed;
    }

    /** every pack with its state here, for a pack manager */
    describe(target) {
        const lacking = (id) => [...new Set(this.host.packs.typesOf(id).flatMap((type) => this.host.getMissingCapabilities?.(type) ?? []))];
        return [...this.resolvedFor(target).packs.values()].map(({ id, title, manifest, enabled, visible, locked, off }) => ({
            id, title, description: manifest?.description ?? "", tier: manifest?.tier ?? null, enabled, visible, locked,
            code: off?.code ?? null, reason: off?.message ?? "", requires: NodeProfiles.requirementsOf(manifest),
            missingCapabilities: manifest ? lacking(id) : [],
        }));
    }

    // ---- boundary checks --------------------------------------------------------------------------

    /**
     * The check inside graph and node methods: canPerform, plus who is asking. Loading a document,
     * building a node that is in no document yet and running nodes are not user actions, so the
     * action locks do not apply to them; a type that is off is refused for all of them.
     * A refusal is reported (`action-denied` on the root graph, a notice on the canvas).
     * @returns {boolean}
     */
    permits(action, graph, { type, canvas = null } = {}) {
        if (!this.active || !graph) return true;
        // a root that still has a subgraph node: that node is not in a document yet
        const inside = this._trusted > 0 || graph.isConfiguring || this.host._dispatch_depth > 0 || !!graph.rootGraph._subgraph_node;
        if (inside && type === undefined) return true;
        const view = canvas ?? this._activeCanvas(graph);
        const decision = inside ? this.asHost(() => this.canPerform(action, { graph, type })) : this.canPerform(action, { graph, canvas: view, type });
        if (!decision.allowed) this._report(graph, view, decision);
        return decision.allowed;
    }

    /** the canvas the user last touched, when it shows this graph */
    _activeCanvas(graph) {
        const canvas = this.host.LGraphCanvas?.active_canvas;
        return canvas?.graph === graph ? canvas : null;
    }

    _report(graph, target, { action, type, code, reason }) {
        this.host.logDiagnostic?.("warn", "profiles", reason);
        graph?.rootGraph._emit("action-denied", { action, type: type ?? null, code, reason });
        if (NodeProfiles.isCanvas(target)) target.showExecutionNotice?.(reason);
        else graph?.sendActionToCanvas("showExecutionNotice", [reason]);
    }

    /** what the host lets nodes do with invalid data: {allow?, default?}, the page's policy first, or null */
    invalidDataRule(graph) {
        const rules = this._policiesOf(graph).map((policy) => policy.invalidData).filter(Boolean);
        if (rules.length < 2) return rules[0] ?? null;
        const [page, own] = rules;
        // the graph's own policy can only narrow the page's
        const both = page.allow && own.allow ? page.allow.filter((choice) => own.allow.includes(choice)) : page.allow ?? own.allow;
        const allow = both?.some((choice) => choice !== "keep") === false ? page.allow : both;
        return { allow, default: own.default ?? page.default };
    }

    /** the reason running is blocked (LGraph.getExecutionBlockReason), or null */
    runBlock(graph) {
        // asked before every node runs: no allocation unless something denies it
        if (this._policy?.actions.run !== false && this._attached.get(graph.rootGraph)?.policy?.actions.run !== false) return null;
        const decision = this.canPerform("run", { graph });
        return decision.allowed ? null : decision.reason;
    }

    /** why a document's node type is off here, or null (it then loads as a placeholder) */
    typeBlock(graph, type) {
        return this.active ? this._typeOff(this.resolvedFor(graph), type) : null;
    }

    /** the reason a pack's setup must not run, or null; only the page's policy applies to setup */
    setupBlock(manifest) {
        const policy = this._policy;
        if (!policy || manifest.builtin || this._trusted) return null;
        const denied = policy.actions.setup === false || !profileIncludes(policy.enabled, manifest.id, manifest);
        return denied ? `The host does not allow the pack "${manifest.title}" (${manifest.id}).${policy.reason ? ` ${policy.reason}` : ""}` : null;
    }

    /** a node built before it joined the document may hold types that are off: load its inside again under the rules */
    settleInner(node) {
        const inner = node.subgraph;
        if (!inner?._nodes) return;
        const resolved = this.resolvedFor(node.graph);
        let off = false;
        inner.visitNodes((child) => {
            off ||= !this.host.packs.constructor.isMissingNodePlaceholder(child) && !!this._typeOff(resolved, child.type);
        }, { descend: "all" });
        if (off) inner._configureHistorySnapshot(inner._historySnapshot());
    }
}

const BUILTIN_NODE_PROFILES = [
    { id: "standard", title: "Standard", description: "Every pack runs. Essential and Extended packs are offered; specialist packs are optional.", visible: ["*", "!tier:specialist", "!tier:development"] },
    { id: "essential", title: "Essential", description: "Only the Essential packs.", enabled: ["tier:essential"] },
    { id: "all", title: "All packs", description: "Every pack, offered and running." },
    { id: "empty", title: "Empty", description: "No node types; only subgraphs load.", enabled: [], visible: [] },
];
