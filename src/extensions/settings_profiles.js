import { LiteGraph } from "../litegraph.js";
import { PanelBuilder } from "../panels.js";
import { askToolName, toolButton, toolElement } from "./tool_panel.js";

/**
 * Settings profiles (idea X-12): named settings files to switch between. Switching sets every setting
 * to the profile's value or, when the profile does not name it, to its default. What was changed since
 * the last switch is kept as the profile "Before the last switch", so switching never loses settings.
 */

const PROFILES_SETTING = "LiteGraph.Settings.Profiles";
const ACTIVE_PROFILE_SETTING = "LiteGraph.Settings.Profile";
const PROFILES_EXTENSION = "litegraph.settings_profiles";
const EXTENSION_SWITCHES = "LiteGraph.Extensions.";

export class SettingsProfiles {

    /** the profile with no values: every setting at its default */
    static DEFAULTS = "Defaults";
    /** where the settings before a switch go when no profile has them */
    static PREVIOUS = "Before the last switch";

    constructor(settings) {
        this._settings = settings;
        /** @type {Map<string, object>} profiles a host brings */
        this._registered = new Map([[SettingsProfiles.DEFAULTS, { litegraph_settings: 1, about: "Every setting at its default", values: {} }]]);
    }

    get _stored() {
        const stored = this._settings.get(PROFILES_SETTING);
        return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
    }

    /** the name of the profile switched to last, or "" */
    get active() {
        const name = this._settings.get(ACTIVE_PROFILE_SETTING) ?? "";
        return this.get(name) ? name : "";
    }

    /** whether the settings differ from the active profile (with none: from the defaults) */
    get modified() {
        return !this._matches(this.get(this.active || SettingsProfiles.DEFAULTS), this._capture());
    }

    /** the settings a profile may set: not hidden, not kept from files, not this extension's own switch */
    _switchable(def) {
        return !def.hidden && def.fromFile !== false && def.bind?.key !== "allow_scripts" && def.id !== `${EXTENSION_SWITCHES}${PROFILES_EXTENSION}.Enabled`;
    }

    _capture(about) {
        const file = this._settings.toJSON({ about });
        for (const id of Object.keys(file.values)) if (!this._switchable(this._settings.getDefinition(id))) delete file.values[id];
        return file;
    }

    _matches(profile, now) {
        const ids = new Set([...Object.keys(profile.values), ...Object.keys(now.values)]);
        return [...ids].every((id) => {
            const def = this._settings.getDefinition(id);
            if (!def || !this._switchable(def)) return true; // of an extension that is not loaded
            const wanted = Object.hasOwn(profile.values, id) ? profile.values[id] : typeof def.default === "function" ? def.default() : def.default;
            return JSON.stringify(wanted) === JSON.stringify(this._settings.get(id));
        });
    }

    static check(file) {
        const data = typeof file === "string" ? JSON.parse(file) : file;
        if (data?.litegraph_settings !== 1 || !data.values || typeof data.values !== "object" || Array.isArray(data.values)) {
            throw new TypeError("settings profile: expected a settings file {litegraph_settings: 1, values: {...}}");
        }
        return structuredClone(data);
    }

    /** @returns {{name: string, about: string, own: boolean, active: boolean}[]} the host's, then the user's */
    list() {
        const { active } = this;
        const row = (own) => ([name, file]) => ({ name, about: file.about ?? "", own, active: name === active });
        return [...[...this._registered].map(row(false)), ...Object.entries(this._stored).map(row(true))];
    }

    /** the settings file of a profile, or null */
    get(name) {
        if (this._registered.has(name)) return this._registered.get(name);
        return Object.hasOwn(this._stored, name) ? this._stored[name] : null;
    }

    /**
     * Adds a profile a host or pack brings; users can switch to it but not change it.
     * @param {string} name
     * @param {object|string} file a settings file: `{litegraph_settings: 1, about?, values}`
     * @returns {() => void} removes it
     */
    register(name, file) {
        if (!name || this._registered.has(name)) throw new Error(`settings profile: ${name ? `${name} is already registered` : "needs a name"}`);
        const data = SettingsProfiles.check(file);
        this._registered.set(name, data);
        return () => { if (this._registered.get(name) === data) this._registered.delete(name); };
    }

    _store(name, file) {
        if (!name || typeof name !== "string") throw new TypeError("settings profile: needs a name");
        if (this._registered.has(name)) throw new Error(`settings profile: ${name} is built in; choose another name`);
        this._settings.set(PROFILES_SETTING, { ...this._stored, [name]: file });
    }

