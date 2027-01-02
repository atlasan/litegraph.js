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
    {
        id: 'stop-and-look',
        file: 'features/stop-and-look.json',
        title: 'Stop at a node and look',
        description: 'An average that starts as Infinity: set a breakpoint, see what the node was given, go on step by step, and stop only when the value is wrong.',
        category: 'editor-lessons', profile: 'dataflow', flow: 'mixed', level: 'basic',
        tags: ['debugger', 'breakpoints', 'watch', 'step'],
        packs: ['basic', 'math', 'events'],
        guide: {
            steps: [
                'Select “Average sale” and press F9: a red dot marks the breakpoint. Press Play.',
                'The graph stops and the Trace panel shows the values of that moment: A is 120, B is 0, so the result is Infinity. ◀ and ▶ walk through what ran.',
                'Press ⇆ in the panel to reach the buttons and click “Add a sale” twice while it is stopped. The clicks wait, each as two runs: the button itself, then its event. Step runs the next one, Continue runs them all.',
                'Press Edit at the breakpoint and choose Only if input B, Compare is below, With 1. Press Continue: now it stops only when the count is wrong. Press “Start over” to see it.',
                'Right-click the output of “Average sale” → Watch values keeps its last values in the panel. F9 on the node removes the breakpoint.',
            ],
            expected: 'The average is Infinity until the first sale, then 120, 60, 40. With the condition set, the graph runs freely once there is a sale.',
            extensions: ['litegraph.flow_debugger', 'litegraph.execution_trace'],
        },
        build(b) {
            const sale = b.node('widget/button', b.at(0, 0), { title: 'Add a sale', props: { text: 'Add a sale', font_size: 18 }, size: [150, 50], role: 'input' });
            const again = b.node('widget/button', b.at(0, 160), { title: 'Start over', props: { text: 'Start over', font_size: 18 }, size: [150, 50], role: 'input' });
            const count = b.node('events/counter', b.at(1, 40), { title: 'Sales', role: 'state' });
            b.link(sale, 0, count, 'inc');
            b.link(again, 0, count, 'reset');
            const total = b.node('basic/const', b.at(2, 0), { title: 'Total', props: { value: 120, precision: 0 }, role: 'input' });
            const average = b.node('math/operation', b.at(3, 40), { title: 'Average sale', props: { OP: '/' }, role: 'logic' });
            b.link(total, 0, average, 'A');
            b.link(count, 'num', average, 'B');
            const shown = b.node('basic/watch', b.at(4, 40), { title: 'Average', role: 'output' });
            b.link(average, 0, shown, 0);

            b.note('Stop at a node and look. Select “Average sale”, press F9 and press Play: the graph stops there and the Trace panel shows why the average is Infinity. Step runs one step or one waiting click, Continue goes on.');
            b.section('1 · Sales', [sale, again, count], { role: 'event' });
            b.section('2 · Average', [total, average], { role: 'logic' });
            b.section('3 · Result', [shown], { role: 'output' });
        },
    },
];
