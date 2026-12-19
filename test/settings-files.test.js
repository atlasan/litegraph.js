import { jest } from '@jest/globals';
import { SettingsRegistry } from '../src/settings.js';

/** Settings files (reroutes plan R5c, idea X-12): toJSON, check, load, resetAll. */

function registry(storage = null) {
    const settings = new SettingsRegistry(storage);
    settings.define({ id: 'App.Grid.Snap', name: 'Snap', type: 'boolean', default: true, tooltip: 't' });
    settings.define({ id: 'App.Grid.Size', name: 'Size', type: 'number', default: 10, min: 1, max: 100, tooltip: 't' });
    settings.define({ id: 'App.Grid.Mode', name: 'Mode', type: 'combo', default: 'dots', options: [{ text: 'Dots', value: 'dots' }, { text: 'Lines', value: 'lines' }], tooltip: 't' });
    settings.define({ id: 'App.Title', name: 'Title', type: 'text', default: '', tooltip: 't' });
    settings.define({ id: 'App.Favourites', name: 'Favourites', type: 'json', default: () => [], hidden: true, tooltip: 't' });
    settings.define({ id: 'App.Secret', name: 'Secret', type: 'boolean', default: false, fromFile: false, tooltip: 't' });
    return settings;
}

describe('settings files', () => {
    test('toJSON writes the changed values; all of them on request; hidden state only when asked', () => {
        const settings = registry();
        expect(settings.toJSON()).toEqual({ litegraph_settings: 1, values: {} });
        settings.set('App.Grid.Size', 20);
        settings.set('App.Favourites', ['a']);
        expect(settings.toJSON({ about: 'mine' })).toEqual({ litegraph_settings: 1, about: 'mine', values: { 'App.Grid.Size': 20 } });
        expect(Object.keys(settings.toJSON({ changed: false }).values)).toEqual(['App.Grid.Snap', 'App.Grid.Size', 'App.Grid.Mode', 'App.Title']);
        expect(settings.toJSON({ includeHidden: true }).values['App.Favourites']).toEqual(['a']);
        expect(settings.toJSON({ prefix: 'App.Title', changed: false }).values).toEqual({ 'App.Title': '' });
    });

    test('a round trip through JSON text restores the values', () => {
        const a = registry();
        a.set('App.Grid.Snap', false); a.set('App.Grid.Mode', 'lines'); a.set('App.Title', 'Hello');
        const text = JSON.stringify(a.toJSON());
        const b = registry();
        const result = b.load(text);
        expect(result.applied.sort()).toEqual(['App.Grid.Mode', 'App.Grid.Snap', 'App.Title']);
        expect(result.refused).toEqual([]);
        expect(b.toJSON()).toEqual(a.toJSON());
        expect(b.load(text).unchanged).toHaveLength(3);
    });

    test('wrong values are refused with a reason naming what is allowed, and change nothing', () => {
        const settings = registry();
        const result = settings.load({ litegraph_settings: 1, values: {
            'App.Grid.Snap': 'yes', 'App.Grid.Size': 500, 'App.Grid.Mode': 'stars', 'App.Title': 3, 'App.Secret': true, 'App.Grid.Snap2': 1,
        } }, { pending: false });
        expect(result.applied).toEqual([]);
        expect(Object.fromEntries(result.refused.map((r) => [r.id, r.reason]))).toEqual({
            'App.Grid.Snap': 'must be true or false',
            'App.Grid.Size': 'must be from 1 to 100',
            'App.Grid.Mode': 'must be one of "dots", "lines"',
            'App.Title': 'must be text',
            'App.Secret': 'cannot be set from a file',
            'App.Grid.Snap2': 'unknown setting',
        });
        expect(settings.get('App.Grid.Size')).toBe(10);
        expect(settings.get('App.Secret')).toBe(false);
    });

    test('strict mode throws on the first refusal before applying anything', () => {
        const settings = registry();
        expect(() => settings.load({ litegraph_settings: 1, values: { 'App.Title': 'x', 'App.Grid.Size': 0 } }, { strict: true }))
            .toThrow('settings file: App.Grid.Size: must be from 1 to 100');
        expect(settings.get('App.Title')).toBe('');
        expect(() => settings.load({ litegraph_settings: 1, values: { 'Later.Thing': 1 } }, { strict: true })).toThrow(/unknown setting/);
    });

    test('a value for a setting defined later waits for it, and is checked then', () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const settings = registry();
        const result = settings.load({ litegraph_settings: 1, values: { 'Ext.Level': 'high', 'Ext.Count': 'many' } });
        expect(result.pending).toEqual(['Ext.Level', 'Ext.Count']);
        settings.define({ id: 'Ext.Level', name: 'Level', type: 'combo', default: 'low', options: [{ text: 'Low', value: 'low' }, { text: 'High', value: 'high' }], tooltip: 't' });
        expect(settings.get('Ext.Level')).toBe('high');
        settings.define({ id: 'Ext.Count', name: 'Count', type: 'number', default: 1, min: 0, max: 9, tooltip: 't' });
        expect(settings.get('Ext.Count')).toBe(1);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Ext.Count'));
        warn.mockRestore();
    });

    test('bad files are refused as a whole; a prefix limits what a file may set', () => {
        const settings = registry();
        expect(() => settings.load('{nope')).toThrow(SyntaxError);
        expect(() => settings.load({ values: {} })).toThrow(/litegraph_settings: 1/);
        expect(() => settings.load({ litegraph_settings: 1, values: [] })).toThrow(/values must be an object/);
        const result = settings.load({ litegraph_settings: 1, values: { 'App.Title': 'x', 'App.Grid.Size': 5 } }, { prefix: 'App.Grid.' });
        expect(result.applied).toEqual(['App.Grid.Size']);
        expect(result.refused).toEqual([{ id: 'App.Title', value: 'x', reason: 'outside App.Grid.' }]);
    });

    test('loads persist through the storage adapter; resetAll goes back to the defaults', () => {
        let saved = {};
        const storage = { load: () => ({}), save: (values) => { saved = values; } };
        const settings = registry(storage);
        settings.load({ litegraph_settings: 1, values: { 'App.Grid.Size': 30, 'Later.X': true } });
        expect(saved).toEqual({ 'App.Grid.Size': 30, 'Later.X': true });
        expect(settings.resetAll('App.').sort()).toEqual(['App.Grid.Size']);
        expect(settings.get('App.Grid.Size')).toBe(10);
        expect(saved).toEqual({ 'Later.X': true });
    });
});