    /** Saves the settings that differ from their default as a profile, and makes it the active one. */
    save(name, { about } = {}) {
        this._store(name, this._capture(about ?? this._stored[name]?.about));
        this._settings.set(ACTIVE_PROFILE_SETTING, name);
        return this.get(name);
    }

    /** Adds a settings file as a profile without switching to it. */
    add(name, file) {
        this._store(name, SettingsProfiles.check(file));
        return this.get(name);
    }

    /** Removes one of the user's profiles; the settings stay as they are. */
    remove(name) {
        if (!Object.hasOwn(this._stored, name)) return false;
        const rest = { ...this._stored };
        delete rest[name];
        this._settings.set(PROFILES_SETTING, rest);
        return true;
    }

    /**
     * Switches to a profile.
     * @returns {{applied: string[], reset: string[], pending: string[], refused: object[], kept: boolean}}
     *   `kept`: the settings before it are now the profile SettingsProfiles.PREVIOUS
     */
    use(name) {
        const file = this.get(name);
        if (!file) throw new Error(`settings profile: there is no ${name}`);
        const kept = this.modified;
        const before = kept ? this._capture("Your settings before you last switched profiles") : null;
        const result = { applied: [], reset: [], pending: [], refused: [], kept };
        const apply = (ids) => {
            for (const def of this._settings.list()) {
                if (ids(def.id) && this._switchable(def) && !Object.hasOwn(file.values, def.id) && this._settings.reset(def.id)) result.reset.push(def.id);
            }
            const values = Object.fromEntries(Object.entries(file.values).filter(([id]) => ids(id) && id !== `${EXTENSION_SWITCHES}${PROFILES_EXTENSION}.Enabled`));
            const loaded = this._settings.load({ litegraph_settings: 1, values });
            for (const key of ["applied", "pending", "refused"]) result[key].push(...loaded[key]);
        };
        // extensions first: switching one on brings its settings
        apply((id) => id.startsWith(EXTENSION_SWITCHES));
        apply((id) => !id.startsWith(EXTENSION_SWITCHES));
        if (before) this._settings.set(PROFILES_SETTING, { ...this._stored, [SettingsProfiles.PREVIOUS]: before });
        this._settings.set(ACTIVE_PROFILE_SETTING, name);
        return result;
    }
}

let sharedProfiles = null;
/** The profiles of LiteGraph.settings. */
export function getSettingsProfiles() {
    return sharedProfiles ??= new SettingsProfiles(LiteGraph.settings);
}

function useSettingsProfile(canvas, name) {
    const result = getSettingsProfiles().use(name);
    const refused = result.refused.length ? ` ${result.refused.length} refused: ${result.refused.slice(0, 3).map((r) => `${r.id} ${r.reason}`).join("; ")}.` : "";
    canvas?.showExecutionNotice(`Settings profile: ${name}.${result.kept ? ` Your changes are kept as “${SettingsProfiles.PREVIOUS}”.` : ""}${refused}`, refused ? 8000 : 3500);
    canvas?.setDirty(true, true);
    return result;
}

function saveSettingsProfile(canvas, event, done) {
    const profiles = getSettingsProfiles();
    const own = profiles.list().some((row) => row.own && row.active && row.name !== SettingsProfiles.PREVIOUS);
    askToolName(canvas, "Profile name", own ? profiles.active : "", event, (name) => {
        try {
            profiles.save(name);
            canvas.showExecutionNotice(`Settings saved as the profile “${name}”`, 2500);
        } catch (error) {
            canvas.showExecutionNotice(error.message);
        }
        done?.();
    });
}

function settingsProfileMenu(canvas) {
    return [
        ...getSettingsProfiles().list().map((row) => ({ content: `${row.active ? "✓ " : ""}${row.name}`, title: row.about, callback: () => useSettingsProfile(canvas, row.name) })),
        null,
        { content: "Save settings as profile…", callback: (_item, _opts, event) => saveSettingsProfile(canvas, event) },
    ];
}

