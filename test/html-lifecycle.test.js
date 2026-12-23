import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { CallbackHandler } from '../src/callbackhandler.js';
import '../src/nodes/html.js';

let dom, graphs;
beforeAll(async () => { LiteGraph.initialize(); await LiteGraph.LibraryManager.ready; });
beforeEach(() => {
    dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    graphs = [];
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => {
    for (const graph of graphs) graph.clear();
    dom.window.close(); delete globalThis.window; delete globalThis.document;
    jest.restoreAllMocks();
});
function attachedGraph() {
    const graph = new LGraph(); graphs.push(graph);
    // Rendering is outside this DOM lifecycle fixture; use the canvas host contract.
    const element = document.createElement('canvas'); document.querySelector('main').appendChild(element);
    const canvas = { canvas: element, graph, ds: { scale: 1 }, selected_nodes: {}, convertOffsetToCanvas: (pos) => pos };
    const callbacks = new CallbackHandler(canvas);
    canvas.registerCallbackHandler = callbacks.registerCallbackHandler.bind(callbacks);
    canvas.unregisterCallbackHandler = callbacks.unregisterCallbackHandler.bind(callbacks);
    canvas.processCallbackHandlers = callbacks.processCallbackHandlers.bind(callbacks);
    graph.list_of_graphcanvas = [canvas];
    return { graph, canvas, callbacks };
}
const handlerCount = (callbacks) => Object.values(callbacks._lists).reduce((sum, entry) => sum + entry.handlers.length, 0);

test.each(['html/node_html', 'html/json_viewer'])('%s releases overlays and canvas handlers through repeated removal', (type) => {
    const { graph, callbacks } = attachedGraph();
    for (let i = 0; i < 3; i++) {
        const node = LiteGraph.createNode(type); graph.add(node); node.onExecute();
        expect(document.querySelectorAll('.lg-html-element')).toHaveLength(1);
        expect(handlerCount(callbacks)).toBe(2);
        graph.remove(node);
        expect(document.querySelectorAll('.lg-html-element')).toHaveLength(0);
        expect(handlerCount(callbacks)).toBe(0);
    }
});

test('a removed HTML node recreates its content and bindings on a different canvas', () => {
    const first = attachedGraph(); const second = attachedGraph();
    const node = LiteGraph.createNode('html/node_html');
    first.graph.add(node); node.setProperty('html', '<strong>Restored content</strong>'); node.onExecute();
    const oldElement = node._el;
    first.graph.remove(node); second.graph.add(node); node.onExecute();
    expect(node._el).not.toBe(oldElement);
    expect(node._el.isConnected).toBe(true);
    expect(node._el_cont.textContent).toBe('Restored content');
    expect(handlerCount(first.callbacks)).toBe(0);
    expect(handlerCount(second.callbacks)).toBe(2);
});

test('nested subgraph navigation restores the original HTML display style', () => {
    const { graph, canvas } = attachedGraph();
    const node = LiteGraph.createNode('html/node_html'); graph.add(node); node.onExecute();
    node._el.style.display = 'flex';
    canvas.processCallbackHandlers('onOpenSubgraph', {}, new LGraph(), graph);
    expect(node._el.style.display).toBe('none');
    canvas.processCallbackHandlers('onOpenSubgraph', {}, new LGraph(), graph);
    canvas.processCallbackHandlers('onCloseSubgraph', {}, graph);
    expect(node._el.style.display).toBe('flex');
});

test('HTML overlays retain a visible content area and align below scaled slots', () => {
    const { graph, canvas } = attachedGraph();
    const node = LiteGraph.createNode('html/node_html'); graph.add(node); node.onExecute();
    expect(parseFloat(node._el.style.height)).toBeGreaterThan(0);
    node.pos = [100, 80]; canvas.ds.scale = 0.5;
    canvas.convertOffsetToCanvas = (pos) => [pos[0] * 0.5, pos[1] * 0.5];
    node.htmlRefreshElement();
    expect(node._el.style.top).toBe('55px');
    expect(node._el.style.left).toBe('50px');
    expect(node._el.style.height).toBe('50px');
});

test.each(['html/event_listener', 'html/event_listener_remove', 'html/create_element', 'html/append_child', 'html/remove_element', 'html/apply_element_css'])('B11: %s starts in ON_EVENT mode', (type) => {
    expect(LiteGraph.ON_ACTION).toBeUndefined();
    expect(LiteGraph.createNode(type).mode).toBe(LiteGraph.ON_EVENT);
});

test('create_element keeps content, class and ID independent', () => {
    const node = LiteGraph.createNode('html/create_element');
    Object.assign(node.properties, { type: 'div', content: '<b>Hello</b>', id: 'demo', class: 'tile' });
    node.onAction();
    const element = node.getOutputData(0);
    expect([element.tagName, element.innerHTML, element.id, element.className])
        .toEqual(['DIV', '<b>Hello</b>', 'demo', 'tile']);
});

test('an unchanged HTML preview preserves DOM state and hides when collapsed', () => {
    const { graph } = attachedGraph();
    const node = graph.add(LiteGraph.createNode('html/node_html'));
    node.setProperty('html', '<input value="initial">');
    const element = node.getOutputData(0);
    const input = element.querySelector('input');
    input.value = 'edited';
    const listener = jest.fn();
    input.addEventListener('change', listener);
    node.onExecute();
    expect(element.querySelector('input')).toBe(input);
    expect(input.value).toBe('edited');
    input.dispatchEvent(new window.Event('change'));
    expect(listener).toHaveBeenCalledTimes(1);

    node.flags.collapsed = true;
    node.onExecute();
    expect(node._el.style.display).toBe('none');
    node.flags.collapsed = false;
    node.onExecute();
    expect(node._el.style.display).toBe('');
});

test('JSON Viewer displays literal keys and values, tracks cycles, and leaves getters untouched', () => {
    const { graph } = attachedGraph();
    const node = graph.add(LiteGraph.createNode('html/json_viewer'));
    const getter = jest.fn(() => 'hidden');
    const shared = { count: 1 };
    const value = { '<img>': '<b>literal</b> & $&', first: shared, second: shared };
    value.self = value;
    Object.defineProperty(value, 'accessor', { enumerable: true, get: getter });
    jest.spyOn(node, 'getInputData').mockReturnValue(value);
    node.onExecute();
    const preview = node._el_cont;
    expect(preview.textContent).toContain('<img>');
    expect(preview.textContent).toContain('<b>literal</b> & $&');
    expect(preview.querySelector('img, b')).toBeNull();
    expect(preview.textContent.split('[OBJ_CYCLE]')).toHaveLength(2);
    expect(preview.textContent.match(/count/g)).toHaveLength(2);
    expect(preview.textContent).toContain('[ACCESSOR]');
    expect(getter).not.toHaveBeenCalled();
    const toggle = preview.querySelector('.json__toggle');
    toggle.checked = true;
    node.onExecute();
    expect(preview.querySelector('.json__toggle')).toBe(toggle);
    expect(toggle.checked).toBe(true);
});

test('listener handles are independent, deduplicated per node, and cleaned up on removal', () => {
    const { graph } = attachedGraph();
    const element = document.createElement('button');
    const attach = node => {
        jest.spyOn(node, 'getInputData').mockReturnValue(element);
        node.setProperty('eventType', 'click');
        node.onAction('add_listener');
        return node;
    };
    const first = attach(graph.add(LiteGraph.createNode('html/event_listener')));
    const second = attach(graph.add(LiteGraph.createNode('html/event_listener')));
    expect(first.widgets.some(widget => widget.name === 'eventType')).toBe(true);
    const firstEvent = jest.spyOn(first, 'triggerSlot').mockImplementation(() => {});
    const secondEvent = jest.spyOn(second, 'triggerSlot').mockImplementation(() => {});
    const handle = first.getOutputData(0);
    first.onAction('add_listener');
    expect(first.getOutputData(0)).toBe(handle);
    expect(Object.keys(handle)).toEqual(['element', 'function', 'event']);
    expect(second.getOutputData(4)).toEqual(['click']);
    expect(element.attributes['data-listeners']).toBeUndefined();
    const click = new window.Event('click');
    element.dispatchEvent(click);
    expect(first.getOutputData(2)).toBe(click);
    expect(second.getOutputData(3)).toBe(click);
    expect(firstEvent.mock.calls).toEqual([[1]]);
    expect(secondEvent.mock.calls).toEqual([[1]]);

    const remove = graph.add(LiteGraph.createNode('html/event_listener_remove'));
    jest.spyOn(remove, 'getInputData').mockReturnValue({ ...handle });
    remove.onAction('remove_listener');
    expect(remove.getOutputData(0)).toBe(true);
    expect(first.getOutputData(0)).toBeNull();
    element.dispatchEvent(new window.Event('click'));
    expect(firstEvent).toHaveBeenCalledTimes(1);
    expect(secondEvent).toHaveBeenCalledTimes(2);
    graph.remove(second);
    element.dispatchEvent(new window.Event('click'));
    expect(secondEvent).toHaveBeenCalledTimes(2);
});

test('HTML mutations report the actual outcome and CSS accepts custom properties', () => {
    const node = type => LiteGraph.createNode('html/' + type);
    const create = node('create_element');
    create.setProperty('type', 'invalid tag');
    expect(() => create.onAction('create')).not.toThrow();
    expect(create.getOutputData(0)).toBeNull();

    const parent = document.querySelector('main');
    const child = document.createElement('div');
    const append = node('append_child');
    jest.spyOn(append, 'getInputData').mockImplementation(slot => [parent, child][slot]);
    append.onAction('add');
    expect(append.getOutputData(0)).toBe(true);
    jest.spyOn(append, 'getInputData').mockImplementation(slot => [child, parent][slot]);
    append.onAction('add');
    expect(append.getOutputData(0)).toBe(false);

    const style = node('apply_element_css');
    jest.spyOn(style, 'getInputData').mockReturnValue(child);
    style.setProperty('cssProperty', '--tone');
    style.setProperty('cssValue', 'teal');
    style.onAction('apply');
    expect(child.style.getPropertyValue('--tone')).toBe('teal');
    expect(style.getOutputData(0)).toBe('teal');

    const remove = node('remove_element');
    jest.spyOn(remove, 'getInputData').mockReturnValue(child);
    remove.onAction('remove');
    expect(remove.getOutputData(0)).toBe(true);
    remove.onAction('remove');
    expect(remove.getOutputData(0)).toBe(false);
    expect(child.parentNode).toBeNull();
});

test('HTML value nodes read and write checked controls without replacing their value attributes', () => {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = 'label';
    const get = LiteGraph.createNode('html/element_value');
    const set = LiteGraph.createNode('html/element_value_set');
    jest.spyOn(get, 'getInputData').mockReturnValue(input);
    jest.spyOn(set, 'getInputData').mockReturnValue(input);
    get.onExecute();
    expect(get.getOutputData(0)).toBe(false);
    set.setProperty('value', true);
    set.onExecute();
    get.onExecute();
    expect(get.getOutputData(0)).toBe(true);
    expect(input.value).toBe('label');
    input.type = 'file';
    input.value = '';
    expect(() => set.onExecute()).not.toThrow();
    expect(set.getOutputData(0)).toBe(false);
});