describe('a startup settings file (asDefaults)', () => {
    test('its values become defaults: what the user changed wins, nothing is stored, later settings wait', () => {
        let saved = {};
        const storage = { load: () => ({ 'App.Title': 'mine' }), save: (values) => { saved = values; } };
        const settings = registry(storage);
        const changes = [];
        settings.define({ id: 'App.Watched', name: 'Watched', type: 'boolean', default: false, tooltip: 't', onChange: (v) => changes.push(v) });
        const result = settings.load({ litegraph_settings: 1, values: { 'App.Title': 'host', 'App.Grid.Size': 40, 'App.Watched': true, 'Ext.Mode': 'b', 'Ext.Bad': 7 } }, { asDefaults: true });
        expect(result.applied.sort()).toEqual(['App.Grid.Size', 'App.Watched']);
        expect(result.unchanged).toEqual(['App.Title']);
        expect(settings.get('App.Title')).toBe('mine');
        expect(settings.get('App.Grid.Size')).toBe(40);
        expect(changes).toEqual([false, true]);
        expect(saved).toEqual({});
        expect(settings.toJSON().values).toEqual({ 'App.Title': 'mine' });
        settings.reset('App.Title');
        expect(settings.get('App.Title')).toBe('host');
        settings.define({ id: 'Ext.Mode', name: 'Mode', type: 'combo', default: 'a', options: [{ text: 'A', value: 'a' }, { text: 'B', value: 'b' }], tooltip: 't' });
        expect(settings.get('Ext.Mode')).toBe('b');
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        settings.define({ id: 'Ext.Bad', name: 'Bad', type: 'text', default: 'x', tooltip: 't' });
        expect(settings.get('Ext.Bad')).toBe('x');
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});
