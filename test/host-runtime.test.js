import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { NodeFunction } from '../src/subgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';

// Host runtime contract stage 1: A1 clock, A2 phases, A3 host context, A4 error policy,
// A6 traversal, B1 metadata, B2 capability probes (agents/plans/2026-12-07-host-runtime-contract.md)

const disposers = [];
const track = (dispose) => { disposers.push(dispose); return dispose; };

class TimeProbe {
    constructor() { this.addOutput('t', 'number'); this.samples = []; }
    onExecute() { this.samples.push({ time: this.graph.getTime(), dt: this.graph.elapsed_time, now: this.graph.now() }); }
}
class PhaseProbe {
    static def = { execution: { phases: ['late', 'early'] } };
    constructor() { this.calls = []; }
    onPhase(name, context) { this.calls.push([name, context.dt, context.time]); }
}
class Thrower {
    static def = { execution: { phases: ['late'] } };
    constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); this.throwing = true; this.runs = 0; }
    onExecute() { this.runs++; if (this.throwing) throw new Error('boom'); this.setOutputData(0, 1); }
    onPhase() { if (this.throwing) throw new Error('phase boom'); }
    onAction() { throw new Error('action boom'); }
}
class Counter {
    constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); this.runs = 0; this.last = 'unset'; }
    onExecute() { this.runs++; this.last = this.getInputData(0); this.setOutputData(0, this.runs); }
}
class HostReader {
    constructor() { this.seen = []; }
    onExecute() { this.seen.push(this.getHost()); }
}
class MetaNode {
    static def = { meta: { acme: { accepts: 'Object3D', effect: 'write', phase: 'frame' } } };
    constructor() { this.addInput('a', 'number'); this.addOutput('b', 'string'); this.addProperty('speed', 2); }
}
class DeclaredSlots {
    static def = { inputs: [{ name: 'x', type: 'number' }], outputs: [{ name: 'y', type: 'number' }] };
    constructor() { DeclaredSlots.built++; this.addInput('x', 'number'); this.addOutput('y', 'number'); }
}
DeclaredSlots.built = 0;
class XrNode { static capabilities = ['xr']; constructor() { this.addOutput('pose', 'object'); } }

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    const types = { time_probe: TimeProbe, phase_probe: PhaseProbe, thrower: Thrower, counter: Counter, host_reader: HostReader, meta: MetaNode, declared: DeclaredSlots, xr: XrNode };
    for (const [type, cls] of Object.entries(types)) LiteGraph.registerNodeType(`host/${type}`, cls);
});
beforeEach(() => { for (const level of ['info', 'debug', 'log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => {
    jest.restoreAllMocks();
    while (disposers.length) disposers.pop()();
    NodeFunction._depth = 0;
});

const make = (graph, type) => graph.add(LiteGraph.createNode(type.includes('/') ? type : `host/${type}`));
/** a subgraph instance holding one node of `type` */
function nested(graph, type) {
    const sub = make(graph, 'graph/subgraph');
    const inner = make(sub.subgraph, type);
    return { sub, inner };
}

describe('A1 host clock', () => {
    test('two roots stepped alternately with different clocks keep independent time and dt', () => {
        const a = new LGraph(); const b = new LGraph();
        const pa = make(a, 'time_probe'); const pb = make(b, 'time_probe');
        let ta = 1000; let tb = 50000;
        a.setClock({ now: () => ta }); b.setClock({ now: () => tb });
        const getTime = LiteGraph.getTime;
        a.start(0, { manual: true }); b.start(0, { manual: true });
        a.step({ dt: 0.5, time: 10 }); b.step({ dt: 0.25, time: 3 });
        a.step({ dt: 0.5 }); b.step({ dt: 0.25 });
        expect(pa.samples.map((s) => [s.time, s.dt])).toEqual([[10, 0.5], [10.5, 0.5]]);
        expect(pb.samples.map((s) => [s.time, s.dt])).toEqual([[3, 0.25], [3.25, 0.25]]);
        expect(pa.samples[0].now).toBe(1000);
        expect(pb.samples[0].now).toBe(50000);
        ta = 2000; tb = 60000;
        expect(a.now()).toBe(2000);
        expect(b.now()).toBe(60000);
        // no global is written during a step
        expect(LiteGraph.getTime).toBe(getTime);
        expect(a.getTime()).toBe(10.5);
    });

    test('a subgraph reads its root clock and timing; dt is the current step, not the previous one', () => {
        const graph = new LGraph();
        const { inner } = nested(graph, 'time_probe');
        graph.setClock({ now: () => 777 });
        graph.start(0, { manual: true });
        graph.step({ dt: 1 / 60, time: 2 });
        graph.step({ dt: 1 / 30 });
        expect(inner.samples.map((s) => s.dt)).toEqual([1 / 60, 1 / 30]);
        expect(inner.samples[0].time).toBe(2);
        expect(inner.samples[0].now).toBe(777);
        expect(inner.graph.getClock()).toBe(graph.getClock());
    });

    test('without a dt, step measures the clock; setClock(null) goes back to LiteGraph.getTime', () => {
        const graph = new LGraph();
        const probe = make(graph, 'time_probe');
        let now = 0;
        graph.setClock({ now: () => now });
        graph.step();
        now = 250;
        graph.step();
        expect(probe.samples.map((s) => s.dt)).toEqual([0, 0.25]);
        graph.setClock(null);
        expect(graph.getClock()).toBeNull();
        expect(() => graph.setClock({})).toThrow(TypeError);
        expect(() => graph.step({ dt: -1 })).toThrow(TypeError);
    });

    test('events/timer fires on simulated time', () => {
        const graph = new LGraph();
        const timer = make(graph, 'events/timer');
        timer.properties.interval = 1000;
        const fired = [];
        timer.trigger = (name) => fired.push(name);
        graph.setClock({ now: () => 0 });
        graph.start(0, { manual: true });
        graph.step({ dt: 0.1 }); // first tick
        for (let i = 0; i < 8; i++) graph.step({ dt: 0.1 });
        expect(fired).toHaveLength(1);
        graph.step({ dt: 0.1 }); // one simulated second later
        expect(fired).toHaveLength(2);
    });

    test('runStep without a clock keeps the wall-clock behaviour', () => {
        const graph = new LGraph();
        const probe = make(graph, 'time_probe');
        graph.start(0, { manual: true });
        graph.runStep();
        expect(probe.samples[0].dt).toBeGreaterThanOrEqual(0);
        expect(graph.getClock()).toBeNull();
        expect(graph._hosted ?? null).toBeNull();
    });
});

describe('A3 host context', () => {
    test('inner graphs read the root host; serialize and configure keep no host', () => {
        const graph = new LGraph();
        const { inner } = nested(graph, 'host_reader');
        const host = { scene: 'main' };
        graph.host = host;
        expect(inner.getHost()).toBe(host);
        expect(inner.graph.host).toBe(host);
        graph.runStep();
        expect(inner.seen).toEqual([host]);
        const data = graph.serialize();
        expect(JSON.stringify(data)).not.toContain('main');
        const copy = new LGraph();
        copy.configure({ ...data, host: { injected: true }, _host: { injected: true } });
        expect(copy.host).toBeNull();
        const report = LiteGraph.validateGraphData({ ...data, host: { injected: true } }, { repair: true });
        expect(report.data.host).toBeUndefined();
    });

    test('a pasted subgraph reads its new root host', () => {
        const a = new LGraph(); const b = new LGraph();
        a.host = 'A'; b.host = 'B';
        const { sub, inner } = nested(a, 'host_reader');
        expect(inner.getHost()).toBe('A');
        const data = sub.serialize();
        const pasted = LiteGraph.createNode('graph/subgraph');
        b.add(pasted);
        pasted.configure(data);
        expect(pasted.subgraph._nodes[0].getHost()).toBe('B');
        a.remove(sub);
        b.add(sub);
        expect(inner.getHost()).toBe('B');
    });
});

describe('A6 traversal and output values', () => {
    test('visitNodes descends by rule, honours skip_modes and VISIT_STOP', () => {
        const graph = new LGraph();
        const top = make(graph, 'counter');
        const { sub, inner } = nested(graph, 'counter');
        const acc = make(graph, 'counter');
        const fnSource = graph.convertToSubgraph([acc]);
        graph.serialize();
        const fn = make(graph, 'graph/function');
        fn.setDefinition(fnSource.properties.subgraph_id);
        const fnInner = fn.subgraph._nodes.find((n) => n.type === 'host/counter');
        const seen = (options) => { const list = []; graph.visitNodes((node) => { list.push(node); }, options); return list; };
        expect(seen()).toEqual(graph._nodes);
        expect(seen({ descend: 'instances' })).toContain(inner);
        expect(seen({ descend: 'instances' })).not.toContain(fnInner);
        expect(seen({ descend: 'all' })).toContain(fnInner);
        sub.mode = LiteGraph.NEVER;
        expect(seen({ descend: 'all', skip_modes: [LiteGraph.NEVER] })).not.toContain(inner);
        const depths = [];
        graph.visitNodes((node, g, depth) => { depths.push(depth); return node === sub ? false : undefined; }, { descend: 'instances' });
        expect(depths.every((d) => d === 0 || d === 1)).toBe(true);
        let count = 0;
        expect(graph.visitNodes(() => (++count === 2 ? LGraph.VISIT_STOP : undefined), { descend: 'all' })).toBe(false);
        expect(count).toBe(2);
        expect(top).toBeDefined();
    });

    test('getOutputValue reads the current value by index or name', () => {
        const graph = new LGraph();
        const counter = make(graph, 'counter');
        graph.runStep();
        expect(counter.getOutputValue(0)).toBe(1);
        expect(counter.getOutputValue('out')).toBe(1);
        expect(counter.getOutputValue('missing')).toBeUndefined();
        expect(counter.getOutputValue(9)).toBeUndefined();
        // serialize clears the output's own copy; the links still carry the value
        const sink = make(graph, 'counter');
        counter.connect(0, sink, 0);
        graph.runStep();
        counter.serialize();
        expect(counter.outputs[0]._data).toBeUndefined();
        expect(counter.getOutputValue('out')).toBe(2);
    });
});

describe('A2 phases', () => {
    beforeEach(() => {
        track(LiteGraph.registerPhase('late', { order: 20 }));
        track(LiteGraph.registerPhase('early', { order: -10 }));
        track(LiteGraph.registerPhase('fixed', { order: 0, fixed: true }));
    });

    test('phases list in registered order', () => {
        expect(LiteGraph.listPhases().map((p) => p.name)).toEqual(['early', 'fixed', 'late']);
        expect(LiteGraph.phases.get('fixed').fixed).toBe(true);
        expect(LiteGraph.getNodeDefinition('host/phase_probe').execution.phases).toEqual(['late', 'early']);
    });

    test('a phase node in a nested subgraph runs once per runPhase; one in a function body does not', () => {
        const graph = new LGraph();
        const top = make(graph, 'phase_probe');
        const outer = make(graph, 'graph/subgraph');
        const middle = make(outer.subgraph, 'graph/subgraph');
        const deep = make(middle.subgraph, 'phase_probe');
        const bodyNode = make(graph, 'phase_probe');
        const source = graph.convertToSubgraph([bodyNode]);
        graph.serialize();
        const fn = make(graph, 'graph/function');
        fn.setDefinition(source.properties.subgraph_id);
        const inBody = fn.subgraph._nodes.find((n) => n.type === 'host/phase_probe');
        const inSource = source.subgraph._nodes.find((n) => n.type === 'host/phase_probe');
        const never = make(graph, 'phase_probe'); never.mode = LiteGraph.NEVER;
        const bypass = make(graph, 'phase_probe'); bypass.mode = LiteGraph.BYPASS;
        graph.start(0, { manual: true });
        expect(graph.runPhase('late', { dt: 0.1, time: 5 })).toBe(3);
        expect(top.calls).toEqual([['late', 0.1, 5]]);
        expect(deep.calls).toEqual([['late', 0.1, 5]]);
        expect(inSource.calls).toEqual([['late', 0.1, 5]]);
        expect(inBody.calls).toEqual([]);
        expect(never.calls).toEqual([]);
        expect(bypass.calls).toEqual([]);
        // the phase's timing reaches the inner graphs
        expect(middle.subgraph.globaltime).toBe(5);
        expect(graph.runPhase('fixed')).toBe(0); // nobody declares it
        expect(() => graph.runPhase('unknown')).toThrow(/unknown phase/);
        graph.stop();
        expect(graph.runPhase('late')).toBe(0); // only while running
    });

    test('checkExecution reports a node whose declared phase is unregistered', () => {
        const graph = new LGraph();
        const node = make(graph, 'phase_probe');
        expect(graph.checkExecution().issues.filter((i) => i.code === 'unknown-phase')).toEqual([]);
        disposers.pop()(); // fixed
        disposers.pop()(); // early
        const issues = graph.checkExecution().issues.filter((i) => i.code === 'unknown-phase');
        expect(issues).toHaveLength(1);
        expect(issues[0].node).toBe(node);
        expect(issues[0].message).toContain('"early"');
    });

    test('FixedStepper catches up at most max_steps and drops the rest', () => {
        const stepper = new LiteGraph.FixedStepper({ rate: 60, max_steps: 5 });
        const steps = [];
        expect(stepper.advance(1 / 60, (dt, time) => steps.push([dt, time]))).toBe(1);
        expect(steps[0][0]).toBeCloseTo(1 / 60);
        expect(stepper.advance(0.5, () => {})).toBe(5);
        expect(stepper.dropped).toBeGreaterThan(0.3);
        expect(stepper.accumulator).toBeLessThan(1 / 60);
        expect(stepper.time).toBeCloseTo(6 / 60);
        expect(stepper.advance(0.005)).toBe(0);
        expect(stepper.alpha).toBeGreaterThan(0);
        expect(() => new LiteGraph.FixedStepper({ rate: 0 })).toThrow(TypeError);
    });
});

describe('A4 error policy', () => {
    const errorGraph = (policy) => {
        const graph = new LGraph();
        if (policy) graph.config.on_error = policy;
        const thrower = make(graph, 'thrower');
        const down = make(graph, 'counter');
        const other = make(graph, 'counter');
        thrower.connect(0, down, 0);
        const errors = []; const stops = [];
        graph.events.on('node-error', ({ detail }) => errors.push(detail));
        graph.events.on('graph-stopped', ({ detail }) => stops.push(detail));
        return { graph, thrower, down, other, errors, stops };
    };

    test('stop (default) behaves as today: one node-error, the graph stops, graph-stopped once', () => {
        const { graph, thrower, errors, stops, other } = errorGraph();
        expect(graph.getErrorPolicy()).toBe('stop');
        graph.start(0, { manual: true });
        expect(() => graph.runStep()).toThrow('boom'); // LiteGraph.throw_errors, as before
        expect(graph.status).toBe(LGraph.STATUS_STOPPED);
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatchObject({ node: thrower, policy: 'stop', phase: 'step' });
        expect(stops).toEqual([expect.objectContaining({ reason: 'error', node: thrower })]);
        expect(thrower.fault).toBeNull();
        expect(other.runs).toBe(0);
    });

    test('isolate: the throwing node is skipped, its downstream gets undefined, the rest keeps ticking', () => {
        const { graph, thrower, down, other, errors, stops } = errorGraph('isolate');
        graph.start(0, { manual: true });
        graph.runStep(); graph.runStep(); graph.runStep();
        expect(graph.status).toBe(LGraph.STATUS_RUNNING);
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatchObject({ node: thrower, policy: 'isolate', phase: 'execute' });
        expect(thrower.runs).toBe(1);
        expect(thrower.fault).toMatchObject({ phase: 'execute' });
        expect(thrower.execution_state?.status).toBe('error');
        expect(down.runs).toBe(3);
        expect(down.last).toBeUndefined();
        expect(other.runs).toBe(3);
        expect(stops).toEqual([]);
        expect(graph.getFaultedNodes()).toEqual([thrower]);
        // actions to a faulted node are skipped
        expect(() => thrower.actionDo('in', 1)).not.toThrow();
        thrower.throwing = false;
        expect(thrower.clearFault()).toBe(true);
        graph.runStep();
        expect(thrower.runs).toBe(2);
        expect(down.last).toBe(1);
        // a restart clears faults
        thrower.throwing = true;
        graph.runStep();
        expect(thrower.fault).not.toBeNull();
        graph.stop();
        expect(stops).toEqual([expect.objectContaining({ reason: 'stop' })]);
        graph.start(0, { manual: true });
        expect(thrower.fault).toBeNull();
    });

    test('isolate inside a subgraph faults the inner node; the root keeps running', () => {
        const graph = new LGraph();
        graph.config.on_error = 'isolate';
        const { inner } = nested(graph, 'thrower');
        const errors = [];
        graph.events.on('node-error', ({ detail }) => errors.push(detail));
        graph.start(0, { manual: true });
        graph.runStep(); graph.runStep();
        expect(inner.runs).toBe(1);
        expect(errors).toHaveLength(1);
        expect(errors[0].path).toBe(inner.getPath());
        expect(graph.getFaultedNodes()).toEqual([inner]);
    });

    test('continue: reported every time, never faulted, never stopped', () => {
        const { graph, thrower, errors, stops } = errorGraph('continue');
        graph.start(0, { manual: true });
        graph.runStep(); graph.runStep();
        expect(thrower.runs).toBeGreaterThanOrEqual(2); // its own turn, and pulls by its consumer
        expect(errors).toHaveLength(thrower.runs);
        expect(errors.every((e) => e.policy === 'continue')).toBe(true);
        expect(thrower.fault).toBeNull();
        expect(stops).toEqual([]);
    });

    test('phase and action errors go through the same policy', () => {
        track(LiteGraph.registerPhase('late'));
        const stop = errorGraph();
        stop.graph.start(0, { manual: true });
        expect(() => stop.graph.runPhase('late')).toThrow('phase boom');
        expect(stop.graph.status).toBe(LGraph.STATUS_STOPPED);
        expect(stop.errors[0]).toMatchObject({ phase: 'late', policy: 'stop' });
        expect(stop.stops).toEqual([expect.objectContaining({ reason: 'error' })]);

        const isolate = errorGraph('isolate');
        isolate.graph.start(0, { manual: true });
        isolate.graph.runPhase('late');
        expect(isolate.graph.status).toBe(LGraph.STATUS_RUNNING);
        expect(isolate.thrower.fault).toMatchObject({ phase: 'late' });
        expect(isolate.stops).toEqual([]);

        const action = errorGraph('isolate');
        action.graph.start(0, { manual: true });
        action.thrower.throwing = false;
        expect(() => action.thrower.actionDo('in', 1)).not.toThrow();
        expect(action.errors[0]).toMatchObject({ phase: 'action', policy: 'isolate' });
        expect(action.thrower.fault).not.toBeNull();
    });

    test('each stop reason fires graph-stopped exactly once', () => {
        const graph = new LGraph();
        const stops = [];
        graph.events.on('graph-stopped', ({ detail }) => stops.push(detail.reason));
        graph.start(0, { manual: true });
        graph.stop(); graph.stop();
        graph.start(0, { manual: true });
        graph.stop({ reason: 'scene-unloaded' });
        graph.start(0, { manual: true });
        graph.clear();
        expect(stops).toEqual(['stop', 'scene-unloaded', 'stop']);
    });
});

describe('B1 open metadata', () => {
    test('host metadata round-trips through getNodeDefinition, frozen', () => {
        const def = LiteGraph.getNodeDefinition('host/meta');
        expect(def.meta).toEqual({ acme: { accepts: 'Object3D', effect: 'write', phase: 'frame' } });
        expect(Object.isFrozen(def.meta.acme)).toBe(true);
        expect(LiteGraph.getNodeDefinition('host/counter').meta).toEqual({});
        LiteGraph.declareNodeMeta('host/counter', 'acme', { effect: 'read' });
        expect(LiteGraph.getNodeDefinition('host/counter').meta.acme).toEqual({ effect: 'read' });
        const listed = LiteGraph.listNodeDefinitions({ meta: (m) => m.acme?.effect === 'write' }).map((d) => d.type);
        expect(listed).toEqual(['host/meta']);
        expect(LiteGraph.listNodeDefinitions({ meta: 'acme' }).map((d) => d.type).sort()).toEqual(['host/counter', 'host/meta']);
        LiteGraph.declareNodeMeta('host/counter', 'acme', undefined);
        expect(LiteGraph.getNodeDefinition('host/counter').meta).toEqual({});
    });

    test('ports come from def.inputs/outputs without constructing a node; others are probed once', () => {
        const before = DeclaredSlots.built;
        expect(LiteGraph.getNodeSlots('host/declared')).toMatchObject({ declared: true, inputs: [{ name: 'x', type: 'number' }], outputs: [{ name: 'y', type: 'number' }] });
        expect(DeclaredSlots.built).toBe(before + 1); // only for default properties
        const slots = LiteGraph.getNodeSlots('host/meta');
        expect(slots).toMatchObject({ declared: false, inputs: [{ name: 'a', type: 'number' }], outputs: [{ name: 'b', type: 'string' }], properties: { speed: 2 } });
        expect(LiteGraph.getNodeSlots('host/meta')).toBe(slots);
        expect(LiteGraph.getNodeSlots('never/registered')).toBeNull();
    });

    test('_propertiesForSerialization keeps transient state out of saved properties', () => {
        class Transient {
            constructor() { this.addProperty('saved', 1); this.addProperty('cache', 'big'); }
            _propertiesForSerialization() { const { cache, ...rest } = this.properties; return rest; }
        }
        LiteGraph.registerNodeType('host/transient', Transient);
        const graph = new LGraph();
        const node = make(graph, 'transient');
        expect(node.serialize().properties).toEqual({ saved: 1 });
        expect(node.properties.cache).toBe('big');
    });
});

describe('B2 capability probes', () => {
    test('built-ins are registered; the runtime set is unchanged', () => {
        const names = LiteGraph.listCapabilities().map((c) => c.name);
        expect(names).toEqual(expect.arrayContaining(['browser', 'node', 'sys', 'dom', 'webgl', 'audio', 'midi', 'network']));
        expect(LiteGraph.getRuntimeCapabilities().has('network')).toBe(true);
        // unregistered names are not checked, as before
        expect(LiteGraph.getMissingCapabilities('host/xr')).toEqual([]);
        expect(LiteGraph.isNodeTypeSupported('host/xr')).toBe(true);
    });

    test('a host xr probe that returns false hides xr nodes under supportedOnly and gives one info issue per graph', () => {
        let available = false;
        track(LiteGraph.registerCapability('xr', { probe: () => available, description: 'WebXR' }));
        expect(LiteGraph.listNodeDefinitions({ supportedOnly: true }).map((d) => d.type)).not.toContain('host/xr');
        expect(LiteGraph.getMissingCapabilities('host/xr')).toEqual(['xr']);
        const graph = new LGraph();
        const a = make(graph, 'xr'); make(graph, 'xr');
        const { inner } = nested(graph, 'xr');
        const issues = graph.checkCapabilities();
        expect(issues).toHaveLength(1);
        expect(issues[0]).toMatchObject({ code: 'missing-capability', severity: 'info', capability: 'xr', node: a });
        expect(issues[0].nodes).toHaveLength(3);
        expect(issues[0].paths).toContain(inner.getPath());
        available = true;
        expect(graph.checkCapabilities()).toEqual([]);
        expect(LiteGraph.listNodeDefinitions({ supportedOnly: true }).map((d) => d.type)).toContain('host/xr');
    });

    test('a probe that throws counts as missing; the disposer restores the previous registration', () => {
        const dispose = LiteGraph.registerCapability('network', { probe: () => { throw new Error('offline'); } });
        expect(LiteGraph.getRuntimeCapabilities().has('network')).toBe(false);
        dispose();
        expect(LiteGraph.getRuntimeCapabilities().has('network')).toBe(true);
        expect(LiteGraph.capabilities.get('network').builtin).toBe(true);
        expect(() => LiteGraph.registerCapability('x', {})).toThrow(TypeError);
    });
});
