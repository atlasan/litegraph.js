// Editor lessons built from code. The older ones are plain files in apps/editor/examples/features/.
// Built by tools/examples/build-examples.mjs.

export default [
    {
        id: 'edit-check-trace',
        file: 'features/edit-check-trace.json',
        title: 'Edit many, find problems, trace a run',
        description: 'Three prices with different settings, a text that is not JSON and a sum: edit the prices together, save a preset, find the broken text and see which node takes the time.',
        category: 'editor-lessons', profile: 'dataflow', flow: 'dataflow', level: 'basic',
        tags: ['selection', 'presets', 'settings', 'problems', 'trace'],
        packs: ['basic', 'math'],
        guide: {
            steps: [
                'Ctrl-drag around the three prices and press Alt+I. “mixed” marks what differs: click it at precision to give all three the first one’s value. Ctrl+Z takes it back in one step.',
                'Right-click a price → Presets → Save as preset…, then apply it to another price.',
                'Press Step, click parse on “Read the settings”, then press Alt+P. The Problems panel says the text is not JSON; its → button leads to the node. Close the text with a }, step and parse again: the entry goes.',
                'Press Alt+T and Record, then Play for a moment. The nodes are listed by time; “Last calls” shows their order.',
                'Open Options → Profiles, save your settings under a name, change some, and switch back.',
            ],
            expected: 'Total is 60 before you edit the prices. Each shared edit and each preset is one undo step, and the Problems panel empties once the text is JSON.',
            extensions: ['litegraph.selection_inspector', 'litegraph.node_presets', 'litegraph.problems', 'litegraph.execution_trace', 'litegraph.settings_profiles'],
        },
        build(b) {
            const price = (row, value, props) => b.node('basic/const', b.at(0, row), { title: `Price ${value}`, props: { value, ...props }, role: 'input' });
            const prices = [price(0, 10, { precision: 0 }), price(120, 20, { precision: 2 }), price(240, 30, { precision: 2, step: 5 })];
            const first = b.node('math/operation', b.at(1, 40), { title: 'First two', props: { OP: '+' }, role: 'logic' });
            const all = b.node('math/operation', b.at(2, 120), { title: 'All three', props: { OP: '+' }, role: 'logic' });
            b.link(prices[0], 0, first, 'A');
            b.link(prices[1], 0, first, 'B');
            b.link(first, 0, all, 'A');
            b.link(prices[2], 0, all, 'B');
            const total = b.node('basic/watch', b.at(3, 120), { title: 'Total', role: 'output' });
            b.link(all, 0, total, 0);

            const text = b.node('basic/string', b.at(0, 420), { title: 'Settings text', props: { value: '{"tax": 1.2' }, role: 'input', size: [200, 60] });
            const parse = b.node('basic/jsonparse', b.at(1, 420), { title: 'Read the settings', role: 'logic' });
            b.link(text, 0, parse, 'json');
            const settings = b.node('basic/watch', b.at(2, 420), { title: 'Settings', role: 'output' });
            b.link(parse, 1, settings, 0);

            b.note('Edit many, find problems, trace a run. Select the prices and press Alt+I to edit them together. Press Step, click parse, then press Alt+P: one text here is broken on purpose. Alt+T records which nodes run and how long they take.');
            b.section('1 · Prices', prices, { role: 'input' });
            b.section('2 · Sum', [first, all], { role: 'logic' });
            b.section('3 · A broken text', [text, parse, settings], { role: 'event' });
            b.section('4 · Result', [total], { role: 'output' });
        },
    },
];
