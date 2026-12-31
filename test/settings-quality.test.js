import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { PanelBuilder } from '../src/panels.js';
import '../src/extensions/autoconnect.js';
import '../src/extensions/graph_status.js';
import '../src/extensions/selection_inspector.js';
import '../src/extensions/node_presets.js';
import '../src/extensions/settings_profiles.js';
import '../src/extensions/problems.js';
import '../src/extensions/execution_trace.js';
import '../src/extensions/keyboard_helper.js';
import '../src/extensions/node_packs.js';
import '../src/extensions/node_pin.js';
import '../src/extensions/quick_connect.js';
import '../src/extensions/renamer.js';
import '../src/extensions/reroutes.js';
import '../src/extensions/link_tools.js';
import '../src/extensions/subgraph_tools.js';
import '../src/extensions/view_tools.js';

/**
 * Every setting is complete (reroutes plan R5c): usable in the editor's Settings tab and in
 * settings files. Checked with the core initialized and every bundled extension active.
 *
 * - every setting: a dotted id, a short name of its own, a known type, a tooltip, a valid default;
 * - combos: every option `{text, value}`;
 * - numbers shown in the Settings tab: `min` and `max`;
 * - toggleable extensions: a description (their enable switch's tooltip).
 *
 * ALLOWED lists settings that may stay incomplete, with the rule they skip. Keep it empty: add a
 * tooltip instead.
 */
const ALLOWED = {};
const TYPES = ['boolean', 'number', 'text', 'combo', 'json', 'color'];

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
});

function problems(def, settings) {
    const out = [];
    if (!/^[A-Z][\w]*(\.[\w]+)+$/.test(def.id)) out.push('id');
    if (typeof def.name !== 'string' || !def.name.trim() || def.name === def.id) out.push('name');
    if (!TYPES.includes(def.type)) out.push(`type ${def.type}`);
    if (typeof def.tooltip !== 'string' || def.tooltip.trim().length < 12) out.push('tooltip');
    const value = typeof def.default === 'function' ? def.default() : def.default;
    if (def.type === 'combo') {
        if (!Array.isArray(def.options) || def.options.some((o) => !o || typeof o !== 'object' || typeof o.text !== 'string' || !o.text)) out.push('option text');
    }
    if (def.type === 'number' && !def.hidden && (typeof def.min !== 'number' || typeof def.max !== 'number')) out.push('range');
    if (settings.check(def.id, value) !== null) out.push(`default (${settings.check(def.id, value)})`);
    return out.filter((rule) => !(ALLOWED[def.id] ?? []).includes(rule));
}

test('every setting has a name, a type, a tooltip, a valid default, and option texts and ranges', () => {
    const settings = LiteGraph.settings;
    expect(settings.list().length).toBeGreaterThan(100);
    const incomplete = settings.list().map((def) => [def.id, problems(def, settings)]).filter(([, rules]) => rules.length);
    expect(Object.fromEntries(incomplete)).toEqual({});
});

test('every toggleable extension has a description, which its enable switch shows as tooltip', () => {
    const missing = [];
    for (const name of LiteGraph.extensions.list()) {
        const def = LiteGraph.extensions.get(name);
        if (!def.toggleable) continue;
        if (typeof def.description !== 'string' || def.description.length < 40) missing.push(name);
        const enable = LiteGraph.settings.getDefinition(`LiteGraph.Extensions.${name}.Enabled`);
        expect(enable).toMatchObject({ type: 'boolean', tooltip: def.description });
    }
    expect(missing).toEqual([]);
});

test('the allowlist only names settings that exist and rules they really skip', () => {
    for (const [id, rules] of Object.entries(ALLOWED)) {
        const def = LiteGraph.settings.getDefinition(id);
        expect(def).toBeTruthy();
        const saved = ALLOWED[id];
        delete ALLOWED[id];
        try {
            const real = problems(def, LiteGraph.settings);
            for (const rule of rules) expect(real).toContain(rule);
        } finally { ALLOWED[id] = saved; }
    }
});

test('a settings file of every visible setting round trips', () => {
    const settings = LiteGraph.settings;
    const file = JSON.parse(JSON.stringify(settings.toJSON({ changed: false })));
    expect(Object.keys(file.values).length).toBeGreaterThan(80);
    const result = settings.load(file);
    expect(result.refused).toEqual([]);
    expect(result.applied).toEqual([]);
});

test('the Settings tab helpers: export, import with a summary, reset', () => {
    const settings = LiteGraph.settings;
    const canvas = { showExecutionNotice: jest.fn(), setDirty() {} };
    settings.set('LiteGraph.Canvas.Reroute.DoubleClick', 'none');
    const exported = PanelBuilder.exportSettings();
    expect(exported.values['LiteGraph.Canvas.Reroute.DoubleClick']).toBe('none');
    expect(exported.about).toMatch(/changed values/);
    expect(PanelBuilder.resetSettings()).toBeGreaterThan(0);
    expect(settings.get('LiteGraph.Canvas.Reroute.DoubleClick')).toBe('select-chain');

    const file = { ...exported, values: { ...exported.values, 'LiteGraph.Canvas.Reroute.Drag': 'fly' } };
    const result = PanelBuilder.importSettings(canvas, JSON.stringify(file));
    expect(result.applied).toContain('LiteGraph.Canvas.Reroute.DoubleClick');
    expect(canvas.showExecutionNotice.mock.calls[0][0]).toMatch(/^Settings imported: \d+ applied, 1 refused\. LiteGraph\.Canvas\.Reroute\.Drag: must be one of "move", "link"/);
    expect(PanelBuilder.importSettings(canvas, '{"x": 1}')).toBeNull();
    expect(canvas.showExecutionNotice.mock.calls[1][0]).toMatch(/^Not imported: settings file: expected/);
    settings.reset('LiteGraph.Canvas.Reroute.DoubleClick');
});

test('the example settings files load without refusals', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = new URL('../apps/editor/settings/', import.meta.url);
    const files = readdirSync(dir).filter((name) => name.endsWith('.lgsettings.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
        const text = readFileSync(new URL(name, dir), 'utf8');
        const ids = Object.keys(JSON.parse(text).values);
        const result = LiteGraph.settings.load(text, { strict: true });
        expect([...result.applied, ...result.unchanged].sort()).toEqual(ids.sort());
        for (const id of ids) LiteGraph.settings.reset(id);
    }
});
