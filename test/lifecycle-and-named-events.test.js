import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { NamedEvents } from '../src/namedevents.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';
import '../src/nodes/math.js';

const TYPES = ['on_start', 'on_tick', 'on_stop', 'on_pause', 'on_resume', 'custom_event', 'call_event', 'dispatcher', 'bind_event'].map((name) => `events/${name}`);
const MODELS = ['legacy', 'event', 'ancestors', 'step', 'strict'];

class Probe {
    constructor() {
        this.addInput('event', LiteGraph.ACTION);
        this.addInput('value', 0);
        this.seen = [];
    }
    onAction(_action, param) { this.seen.push([param, this.getInputData(1) ?? null]); }
}

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerNodeType('test/probe', Probe);
});
beforeEach(() => { for (const level of ['log', 'info', 'debug', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

const make = (graph, type, properties = {}) => {
    const node = graph.add(LiteGraph.createNode(type.includes('/') ? type : `events/${type}`));
    for (const [name, value] of Object.entries(properties)) node.setProperty(name, value);
    return node;
};
const probe = (source, valueSlot) => {
    const node = make(source.graph, 'test/probe');
    source.connect(0, node, 0);
    if (valueSlot !== undefined) source.connect(valueSlot, node, 1);
    return node;
};
const hosted = (model) => {
    const graph = new LGraph();
    if (model) graph.setExecutionModel(model);
    let now = 1000;
    graph.setClock({ now: () => now });
    return { graph, wait: (ms) => { now += ms; } };
};
const inside = (graph) => {
    const node = graph.add(LiteGraph.createNode('graph/subgraph'));
    return node.subgraph;
};
const drops = (graph) => {
    const seen = [];
    graph.events.on('event-dropped', ({ detail }) => seen.push(detail.reason));
    return seen;
};

test('the definitions match the nodes', () => {
    for (const type of TYPES) expect([type, LiteGraph.checkNodeDefinition(type)]).toEqual([type, []]);
});

describe.each(MODELS)('under %s', (model) => {
    test('a graph fires its lifecycle, inside subgraphs too', () => {
        const { graph } = hosted(model);
        const inner = inside(graph);
        const seen = {};
        for (const [where, target] of [['outer', graph], ['inner', inner]]) {
            for (const type of ['on_start', 'on_tick', 'on_stop', 'on_pause', 'on_resume']) seen[`${where} ${type}`] = probe(make(target, type)).seen;
        }
        graph.start(0, { manual: true });
        graph.step({ dt: 0.5 });
        graph.step({ dt: 0.25 });
        graph.pause();
        graph.resume();
        graph.stop();
        for (const where of ['outer', 'inner']) {
            expect(seen[`${where} on_start`]).toHaveLength(1);
            expect(seen[`${where} on_tick`].map(([dt]) => dt)).toEqual([0.5, 0.25]);
            expect(seen[`${where} on_pause`]).toHaveLength(1);
            expect(seen[`${where} on_resume`]).toHaveLength(1);
            expect(seen[`${where} on_stop`]).toEqual([['stop', null]]);
        }
    });

    test('Call Event runs the event before done, with its values', () => {
        const { graph } = hosted(model);
        const event = make(graph, 'custom_event', { name: 'hit', parameters: 'amount:number, target' });
        const handler = probe(event, 1);
        const call = make(graph, 'call_event', { name: 'hit' });
        expect(call.inputs.map((slot) => [slot.name, slot.type])).toEqual([['call', LiteGraph.ACTION], ['amount', 'number'], ['target', 0]]);
        make(graph, 'basic/const', { value: 5 }).connect(0, call, 1);
        const order = [];
        handler.onAction = () => order.push(event.getOutputData(1));
        probe(call).onAction = (_action, param) => order.push(param);
        graph.start(0, { manual: true });
        graph.step({ dt: 0.1 });
        call.actionDo('call', 'payload');
        expect(order).toEqual([5, 'payload']);
        graph.stop();
    });
});

describe('names', () => {
    test('the nearest graph answers, and an inner graph reaches outwards only', () => {
        const { graph } = hosted();
        const inner = inside(graph);
        const outer = probe(make(graph, 'custom_event', { name: 'hit' })), shared = probe(make(graph, 'custom_event', { name: 'shared' }));
        const own = probe(make(inner, 'custom_event', { name: 'hit' }));
        make(inner, 'custom_event', { name: 'private' });
        expect(inner.callEvent('hit', {}, 1)).toBe(1);
        expect(inner.callEvent('shared', {}, 2)).toBe(1);
        expect(graph.callEvent('private')).toBe(0);
        expect([outer.seen, own.seen, shared.seen].map((seen) => seen.map(([param]) => param))).toEqual([[], [1], [2]]);
        expect(NamedEvents.names(inner)).toEqual(['hit', 'private', 'shared']);
    });

    test('two events of one name both run, in the order they were added; a removed or muted one does not', () => {
        const { graph } = hosted();
        const order = [];
        const events = ['a', 'b', 'c'].map((id) => {
            const event = make(graph, 'custom_event', { name: 'hit' });
            probe(event).onAction = () => order.push(id);
            return event;
        });
        graph.remove(events[0]);
        events[1].mode = LiteGraph.NEVER;
        expect(graph.callEvent('hit')).toBe(2);
        expect(order).toEqual(['c']);
    });

    test('a missing name is reported, and done still fires', () => {
        const { graph } = hosted();
        const call = make(graph, 'call_event', { name: 'nobody' });
        const done = probe(call), reasons = drops(graph);
        call.actionDo('call');
        expect(reasons).toEqual(['no-event']);
        expect(done.seen).toHaveLength(1);
    });

    test('an event that calls itself ends at the depth limit', () => {
        const { graph } = hosted('ancestors');
        const event = make(graph, 'custom_event', { name: 'again' }), call = make(graph, 'call_event', { name: 'again' });
        event.connect(0, call, 0);
        const reasons = drops(graph);
        graph.callEvent('again');
        expect(new Set(reasons)).toEqual(new Set(['max-depth']));
    });
});

describe('parameters', () => {
    test('an edit reaches the callers, and a slot that stays keeps its wire', () => {
        const { graph } = hosted();
        const inner = inside(graph);
        const event = make(graph, 'custom_event', { name: 'hit', parameters: 'a:number, b' });
        const calls = [make(graph, 'call_event', { name: 'hit' }), make(inner, 'call_event', { name: 'hit' })];
        const source = make(graph, 'basic/const', { value: 3 });
        source.connect(0, calls[0], 1);
        const target = probe(event, 1);
        event.setProperty('parameters', ' c:string ,a:number,, a, called');
        expect(event.outputs.map((slot) => slot.name)).toEqual(['called', 'a', 'c']);
        for (const call of calls) expect(call.inputs.map((slot) => slot.name)).toEqual(['call', 'a', 'c', 'called']);
        expect(calls[0].getInputNode(1)).toBe(source);
        expect(target.getInputNode(1)).toBe(event);
    });

    test('a saved graph comes back with its slots, wires and names', () => {
        const { graph } = hosted();
        const event = make(graph, 'custom_event', { name: 'hit', parameters: 'a:number' });
        const target = probe(event, 1);
        make(graph, 'call_event', { name: 'hit' });
        const saved = JSON.parse(JSON.stringify(graph.serialize()));
        const copy = new LGraph();
        copy.configure(saved);
        expect(JSON.parse(JSON.stringify(copy.serialize())).nodes).toEqual(saved.nodes);
        copy.callEvent('hit', { a: 7 });
        expect(copy.getNodeById(target.id).seen).toEqual([[undefined, 7]]);
    });
});

describe('dispatchers', () => {
    const setup = () => {
        const { graph } = hosted();
        const dispatcher = make(graph, 'dispatcher', { name: 'goal', parameters: 'points:number' });
        const order = [];
        const binds = ['sound', 'score'].map((name) => {
            probe(make(graph, 'custom_event', { name, parameters: 'points:number' }), 1).onAction = function () { order.push([name, this.getInputData(1)]); };
            return make(graph, 'bind_event', { dispatcher: 'goal', event: name });
        });
        graph.start(0, { manual: true });
        return { graph, dispatcher, binds, order };
    };

    test('runs what is bound, once each, in binding order, and by name', () => {
        const { graph, dispatcher, binds, order } = setup();
        for (const bind of [binds[1], binds[0], binds[1]]) bind.actionDo('bind');
        expect(dispatcher.getOutputData(1)).toBe(2);
        graph.callEvent('goal', { points: 3 });
        expect(order).toEqual([['score', 3], ['sound', 3]]);
        binds[1].actionDo('unbind');
        dispatcher.actionDo('bind', 'score');
        dispatcher.actionDo('unbind', 'sound');
        graph.callEvent('goal', { points: 1 });
        expect(order.slice(2)).toEqual([['score', 1]]);
        graph.stop();
    });

    test('says when nothing is bound, and forgets its bindings when the graph starts again', () => {
        const { graph, dispatcher, binds } = setup();
        const reasons = drops(graph);
        binds[0].actionDo('bind');
        graph.stop();
        graph.start(0, { manual: true });
        dispatcher.actionDo('call');
        expect(reasons).toEqual(['unbound']);
        expect(dispatcher.serialize().properties).toEqual({ name: 'goal', parameters: 'points:number' });
        graph.stop();
    });

    test('a handler may unbind itself while the events run', () => {
        const { graph, dispatcher, binds, order } = setup();
        for (const bind of binds) bind.actionDo('bind');
        const [sound] = NamedEvents.find(graph, 'sound');
        sound.connect(0, binds[0], 1);
        graph.callEvent('goal');
        expect(order).toHaveLength(2);
        expect(dispatcher.getOutputData(1)).toBe(1);
        graph.stop();
    });

    test('Add handler makes a bound pair in one undo step', () => {
        const { graph } = hosted();
        const dispatcher = make(graph, 'dispatcher', { name: 'goal', parameters: 'points:number' });
        const changes = [];
        graph.events.on('changed', ({ detail }) => changes.push(detail.action));
        const [bind, event] = dispatcher.addHandler();
        expect([bind.properties, event.properties]).toEqual([{ dispatcher: 'goal', event: 'on_goal' }, { name: 'on_goal', parameters: 'points:number' }]);
        expect(event.outputs.map((slot) => slot.name)).toEqual(['called', 'points']);
        expect(changes).toHaveLength(1);
        expect(dispatcher.addHandler()[1].properties.name).toBe('on_goal_2');
    });
});

describe('pause', () => {
    test('holds the steps and the clock; a step by hand still works', () => {
        const { graph, wait } = hosted();
        const tick = make(graph, 'on_tick');
        const events = [];
        for (const type of ['graph-paused', 'graph-resumed']) graph.events.on(type, () => events.push(type));
        expect(graph.pause()).toBe(false);
        graph.start(0, { manual: true });
        wait(1000);
        graph.runStep(1);
        const { globaltime } = graph;
        expect([graph.pause(), graph.pause(), graph.paused]).toEqual([true, false, true]);
        wait(60000);
        expect(graph.step({ dt: 1 })).toBe(true);
        expect(tick.getOutputData(3)).toBe(1);
        graph.runStep(1);
        expect(tick.getOutputData(3)).toBe(2);
        expect(graph.globaltime).toBeCloseTo(globaltime + graph.fixedtime_lapse);
        expect([graph.resume(), graph.resume(), graph.paused]).toEqual([true, false, false]);
        wait(500);
        graph.runStep(1);
        expect(tick.getOutputData(2)).toBeCloseTo(globaltime + graph.fixedtime_lapse + 0.5, 1);
        expect(events).toEqual(['graph-paused', 'graph-resumed']);
        graph.pause();
        graph.stop();
        expect(graph.paused).toBe(false);
    });

    test('the loop of a paused graph does nothing', () => {
        jest.useFakeTimers({ doNotFake: ['performance'] });
        try {
            const graph = new LGraph();
            const tick = probe(make(graph, 'on_tick'));
            graph.start(10);
            jest.advanceTimersByTime(35);
            const before = tick.seen.length;
            expect(before).toBeGreaterThan(0);
            graph.pause();
            jest.advanceTimersByTime(100);
            expect(tick.seen).toHaveLength(before);
            graph.resume();
            jest.advanceTimersByTime(20);
            expect(tick.seen.length).toBeGreaterThan(before);
            graph.stop();
        } finally { jest.useRealTimers(); }
    });

    test('is not taken from a saved document', () => {
        const graph = new LGraph();
        graph.configure({ ...new LGraph().serialize(), _paused: true });
        expect(graph.paused).toBe(false);
    });
});

test('on_stop fires before other nodes let go, and says why', () => {
    const { graph } = hosted();
    const target = probe(make(graph, 'on_stop'));
    let released = false, seen;
    target.onStop = () => { released = true; };
    target.onAction = (_action, reason) => { seen = [reason, released]; };
    graph.start(0, { manual: true });
    graph.stop({ reason: 'error' });
    expect(seen).toEqual(['error', false]);
});
