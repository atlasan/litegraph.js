// Essential-only workflows: each one runs with the "essential" profile, without scripts or
// specialist packs. test/essential-workflows.test.js runs them, saves them and runs them again.

const PEOPLE = JSON.stringify([
    { name: ' Ada ', age: 36, city: 'London' }, { name: 'Bo', age: 12, city: 'Oslo' },
    { name: ' Cleo', age: 18, city: 'Rome' }, { name: 'Dan ', age: 9, city: 'Lima' },
]);

export default [
    {
        id: 'essential-data',
        file: 'essentials/data-processing.json',
        title: 'Data: filter, trim and join',
        description: 'A list of people becomes a sentence: keep the adults, take their names, trim them and join them. Only Essential nodes.',
        category: 'basics', profile: 'mixed', flow: 'mixed', level: 'basic',
        tags: ['essentials', 'list', 'text', 'json'],
        packs: ['basic', 'lists', 'strings'],
        guide: {
            steps: [
                'Press Play or Step. The names of the adults appear in Result.',
                'Change the value on Adults only to 10, or its operator to <, and look at Result again.',
                'Edit the JSON in People. Text that is not JSON marks the node red and keeps the last list.',
            ],
            expected: 'Result shows “2 adults: Ada, Cleo”.',
        },
        build(b) {
            const people = b.node('basic/data', b.at(0, 60), { title: 'People', props: { value: PEOPLE }, role: 'source', size: [220, 40] });
            const adults = b.node('list/filter_by_field', b.at(1, 60), { title: 'Adults only', props: { field: 'age', operator: '>=', value: '18' }, role: 'logic' });
            const names = b.node('list/pluck_field', b.at(2, 60), { title: 'Their names', props: { field: 'name' }, role: 'logic' });
            const count = b.node('basic/length', b.at(2, 220), { title: 'How many', role: 'logic' });
            const trim = b.node('string/trim', b.at(3, 60), { title: 'Remove spaces', role: 'logic' });
            const join = b.node('string/join', b.at(4, 60), { title: 'One text', role: 'logic' });
            const pack = b.node('list/make', b.at(4, 220), { title: 'Values for the text', role: 'logic' });
            const text = b.node('string/format', b.at(5, 60), { title: 'Sentence', props: { template: '{0} adults: {1}' }, role: 'logic', size: [240, 60] });
            const result = b.node('basic/watch', b.at(6, 60), { title: 'Result', role: 'output', size: [240, 40] });
            b.link(people, 0, adults, 'list');
            b.link(adults, 0, names, 'list');
            b.link(adults, 0, count, 0);
            b.link(names, 0, trim, 'text');
            b.link(trim, 0, join, 'list');
            b.link(count, 0, pack, 0);
            b.link(join, 0, pack, 1);
            b.link(pack, 0, text, 'values');
            b.link(text, 0, result, 0);
            b.note('Data processing with Essential nodes. Filter by Field keeps the matching objects, Pluck Field takes one field of each, and Trim and Join turn the names into text. Every node gives a new list: the people stay as they are.');
            b.section('1 · Data', [people], { role: 'source' });
            b.section('2 · Select', [adults, names, count], { role: 'logic' });
            b.section('3 · Text', [trim, join, pack, text], { role: 'logic' });
            b.section('4 · Result', [result], { role: 'output' });
        },
    },
    {
        id: 'essential-automation',
        file: 'essentials/automation.json',
        title: 'Automation: count, act once, reset',
        description: 'A Timer drives a Counter. At five the result is emitted once, and at eight everything resets for the next round. Only Essential nodes.',
        category: 'basics', profile: 'blueprint', flow: 'blueprint', level: 'basic',
        tags: ['essentials', 'events', 'counter', 'once'],
        packs: ['events', 'math', 'logic', 'basic'],
        guide: {
            steps: [
                'Press Play. The Counter goes up with every tick of the Timer.',
                'At 5 the event goes through Once, so Results goes up by one and stays there for 6 and 7.',
                'At 8 the Counter and Once are reset, and the next round starts.',
            ],
            expected: 'Results goes up by one in every round of eight ticks.',
            settings: ['Timer → interval', 'At the threshold? → B', 'End of the round? → B'],
        },
        build(b) {
            const timer = b.node('events/timer', b.at(0, 60), { title: 'Tick', props: { interval: 250 }, role: 'source', size: [160, 40] });
            const order = b.node('events/sequence', b.at(1, 60), { role: 'event' });
            const count = b.node('events/counter', b.at(2, 40), { title: 'Count', role: 'state' });
            const enough = b.node('math/greater_than_or_equal', b.at(3, 40), { title: 'At the threshold?', props: { B: 5 }, role: 'logic' });
            const last = b.node('math/greater_than_or_equal', b.at(3, 260), { title: 'End of the round?', props: { B: 8 }, role: 'logic' });
            const act = b.node('logic/IF', b.at(4, 40), { title: 'Then act', role: 'event' });
            const finish = b.node('logic/IF', b.at(4, 260), { title: 'Then reset', role: 'event' });
            const once = b.node('events/once', b.at(5, 40), { title: 'Only once', role: 'state' });
            const reset = b.node('events/sequence', b.at(5, 260), { role: 'event' });
            const results = b.node('events/counter', b.at(6, 40), { title: 'Results', role: 'output' });
            const watch = b.node('basic/watch', b.at(7, 40), { title: 'Results so far', role: 'output', size: [170, 40] });
            b.link(timer, 0, order, 0);
            b.link(order, 0, count, 'inc');
            b.link(order, 1, act, 'onTrigger');
            b.link(order, 2, finish, 'onTrigger');
            b.link(count, 'num', enough, 'A');
            b.link(count, 'num', last, 'A');
            b.link(enough, 0, act, 'condition');
            b.link(last, 0, finish, 'condition');
            b.link(act, 'true', once, 'in');
            b.link(once, 0, results, 'inc');
            b.link(finish, 'true', reset, 0);
            b.link(reset, 0, count, 'reset');
            b.link(reset, 1, once, 'reset');
            b.link(results, 'num', watch, 0);
            b.note('Automation with Essential nodes. The Sequence runs its outputs in order for every tick: count first, then test the threshold, then test for the end of the round. Once lets only the first event of each round through.');
            b.section('1 · Every tick', [timer, order, count], { role: 'event' });
            b.section('2 · Decide', [enough, last, act, finish], { role: 'logic' });
            b.section('3 · Act once, then reset', [once, reset], { role: 'state' });
            b.section('4 · Result', [results, watch], { role: 'output' });
        },
    },
    {
        id: 'essential-reusable',
        file: 'essentials/reusable-logic.json',
        title: 'Reusable logic: multiply and limit',
        description: 'One subgraph multiplies a number and limits the result to 0 and 100. It is used twice: with its own factor and with a wired one. Only Essential nodes.',
        category: 'basics', profile: 'comfy', flow: 'dataflow', level: 'basic',
        tags: ['essentials', 'subgraph', 'math'],
        packs: ['core', 'math', 'basic'],
        guide: {
            steps: [
                'Press Play or Step. The first copy uses the factor on the node, 3; the second one uses the wired factor.',
                'Change Factor to 50: the second result stops at 100.',
                'Double-click a copy to see the calculation. Both copies share it, and each keeps its own factor.',
            ],
            expected: 'With 12 as the number, the results are 36 and 24.',
        },
        build(b) {
            const L = b.LiteGraph;
            const number = b.node('basic/const', b.at(0, 40), { title: 'Number', props: { value: 12 }, role: 'input' });
            const factor = b.node('basic/const', b.at(0, 240), { title: 'Factor', props: { value: 2 }, role: 'input' });
            const own = b.node('graph/subgraph', b.at(1, 40), {
                title: 'Own factor', role: 'logic', size: [180, 80],
                setup(node) {
                    const inner = node.subgraph;
                    const add = (type, pos, props) => {
                        const child = inner.add(L.createNode(type));
                        child.pos = pos;
                        for (const [key, value] of Object.entries(props)) child.setProperty(key, value);
                        return child;
                    };
                    const value = add('graph/input', [40, 80], { name: 'value', type: 'number' });
                    const times = add('graph/input', [40, 260], { name: 'factor', type: 'number' });
                    const multiply = add('math/multiply', [320, 120], { B: 3 });
                    const clamp = add('math/clamp', [560, 120], { min: 0, max: 100 });
                    const out = add('graph/output', [800, 120], { name: 'result', type: 'number' });
                    value.connect(0, multiply, 0);
                    times.connect(0, multiply, 1);
                    multiply.connect(0, clamp, 0);
                    clamp.connect(0, out, 0);
                },
            });
            // a copy shares the definition: editing one calculation edits both
            const wired = own.clone();
            wired.title = 'Wired factor';
            wired._demoCol = 1; wired._demoDx = 0;
            b.graph.add(wired);
            wired.pos = [0, 240];
            b.nodes.push(wired);
            const first = b.node('basic/watch', b.at(2, 40), { title: '12 × 3', role: 'output', size: [150, 40] });
            const second = b.node('basic/watch', b.at(2, 240), { title: '12 × Factor', role: 'output', size: [150, 40] });
            b.link(number, 0, own, 'value');
            b.link(number, 0, wired, 'value');
            b.link(factor, 0, wired, 'factor');
            b.link(own, 'result', first, 0);
            b.link(wired, 'result', second, 0);
            b.note('Reusable logic with Essential nodes. A subgraph is a graph inside a node: its Input and Output nodes are its slots. Both copies multiply and limit their number; the second one takes its factor from a wire.');
            b.section('1 · Numbers', [number, factor], { role: 'input' });
            b.section('2 · The same calculation', [own, wired], { role: 'logic' });
            b.section('3 · Results', [first, second], { role: 'output' });
        },
    },
];
