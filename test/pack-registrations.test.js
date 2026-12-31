// What a pack's setup registers through its context goes with the pack (host contract B3).
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import '../src/lgraph.js';
import '../src/lgraphcanvas.js';

const manifest = (more = {}) => ({ id: 'host', version: '1.0.0', ...more });
const node = () => class HostNode {};
/** everything a pack can bring, and how to see it */
const bring = (ctx) => {
    ctx.registerNodeType('host/a', node());
    ctx.defineNodeType('host/b', { display_name: 'B' });
    ctx.registerCapability('xr', { probe: () => false });
    ctx.registerPhase('late', { order: 20 });
    ctx.registerReferenceKind('object');
    ctx.registerValueType('host-color', { base: 'string' });
    ctx.registerNodeReplacement({ old_type: 'host/old', new_type: 'host/a' });
    ctx.registerExtension({ name: 'host.tools', commands: [{ id: 'host.run', run() {} }] });
    ctx.registerPanelEditor('host-editor', { create: () => null });
    ctx.registerPanelSection({ id: 'host-section', panel: 'node', render() {} });
    ctx.registerSearchProvider({ id: 'host-items', items: () => [], create: () => null });
    ctx.registerLinkStyle('host-style', () => null);
    ctx.registerLinkRouter('host-router', { path() {}, point() {} });
    ctx.registerLayout('host-layout', { layout() {} });
    ctx.registerFlavor({ id: 'host-flavor', packs: ['host'] });
};
const present = () => ({
    types: Object.keys(LiteGraph.registered_node_types).filter((type) => type.startsWith('host/')),
    capability: LiteGraph.capabilities.has('xr'),
    phase: LiteGraph.phases.has('late'),
    reference: !!LiteGraph.referenceKinds.get('object'),
    value: !!LiteGraph.getValueType('host-color'),
    replacement: !!LiteGraph.getNodeReplacement('host/old'),
    extension: LiteGraph.extensions.has('host.tools'),
    command: LiteGraph.commands.has('host.run'),
    editor: 'host-editor' in LiteGraph.panel_editors,
    section: LiteGraph.panel_sections.has('host-section'),
    provider: LiteGraph.nodeSearch.listSearchProviders().some(({ id }) => id === 'host-items'),
    style: !!LiteGraph.linkStyles.get('host-style'),
    router: !!LiteGraph.linkRouters.get('host-router'),
    layout: !!LiteGraph.layout.get('host-layout'),
    flavor: !!LiteGraph.packs.getFlavor('host-flavor'),
});
const all = (value) => Object.fromEntries(Object.keys(present()).map((key) => [key, key === 'types' ? (value ? ['host/a', 'host/b'] : []) : value]));

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
});
afterEach(() => {
    LiteGraph.packs.unregister('host');
    LiteGraph.settings.set('LiteGraph.Packs.Disabled', []);
});

test('unregistering a pack leaves nothing of it', () => {
    expect(present()).toEqual(all(false));
    const dispose = LiteGraph.packs.register(manifest(), bring);
    expect(present()).toEqual(all(true));
    dispose();
    expect(present()).toEqual(all(false));
    expect(LiteGraph.packs.unregister('host')).toBe(false);
});

test('registering again replaces what was registered; without a setup it only changes the manifest', () => {
    LiteGraph.packs.register(manifest(), bring);
    LiteGraph.packs.register(manifest({ version: '1.1.0' }), bring);
    expect(present()).toEqual(all(true));
    LiteGraph.packs.register(manifest({ version: '1.2.0', title: 'Host' }));
    expect(present()).toEqual(all(true));
    LiteGraph.packs.register(manifest({ version: '2.0.0' }), (ctx) => ctx.registerPhase('late'));
    expect(present()).toEqual({ ...all(false), types: ['host/a', 'host/b'], phase: true });
    LiteGraph.packs.unregister('host');
    expect(present()).toEqual(all(false));
});

test('a pack switched off gives up its registrations, and its setup does not run', () => {
    LiteGraph.packs.register(manifest(), bring);
    LiteGraph.settings.set('LiteGraph.Packs.Disabled', ['host']);
    const setup = jest.fn();
    LiteGraph.packs.register(manifest(), setup);
    expect(setup).not.toHaveBeenCalled();
    expect(present()).toEqual({ ...all(false), types: ['host/a', 'host/b'] });
});

test('what is registered later belongs to the pack too, and nothing is once the pack is gone', () => {
    let ctx;
    LiteGraph.packs.register(manifest(), (given) => { ctx = given; });
    bring(ctx);
    expect(LiteGraph.packs.packOf('host/a')?.id).toBe('host');
    expect(present()).toEqual(all(true));
    LiteGraph.packs.unregister('host');
    bring(ctx);
    expect(present()).toEqual(all(false));
});

test('cleanups run once, the last first, and a failing one does not stop the others', () => {
    const order = [];
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    LiteGraph.packs.register(manifest(), ({ track }) => {
        track(() => order.push(1));
        track(() => { throw new Error('no'); });
        track(() => order.push(3))();
        track(() => order.push(4));
    });
    LiteGraph.packs.unregister('host');
    expect(order).toEqual([3, 4, 1]);
    expect(error.mock.calls[0][0]).toBe('pack host: cleanup failed');
    error.mockRestore();
});

test('a replaced built-in comes back', () => {
    const before = LiteGraph.capabilities.get('webgl');
    LiteGraph.packs.register(manifest(), (ctx) => ctx.registerCapability('webgl', { probe: () => true }));
    expect(LiteGraph.getRuntimeCapabilities().has('webgl')).toBe(true);
    LiteGraph.packs.unregister('host');
    expect(LiteGraph.capabilities.get('webgl')).toBe(before);
});

test('a setup that fails leaves a pack that can be taken away whole', () => {
    expect(() => LiteGraph.packs.register(manifest(), (ctx) => { bring(ctx); throw new Error('broken'); })).toThrow('broken');
    LiteGraph.packs.unregister('host');
    expect(present()).toEqual(all(false));
});
