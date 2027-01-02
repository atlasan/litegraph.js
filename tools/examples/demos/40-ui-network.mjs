// Editor-and-widgets showcases and the network demos. Built by tools/examples/build-examples.mjs.

const buttonOpts = (text, title, font = 18) => ({ title, props: { text, font_size: font }, size: [140, 50], role: 'input' });
const button = (b, pos, text, title, font) => b.node('widget/button', pos, buttonOpts(text, title, font));

export default [
    {
        id: 'features',
        file: 'features.json',
        title: 'Node features gallery',
        description: 'What a node can be: every widget type, custom drawing, flat slots, property editors, one slot of each type, twenty linked slots, and the node states (collapsed, pinned, bypassed, muted).',
        category: 'ui', profile: 'mixed', flow: 'mixed', level: 'basic',
        tags: ['widgets', 'slots', 'shapes', 'states'],
        packs: ['math', 'interface', 'basic'],
        guide: {
            steps: [
                'Try each widget on “Widgets”; the disabled toggle refuses clicks.',
                'Click the two tabs at the top right of “Custom Shapes”, and hover it for its hint.',
                'Double-click “Properties” to edit text, number, boolean, list and object properties in Details.',
                'Drag one of the twenty links between the large nodes to another slot.',
            ],
            expected: 'Each section shows one feature; nothing here needs Play except the bypass example.',
        },
        build(b) {
            const L = b.LiteGraph;
            const widgets = b.node('features/widgets', b.at(0, 30), { title: 'Widgets' });
            const shape = b.node('features/shape', b.at(1, 40), { title: 'Custom Shapes', size: [180, 60] });
            const flat = b.node('features/slots', b.at(1, 210), { title: 'Flat Slots', size: [180, 60] });
            const props = b.node('features/properties_editor', b.at(2, 40), { title: 'Properties', size: [180, 60] });
            const many = b.node('features/many_slots', b.at(3, 40), { title: 'One slot of each type' });

            const big = b.node('features/largeoutput_editor', b.at(0, 430), { title: '20 outputs' });
            const tall = b.node('features/largeinput_editor', b.at(1, 430), { title: '20 inputs' });
            for (let i = 0; i < 20; i++) b.link(big, i, tall, i);

            const value = b.node('basic/const', b.at(2, 500), { title: '−3', props: { value: -3, min: -100 }, role: 'input' });
            const abs = b.node('math/abs', b.at(2, 620), { title: 'Abs (bypassed)', role: 'logic', mode: L.BYPASS });
            b.link(value, 0, abs, 'in');
            const wAbs = b.node('basic/watch', b.at(2, 740), { title: 'Passes −3 through', role: 'output' });
            b.link(abs, 0, wAbs, 0);
            const muted = b.node('math/rand', b.at(3, 490), { title: 'Muted (never runs)', role: 'source', mode: L.NEVER });
            const pinned = b.node('basic/string', b.at(3, 630), {
                title: 'Pinned: cannot move', props: { value: 'pinned' }, role: 'neutral', size: [200, 60], setup: (n) => {
                    n.flags.pinned = true;
                },
            });
            const collapsed = b.node('basic/watch', b.at(3, 760), { title: 'Collapsed', role: 'output', collapsed: true });
            b.link(pinned, 0, collapsed, 0);

            b.note('Node features gallery. Each section shows one thing a node can do. These demo node types live in apps/editor/js/demos.js and are a good starting point for your own nodes.');
            b.section('Widgets', [widgets], { role: 'input' });
            b.section('Drawing and slots', [shape, flat], { role: 'logic' });
            b.section('Properties', [props], { role: 'state' });
            b.section('Slot types and colors', [many], { role: 'event' });
            b.section('Twenty links', [big, tall], { role: 'source' });
            b.section('Node states', [value, abs, wAbs, muted, pinned, collapsed], { role: 'output' });
        },
    },
    {
        id: 'benchmark',
        file: 'benchmark.json',
        title: 'Stress test: 300 live nodes',
        description: 'One clock drives a hundred waves, each at its own speed into a bar: 301 nodes and 300 links updating every frame. Watch the FPS counter while you zoom and pan.',
        category: 'ui', profile: 'realtime', flow: 'realtime', level: 'advanced',
        tags: ['benchmark', 'performance', 'realtime'],
        packs: ['math', 'interface', 'basic'],
        guide: {
            steps: [
                'Press Play and read FPS at the bottom left.',
                'Zoom out: below 60 % the canvas switches to overview shapes and gets faster.',
                'Select everything (Ctrl+A) and drag: all 300 nodes move together.',
            ],
            expected: 'The waves ripple across the grid; the FPS stays smooth on a typical laptop.',
        },
        build(b) {
            const time = b.node('basic/time', [0, 0], { title: 'Clock', role: 'source' });
            const cells = [];
            const cols = 10, rows = 10;
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const i = r * cols + c, x = 220 + c * 310, y = r * 200;
                    const factor = +(0.4 + i * 0.023).toFixed(3);
                    const scale = b.node('math/scale', [x, y], { title: `× ${factor}`, props: { factor }, role: 'logic', size: [120, 30] });
                    b.link(time, 'in sec', scale, 0);
                    const wave = b.node('math/trigonometry', [x, y + 110], { title: `wave ${i + 1}`, props: { amplitude: 0.5, offset: 0.5 }, role: 'logic', size: [120, 30] });
                    b.link(scale, 0, wave, 'v');
                    const bar = b.node('widget/progress', [x + 160, y + 55], { title: `bar ${i + 1}`, role: 'output', size: [110, 30] });
                    b.link(wave, 0, bar, 0);
                    cells.push(wave, scale, bar);
                }
            }
            b.note('Stress test. 300 nodes, all updated every frame from one clock. Press Play and watch the FPS counter at the bottom left while you zoom and pan.');
            b.section('A hundred waves', cells, { role: 'logic' });
        },
    },
    {
        id: 'html-nodes',
        file: 'html_nodes_simple.JSON',
        title: 'Page builder: HTML nodes',
        description: 'Nodes that change the page around the editor: create a floating card and add it to the page, paint it with a color from a list, and remove it again.',
        category: 'ui', profile: 'mixed', flow: 'mixed', level: 'intermediate',
        tags: ['html', 'dom', 'css'],
        packs: ['basic', 'html', 'events', 'interface'],
        guide: {
            steps: [
                'Press Play, then click Create card: a card appears at the bottom left of the page.',
                'Pick a color and click Paint: the card’s background changes.',
                'Click Remove card to take it off the page again.',
            ],
            expected: 'The Watches show what each step returned: the element, true for a successful paint or removal.',
        },
        build(b) {
            const create = button(b, b.at(0, 20), 'Create card', 'Create');
            const seq = b.node('events/sequence', b.at(1, 20), { role: 'event' });
            b.link(create, 0, seq, 0);
            // the card's HTML is the content property (Details → Properties); content is trusted HTML
            const make = b.node('html/create_element', b.at(2, 20), {
                title: 'Create a card', role: 'io',
                props: { type: 'div', id: 'lg-demo-card', content: '<div style="position:fixed;left:24px;bottom:24px;z-index:50;padding:14px 20px;border-radius:12px;background:#2b4a6b;color:#fff;font:16px system-ui,sans-serif;box-shadow:0 6px 18px #0009">Hello from the graph 👋</div>' },
            });
            b.link(seq, 0, make, 'create');
            const bodySel = b.node('basic/string', b.at(1, 240), { title: 'Parent selector', props: { value: 'body' }, role: 'input', size: [150, 60] });
            const body = b.node('html/dom_selector', b.at(2, 240), { title: 'Find the page body', role: 'io' });
            b.link(bodySel, 0, body, 'selector');
            const append = b.node('html/append_child', b.at(3, 100), { title: 'Add to page', role: 'io' });
            b.link(body, 0, append, 'parent');
            b.link(make, 0, append, 'child');
            b.link(seq, 1, append, 'add');
            const wAppend = b.node('basic/watch', b.at(4, 100), { title: 'Added?', role: 'output' });
            b.link(append, 0, wAppend, 0);

            const cardSel = b.node('basic/string', b.at(0, 420), { title: 'Card selector', props: { value: '#lg-demo-card > div' }, role: 'input', size: [200, 60] });
            const card = b.node('html/dom_selector', b.at(1, 420), { title: 'Find the card', role: 'io' });
            b.link(cardSel, 0, card, 'selector');
            const color = b.node('widget/combo', b.at(0, 530), { title: 'Color', props: { values: '#2b4a6b;tomato;goldenrod;teal;rebeccapurple', value: 'tomato' }, role: 'input', size: [180, 60] });
            const paintBtn = button(b, b.at(0, 650), 'Paint', 'Paint');
            const paint = b.node('html/apply_element_css', b.at(2, 480), { title: 'Set background', props: { cssProperty: 'background' }, role: 'io' });
            b.link(card, 0, paint, 'element');
            b.link(paintBtn, 0, paint, 'apply');
            b.link(color, 0, paint, 'cssValue');
            const wPaint = b.node('basic/watch', b.at(4, 480), { title: 'Painted?', role: 'output' });
            b.link(paint, 0, wPaint, 0);

            const outerSel = b.node('basic/string', b.at(0, 830), { title: 'Card id', props: { value: '#lg-demo-card' }, role: 'input', size: [180, 60] });
            const outer = b.node('html/dom_selector', b.at(1, 830), { title: 'Find the card', role: 'io' });
            b.link(outerSel, 0, outer, 'selector');
            const removeBtn = button(b, b.at(1, 940), 'Remove card', 'Remove');
            const remove = b.node('html/remove_element', b.at(2, 870), { title: 'Remove it', role: 'io' });
            b.link(outer, 0, remove, 'element');
            b.link(removeBtn, 0, remove, 'remove');
            const wRemove = b.node('basic/watch', b.at(4, 870), { title: 'Removed?', role: 'output' });
            b.link(remove, 0, wRemove, 0);

            b.note('Page builder. HTML nodes reach outside the canvas: they find elements with CSS selectors, create new ones and change their style. Content is trusted HTML, so only load graphs like this from sources you trust. Press Play, then use the buttons from top to bottom.');
            b.section('1 · Create and add a card', [create, seq, make, bodySel, body, append, wAppend], { role: 'io' });
            b.section('2 · Paint it', [cardSel, card, color, paintBtn, paint, wPaint], { role: 'input' });
            b.section('3 · Remove it', [outerSel, outer, removeBtn, remove, wRemove], { role: 'state' });
        },
    },
    {
        id: 'websocket-client',
        file: 'websocket/messenger.json',
        title: 'WebSocket messenger',
        description: 'A WebSocket client that sends a message on click and the elapsed seconds whenever they change, and counts and shows what the server sends back.',
        category: 'network', profile: 'reactive', flow: 'reactive', level: 'intermediate', needs: ['network'],
        tags: ['websocket', 'network', 'events'],
        packs: ['events', 'basic', 'math', 'network', 'interface'],
        guide: {
            steps: [
                'Start a WebSocket echo server on ws://127.0.0.1:8080 (or change the url property of WS Client).',
                'Press Play: the client connects and sends the whole seconds whenever they change.',
                'Click Send hello: the message goes out; an echo server sends it back and Received goes up.',
            ],
            expected: 'Without a server the client logs a connection error every few seconds and retries.',
            settings: ['WS Client → url, auto_send_input, only_send_changes, auto_reconnect'],
        },
        build(b) {
            const send = b.node('widget/button', b.at(0, 20), { title: 'Send hello', props: { text: 'Send hello', font_size: 18, message: 'hello from LiteGraph' }, size: [150, 50], role: 'input' });
            const time = b.node('basic/time', b.at(0, 160), { title: 'Time', role: 'source' });
            const secs = b.node('math/floor', b.at(1, 170), { title: 'whole seconds', role: 'logic' });
            b.link(time, 'in sec', secs, 'in');
            const ws = b.node('network/websocket', b.at(2, 40), {
                title: 'WS Client', role: 'io',
                props: { url: 'ws://127.0.0.1:8080', auto_send_input: true, only_send_changes: true, auto_reconnect: true, reconnectInterval: 3000 },
            });
            b.link(send, 0, ws, 'msg_w_data');
            b.link(secs, 0, ws, 'DATA_1');
            const seq = b.node('events/sequence', b.at(3, 40), { role: 'event' });
            b.link(ws, 'onReceived', seq, 0);
            const received = b.node('events/counter', b.at(4, -40), { title: 'Received', role: 'state' });
            b.link(seq, 0, received, 'inc');
            const last = b.node('basic/watch', b.at(4, 120), { title: 'Last message', props: { display: 'auto' }, role: 'output', size: [240, 50] });
            b.trigger(seq, 1, last);
            b.link(ws, 'dataRec', last, 0);
            const wCount = b.node('basic/watch', b.at(5, -40), { title: 'Received', role: 'output' });
            b.link(received, 'num', wCount, 0);
            const wSecs = b.node('basic/watch', b.at(1, 300), { title: 'Seconds sent', role: 'output' });
            b.link(secs, 0, wSecs, 0);

            b.note('WebSocket messenger. The client connects to the url in its properties when the graph runs. Data inputs are sent when they change (auto_send_input); the action input sends the event’s message. Needs a WebSocket server: an echo server on ws://127.0.0.1:8080 works.');
            b.section('Send', [send, time, secs, wSecs], { role: 'input' });
            b.section('Client', [ws], { role: 'io' });
            b.section('Receive', [seq, received, last, wCount], { role: 'output' });
        },
    },
    {
        id: 'cdn-libraries',
        file: 'cdn_libraries/test_load.JSON',
        title: 'Load a library from a CDN',
        description: 'Search cdnjs for a library by name and look at the results, then load its module into the page; counters show whether loading succeeded.',
        category: 'network', profile: 'mixed', flow: 'mixed', level: 'intermediate', needs: ['network'],
        tags: ['libraries', 'cdn', 'network'],
        packs: ['events', 'libraries', 'basic', 'interface'],
        guide: {
            steps: [
                'Click Search: cdnjs is asked for “three.js”; the Watches show the first result and all results.',
                'Click Load: the module is imported from the CDN; Ready or Errors goes up.',
                'Change the name property of CDN Search to look for another library.',
            ],
            expected: 'Needs the internet. Loaded libraries are listed by the Library Manager.',
        },
        build(b) {
            const searchBtn = button(b, b.at(0, 20), 'Search', 'Search');
            const search = b.node('libraries/search_CDN_lib', b.at(1, 20), { title: 'CDN Search', props: { name: 'three.js' }, role: 'io' });
            b.link(searchBtn, 0, search, 'search');
            const results = b.node('basic/watch', b.at(2, 20), { title: 'All results', props: { display: 'auto' }, role: 'output', size: [260, 60] });
            b.trigger(search, 'ready', results);
            b.link(search, 'results', results, 0);
            const first = b.node('basic/watch', b.at(2, 140), { title: 'First match', role: 'output', size: [200, 40] });
            b.link(search, 'first name', first, 0);
            const failed = b.node('events/counter', b.at(2, 240), { title: 'Search errors', role: 'state' });
            b.link(search, 'error', failed, 'inc');

            const loadBtn = button(b, b.at(0, 520), 'Load', 'Load');
            const load = b.node('libraries/load', b.at(1, 520), {
                title: 'Lib Load', role: 'io',
                props: { name: 'three.js', type: 'module', module: true, url: 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.166.1/three.module.js' },
            });
            b.link(loadBtn, 0, load, 'load');
            const ready = b.node('events/counter', b.at(2, 500), { title: 'Ready', role: 'state' });
            const errors = b.node('events/counter', b.at(2, 650), { title: 'Errors', role: 'state' });
            b.link(load, 'ready', ready, 'inc');
            b.link(load, 'error', errors, 'inc');
            const wReady = b.node('basic/watch', b.at(3, 520), { title: 'Ready', role: 'output' });
            const wErrors = b.node('basic/watch', b.at(3, 670), { title: 'Errors', role: 'output' });
            b.link(ready, 'num', wReady, 0);
            b.link(errors, 'num', wErrors, 0);

            b.note('Load a library from a CDN. The Libraries pack can search cdnjs and import a module at run time, so a graph can bring its own dependencies. Needs the internet; the page loads code from the CDN only when you click Load.');
            b.section('1 · Search', [searchBtn, search, results, first, failed], { role: 'io' });
            b.section('2 · Load', [loadBtn, load, ready, errors, wReady, wErrors], { role: 'state' });
        },
    },
];