function renderSettingsProfiles(section, { panel, canvas }) {
    const profiles = getSettingsProfiles();
    const redraw = () => { if (canvas.options_panel === panel) panel.refresh(); };
    panel.addNote(`${profiles.active ? `In use: ${profiles.active}` : "No profile in use"}${profiles.modified ? ", with changes since" : ""}. Switching sets every setting to the profile's value or its default; your changes are kept as “${SettingsProfiles.PREVIOUS}”.`, "lg-note");
    for (const row of profiles.list()) {
        const line = toolElement(panel, "div", "lg-tool-line");
        const name = toolElement(panel, "span", "lg-tool-name", `${row.active ? "✓ " : ""}${row.name}`);
        name.title = row.about;
        line.append(name);
        if (!row.own) line.append(toolElement(panel, "span", "lg-chip", "built in"));
        line.append(toolButton(panel, "Use", "Switch to this profile", () => { useSettingsProfile(canvas, row.name); redraw(); }));
        line.append(toolButton(panel, "Export", "Save this profile as a settings file", () => PanelBuilder.downloadSettings(profiles.get(row.name), `${row.name.replace(/[^\w.-]+/g, "-")}.lgsettings.json`)));
        if (row.own) line.append(toolButton(panel, "✕", `Remove the profile “${row.name}”; your settings stay as they are`, () => { profiles.remove(row.name); redraw(); }, "lg-icon-btn"));
        section.body.append(line);
    }
    const actions = toolElement(panel, "div", "lg-tool-line");
    actions.append(
        toolButton(panel, "Save settings as profile…", "Keep the settings you changed under a name", (event) => saveSettingsProfile(canvas, event, redraw)),
        toolButton(panel, "Add from file…", "Add a .lgsettings.json file as a profile, without switching to it", () => {
            const input = toolElement(panel, "input");
            input.type = "file";
            input.accept = ".json,application/json";
            input.addEventListener("change", async () => {
                const file = input.files?.[0];
                if (!file) return;
                try {
                    profiles.add(file.name.replace(/(\.lgsettings)?\.json$/i, ""), await file.text());
                } catch (error) {
                    canvas.showExecutionNotice(`Not added: ${error.message}`, 5000);
                }
                redraw();
            });
            input.click();
        }),
    );
    section.body.append(actions);
}

export const settingsProfilesExtension = {
    name: PROFILES_EXTENSION,
    label: "Settings Profiles",
    description: "Settings profiles: save your settings under a name, switch between sets, and share them as files (Options, Profiles tab, and the canvas menu once you have one). Off: the tab and menu are gone; saved profiles stay.",
    toggleable: true,
    settings: [
        { id: PROFILES_SETTING, name: "Settings profiles", type: "json", default: () => ({}), hidden: true, fromFile: false,
            tooltip: "Your settings profiles: a settings file for each name. Kept out of settings files." },
        { id: ACTIVE_PROFILE_SETTING, name: "Settings profile in use", type: "text", default: "", hidden: true, fromFile: false,
            tooltip: "The settings profile you switched to last." },
    ],
    commands: [
        {
            id: "litegraph.settings.saveProfile",
            label: "Save settings as profile…",
            category: "settings",
            when: (ctx) => !!ctx.canvas,
            /** ctx.name saves without asking */
            run(ctx) {
                if (ctx.name) return getSettingsProfiles().save(ctx.name);
                saveSettingsProfile(ctx.canvas, ctx.event);
                return true;
            },
        },
        {
            id: "litegraph.settings.useProfile",
            label: "Switch settings profile…",
            category: "settings",
            when: (ctx) => !!ctx.canvas,
            /** ctx.name switches without asking */
            run(ctx) {
                if (ctx.name) return useSettingsProfile(ctx.canvas, ctx.name);
                LiteGraph.ContextMenu(settingsProfileMenu(ctx.canvas), { event: ctx.event, title: "Settings profile" }, ctx.canvas.getCanvasWindow());
                return true;
            },
        },
    ],
    setup(ctx) {
        ctx.panels.registerSection({ id: "settings-profiles", panel: "options", tab: "profiles", tabTitle: "Profiles", title: "Settings profiles", render: renderSettingsProfiles });
        ctx.menus.register("canvas", ({ canvas }) => (canvas && getSettingsProfiles().list().length > 1
            ? [{ id: "canvas.settings-profile", content: "Settings profile", has_submenu: true, submenu: { options: settingsProfileMenu(canvas) } }] : []));
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_settingsProfiles(graphcanvas) {
    if (!LiteGraph.extensions?.has(settingsProfilesExtension.name)) LiteGraph.registerExtension(settingsProfilesExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_settingsProfiles();
