// Basics: the first demos in the menu. Each one is a small, complete scenario that reads left to
// right: controls, then logic, then results. Built by tools/examples/build-examples.mjs.

const buttonOpts = (text, title, font = 22) => ({ title, props: { text, font_size: font }, size: [124, 56], role: 'input' });
const button = (b, pos, text, title, font) => b.node('widget/button', pos, buttonOpts(text, title, font));

export default [
    {
        id: 'button-counter',
        file: 'basics/button_counter.json',
        title: 'Counter panel',
        description: 'Buttons drive a Counter; the score, a progress bar toward a goal and a message follow it. Click the buttons, then change Factor and Goal.',
        category: 'basics', profile: 'blueprint', flow: 'blueprint', level: 'basic',
        tags: ['events', 'button', 'counter', 'watch', 'progress'],
        packs: ['interface', 'events', 'math', 'basic'],
        guide: {
            steps: [
                'Press Play, then click +1 a few times. The Counter fires “change”, which refreshes the Score Watch at once.',
                'Raise Factor or lower Goal: the progress bar and the message follow while the graph plays.',
                'Click Reset, then −1: the counter can go below zero, and the bar stays clamped at empty.',
            ],
            expected: 'Score = count × Factor. When Score reaches Goal the message switches to “Goal reached!” and the bar is full.',
        },
        build(b) {
            const [add, sub, reset] = b.column(b.at(0, 0), 96, [['widget/button', buttonOpts('+1', 'Add')], ['widget/button', buttonOpts('−1', 'Remove')], ['widget/button', buttonOpts('Reset', 'Reset', 18)]]);
            const counter = b.node('events/counter', b.at(1, 70), { title: 'Clicks', role: 'state' });
            const factor = b.node('widget/number', b.at(1, 250), { title: 'Factor', props: { value: 5, min: 1, max: 100 }, role: 'input', size: [130, 50] });
            const goal = b.node('widget/number', b.at(1, 360), { title: 'Goal', props: { value: 50, min: 1, max: 1000, step: 5 }, role: 'input', size: [130, 50] });
            b.link(add, 0, counter, 'inc');
            b.link(sub, 0, counter, 'dec');
            b.link(reset, 0, counter, 'reset');

            const score = b.node('math/operation', b.at(2, 70), { title: 'Score = clicks × factor', props: { OP: '*' }, role: 'logic' });
            const ratio = b.node('math/operation', b.at(2, 200), { title: 'Score ÷ goal', props: { OP: '/' }, role: 'logic' });
            const clamp = b.node('math/clamp', b.at(2, 320), { title: 'Keep 0…1', props: { min: 0, max: 1 }, role: 'logic' });
            const reached = b.node('math/condition', b.at(2, 420), { title: 'Score ≥ goal?', props: { OP: '>=' }, role: 'logic' });
            b.link(counter, 'num', score, 'A');
            b.link(factor, 0, score, 'B');
            b.link(score, 0, ratio, 'A');
            b.link(goal, 0, ratio, 'B');
            b.link(ratio, 0, clamp, 'in');
            b.link(score, 0, reached, 'A');
            b.link(goal, 0, reached, 'B');

            const yes = b.node('basic/string', b.at(3, 380), { title: 'When reached', props: { value: 'Goal reached! 🎉' }, role: 'logic', size: [190, 60] });
            const no = b.node('basic/string', b.at(3, 480), { title: 'Otherwise', props: { value: 'Keep clicking…' }, role: 'logic', size: [190, 60] });
            const pick = b.node('math/gate', b.at(4, 420), { title: 'Pick message', role: 'logic' });
            b.link(reached, 'true', pick, 'v');
            b.link(yes, 0, pick, 'A');
            b.link(no, 0, pick, 'B');

            const watch = b.node('basic/watch', b.at(5, 60), { title: 'Score', role: 'output', size: [170, 40] });
            b.trigger(counter, 'change', watch);
            b.link(score, 0, watch, 0);
            const bar = b.node('widget/progress', b.at(5, 180), { title: 'Progress to goal', role: 'output', size: [230, 40] });
            b.link(clamp, 0, bar, 0);
            const message = b.node('widget/text', b.at(5, 400), { title: 'Message', props: { fontsize: 20, color: '#FDA' }, role: 'output', size: [240, 70] });
            b.link(pick, 0, message, 0);

            b.note('Counter panel. Buttons send events to a Counter; everything else follows its count. Press Play, click +1 a few times, then try Factor and Goal. Event links are the dashed ones; the Score Watch refreshes on each “change” event, the bar and the message on every frame.');
            b.section('1 · Buttons', [add, sub, reset], { role: 'input' });
            b.section('2 · State and settings', [counter, factor, goal], { role: 'state' });
            b.section('3 · Logic', [score, ratio, clamp, reached, yes, no, pick], { role: 'logic' });
            b.section('4 · Results', [watch, bar, message], { role: 'output' });
        },
    },
    {
        id: 'sequence-branch',
        file: 'basics/sequence_branch.json',
        title: 'Coin flip: sequence and branch',
        description: 'Each Flip runs a Sequence: count the flip, branch on a random coin (or the cheat toggle) into Heads or Tails, then log it. Watches show the totals and the heads ratio.',
        category: 'basics', profile: 'blueprint', flow: 'blueprint', level: 'basic',
        tags: ['events', 'sequence', 'branch', 'random'],
        packs: ['interface', 'events', 'logic', 'math', 'basic'],
        guide: {
            steps: [
                'Press Play and click Flip a few times. The Sequence fires its outputs top to bottom: count, branch, log.',
                'Turn on “Always heads”: the OR makes the condition true, so only Heads grows.',
                'Open the browser console to see one log line per flip.',
            ],
            expected: 'Flips = Heads + Tails. Without the cheat the heads ratio drifts toward 0.5.',
        },
        build(b) {
            const flip = button(b, b.at(0, 40), 'Flip', 'Flip the coin');
            const cheat = b.node('widget/toggle', b.at(0, 400), { title: 'Always heads', props: { value: false }, role: 'input', size: [150, 50] });
            const seq = b.node('events/sequence', b.at(1, 60), { title: 'Then, in order', role: 'event' });
            const flips = b.node('events/counter', b.at(2, -40), { title: 'Flips', role: 'state' });
            b.link(flip, 0, seq, 0);
            b.link(seq, 0, flips, 'inc');

            const coin = b.node('math/rand', b.at(1, 400), { title: 'Coin 0…1', role: 'source' });
            const heads = b.node('math/condition', b.at(2, 400), { title: 'Coin > 0.5?', props: { OP: '>', B: 0.5 }, role: 'logic' });
            const either = b.node('logic/OR', b.at(3, 400), { title: 'Heads if either', role: 'logic' });
            b.link(coin, 0, heads, 'A');
            b.link(heads, 'true', either, 'a');
            b.link(cheat, 0, either, 'b');
            const branch = b.node('events/branch', b.at(2, 150), { title: 'Heads or tails?', role: 'event' });
            b.link(seq, 1, branch, 'in');
            b.link(either, 0, branch, 'cond');

            const headsCount = b.node('events/counter', b.at(3, 0), { title: 'Heads', role: 'state' });
            const tailsCount = b.node('events/counter', b.at(3, 150), { title: 'Tails', role: 'state' });
            b.link(branch, 'true', headsCount, 'inc');
            b.link(branch, 'false', tailsCount, 'inc');

            const text = b.node('basic/string', b.at(1, 570), { title: 'Log text', props: { value: 'Coin flipped' }, role: 'logic', size: [170, 60] });
            const log = b.node('basic/console', b.at(2, 570), { title: 'Console', role: 'io' });
            b.link(seq, 2, log, 'log');
            b.link(text, 0, log, 'msg');

            const ratio = b.node('math/operation', b.at(4, 300), { title: 'Heads ÷ flips', props: { OP: '/' }, role: 'logic' });
            b.link(headsCount, 'num', ratio, 'A');
            b.link(flips, 'num', ratio, 'B');
            const wFlips = b.node('basic/watch', b.at(4, -20), { title: 'Flips', role: 'output' });
            const wHeads = b.node('basic/watch', b.at(4, 80), { title: 'Heads', role: 'output' });
            const wTails = b.node('basic/watch', b.at(4, 180), { title: 'Tails', role: 'output' });
            const bar = b.node('widget/progress', b.at(4, 410), { title: 'Heads ratio', role: 'output', size: [200, 40] });
            b.link(flips, 'num', wFlips, 0);
            b.link(headsCount, 'num', wHeads, 0);
            b.link(tailsCount, 'num', wTails, 0);
            b.link(ratio, 0, bar, 0);

            b.note('Coin flip. A Sequence runs its outputs one after another, top to bottom, before the next event: here count → branch → log. The Branch reads its condition when the event arrives, so the coin is tossed fresh on every flip. Press Play and click Flip.');
            b.section('Controls', [flip, cheat], { role: 'input' });
            b.section('Events', [seq, branch, flips, headsCount, tailsCount], { role: 'event' });
            b.section('The coin', [coin, heads, either], { role: 'source' });
            b.section('Log', [text, log], { role: 'io' });
            b.section('Totals', [wFlips, wHeads, wTails, ratio, bar], { role: 'output' });
        },
    },
    {
        id: 'for-loop',
        file: 'basics/for_loop.json',
        title: 'FOR loop: times table',
        description: 'Print a times table: FOR runs its body once per row, building “7 × 3 = 21” from the loop index, logging each row and showing the last one. “completed” counts the tables printed.',
        category: 'basics', profile: 'blueprint', flow: 'blueprint', level: 'basic',
        tags: ['loops', 'for', 'events', 'strings'],
        packs: ['interface', 'logic', 'events', 'strings', 'math', 'basic'],
        guide: {
            steps: [
                'Click Print table. Open the browser console: ten rows appear, one per loop round.',
                'Change “Table of” and “Rows”, then print again.',
                'Follow the index output: every node that reads it is refreshed for each round before the body runs.',
            ],
            expected: 'The console shows N × 1 … N × Rows; the Watch holds the last row and “Tables printed” goes up by one.',
        },
        build(b) {
            const run = button(b, b.at(0, 40), 'Print table', 'Run', 18);
            run.size = [150, 56];
            const table = b.node('widget/number', b.at(0, 170), { title: 'Table of', props: { value: 7, min: 1, max: 20 }, role: 'input', size: [130, 50] });
            const rows = b.node('widget/number', b.at(0, 270), { title: 'Rows', props: { value: 10, min: 1, max: 30 }, role: 'input', size: [130, 50] });
            const first = b.node('basic/const', b.at(0, 370), { title: 'First row', props: { value: 1 }, role: 'input' });
            const loop = b.node('logic/CycleFOR', b.at(1, 120), { title: 'FOR each row', role: 'event' });
            b.link(run, 0, loop, 'do');
            b.link(first, 0, loop, 'start');
            b.link(rows, 0, loop, 'nElements');

            const product = b.node('math/operation', b.at(1, 420), { title: 'N × row', props: { OP: '*' }, role: 'logic' });
            b.link(table, 0, product, 'A');
            b.link(loop, 'index', product, 'B');
            const sN = b.node('string/toString', b.at(1, 520), { title: 'N as text', role: 'logic' });
            const sRow = b.node('string/toString', b.at(1, 620), { title: 'row as text', role: 'logic' });
            const sRes = b.node('string/toString', b.at(2, 420), { title: 'result as text', role: 'logic' });
            b.link(table, 0, sN, 'a');
            b.link(loop, 'index', sRow, 'a');
            b.link(product, 0, sRes, 'a');
            const times = b.node('basic/string', b.at(2, 520), { title: '" × "', props: { value: ' × ' }, role: 'logic', size: [120, 60] });
            const equals = b.node('basic/string', b.at(2, 620), { title: '" = "', props: { value: ' = ' }, role: 'logic', size: [120, 60] });
            const c1 = b.node('string/concatenate', b.at(3, 470), { title: 'N ×', role: 'logic' });
            const c2 = b.node('string/concatenate', b.at(3, 580), { title: 'N × row', role: 'logic' });
            const c3 = b.node('string/concatenate', b.at(4, 470), { title: 'N × row =', role: 'logic' });
            const c4 = b.node('string/concatenate', b.at(4, 580), { title: 'whole line', role: 'logic' });
            b.link(sN, 0, c1, 'a'); b.link(times, 0, c1, 'b');
            b.link(c1, 0, c2, 'a'); b.link(sRow, 0, c2, 'b');
            b.link(c2, 0, c3, 'a'); b.link(equals, 0, c3, 'b');
            b.link(c3, 0, c4, 'a'); b.link(sRes, 0, c4, 'b');

            const body = b.node('events/sequence', b.at(2, 100), { title: 'Loop body', role: 'event' });
            b.link(loop, 'do', body, 0);
            const log = b.node('basic/console', b.at(3, 40), { title: 'Log the row', role: 'io' });
            b.link(body, 0, log, 'log');
            b.link(c4, 0, log, 'msg');
            const last = b.node('basic/watch', b.at(3, 150), { title: 'Last row', role: 'output', size: [200, 40] });
            b.trigger(body, 1, last);
            b.link(c4, 0, last, 0);
            const done = b.node('events/counter', b.at(2, -80), { title: 'Tables printed', role: 'state' });
            b.link(loop, 'completed', done, 'inc');
            const wDone = b.node('basic/watch', b.at(4, -80), { title: 'Tables printed', role: 'output' });
            b.link(done, 'num', wDone, 0);

            b.note('FOR loop. One click on Print table makes FOR fire its “do” output once per row, with index counting from First row. The body logs “N × row = result”, then shows it; when all rows are done, “completed” fires once. No Play needed.');
            b.section('Inputs', [run, table, rows, first], { role: 'input' });
            b.section('Loop', [loop, body, done], { role: 'event' });
            b.section('Build the text of one row', [product, sN, sRow, sRes, times, equals, c1, c2, c3, c4], { role: 'logic' });
            b.section('Output', [log, last, wDone], { role: 'output' });
        },
    },
    {
        id: 'while-console',
        file: 'conditionals/while_console_test.JSON',
        title: 'WHILE loop: count up to a limit',
        description: 'Run resets a Counter and loops WHILE it is below the limit: each round adds one and logs “Round N”. The condition is pulled fresh each round; “completed” shows how many rounds ran.',
        category: 'basics', profile: 'blueprint', flow: 'blueprint', level: 'basic',
        tags: ['loops', 'while', 'events'],
        packs: ['interface', 'logic', 'events', 'math', 'strings', 'basic'],
        guide: {
            steps: [
                'Click Run. The console shows Round 1 … Round 5 and the Watch shows 5.',
                'Change Limit and click Run again: Reset runs first, so every run starts from zero.',
                'Set Limit to 0: the condition is false at the start, so the body never runs.',
            ],
            expected: 'The loop stops as soon as count < limit becomes false; WHILE caps a runaway loop at cycleLimit rounds.',
        },
        build(b) {
            const run = button(b, b.at(0, 40), 'Run', 'Run');
            const limit = b.node('widget/number', b.at(0, 190), { title: 'Limit', props: { value: 5, min: 0, max: 50 }, role: 'input', size: [130, 50] });
            const start = b.node('events/sequence', b.at(1, 40), { title: 'Reset, then loop', role: 'event' });
            b.link(run, 0, start, 0);
            const count = b.node('events/counter', b.at(2, 220), { title: 'Count', role: 'state' });
            b.link(start, 0, count, 'reset');
            const below = b.node('math/condition', b.at(1, 220), { title: 'count < limit?', props: { OP: '<' }, role: 'logic' });
            b.link(count, 'num', below, 'A');
            b.link(limit, 0, below, 'B');
            const loop = b.node('logic/CycleWHILE', b.at(2, 40), { title: 'WHILE below', role: 'event' });
            b.link(start, 1, loop, 'do');
            b.link(below, 'true', loop, 'condition');
            const body = b.node('events/sequence', b.at(3, 40), { title: 'Loop body', role: 'event' });
            b.link(loop, 'do', body, 0);
            b.link(body, 0, count, 'inc');

            const label = b.node('basic/string', b.at(3, 420), { title: '"Round "', props: { value: 'Round ' }, role: 'logic', size: [130, 60] });
            const asText = b.node('string/toString', b.at(3, 530), { title: 'count as text', role: 'logic' });
            b.link(count, 'num', asText, 'a');
            const line = b.node('string/concatenate', b.at(4, 460), { title: 'Round N', role: 'logic' });
            b.link(label, 0, line, 'a');
            b.link(asText, 0, line, 'b');
            const log = b.node('basic/console', b.at(5, 60), { title: 'Log the round', role: 'io' });
            b.link(body, 1, log, 'log');
            b.link(line, 0, log, 'msg');
            const rounds = b.node('basic/watch', b.at(5, 170), { title: 'Rounds run', role: 'output' });
            b.trigger(loop, 'completed', rounds);
            b.link(count, 'num', rounds, 0);

            b.note('WHILE loop. Run first resets Count, then starts WHILE. Before every round WHILE reads its condition, and “count < limit” is pulled fresh, so the loop sees each new count. The body adds one and logs the round. No Play needed.');
            b.section('Inputs', [run, limit], { role: 'input' });
            b.section('Loop and state', [start, loop, body, count, below], { role: 'event' });
            b.section('Text for the log', [label, asText, line], { role: 'logic' });
            b.section('Output', [log, rounds], { role: 'output' });
        },
    },
    {
        id: 'strings',
        file: 'basics/strings.json',
        title: 'Text toolkit',
        description: 'Build a greeting from first and last name, shout it in upper case, split a tag list and search it, and format a price. Edit any text and press Step.',
        category: 'basics', profile: 'dataflow', flow: 'dataflow', level: 'basic',
        tags: ['strings', 'text', 'format'],
        packs: ['strings', 'interface', 'basic'],
        guide: {
            steps: [
                'Press Play (or Step) to fill every Watch.',
                'Edit First name or Last name: the greeting and the shout follow.',
                'Change Search to “music”: “Has the tag?” turns false. Add “music” to the tag list and it turns true.',
            ],
            expected: 'Each Watch shows the result of the text operation to its left; nothing needs events.',
        },
        build(b) {
            const firstName = b.node('basic/string', b.at(0, 0), { title: 'First name', props: { value: 'Ada' }, role: 'input', size: [170, 60] });
            const lastName = b.node('basic/string', b.at(0, 100), { title: 'Last name', props: { value: 'Lovelace' }, role: 'input', size: [170, 60] });
            const space = b.node('basic/string', b.at(0, 200), { title: '" "', props: { value: ' ' }, role: 'input', size: [100, 60] });
            const hello = b.node('basic/string', b.at(0, 300), { title: 'Greeting', props: { value: 'Hello, ' }, role: 'input', size: [170, 60] });
            const n1 = b.node('string/concatenate', b.at(1, 40), { title: 'first + " "', role: 'logic' });
            const n2 = b.node('string/concatenate', b.at(1, 160), { title: 'full name', role: 'logic' });
            const greet = b.node('string/concatenate', b.at(2, 200), { title: 'greeting', role: 'logic' });
            const shout = b.node('string/toUpperCase', b.at(2, 40), { title: 'shout', role: 'logic' });
            b.link(firstName, 0, n1, 'a'); b.link(space, 0, n1, 'b');
            b.link(n1, 0, n2, 'a'); b.link(lastName, 0, n2, 'b');
            b.link(hello, 0, greet, 'a'); b.link(n2, 0, greet, 'b');
            b.link(n2, 0, shout, 'a');
            const wFull = b.node('basic/watch', b.at(3, 40), { title: 'Shout', role: 'output', size: [200, 40] });
            const banner = b.node('widget/text', b.at(3, 170), { title: 'Greeting', props: { fontsize: 20, color: '#AEF' }, role: 'output', size: [260, 60] });
            b.link(shout, 0, wFull, 0);
            b.link(greet, 0, banner, 0);

            const tags = b.node('basic/string', b.at(0, 470), { title: 'Tags (comma separated)', props: { value: 'math,poetry,engines,notes' }, role: 'input', size: [240, 60] });
            const search = b.node('basic/string', b.at(0, 570), { title: 'Search', props: { value: 'poetry' }, role: 'input', size: [170, 60] });
            const split = b.node('string/split', b.at(1, 470), { title: 'split at ","', role: 'logic' });
            const count = b.node('basic/length', b.at(2, 470), { title: 'how many', role: 'logic' });
            const has = b.node('string/contains', b.at(2, 580), { title: 'contains?', role: 'logic' });
            b.link(tags, 0, split, 'str');
            b.link(split, 0, count, 'v');
            const asList = b.node('basic/cast', b.at(1, 580), { title: 'as a list', role: 'logic' });
            b.link(split, 0, asList, 'in');
            b.link(asList, 0, has, 'a');
            b.link(search, 0, has, 'b');
            const wList = b.node('basic/watch', b.at(3, 450), { title: 'Tag list', role: 'output', size: [240, 40] });
            const wCount = b.node('basic/watch', b.at(3, 540), { title: 'Tag count', role: 'output' });
            const wHas = b.node('basic/watch', b.at(3, 630), { title: 'Has the tag?', role: 'output' });
            b.link(split, 0, wList, 0);
            b.link(count, 0, wCount, 0);
            b.link(has, 0, wHas, 0);

            const price = b.node('widget/number', b.at(4, 470), { title: 'Price', props: { value: 18.5, min: 0, max: 10000, step: 0.25 }, role: 'input', size: [130, 50] });
            const fixed = b.node('string/toFixed', b.at(5, 470), { title: '2 decimals', props: { precision: 2 }, role: 'logic' });
            const currency = b.node('basic/string', b.at(5, 570), { title: 'Currency', props: { value: '€ ' }, role: 'input', size: [120, 60] });
            const priced = b.node('string/concatenate', b.at(6, 520), { title: 'price label', role: 'logic' });
            b.link(price, 0, fixed, 'a');
            b.link(currency, 0, priced, 'a');
            b.link(fixed, 0, priced, 'b');
            const wPrice = b.node('basic/watch', b.at(7, 520), { title: 'Price label', role: 'output' });
            b.link(priced, 0, wPrice, 0);

            b.note('Text toolkit. Three small text pipelines, each from the inputs on the left to a Watch on the right. Text nodes are pure: they run only when something downstream needs their value. Press Play, then edit any text.');
            b.section('Name and greeting', [firstName, lastName, space, hello, n1, n2, greet, shout, wFull, banner], { role: 'logic' });
            b.section('Split and search a list', [tags, search, split, count, has, asList, wList, wCount, wHas], { role: 'source' });
            b.section('Format a number', [price, fixed, currency, priced, wPrice], { role: 'input' });
        },
    },
    {
        id: 'objects-json',
        file: 'basics/objects_profile.json',
        title: 'Objects and JSON',
        description: 'Parse a JSON profile with a button, read properties and an array element, list the keys, and merge in an update without touching the original.',
        category: 'basics', profile: 'blueprint', flow: 'blueprint', level: 'basic',
        tags: ['objects', 'json', 'arrays'],
        packs: ['basic', 'objects', 'events', 'interface'],
        guide: {
            steps: [
                'Press Play, then click Parse. The Watches fill from the parsed object.',
                'Edit the JSON text (for example change the city) and click Parse again.',
                'Compare “Original” and “Merged copy”: Merge returns a new object, the parsed one keeps its city.',
            ],
            expected: 'Name, born year, second skill, key list and the merged copy all come from one parse.',
        },
        build(b) {
            const json = b.node('basic/string', b.at(0, 120), {
                title: 'Profile JSON', role: 'input', size: [330, 60],
                props: { value: '{"name":"Ada","born":1815,"city":"London","skills":["math","poetry","engines"]}' },
            });
            const parseBtn = button(b, b.at(0, 0), 'Parse', 'Parse');
            const parse = b.node('basic/jsonparse', b.at(1, 40), { title: 'JSON Parse', role: 'logic' });
            b.link(parseBtn, 0, parse, 'parse');
            b.link(json, 0, parse, 'json');
            const original = b.node('basic/watch', b.at(3, 0), { title: 'Original', props: { display: 'auto' }, role: 'output', size: [300, 60] });
            b.trigger(parse, 'done', original);
            b.link(parse, 'object', original, 0);

            const name = b.node('objects/get_property', b.at(1, 300), { title: 'name', props: { value: 'name' }, role: 'logic' });
            const born = b.node('objects/get_property', b.at(1, 400), { title: 'born', props: { value: 'born' }, role: 'logic' });
            const skills = b.node('objects/get_property', b.at(1, 500), { title: 'skills', props: { value: 'skills' }, role: 'logic' });
            const second = b.node('basic/array[]', b.at(2, 500), { title: 'skills[1]', props: { index: 1 }, role: 'logic' });
            const keys = b.node('objects/object_keys', b.at(1, 600), { title: 'keys', role: 'logic' });
            for (const n of [name, born, skills, keys]) b.link(parse, 'object', n, 'obj');
            b.link(skills, 0, second, 'array');
            const wName = b.node('basic/watch', b.at(3, 300), { title: 'Name', role: 'output' });
            const wBorn = b.node('basic/watch', b.at(3, 400), { title: 'Born', role: 'output' });
            const wSkill = b.node('basic/watch', b.at(3, 500), { title: 'Second skill', role: 'output' });
            const wKeys = b.node('basic/watch', b.at(3, 600), { title: 'Keys', role: 'output', size: [260, 40] });
            b.link(name, 0, wName, 0);
            b.link(born, 0, wBorn, 0);
            b.link(second, 0, wSkill, 0);
            b.link(keys, 0, wKeys, 0);

            const update = b.node('basic/data', b.at(0, 760), { title: 'Update', props: { value: '{"city":"Paris","verified":true}' }, role: 'input', size: [260, 80] });
            const merge = b.node('objects/merge_objects', b.at(2, 780), { title: 'Merge (B wins)', role: 'logic' });
            b.link(parse, 'object', merge, 'A');
            b.link(update, 0, merge, 'B');
            const wMerged = b.node('basic/watch', b.at(3, 780), { title: 'Merged copy', props: { display: 'auto' }, role: 'output', size: [300, 60] });
            b.link(merge, 0, wMerged, 0);

            b.note('Objects and JSON. Parse turns the text into an object when you click it; everything to the right reads from that object. Press Play, click Parse, then edit the JSON and parse again.');
            b.section('Text in, object out', [json, parseBtn, parse, original], { role: 'input' });
            b.section('Read', [name, born, skills, second, keys, wName, wBorn, wSkill, wKeys], { role: 'logic' });
            b.section('Merge an update', [update, merge, wMerged], { role: 'state' });
        },
    },
];
