// Flows: one demo (or more) per execution style. Each header says which model the graph runs under
// and what to press. Built by tools/examples/build-examples.mjs.

const buttonOpts = (text, title, font = 22) => ({ title, props: { text, font_size: font }, size: [130, 56], role: 'input' });
const button = (b, pos, text, title, font) => b.node('widget/button', pos, buttonOpts(text, title, font));

export default [
    {
        id: 'check-frame-value',
        file: 'ancestors/check_frame_value.JSON',
        title: 'Turnstile: an event chain reads fresh values',
        description: 'Tap card runs a Sequence: store whether the card is valid, let the Branch read it, then clear it. Under “ancestors” the Branch pulls the stored value when its turn comes, so it always sees the value set one step earlier.',
        category: 'flows/blueprint', profile: 'blueprint', flow: 'blueprint', level: 'intermediate',
        tags: ['events', 'sequence', 'variables', 'ancestors'],
        packs: ['events', 'basic', 'logic', 'interface'],
        guide: {
            steps: [
                'Leave “Card is valid” on and click Tap card a few times: Passed grows.',
                'Turn the toggle off and tap again: Refused grows instead.',
                'Look at “allowed, after the chain”: it is always false, because step 3 clears the variable once the Branch has read it.',
            ],
            expected: 'Taps = Passed + Refused. The Branch decides from the value written in step 1 of the same click.',
        },
        build(b) {
            const tap = button(b, b.at(0, 40), 'Tap card', 'Tap card', 18);
            const valid = b.node('widget/toggle', b.at(0, 200), { title: 'Card is valid', props: { value: true }, role: 'input', size: [160, 50] });
            const seq = b.node('events/sequence', b.at(1, 40), { role: 'event' });
            b.link(tap, 0, seq, 0);

            const write = b.node('basic/variable', b.at(2, 40), { title: '1 · allowed = card valid', props: { varname: 'allowed' }, role: 'state' });
            b.trigger(seq, 0, write);
            b.link(valid, 0, write, 'in');
            const read = b.node('basic/variable', b.at(2, 200), { title: 'read allowed', props: { varname: 'allowed' }, role: 'state', mode: b.LiteGraph.ON_REQUEST });
            const gate = b.node('logic/IF', b.at(3, 120), { title: '2 · Open the gate?', role: 'event' });
            b.link(seq, 1, gate, 'onTrigger');
            b.link(read, 0, gate, 'condition');
            const no = b.node('basic/boolean', b.at(2, 370), { title: 'false', props: { value: false }, role: 'logic' });
            const clear = b.node('basic/variable', b.at(3, 370), { title: '3 · allowed = false', props: { varname: 'allowed' }, role: 'state' });
            b.trigger(seq, 2, clear);
            b.link(no, 0, clear, 'in');
            const taps = b.node('events/counter', b.at(3, -110), { title: '4 · Taps', role: 'state' });
            b.link(seq, 3, taps, 'inc');

            const passed = b.node('events/counter', b.at(4, 40), { title: 'Passed', role: 'state' });
            const refused = b.node('events/counter', b.at(4, 190), { title: 'Refused', role: 'state' });
            b.link(gate, 'true', passed, 'inc');
            b.link(gate, 'false', refused, 'inc');

            const wTaps = b.node('basic/watch', b.at(5, -110), { title: 'Taps', role: 'output' });
            const wPassed = b.node('basic/watch', b.at(5, 40), { title: 'Passed', role: 'output' });
            const wRefused = b.node('basic/watch', b.at(5, 190), { title: 'Refused', role: 'output' });
            const wAllowed = b.node('basic/watch', b.at(5, 370), { title: 'allowed, after the chain', role: 'output' });
            const read2 = b.node('basic/variable', b.at(4, 370), { title: 'read allowed', props: { varname: 'allowed' }, role: 'state', mode: b.LiteGraph.ON_REQUEST });
            b.link(taps, 'num', wTaps, 0);
            b.link(passed, 'num', wPassed, 0);
            b.link(refused, 'num', wRefused, 0);
            b.link(read2, 0, wAllowed, 0);

            b.note('Turnstile. One click runs the Sequence top to bottom: 1 writes the variable “allowed”, 2 the Branch reads it and opens the gate or not, 3 clears it, 4 counts the tap. Under the “ancestors” model a node pulls its inputs when its turn comes, so the Branch sees step 1’s value. No Play needed for the chain; Play refreshes the Watches.');
            b.section('Card reader', [tap, valid], { role: 'input' });
            b.section('The chain, in order', [seq, write, read, gate, no, clear, taps], { role: 'event' });
            b.section('Gate', [passed, refused, read2], { role: 'state' });
            b.section('Totals', [wTaps, wPassed, wRefused, wAllowed], { role: 'output' });
        },
    },
    {
        id: 'named-events',
        file: 'flows/named_events.json',
        title: 'Goal: events by name and a dispatcher',
        description: 'Goal! calls the dispatcher “goal” by name. On Start binds two events to it, the scoreboard and the crowd, so one call runs both. No wires go from the button to what happens.',
        category: 'flows/blueprint', profile: 'blueprint', flow: 'blueprint', level: 'intermediate',
        tags: ['events', 'custom event', 'dispatcher', 'on start'],
        packs: ['events', 'basic', 'interface'],
        guide: {
            steps: [
                'Press Play, then click Goal! a few times: both counters grow.',
                'Click Quiet, then Goal!: only the scoreboard counts, because the crowd is no longer bound.',
                'Click Loud to bind the crowd again. Right-click the Event Dispatcher and choose Add handler to add an event of your own.',
            ],
            expected: 'Goals counts every click. Cheers counts the clicks while the crowd is bound.',
        },
        build(b) {
            const start = b.node('events/on_start', b.at(0, 40), { role: 'source' });
            const bindScore = b.node('events/bind_event', b.at(1, 40), { props: { dispatcher: 'goal', event: 'scoreboard' }, role: 'event' });
            const bindCrowd = b.node('events/bind_event', b.at(2, 40), { props: { dispatcher: 'goal', event: 'crowd' }, role: 'event' });
            b.link(start, 0, bindScore, 'bind');
            b.link(bindScore, 'done', bindCrowd, 'bind');
            const loud = button(b, b.at(1, 190), 'Loud', 'Loud');
            const quiet = button(b, b.at(1, 300), 'Quiet', 'Quiet');
            const crowdSwitch = b.node('events/bind_event', b.at(2, 220), { title: 'Crowd', props: { dispatcher: 'goal', event: 'crowd' }, role: 'event' });
            b.link(loud, 0, crowdSwitch, 'bind');
            b.link(quiet, 0, crowdSwitch, 'unbind');

            const dispatcher = b.node('events/dispatcher', b.at(3, 40), { props: { name: 'goal', parameters: 'points:number' }, role: 'event' });
            const goal = button(b, b.at(0, 600), 'Goal!', 'Goal!');
            const points = b.node('basic/const', b.at(0, 720), { title: 'Points', props: { value: 3 }, role: 'input' });
            const call = b.node('events/call_event', b.at(1, 600), { props: { name: 'goal', parameters: 'points:number' }, role: 'event' });
            b.link(goal, 0, call, 'call');
            b.link(points, 0, call, 'points');

            const scoreboard = b.node('events/custom_event', b.at(2, 600), { props: { name: 'scoreboard', parameters: 'points:number' }, role: 'event' });
            const crowd = b.node('events/custom_event', b.at(2, 770), { props: { name: 'crowd', parameters: 'points:number' }, role: 'event' });
            const goals = b.node('events/counter', b.at(3, 600), { title: 'Goals', role: 'state' });
            const cheers = b.node('events/counter', b.at(3, 770), { title: 'Cheers', role: 'state' });
            b.link(scoreboard, 'called', goals, 'inc');
            b.link(crowd, 'called', cheers, 'inc');
            const wPoints = b.node('basic/watch', b.at(4, 850), { title: 'Points of the last goal', role: 'output' });
            const wGoals = b.node('basic/watch', b.at(4, 610), { title: 'Goals', role: 'output' });
            const wCheers = b.node('basic/watch', b.at(4, 770), { title: 'Cheers', role: 'output' });
            const wBound = b.node('basic/watch', b.at(4, 90), { title: 'Events bound', role: 'output' });
            b.link(scoreboard, 'points', wPoints, 0);
            b.link(goals, 'num', wGoals, 0);
            b.link(cheers, 'num', wCheers, 0);
            b.link(dispatcher, 'bound', wBound, 0);

            b.note('Events by name. Call Event finds “goal” in this graph and runs the dispatcher, which runs every event bound to it. Bindings are not saved, so On Start makes them each time the graph starts.');
            b.section('Bind when the graph starts', [start, bindScore, bindCrowd, loud, quiet, crowdSwitch, dispatcher, wBound], { role: 'event' });
            b.section('One call', [goal, points, call], { role: 'input' });
            b.section('What listens', [scoreboard, crowd, goals, cheers, wPoints, wGoals, wCheers], { role: 'output' });
        },
    },
    {
        id: 'random-console',
        file: 'tests/randomConsole.JSON',
        title: 'Lucky draw: timer, random and branch',
        description: 'Every half second the Timer draws a random number; a Branch compares it with the threshold. Hits are logged, shown and counted, misses counted; a plot shows the draws against the threshold.',
        category: 'flows/blueprint', profile: 'blueprint', flow: 'blueprint', level: 'basic',
        tags: ['timer', 'random', 'branch', 'sequence', 'plot'],
        packs: ['math', 'interface', 'events', 'logic', 'graphics', 'basic'],
        guide: {
            steps: [
                'Press Play. Every 0.5 s the Timer fires and the Branch checks Draw > Threshold.',
                'Drag the Threshold knob: higher means fewer hits; the hit rate bar follows.',
                'Open the browser console to see each hit value.',
            ],
            expected: 'Hits + Misses = Draws, and the hit rate approaches 1 − Threshold.',
        },
        build(b) {
            const timer = b.node('events/timer', b.at(0, 40), { title: 'Every 0.5 s', props: { interval: 500 }, role: 'source' });
            const threshold = b.node('widget/knob', b.at(0, 200), { title: 'Threshold', props: { min: 0, max: 1, value: 0.7, precision: 2 }, role: 'input', size: [90, 110] });
            const draw = b.node('math/rand', b.at(1, 400), { title: 'Draw 0…1', role: 'source', mode: 0 });
            const above = b.node('math/condition', b.at(2, 400), { title: 'Draw > threshold?', props: { OP: '>' }, role: 'logic' });
            b.link(draw, 0, above, 'A');
            b.link(threshold, 0, above, 'B');

            const tick = b.node('events/sequence', b.at(1, 40), { role: 'event' });
            b.link(timer, 0, tick, 0);
            const draws = b.node('events/counter', b.at(2, -90), { title: 'Draws', role: 'state' });
            b.link(tick, 0, draws, 'inc');
            const branch = b.node('logic/IF', b.at(2, 80), { title: 'Hit?', role: 'event' });
            b.link(tick, 1, branch, 'onTrigger');
            b.link(above, 'true', branch, 'condition');
            const hit = b.node('events/sequence', b.at(3, 40), { role: 'event' });
            b.link(branch, 'true', hit, 0);
            const misses = b.node('events/counter', b.at(3, 160), { title: 'Misses', role: 'state' });
            b.link(branch, 'false', misses, 'inc');
            const log = b.node('basic/console', b.at(4, -90), { title: 'Log the hit', role: 'io' });
            b.link(hit, 0, log, 'log');
            b.link(draw, 0, log, 'msg');
            const last = b.node('basic/watch', b.at(4, 20), { title: 'Last hit', role: 'output' });
            b.trigger(hit, 1, last);
            b.link(draw, 0, last, 0);
            const hits = b.node('events/counter', b.at(4, 120), { title: 'Hits', role: 'state' });
            b.link(hit, 2, hits, 'inc');

            const rate = b.node('math/operation', b.at(5, 260), { title: 'Hits ÷ draws', props: { OP: '/' }, role: 'logic' });
            b.link(hits, 'num', rate, 'A');
            b.link(draws, 'num', rate, 'B');
            const wDraws = b.node('basic/watch', b.at(5, -90), { title: 'Draws', role: 'output' });
            const wHits = b.node('basic/watch', b.at(5, 0), { title: 'Hits', role: 'output' });
            const wMisses = b.node('basic/watch', b.at(5, 90), { title: 'Misses', role: 'output' });
            b.link(draws, 'num', wDraws, 0);
            b.link(hits, 'num', wHits, 0);
            b.link(misses, 'num', wMisses, 0);
            const bar = b.node('widget/progress', b.at(6, 260), { title: 'Hit rate', role: 'output', size: [200, 40] });
            b.link(rate, 0, bar, 0);
            const plot = b.node('graphics/plot', b.at(3, 420), { title: 'Draws (A) and threshold (B)', role: 'output', size: [300, 120] });
            b.link(draw, 0, plot, 'A');
            b.link(threshold, 0, plot, 'B');

            b.note('Lucky draw. The Timer fires every half second; the Sequence counts the draw, then asks the Branch. On a hit a second Sequence logs, shows and counts it. Draw is ALWAYS, so it has one value per frame: the log, the Watch and the comparison all see the same number. Press Play.');
            b.section('Clock and setting', [timer, threshold], { role: 'source' });
            b.section('Events', [tick, draws, branch, hit, misses, log, last, hits], { role: 'event' });
            b.section('The draw', [draw, above, plot], { role: 'logic' });
            b.section('Score', [wDraws, wHits, wMisses, rate, bar], { role: 'output' });
        },
    },
    {
        id: 'values-math',
        file: 'basics/values_math.json',
        title: 'Calculator board',
        description: 'Two numbers into a board of operations (sum, difference, product, quotient, power, min, max, hypotenuse), and a temperature converter from a knob to a formatted label and a thermometer bar.',
        category: 'flows/dataflow', profile: 'dataflow', flow: 'dataflow', level: 'basic',
        tags: ['math', 'numbers', 'watch', 'format'],
        packs: ['interface', 'math', 'strings', 'basic'],
        guide: {
            steps: [
                'Press Play. Drag A or B up and down (or double-click to type): every result follows.',
                'Set B to 0: A ÷ B shows Infinity, the other results stay valid.',
                'Turn the °C knob: the °F label and the thermometer bar follow.',
            ],
            expected: 'With A = 3 and B = 4 the hypotenuse is 5. 25 °C reads “77.0 °F”.',
        },
        build(b) {
            const A = b.node('widget/number', b.at(0, 60), { title: 'A', props: { value: 3, step: 1 }, role: 'input', size: [130, 50] });
            const B = b.node('widget/number', b.at(0, 200), { title: 'B', props: { value: 4, step: 1 }, role: 'input', size: [130, 50] });
            const ops = [['Sum', '+'], ['Difference', '-'], ['Product', '*'], ['Quotient', '/'], ['Power', '^'], ['Smaller', 'min'], ['Larger', 'max']];
            const results = ops.map(([title, OP], i) => {
                const op = b.node('math/operation', b.at(1, -40 + i * 100), { title: `${title}`, props: { OP }, role: 'logic' });
                b.link(A, 0, op, 'A');
                b.link(B, 0, op, 'B');
                const watch = b.node('basic/watch', b.at(2, -40 + i * 100), { title, role: 'output' });
                b.link(op, 0, watch, 0);
                return [op, watch];
            });
            // hypotenuse: (A² + B²) ^ 0.5
            const a2 = b.node('math/operation', b.at(3, -40), { title: 'A²', props: { OP: '^', B: 2 }, role: 'logic' });
            const b2 = b.node('math/operation', b.at(3, 60), { title: 'B²', props: { OP: '^', B: 2 }, role: 'logic' });
            b.link(A, 0, a2, 'A');
            b.link(B, 0, b2, 'A');
            const sum = b.node('math/operation', b.at(4, 10), { title: 'A² + B²', props: { OP: '+' }, role: 'logic' });
            b.link(a2, 0, sum, 'A');
            b.link(b2, 0, sum, 'B');
            const root = b.node('math/operation', b.at(4, 120), { title: 'square root', props: { OP: '^', B: 0.5 }, role: 'logic' });
            b.link(sum, 0, root, 'A');
            const hyp = b.node('basic/watch', b.at(5, 120), { title: 'Hypotenuse', role: 'output' });
            b.link(root, 0, hyp, 0);

            const celsius = b.node('widget/knob', b.at(3, 380), { title: '°C', props: { min: -20, max: 45, value: 25, precision: 0 }, role: 'input', size: [100, 120] });
            const times = b.node('math/scale', b.at(4, 330), { title: '× 1.8', props: { factor: 1.8 }, role: 'logic' });
            const plus = b.node('math/operation', b.at(4, 470), { title: '+ 32', props: { OP: '+', B: 32 }, role: 'logic' });
            b.link(celsius, 0, times, 0);
            b.link(times, 0, plus, 'A');
            const fixed = b.node('string/toFixed', b.at(5, 330), { title: '1 decimal', props: { precision: 1 }, role: 'logic' });
            const unit = b.node('basic/string', b.at(5, 470), { title: 'unit', props: { value: ' °F' }, role: 'logic', size: [110, 60] });
            const label = b.node('string/concatenate', b.at(6, 380), { title: 'label', role: 'logic' });
            b.link(plus, 0, fixed, 'a');
            b.link(fixed, 0, label, 'a');
            b.link(unit, 0, label, 'b');
            const range = b.node('math/range', b.at(5, 580), { title: '−20…45 → 0…1', props: { in_min: -20, in_max: 45, out_min: 0, out_max: 1 }, role: 'logic' });
            b.link(celsius, 0, range, 'in');
            const text = b.node('widget/text', b.at(7, 340), { title: 'Fahrenheit', props: { fontsize: 26, color: '#FC8' }, role: 'output', size: [200, 70] });
            const bar = b.node('widget/progress', b.at(7, 500), { title: 'Thermometer', props: { color: '#F86' }, role: 'output', size: [200, 40] });
            b.link(label, 0, text, 0);
            b.link(range, 'clamped', bar, 0);

            b.note('Calculator board. Math nodes are pure: under “ancestors” they run ON_REQUEST, only when a Watch, text or bar (ALWAYS) asks for their value, once per frame. Press Play, then drag the numbers or turn the knob.');
            b.section('Inputs', [A, B], { role: 'input' });
            b.section('Seven operations', results.flat(), { role: 'logic' });
            b.section('Hypotenuse', [a2, b2, sum, root, hyp], { role: 'state' });
            b.section('Temperature converter', [celsius, times, plus, fixed, unit, label, range, text, bar], { role: 'output' });
        },
    },
    {
        id: 'realtime-wave',
        file: 'flows/realtime_wave.json',
        title: 'Signal lab',
        description: 'Every frame, time drives a sine and a cosine; noise and spikes add texture, a mixer blends them and a smoother follows the result. A four-trace plot, a bar and Watches show it live.',
        category: 'flows/realtime', profile: 'realtime', flow: 'realtime', level: 'basic',
        tags: ['realtime', 'time', 'plot', 'noise'],
        packs: ['basic', 'interface', 'math', 'graphics'],
        guide: {
            steps: [
                'Press Play and watch the plot: sine (A), noise (B), the mix (C) and the smoothed mix (D).',
                'Turn Speed to change the wave frequency; turn Mix toward 1 for more noise.',
                'Lower Smoothing for a slower, softer trace D. Press Step to advance one frame at a time.',
            ],
            expected: 'Trace D lags behind C and is smoother the lower the Smoothing value.',
        },
        build(b) {
            const time = b.node('basic/time', b.at(0, 40), { title: 'Time', role: 'source' });
            const speed = b.node('widget/knob', b.at(0, 170), { title: 'Speed', props: { min: 0.5, max: 8, value: 2, precision: 1 }, role: 'input', size: [90, 110] });
            const mixK = b.node('widget/knob', b.at(0, 330), { title: 'Mix', props: { min: 0, max: 1, value: 0.3, precision: 2 }, role: 'input', size: [90, 110] });
            const smoothK = b.node('widget/knob', b.at(0, 490), { title: 'Smoothing', props: { min: 0.01, max: 1, value: 0.1, precision: 2 }, role: 'input', size: [90, 110] });

            const phase = b.node('math/operation', b.at(1, 60), { title: 'time × speed', props: { OP: '*' }, role: 'logic' });
            b.link(time, 'in sec', phase, 'A');
            b.link(speed, 0, phase, 'B');
            const wave = b.node('math/trigonometry', b.at(2, 0), { title: 'sin / cos (0…1)', props: { amplitude: 0.5, offset: 0.5 }, role: 'logic', setup: (n) => n.addOutput('cos', 'number') });
            b.link(phase, 0, wave, 'v');
            const noise = b.node('math/noise', b.at(2, 150), { title: 'Noise', props: { min: 0, max: 1, speed: 2, octaves: 3 }, role: 'source' });
            b.link(time, 'in sec', noise, 'in');
            const spikes = b.node('math/spikes', b.at(1, 260), { title: 'Spikes', props: { min_time: 0.6, max_time: 1.6, duration: 0.15 }, role: 'source' });

            const mix = b.node('math/lerp', b.at(3, 60), { title: 'Mix wave → noise', role: 'logic', setup: (n) => n.addInput('f', 'number') });
            b.link(wave, 'sin', mix, 'A');
            b.link(noise, 0, mix, 'B');
            b.link(mixK, 0, mix, 'f');
            const smooth = b.node('math/tendTo', b.at(3, 220), { title: 'Smooth', role: 'logic', setup: (n) => n.addInput('factor', 'number') });
            b.link(mix, 0, smooth, 'in');
            b.link(smoothK, 0, smooth, 'factor');

            const plot = b.node('graphics/plot', b.at(4, 20), { title: 'A sine · B noise · C mix · D smooth', props: { scale: 1 }, role: 'output', size: [340, 180] });
            b.link(wave, 'sin', plot, 'A');
            b.link(noise, 0, plot, 'B');
            b.link(mix, 0, plot, 'C');
            b.link(smooth, 0, plot, 'D');
            const bar = b.node('widget/progress', b.at(4, 300), { title: 'Smoothed level', role: 'output', size: [340, 40] });
            b.link(smooth, 0, bar, 0);
            const wCos = b.node('basic/watch', b.at(4, 400), { title: 'cos (0…1)', role: 'output' });
            b.link(wave, 'cos', wCos, 0);
            const wSpike = b.node('basic/watch', b.at(4, 490), { title: 'Spike', role: 'output' });
            b.link(spikes, 0, wSpike, 0);

            b.note('Signal lab. Realtime graphs run every frame: Time is the clock, everything downstream is recomputed while the graph plays. Press Play, then turn the knobs; Step advances exactly one frame.');
            b.section('Clock and knobs', [time, speed, mixK, smoothK], { role: 'input' });
            b.section('Generate', [phase, wave, noise, spikes], { role: 'source' });
            b.section('Shape', [mix, smooth], { role: 'logic' });
            b.section('Look', [plot, bar, wCos, wSpike], { role: 'output' });
        },
    },
    {
        id: 'street-lights',
        file: 'flows/street_lights.json',
        title: 'Street lights at dusk',
        description: 'A day–night cycle and passing clouds set the light level; below the threshold the street lights switch on. Each switch fires an event that is counted and logged — realtime data driving events.',
        category: 'flows/realtime', profile: 'realtime', flow: 'realtime', level: 'intermediate',
        tags: ['realtime', 'events', 'trigger', 'plot'],
        packs: ['basic', 'interface', 'math', 'events', 'graphics'],
        guide: {
            steps: [
                'Press Play. The sun rises and sets every few seconds; clouds dim it now and then.',
                'When the light level drops below Threshold the status turns to “Lights ON” and Switches goes up by one.',
                'Raise Threshold: the lights stay on longer each night.',
            ],
            expected: 'Each crossing of the threshold, in either direction, fires one “change” event; the console logs it.',
        },
        build(b) {
            const time = b.node('basic/time', b.at(0, 40), { title: 'Time', role: 'source' });
            const dayLen = b.node('widget/hslider', b.at(0, 170), { title: 'Day speed', props: { min: 0.2, max: 3, value: 0.8 }, role: 'input', size: [170, 40] });
            const threshold = b.node('widget/knob', b.at(0, 270), { title: 'Threshold', props: { min: 0, max: 1, value: 0.35, precision: 2 }, role: 'input', size: [90, 110] });

            const phase = b.node('math/operation', b.at(1, 60), { title: 'time × speed', props: { OP: '*' }, role: 'logic' });
            b.link(time, 'in sec', phase, 'A');
            b.link(dayLen, 0, phase, 'B');
            const sun = b.node('math/trigonometry', b.at(2, 60), { title: 'Sun 0…1', props: { amplitude: 0.5, offset: 0.5 }, role: 'source' });
            b.link(phase, 0, sun, 'v');
            const clouds = b.node('math/noise', b.at(1, 200), { title: 'Clouds', props: { min: 0, max: 0.6, speed: 0.7, octaves: 2 }, role: 'source' });
            b.link(time, 'in sec', clouds, 'in');
            const clear = b.node('math/operation', b.at(2, 200), { title: '1 − clouds', props: { OP: '-', A: 1 }, role: 'logic' });
            b.link(clouds, 0, clear, 'B');
            const light = b.node('math/operation', b.at(3, 120), { title: 'Light level', props: { OP: '*' }, role: 'logic' });
            b.link(sun, 0, light, 'A');
            b.link(clear, 0, light, 'B');
            const dark = b.node('math/condition', b.at(4, 120), { title: 'Darker than threshold?', props: { OP: '<' }, role: 'logic' });
            b.link(light, 0, dark, 'A');
            b.link(threshold, 0, dark, 'B');

            const trig = b.node('events/trigger', b.at(2, 540), { title: 'On switch', role: 'event' });
            b.link(dark, 'true', trig, 'if');
            const seq = b.node('events/sequence', b.at(3, 560), { role: 'event' });
            b.link(trig, 'change', seq, 0);
            const switches = b.node('events/counter', b.at(4, 500), { title: 'Switches', role: 'state' });
            b.link(seq, 0, switches, 'inc');
            const msg = b.node('basic/string', b.at(3, 660), { title: 'log text', props: { value: 'Street lights switched' }, role: 'logic', size: [210, 60] });
            const log = b.node('basic/console', b.at(4, 650), { title: 'Log', role: 'io' });
            b.link(seq, 1, log, 'log');
            b.link(msg, 0, log, 'msg');

            const on = b.node('basic/string', b.at(0, 560), { title: 'on text', props: { value: '🌙 Lights ON' }, role: 'logic', size: [160, 60] });
            const off = b.node('basic/string', b.at(0, 660), { title: 'off text', props: { value: '☀️ Lights OFF' }, role: 'logic', size: [160, 60] });
            const pick = b.node('math/gate', b.at(1, 610), { title: 'Status', role: 'logic' });
            b.link(dark, 'true', pick, 'v');
            b.link(on, 0, pick, 'A');
            b.link(off, 0, pick, 'B');

            const status = b.node('widget/text', b.at(5, 600), { title: 'Street', props: { fontsize: 24, color: '#FE9' }, role: 'output', size: [220, 70] });
            b.link(pick, 0, status, 0);
            const plot = b.node('graphics/plot', b.at(5, 40), { title: 'A sun · B light · C threshold', props: { scale: 1 }, role: 'output', size: [300, 150] });
            b.link(sun, 0, plot, 'A');
            b.link(light, 0, plot, 'B');
            b.link(threshold, 0, plot, 'C');
            const wSwitches = b.node('basic/watch', b.at(5, 260), { title: 'Switches', role: 'output' });
            b.link(switches, 'num', wSwitches, 0);

            b.note('Street lights at dusk. Realtime data (sun, clouds) runs every frame; the Trigger node turns a change of the “dark?” condition into an event, so the counter and the log run only at the moment the lights switch. Press Play and watch the plot.');
            b.section('Clock and settings', [time, dayLen, threshold], { role: 'input' });
            b.section('Sky', [phase, sun, clouds, clear, light, dark], { role: 'source' });
            b.section('Switch events', [trig, seq, switches, msg, log], { role: 'event' });
            b.section('Status text', [on, off, pick], { role: 'logic' });
            b.section('Look', [plot, wSwitches, status], { role: 'output' });
        },
    },
    {
        id: 'stepped-accumulate',
        file: 'flows/stepped_accumulate.json',
        title: 'Savings plan, one month per step',
        description: 'Under the “strict” model each Step is one month: the deposit is added once, months and years advance, and a bar shows the way to the goal. The result after N steps is always the same.',
        category: 'flows/stepped', profile: 'stepped', flow: 'stepped', level: 'basic', execution: 'strict',
        tags: ['strict', 'step', 'deterministic', 'accumulate'],
        packs: ['interface', 'math', 'strings', 'basic'],
        guide: {
            steps: [
                'Press Step a few times: each step adds the monthly deposit once and advances the month.',
                'Change Monthly deposit, then keep stepping: only later months use the new amount.',
                'Press Play to fast-forward; Stop, then reload the demo and step again: the numbers repeat exactly.',
            ],
            expected: 'After 12 steps with a deposit of 50: Saved 600, Full years 1, Months into the year 0.',
        },
        build(b) {
            const deposit = b.node('widget/number', b.at(0, 40), { title: 'Monthly deposit', props: { value: 50, min: 0, max: 5000, step: 10 }, role: 'input', size: [160, 50] });
            const goal = b.node('widget/number', b.at(0, 170), { title: 'Goal', props: { value: 1000, min: 10, max: 100000, step: 50 }, role: 'input', size: [160, 50] });
            const one = b.node('basic/const', b.at(0, 300), { title: 'One month', props: { value: 1 }, role: 'input' });

            const saved = b.node('math/accumulate', b.at(1, 40), { title: 'Saved', role: 'state' });
            b.link(deposit, 0, saved, 'inc');
            const months = b.node('math/accumulate', b.at(1, 300), { title: 'Months', role: 'state' });
            b.link(one, 0, months, 'inc');

            const year = b.node('math/operation', b.at(2, 230), { title: 'months ÷ 12', props: { OP: '/', B: 12 }, role: 'logic' });
            b.link(months, 0, year, 'A');
            const years = b.node('math/floor', b.at(3, 230), { title: 'full years', role: 'logic' });
            b.link(year, 0, years, 'in');
            const mod = b.node('math/operation', b.at(2, 370), { title: 'month of year', props: { OP: '%', B: 12 }, role: 'logic' });
            b.link(months, 0, mod, 'A');
            const ratio = b.node('math/operation', b.at(2, 60), { title: 'saved ÷ goal', props: { OP: '/' }, role: 'logic' });
            b.link(saved, 0, ratio, 'A');
            b.link(goal, 0, ratio, 'B');
            const left = b.node('math/operation', b.at(3, 60), { title: 'still to save', props: { OP: '-' }, role: 'logic' });
            b.link(goal, 0, left, 'A');
            b.link(saved, 0, left, 'B');
            const leftMin = b.node('math/clamp', b.at(4, 60), { title: 'not below 0', props: { min: 0, max: 1e9 }, role: 'logic' });
            b.link(left, 0, leftMin, 'in');

            const wSaved = b.node('basic/watch', b.at(5, -40), { title: 'Saved', role: 'output' });
            const bar = b.node('widget/progress', b.at(5, 60), { title: 'Toward the goal', role: 'output', size: [220, 40] });
            const wLeft = b.node('basic/watch', b.at(5, 150), { title: 'Still to save', role: 'output' });
            const wYears = b.node('basic/watch', b.at(5, 250), { title: 'Full years', role: 'output' });
            const wMonth = b.node('basic/watch', b.at(5, 350), { title: 'Months into the year', role: 'output' });
            b.link(saved, 0, wSaved, 0);
            b.link(ratio, 0, bar, 0);
            b.link(leftMin, 0, wLeft, 0);
            b.link(years, 0, wYears, 0);
            b.link(mod, 0, wMonth, 0);

            b.note('Savings plan. Under the “strict” model every node runs at most once per frame and actions wait for the next step, so one Step is exactly one month and the same number of steps always gives the same result. Press Step.');
            b.section('Plan', [deposit, goal, one], { role: 'input' });
            b.section('Running totals', [saved, months], { role: 'state' });
            b.section('Derived', [year, years, mod, ratio, left, leftMin], { role: 'logic' });
            b.section('Statement', [wSaved, bar, wLeft, wYears, wMonth], { role: 'output' });
        },
    },
    {
        id: 'reactive-form',
        file: 'flows/reactive_form.json',
        title: 'Order form: only on change',
        description: 'Under the “event” model nothing runs per frame. Pick a size and a color, flip gift wrap, then Submit: each change fires an event that updates its Watch and the change count; Submit logs the order.',
        category: 'flows/reactive', profile: 'reactive', flow: 'reactive', level: 'basic',
        tags: ['event', 'reactive', 'widgets', 'form'],
        packs: ['interface', 'events', 'basic'],
        guide: {
            steps: [
                'Do not press Play. Pick a size: its Watch and Changes update at once.',
                'Pick a color and flip Gift wrap: the same happens.',
                'Click Submit: the order is logged to the browser console and Orders goes up.',
            ],
            expected: 'Changes counts every edit; Orders counts submits. The CPU stays idle between clicks.',
        },
        build(b) {
            const size = b.node('widget/combo', b.at(0, 40), { title: 'Size', props: { values: 'S;M;L;XL', value: 'M' }, role: 'input', size: [150, 60] });
            const color = b.node('widget/combo', b.at(0, 200), { title: 'Color', props: { values: 'Indigo;Coral;Forest;Sand', value: 'Indigo' }, role: 'input', size: [150, 60] });
            const gift = b.node('widget/toggle', b.at(0, 360), { title: 'Gift wrap', props: { value: false }, role: 'input', size: [150, 50] });
            const submit = button(b, b.at(0, 500), 'Submit', 'Submit', 18);

            const s1 = b.node('events/sequence', b.at(1, 40), { role: 'event' });
            const s2 = b.node('events/sequence', b.at(1, 200), { role: 'event' });
            const s3 = b.node('events/sequence', b.at(1, 360), { role: 'event' });
            const s4 = b.node('events/sequence', b.at(1, 500), { role: 'event' });
            b.link(size, 'change', s1, 0);
            b.link(color, 'change', s2, 0);
            b.link(gift, 'e', s3, 0);
            b.link(submit, 0, s4, 0);

            const changes = b.node('events/counter', b.at(2, 170), { title: 'Changes', role: 'state' });
            const merge = b.node('events/sequence', b.at(2, 40), { role: 'event' });
            // the three change events meet in one Sequence (one link per input), which counts them
            b.link(s1, 1, merge, 0);
            b.link(s2, 1, merge, 1);
            b.link(s3, 1, merge, 2);
            b.link(merge, 0, changes, 'inc');

            const wSize = b.node('basic/watch', b.at(3, 0), { title: 'Size', role: 'output' });
            const wColor = b.node('basic/watch', b.at(3, 100), { title: 'Color', role: 'output' });
            const wGift = b.node('basic/watch', b.at(3, 200), { title: 'Gift wrap', role: 'output' });
            b.trigger(s1, 0, wSize); b.link(size, 0, wSize, 0);
            b.trigger(s2, 0, wColor); b.link(color, 0, wColor, 0);
            b.trigger(s3, 0, wGift); b.link(gift, 'v', wGift, 0);
            const wChanges = b.node('basic/watch', b.at(3, 300), { title: 'Changes', role: 'output' });
            b.trigger(changes, 'change', wChanges); b.link(changes, 'num', wChanges, 0);

            const logSize = b.node('basic/console', b.at(3, 460), { title: 'Log size', role: 'io' });
            const logColor = b.node('basic/console', b.at(3, 570), { title: 'Log color', role: 'io' });
            const orders = b.node('events/counter', b.at(3, 680), { title: 'Orders', role: 'state' });
            b.link(s4, 0, logSize, 'log'); b.link(size, 0, logSize, 'msg');
            b.link(s4, 1, logColor, 'log'); b.link(color, 0, logColor, 'msg');
            b.link(s4, 2, orders, 'inc');
            const wOrders = b.node('basic/watch', b.at(4, 680), { title: 'Orders', role: 'output' });
            b.trigger(orders, 'change', wOrders); b.link(orders, 'num', wOrders, 0);

            b.note('Order form. Under the “event” model there are no frames: nodes run only when an event reaches them. Every widget here fires an event when it changes; Sequences fan each event out to a Watch and to the shared change counter. No Play needed.');
            b.section('Form', [size, color, gift, submit], { role: 'input' });
            b.section('Fan out', [s1, s2, s3, s4, merge, changes], { role: 'event' });
            b.section('Live summary', [wSize, wColor, wGift, wChanges], { role: 'output' });
            b.section('On submit', [logSize, logColor, orders, wOrders], { role: 'io' });
        },
    },
    {
        id: 'lg-docs',
        file: 'doc/LG_docs.JSON',
        title: 'Welcome: a tour of LiteGraph',
        description: 'A guided first look: five small live islands show nodes and links, widgets, events, realtime data and text, each with a note on what to try.',
        category: 'flows/mixed', profile: 'mixed', flow: 'mixed', level: 'basic',
        tags: ['intro', 'tour', 'widgets', 'events'],
        packs: ['math', 'interface', 'basic', 'events', 'strings', 'graphics'],
        guide: {
            steps: [
                'Press Play. Each island is independent; read its title, then try what it suggests.',
                'Drag from an output dot to an input dot to make a link; drag a link end away to remove it.',
                'Double-click empty canvas to search for a node and add it.',
            ],
            expected: 'Every island reacts on its own: numbers flow along links, buttons fire events, the plot moves while playing.',
        },
        build(b) {
            // 1 nodes and links
            const n1 = b.node('widget/number', b.at(0, 40), { title: 'A number', props: { value: 20 }, role: 'input', size: [130, 50] });
            const n2 = b.node('widget/number', b.at(0, 140), { title: 'Another', props: { value: 22 }, role: 'input', size: [130, 50] });
            const add = b.node('math/operation', b.at(1, 80), { title: 'Add them', props: { OP: '+' }, role: 'logic' });
            const w1 = b.node('basic/watch', b.at(2, 80), { title: 'The answer', role: 'output' });
            b.link(n1, 0, add, 'A'); b.link(n2, 0, add, 'B'); b.link(add, 0, w1, 0);
            // 2 widgets
            const knob = b.node('widget/knob', b.at(3, 30), { title: 'Turn me', props: { min: 0, max: 1, value: 0.6 }, role: 'input', size: [100, 120] });
            const bar = b.node('widget/progress', b.at(4, 40), { title: 'Follows the knob', role: 'output', size: [200, 40] });
            const slider = b.node('widget/hslider', b.at(4, 140), { title: 'Slide me', props: { value: 0.3 }, role: 'input', size: [200, 40] });
            b.link(knob, 0, bar, 0);
            const w2 = b.node('basic/watch', b.at(5, 140), { title: 'Slider value', role: 'output' });
            b.link(slider, 0, w2, 0);
            // 3 events
            const btn = button(b, b.at(0, 380), 'Click', 'Press me', 20);
            const counter = b.node('events/counter', b.at(1, 360), { title: 'Counts clicks', role: 'state' });
            const w3 = b.node('basic/watch', b.at(2, 380), { title: 'Clicks', role: 'output' });
            b.link(btn, 0, counter, 'inc');
            b.trigger(counter, 'change', w3); b.link(counter, 'num', w3, 0);
            // 4 realtime
            const time = b.node('basic/time', b.at(3, 380), { title: 'Time', role: 'source' });
            const sin = b.node('math/trigonometry', b.at(4, 380), { title: 'Wave', role: 'logic' });
            const plot = b.node('graphics/plot', b.at(5, 360), { title: 'Moves while playing', props: { scale: 1 }, role: 'output', size: [240, 100] });
            b.link(time, 'in sec', sin, 'v'); b.link(sin, 0, plot, 'A');
            // 5 text
            const who = b.node('basic/string', b.at(0, 620), { title: 'Your name', props: { value: 'friend' }, role: 'input', size: [160, 60] });
            const hi = b.node('basic/string', b.at(0, 720), { title: 'Greeting', props: { value: 'Welcome, ' }, role: 'input', size: [160, 60] });
            const cat = b.node('string/concatenate', b.at(1, 660), { title: 'Join', role: 'logic' });
            const banner = b.node('widget/text', b.at(2, 650), { title: 'Banner', props: { fontsize: 22, color: '#9EF' }, role: 'output', size: [240, 60] });
            b.link(hi, 0, cat, 'a'); b.link(who, 0, cat, 'b'); b.link(cat, 0, banner, 0);

            b.note('Welcome to LiteGraph: a visual programming library for the web, with no dependencies. A graph is made of nodes (boxes) joined by links (wires). Data links carry values; dashed event links carry “do it now” signals. Press Play, then explore the five islands below.');
            b.section('1 · Nodes and links: change a number', [n1, n2, add, w1], { role: 'logic' });
            b.section('2 · Widgets: turn and slide', [knob, bar, slider, w2], { role: 'input' });
            b.section('3 · Events: click the button', [btn, counter, w3], { role: 'event' });
            b.section('4 · Realtime: a wave over time', [time, sin, plot], { role: 'source' });
            b.section('5 · Text: type your name', [who, hi, cat, banner], { role: 'output' });
        },
    },
];
