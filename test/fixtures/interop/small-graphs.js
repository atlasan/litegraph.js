// One small graph per writable format, for checks that every format must pass. `wires`: how many there are.
const quote = (value) => JSON.stringify(value).replaceAll('"', 'œ');
const from = { dataType: 'ChatInput', id: 'ChatInput-aaaaa', name: 'message', output_types: ['Message'] };
const to = { fieldName: 'input_value', id: 'Model-bbbbb', inputTypes: ['Message'], type: 'str' };
const flowiseNode = (id, label, x, data) => ({ id, type: 'customNode', position: { x, y: 0 }, positionAbsolute: { x, y: 0 }, width: 300, height: 200,
    data: { id, label, name: id.replace(/_\d+$/, ''), inputParams: [], inputAnchors: [], inputs: {}, outputAnchors: [{ id: `${id}-output-${label}-Tool`, name: label, label, type: 'Tool | Base' }], outputs: {}, ...data } });
const drawflowNode = (id, x, inputs, outputs) => ({ id, name: `kind${id}`, data: { text: 'a' }, class: 'box', html: '<b>box</b>', typenode: false, inputs, outputs, pos_x: x, pos_y: 20 });

export const smallGraphs = {
    'node-red': { wires: 1, graph: [
        { id: 't1', type: 'tab', label: 'One' },
        { id: 'a1', type: 'function', z: 't1', name: 'Work', func: 'return msg;', outputs: 1, password: 'pw-1', x: 200, y: 100, wires: [['b1', 'elsewhere']] },
        { id: 'b1', type: 'debug', z: 't1', name: 'Show', x: 400, y: 100, wires: [] }] },
    n8n: { wires: 1, graph: { nodes: [
        { id: 'u1', name: 'Fetch', type: 'n8n-nodes-base.httpRequest', typeVersion: 4, position: [0, 0], parameters: { url: 'https://example.com', apiKey: 'pw-1' } },
        { id: 'u2', name: 'Check', type: 'n8n-nodes-base.if', typeVersion: 2, position: [220, 0], parameters: { value: "={{ $('Fetch').item.json.a }}" } }],
    connections: { Fetch: { main: [[{ node: 'Check', type: 'main', index: 0 }]] } } } },
    'react-flow': { wires: 1, graph: { nodes: [
        { id: '1', type: 'fancy', position: { x: 0, y: 0 }, data: { label: 'Start', apiKey: 'pw-1' } },
        { id: '2', type: 'fancy', position: { x: 300, y: 0 }, data: { label: 'End' } }],
    edges: [{ id: 'e', source: '1', target: '2', sourceHandle: 'right', targetHandle: 'left' }] } },
    langflow: { wires: 1, graph: { id: 'f1', name: 'My flow', data: { viewport: { x: 0, y: 0, zoom: 1 }, nodes: [
        { id: 'ChatInput-aaaaa', type: 'genericNode', position: { x: 0, y: 0 }, data: { id: 'ChatInput-aaaaa', type: 'ChatInput', node: { display_name: 'Chat Input', template: { _type: 'Component', api_key: { type: 'str', show: true, password: true, value: 'pw-1' } }, outputs: [{ name: 'message', display_name: 'Message', types: ['Message'], selected: 'Message' }] } } },
        { id: 'Model-bbbbb', type: 'genericNode', position: { x: 500, y: 10 }, data: { id: 'Model-bbbbb', type: 'Model', node: { display_name: 'Model', template: { input_value: { display_name: 'Input', type: 'str', input_types: ['Message'], show: true, value: '' } }, outputs: [{ name: 'text', types: ['Message'], selected: 'Message' }] } } }],
    edges: [{ source: from.id, target: to.id, sourceHandle: quote(from), targetHandle: quote(to), data: { sourceHandle: from, targetHandle: to }, id: `xy-edge__${from.id}${quote(from)}-${to.id}${quote(to)}` }] } } },
    flowise: { wires: 1, graph: { nodes: [
        flowiseNode('calc_0', 'Calc', 0, { inputs: { apiKey: 'pw-1' } }),
        flowiseNode('agent_0', 'Agent', 600, { inputAnchors: [{ id: 'agent_0-input-tools-Tool', name: 'tools', label: 'Tools', type: 'Tool', list: true }], inputs: { tools: ['{{calc_0.data.instance}}'] } })],
    edges: [{ source: 'calc_0', sourceHandle: 'calc_0-output-Calc-Tool', target: 'agent_0', targetHandle: 'agent_0-input-tools-Tool', type: 'buttonedge', id: 'e1' }] } },
    rete: { wires: 1, graph: { id: 'demo@0.1.0', nodes: {
        1: { id: 1, data: { num: 3, apiKey: 'pw-1' }, inputs: {}, outputs: { num: { connections: [{ node: 3, input: 'a', data: {} }] } }, position: [80, 200], name: 'Number' },
        3: { id: 3, data: {}, inputs: { a: { connections: [{ node: 1, output: 'num', data: {} }] } }, outputs: { sum: { connections: [] } }, position: [500, 240], name: 'Add' } } } },
    drawflow: { wires: 1, graph: { drawflow: { Home: { data: {
        1: { ...drawflowNode(1, 10, {}, { output_1: { connections: [{ node: '2', output: 'input_1' }] } }), data: { apiKey: 'pw-1' } },
        2: drawflowNode(2, 400, { input_1: { connections: [{ node: '1', input: 'output_1' }] } }, {}) } } } } },
    baklava: { wires: 1, graph: { nodes: [
        { type: 'Src', id: 'n_1', name: 'Source', options: [['apiKey', 'pw-1']], state: { k: 1 }, interfaces: [['Out', { id: 'ni_1', value: null }]], position: { x: 0, y: 0 }, width: 200, twoColumn: false, customClasses: '' },
        { type: 'Dst', id: 'n_2', name: 'Target', options: [], state: {}, interfaces: [['In', { id: 'ni_2', value: 5 }], ['Free', { id: 'ni_3', value: 6 }]], position: { x: 300, y: 0 }, width: 200, twoColumn: false, customClasses: '' }],
    connections: [{ id: '7', from: 'ni_1', to: 'ni_2' }], panning: { x: 0, y: 0 }, scaling: 1 } },
    comfyui: { wires: 1, graph: { last_node_id: 2, last_link_id: 5, nodes: [
        { id: 1, type: 'Loader', pos: [0, 0], size: [270, 90], flags: {}, order: 0, mode: 0, inputs: [{ name: 'api_key', type: 'STRING', widget: { name: 'api_key' }, link: null }], outputs: [{ name: 'MODEL', type: 'MODEL', links: [5] }], properties: { 'Node name for S&R': 'Loader' }, widgets_values: ['pw-1'] },
        { id: 2, type: 'Sampler', pos: [400, 0], size: [270, 120], flags: {}, order: 1, mode: 0, inputs: [{ name: 'model', type: 'MODEL', link: 5 }], outputs: [], properties: { 'Node name for S&R': 'Sampler' }, widgets_values: [42, 'fixed'] }],
    links: [[5, 1, 0, 2, 0, 'MODEL']], groups: [], config: {}, extra: {}, version: 0.4 } },
    fbp: { wires: 1, graph: { caseSensitive: false, properties: { name: 'Count' }, inports: {}, outports: {}, groups: [], processes: {
        Read: { component: 'filesystem/ReadFile', metadata: { x: 36, y: 72 } }, Show: { component: 'core/Output', metadata: { x: 252, y: 72 } } },
    connections: [{ src: { process: 'Read', port: 'out' }, tgt: { process: 'Show', port: 'in' } }, { data: 'pw-1', tgt: { process: 'Read', port: 'apikey' } }] } },
    'json-canvas': { wires: 1, graph: { nodes: [
        { id: 'a', type: 'text', text: 'One', x: 0, y: 0, width: 250, height: 120 }, { id: 'b', type: 'text', text: 'Two', x: 400, y: 0, width: 250, height: 120 }],
    edges: [{ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }] } },
    'khr-interactivity': { wires: 1, graph: { types: [{ signature: 'float' }], declarations: [{ op: 'math/Pi' }, { op: 'math/add' }], nodes: [
        { declaration: 0, extras: { apiKey: 'pw-1' } }, { declaration: 1, values: { a: { node: 0, socket: 'value' }, b: { type: 0, value: [2] } } }] } },
};
