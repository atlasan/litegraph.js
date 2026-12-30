// Audio, MIDI and graphics demos. Audio and MIDI ones `need` a browser device, so the example test
// loads and checks them without running. Built by tools/examples/build-examples.mjs.

const buttonOpts = (text, title, font = 20) => ({ title, props: { text, font_size: font }, size: [110, 50], role: 'input' });
const button = (b, pos, text, title, font) => b.node('widget/button', pos, buttonOpts(text, title, font));
const knob = (b, pos, title, min, max, value, precision = 2) => b.node('widget/knob', pos, { title, props: { min, max, value, precision }, role: 'input', size: [90, 110] });

export default [
    {
        id: 'audio',
        file: 'audio.json',
        title: 'Sound lab: filter and spectrum',
        description: 'A looping sample through a low-pass filter, with knobs for speed, volume, cutoff and resonance. An analyser feeds a live spectrum, a band meter and a level bar.',
        category: 'audio', profile: 'realtime', flow: 'realtime', level: 'intermediate', needs: ['audio'],
        tags: ['audio', 'filter', 'spectrum'],
        packs: ['interface', 'basic', 'audio'],
        guide: {
            steps: [
                'Press Play in the toolbar (the analyser runs per frame), then click ▶ Play on the left: a browser plays sound only after a click.',
                'Turn Cutoff down to muffle the sound; raise Resonance for a sharper peak at the cutoff.',
                'Turn Band to move the marker on the spectrum; the meter shows the level at that frequency.',
            ],
            expected: 'The spectrum dims above the cutoff; the level bar follows the band you mark.',
            settings: ['Source → loop, playbackRate', 'BiquadFilter → type (lowpass, highpass, bandpass …)'],
        },
        build(b) {
            const play = button(b, b.at(0, 20), '▶ Play', 'Start');
            const stop = button(b, b.at(0, 110), '■ Stop', 'Stop');
            const speed = knob(b, b.at(0, 220), 'Speed', 0.25, 2, 1);
            const volume = knob(b, b.at(0, 380), 'Volume', 0, 1, 0.5);
            const source = b.node('audio/source', b.at(1, 60), {
                title: 'Sample (loop)', props: { src: 'demodata/audio.wav', loop: true, autoplay: false }, role: 'io',
                setup: (n) => {
                    n.addInput('Play', b.LiteGraph.ACTION); n.addInput('Stop', b.LiteGraph.ACTION); n.addInput('playbackRate', 'number');
                },
            });
            b.link(play, 0, source, 'Play');
            b.link(stop, 0, source, 'Stop');
            b.link(speed, 0, source, 'playbackRate');
            b.link(volume, 0, source, 'gain');

            const cutoff = knob(b, b.at(1, 340), 'Cutoff Hz', 80, 16000, 4000, 0);
            const q = knob(b, b.at(1, 500), 'Resonance', 0.1, 20, 1, 1);
            const filter = b.node('audio/biquadfilter', b.at(2, 60), {
                title: 'Low-pass filter', props: { type: 'lowpass' }, role: 'io',
                setup: (n) => {
                    n.addInput('frequency', 'number'); n.addInput('Q', 'number');
                },
            });
            b.link(source, 0, filter, 'in');
            b.link(cutoff, 0, filter, 'frequency');
            b.link(q, 0, filter, 'Q');
            const analyser = b.node('audio/analyser', b.at(3, 60), { title: 'Analyser', role: 'io' });
            b.link(filter, 0, analyser, 'in');
            const out = b.node('audio/destination', b.at(3, -80), { title: 'Speakers', role: 'io' });
            b.link(filter, 0, out, 'in');

            const band = knob(b, b.at(2, 340), 'Band Hz', 50, 12000, 1000, 0);
            const signal = b.node('audio/signal', b.at(3, 360), { title: 'Level at band', role: 'logic' });
            b.link(analyser, 'freqs', signal, 'freqs');
            b.link(band, 0, signal, 'band');
            const spectrum = b.node('audio/visualization', b.at(4, 330), { title: 'Spectrum', role: 'output', size: [320, 150] });
            b.link(analyser, 'freqs', spectrum, 'data');
            b.link(band, 0, spectrum, 'mark');
            const level = b.node('widget/progress', b.at(4, 530), { title: 'Band level', role: 'output', size: [320, 40] });
            b.link(signal, 0, level, 0);
            const wBand = b.node('basic/watch', b.at(3, 480), { title: 'Band', role: 'output' });
            b.link(band, 0, wBand, 0);

            b.note('Sound lab. Audio links (thick) carry sound between Web Audio nodes; number links set their parameters live. Press Play in the toolbar, then ▶ Play on the left. Headphones recommended.');
            b.section('Transport', [play, stop, speed, volume], { role: 'input' });
            b.section('Sound path', [source, filter, analyser, out], { role: 'io' });
            b.section('Filter', [cutoff, q], { role: 'input' });
            b.section('Measure', [band, signal, wBand, spectrum, level], { role: 'output' });
        },
    },
    {
        id: 'audio-delay',
        file: 'audio_delay.json',
        title: 'Echo: dry and wet mix',
        description: 'The sample goes straight to a mixer (dry) and through a delay line (wet). Knobs set the echo time and both levels; a spectrum shows the result.',
        category: 'audio', profile: 'realtime', flow: 'realtime', level: 'basic', needs: ['audio'],
        tags: ['audio', 'delay', 'mixer'],
        packs: ['interface', 'audio'],
        guide: {
            steps: [
                'Press Play in the toolbar, then ▶ Play.',
                'Turn Echo time between 0.05 s (slap-back) and 1 s (canyon).',
                'Turn Dry down to hear only the echo.',
            ],
            expected: 'Each sound repeats once after the echo time; the mixer blends the two paths.',
        },
        build(b) {
            const play = button(b, b.at(0, 20), '▶ Play', 'Start');
            const stop = button(b, b.at(0, 110), '■ Stop', 'Stop');
            const source = b.node('audio/source', b.at(1, 40), {
                title: 'Sample (loop)', props: { src: 'demodata/audio.wav', loop: true, autoplay: false }, role: 'io',
                setup: (n) => {
                    n.addInput('Play', b.LiteGraph.ACTION); n.addInput('Stop', b.LiteGraph.ACTION);
                },
            });
            b.link(play, 0, source, 'Play');
            b.link(stop, 0, source, 'Stop');
            const time = knob(b, b.at(1, 220), 'Echo time s', 0.05, 1, 0.35);
            const delay = b.node('audio/delay', b.at(2, 200), { title: 'Delay line', role: 'io' });
            b.link(source, 0, delay, 'in');
            b.link(time, 0, delay, 'time');
            const dry = knob(b, b.at(2, 330), 'Dry', 0, 1, 0.7);
            const wet = knob(b, b.at(2, 480), 'Wet', 0, 1, 0.5);
            const mixer = b.node('audio/mixer', b.at(3, 120), { title: 'Mixer', role: 'io' });
            b.link(source, 0, mixer, 'in1');
            b.link(dry, 0, mixer, 'in1 gain');
            b.link(delay, 0, mixer, 'in2');
            b.link(wet, 0, mixer, 'in2 gain');
            const analyser = b.node('audio/analyser', b.at(4, 120), { title: 'Analyser', role: 'io' });
            b.link(mixer, 0, analyser, 'in');
            const out = b.node('audio/destination', b.at(4, 20), { title: 'Speakers', role: 'io' });
            b.link(mixer, 0, out, 'in');
            const spectrum = b.node('audio/visualization', b.at(4, 280), { title: 'Spectrum', role: 'output', size: [300, 130] });
            b.link(analyser, 'freqs', spectrum, 'data');

            b.note('Echo. One source, two paths: dry goes straight to the mixer, wet passes a delay line first. Press Play in the toolbar, then ▶ Play.');
            b.section('Transport', [play, stop], { role: 'input' });
            b.section('Two paths into one mixer', [source, time, delay, dry, wet, mixer], { role: 'io' });
            b.section('Out', [analyser, out, spectrum], { role: 'output' });
        },
    },
    {
        id: 'audio-reverb',
        file: 'audio_reverb.json',
        title: 'Reverb hall',
        description: 'A convolver applies a recorded hall response (an impulse file) to the sample; dry and wet knobs balance the room against the original.',
        category: 'audio', profile: 'realtime', flow: 'realtime', level: 'basic', needs: ['audio'],
        tags: ['audio', 'reverb', 'convolver'],
        packs: ['interface', 'audio'],
        guide: {
            steps: [
                'Press Play in the toolbar, then ▶ Play.',
                'Turn Wet up and Dry down to stand at the back of the hall.',
                'Drop another impulse file on the Convolver to try a different room.',
            ],
            expected: 'More wet signal sounds farther away and longer; the dry signal stays close.',
        },
        build(b) {
            const play = button(b, b.at(0, 20), '▶ Play', 'Start');
            const stop = button(b, b.at(0, 110), '■ Stop', 'Stop');
            const source = b.node('audio/source', b.at(1, 40), {
                title: 'Sample (loop)', props: { src: 'demodata/audio.wav', loop: true, autoplay: false }, role: 'io',
                setup: (n) => {
                    n.addInput('Play', b.LiteGraph.ACTION); n.addInput('Stop', b.LiteGraph.ACTION);
                },
            });
            b.link(play, 0, source, 'Play');
            b.link(stop, 0, source, 'Stop');
            const hall = b.node('audio/convolver', b.at(2, 200), { title: 'Hall (impulse)', props: { impulse_src: 'demodata/impulse.wav', normalize: true }, role: 'io' });
            b.link(source, 0, hall, 'in');
            const dry = knob(b, b.at(2, 320), 'Dry', 0, 1, 0.6);
            const wet = knob(b, b.at(2, 470), 'Wet', 0, 1, 0.5);
            const mixer = b.node('audio/mixer', b.at(3, 120), { title: 'Mixer', role: 'io' });
            b.link(source, 0, mixer, 'in1');
            b.link(dry, 0, mixer, 'in1 gain');
            b.link(hall, 0, mixer, 'in2');
            b.link(wet, 0, mixer, 'in2 gain');
            const comp = b.node('audio/dynamicsCompressor', b.at(4, 120), { title: 'Keep it safe', props: { threshold: -24, ratio: 4 }, role: 'io' });
            b.link(mixer, 0, comp, 'in');
            const out = b.node('audio/destination', b.at(5, 120), { title: 'Speakers', role: 'io' });
            b.link(comp, 0, out, 'in');

            b.note('Reverb hall. A convolver multiplies the sound by a recorded room response, so the sample seems to play in that hall. A compressor at the end keeps peaks in check. Press Play in the toolbar, then ▶ Play.');
            b.section('Transport', [play, stop], { role: 'input' });
            b.section('Dry and hall into one mixer', [source, hall, dry, wet, mixer], { role: 'io' });
            b.section('Out', [comp, out], { role: 'output' });
        },
    },
    {
        id: 'synth-voice',
        file: 'audio/synth_voice.json',
        title: 'Synth voice with LFO',
        description: 'An oscillator with a waveform picker runs through a filter whose cutoff swings with a slow LFO, then an envelope gated by a toggle. A spectrum and a plot show the sound and the LFO.',
        category: 'audio', profile: 'realtime', flow: 'realtime', level: 'intermediate', needs: ['audio'],
        tags: ['audio', 'synth', 'oscillator', 'lfo', 'envelope'],
        packs: ['interface', 'basic', 'math', 'audio', 'graphics'],
        guide: {
            steps: [
                'Press Play in the toolbar, then switch “Hold note” on: the envelope opens and you hear the tone.',
                'Pick another waveform (square and sawtooth are brighter); change Pitch.',
                'Turn LFO rate and depth: the filter sweeps up and down; the plot shows the cutoff.',
            ],
            expected: 'Switching Hold note off lets the sound fade over the release time.',
        },
        build(b) {
            const wave = b.node('widget/combo', b.at(0, 20), { title: 'Waveform', props: { values: 'sine;triangle;square;sawtooth', value: 'sawtooth' }, role: 'input', size: [150, 60] });
            const pitch = knob(b, b.at(0, 150), 'Pitch Hz', 55, 880, 220, 0);
            const hold = b.node('widget/toggle', b.at(0, 310), { title: 'Hold note', props: { value: false }, role: 'input', size: [150, 50] });
            const volume = knob(b, b.at(0, 420), 'Volume', 0, 1, 0.3);

            const osc = b.node('audio/oscillator', b.at(1, 40), {
                title: 'Oscillator', role: 'io',
                setup: (n) => {
                    n.addInput('frequency', 'number'); n.addInput('type', 'string');
                },
            });
            b.link(pitch, 0, osc, 'frequency');
            b.link(wave, 0, osc, 'type');
            const filter = b.node('audio/biquadfilter', b.at(2, 40), {
                title: 'Filter', props: { type: 'lowpass', Q: 6 }, role: 'io',
                setup: (n) => {
                    n.addInput('frequency', 'number');
                },
            });
            b.link(osc, 0, filter, 'in');
            const env = b.node('audio/adsr', b.at(3, 40), { title: 'Envelope', props: { A: 0.05, D: 0.2, S: 0.6, R: 0.8 }, role: 'io' });
            b.link(filter, 0, env, 'in');
            b.link(hold, 0, env, 'gate');
            const amp = b.node('audio/gain', b.at(4, 40), { title: 'Volume', role: 'io' });
            b.link(env, 0, amp, 'in');
            b.link(volume, 0, amp, 'gain');
            const analyser = b.node('audio/analyser', b.at(5, 40), { title: 'Analyser', role: 'io' });
            b.link(amp, 0, analyser, 'in');
            const out = b.node('audio/destination', b.at(5, -80), { title: 'Speakers', role: 'io' });
            b.link(amp, 0, out, 'in');

            const time = b.node('basic/time', b.at(1, 300), { title: 'Time', role: 'source' });
            const rate = knob(b, b.at(1, 420), 'LFO rate', 0.1, 8, 0.6, 1);
            const depth = knob(b, b.at(2, 420), 'LFO depth', 0, 1, 0.7);
            const phase = b.node('math/operation', b.at(2, 300), { title: 'time × rate', props: { OP: '*' }, role: 'logic' });
            b.link(time, 'in sec', phase, 'A');
            b.link(rate, 0, phase, 'B');
            const lfo = b.node('math/trigonometry', b.at(3, 300), { title: 'LFO −1…1', role: 'logic' });
            b.link(phase, 0, lfo, 'v');
            const amount = b.node('math/operation', b.at(4, 300), { title: 'LFO × depth', props: { OP: '*' }, role: 'logic' });
            b.link(lfo, 0, amount, 'A');
            b.link(depth, 0, amount, 'B');
            const cutoff = b.node('math/range', b.at(5, 300), { title: '→ 200…4000 Hz', props: { in_min: -1, in_max: 1, out_min: 200, out_max: 4000 }, role: 'logic' });
            b.link(amount, 0, cutoff, 'in');
            b.link(cutoff, 'out', filter, 'frequency');

            const spectrum = b.node('audio/visualization', b.at(6, 20), { title: 'Spectrum', role: 'output', size: [280, 130] });
            b.link(analyser, 'freqs', spectrum, 'data');
            const plot = b.node('graphics/plot', b.at(6, 240), { title: 'Cutoff over time', props: { scale: 0.0005 }, role: 'output', size: [280, 110] });
            b.link(cutoff, 'out', plot, 'A');

            b.note('Synth voice. The sound path runs along the top: oscillator → filter → envelope → volume → speakers. Below, a slow LFO (low-frequency oscillator) computed from Time sweeps the filter cutoff every frame. Press Play in the toolbar, then switch Hold note on.');
            b.section('Play it', [wave, pitch, hold, volume], { role: 'input' });
            b.section('Sound path', [osc, filter, env, amp, analyser, out], { role: 'io' });
            b.section('LFO on the cutoff', [time, rate, depth, phase, lfo, amount, cutoff], { role: 'logic' });
            b.section('Look', [spectrum, plot], { role: 'output' });
        },
    },
    {
        id: 'midi-generation',
        file: 'midi/generative_melody.json',
        title: 'Generative melody (MIDI)',
        description: 'A Timer at the chosen tempo asks a generator for notes from a scale; a random transpose and a quantizer keep them in key; an on-screen keyboard shows them and a synth plays them.',
        category: 'audio', profile: 'realtime', flow: 'realtime', level: 'advanced', needs: ['midi'],
        tags: ['midi', 'generative', 'events', 'music'],
        packs: ['midi', 'basic', 'events', 'math', 'interface'],
        guide: {
            steps: [
                'Press Play. Every beat the generator picks the next note of the scale; the keyboard lights it up.',
                'Choose another scale and Mode (sequence walks the scale, random jumps).',
                'Turn Wander to let the random transpose move notes further; the quantizer snaps them back into the scale.',
            ],
            expected: 'A melody that stays in the chosen scale; the MIDI Show node describes each note.',
            settings: ['MIDI Play needs the AudioSynth helper for sound', 'Click keys on the keyboard to play notes yourself'],
        },
        build(b) {
            const tempo = b.node('widget/number', b.at(0, 20), { title: 'Beat ms', props: { value: 400, min: 100, max: 2000, step: 50 }, role: 'input', size: [130, 50] });
            const timer = b.node('events/timer', b.at(1, 20), { title: 'Beat', props: { interval: 400 }, role: 'source', setup: (n) => n.addInput('interval', 'number') });
            b.link(tempo, 0, timer, 'interval');
            const scale = b.node('widget/combo', b.at(0, 150), { title: 'Scale', props: { values: 'C,D,E,G,A;A,C,D,E,G;C,D,E,F,G,A,B;D,F,G,A,C', value: 'C,D,E,G,A' }, role: 'input', size: [200, 60] });
            const octave = b.node('widget/number', b.at(0, 290), { title: 'Octave', props: { value: 4, min: 1, max: 7 }, role: 'input', size: [130, 50] });
            const wander = knob(b, b.at(0, 400), 'Wander', 0, 7, 2, 0);

            const gen = b.node('midi/generator', b.at(2, 40), { title: 'Next note', props: { mode: 'sequence', duration: 0.35 }, role: 'event' });
            b.link(timer, 0, gen, 'generate');
            b.link(scale, 0, gen, 'scale');
            b.link(octave, 0, gen, 'octave');
            const rand = b.node('math/rand', b.at(1, 480), { title: 'Random step', props: { min: 0, max: 1 }, role: 'source' });
            const amount = b.node('math/operation', b.at(2, 480), { title: 'step × wander', props: { OP: '*' }, role: 'logic' });
            b.link(rand, 0, amount, 'A');
            b.link(wander, 0, amount, 'B');
            const whole = b.node('math/floor', b.at(3, 480), { title: 'whole semitones', role: 'logic' });
            b.link(amount, 0, whole, 'in');
            const transpose = b.node('midi/transpose', b.at(3, 40), { title: 'Transpose', role: 'event' });
            b.link(gen, 0, transpose, 'in');
            b.link(whole, 0, transpose, 'amount');
            const quantize = b.node('midi/quantize', b.at(4, 40), { title: 'Snap to scale', role: 'event' });
            b.link(transpose, 0, quantize, 'note');
            b.link(scale, 0, quantize, 'scale');

            const keys = b.node('midi/keys', b.at(3, 250, 0, { span: true }), { title: 'Keyboard', props: { num_octaves: 3, start_octave: 3 }, role: 'output', size: [420, 110] });
            b.link(quantize, 0, keys, 'note');
            const play = b.node('midi/play', b.at(5, 40), { title: 'Synth', props: { volume: 0.4, duration: 0.5 }, role: 'io' });
            b.link(keys, 0, play, 'note');
            const show = b.node('midi/show', b.at(6, 40), { title: 'Last note', role: 'output', size: [200, 50] });
            b.link(play, 0, show, 'on_midi');

            b.note('Generative melody. Events carry MIDI notes from left to right: Beat → generator → transpose → snap to scale → keyboard → synth → show. The random transpose is pulled fresh for every note. Press Play.');
            b.section('Tempo and scale', [tempo, scale, octave, wander], { role: 'input' });
            b.section('Note pipeline', [timer, gen, transpose, quantize, play, show], { role: 'event' });
            b.section('Wander', [rand, amount, whole], { role: 'logic' });
            b.section('See it', [keys], { role: 'output' });
        },
    },
    {
        id: 'image-fade',
        file: 'graphics/day_night_fade.json',
        title: 'Day and night crossfade',
        description: 'Two pictures, day and night, blend into one; the fade follows a slow sine over time or the manual slider. Frames show both inputs and the result.',
        category: 'graphics', profile: 'realtime', flow: 'realtime', level: 'basic',
        tags: ['images', 'canvas', 'fade', 'time'],
        packs: ['graphics', 'interface', 'math', 'basic'],
        guide: {
            steps: [
                'Press Play: the scene turns from day to night and back.',
                'Switch Auto off and drag the Manual slider to set the fade yourself.',
                'Drop your own images on the Image nodes to fade between them.',
            ],
            expected: 'At fade 0 the day picture shows, at 1 the night picture.',
        },
        build(b) {
            const day = b.node('graphics/image', b.at(0, 20), { title: 'Day', props: { url: 'demodata/day.svg' }, role: 'source' });
            const night = b.node('graphics/image', b.at(0, 140), { title: 'Night', props: { url: 'demodata/night.svg' }, role: 'source' });
            const time = b.node('basic/time', b.at(0, 460), { title: 'Time', role: 'source' });
            const slow = b.node('math/scale', b.at(1, 460), { title: '× 0.5', props: { factor: 0.5 }, role: 'logic' });
            b.link(time, 'in sec', slow, 0);
            const wave = b.node('math/trigonometry', b.at(2, 460), { title: 'Sine 0…1', props: { amplitude: 0.5, offset: 0.5 }, role: 'logic' });
            b.link(slow, 0, wave, 'v');
            const manual = b.node('widget/hslider', b.at(1, 570), { title: 'Manual', props: { value: 0.5 }, role: 'input', size: [170, 40] });
            const auto = b.node('widget/toggle', b.at(2, 570), { title: 'Auto', props: { value: true }, role: 'input', size: [120, 50] });
            const pick = b.node('math/gate', b.at(3, 510), { title: 'Fade amount', role: 'logic' });
            b.link(auto, 0, pick, 'v');
            b.link(wave, 0, pick, 'A');
            b.link(manual, 0, pick, 'B');

            const fade = b.node('graphics/imagefade', b.at(3, 60), { title: 'Crossfade', role: 'logic' });
            b.link(day, 0, fade, 'img1');
            b.link(night, 0, fade, 'img2');
            b.link(pick, 0, fade, 'fade');
            const out = b.node('graphics/frame', b.at(4, 20), { title: 'Result', role: 'output', size: [260, 260] });
            b.link(fade, 0, out, 0);
            const fDay = b.node('graphics/frame', b.at(1, 20), { title: 'Day', role: 'output', size: [120, 120] });
            const fNight = b.node('graphics/frame', b.at(2, 20), { title: 'Night', role: 'output', size: [120, 120] });
            b.link(day, 0, fDay, 0);
            b.link(night, 0, fNight, 0);
            const bar = b.node('widget/progress', b.at(4, 330), { title: 'Fade', role: 'output', size: [260, 40] });
            b.link(pick, 0, bar, 0);

            b.note('Day and night crossfade. Image nodes load pictures; Crossfade draws the second over the first with the fade as its opacity. The fade comes from a slow sine over Time, or from the slider when Auto is off. Press Play.');
            b.section('Pictures', [day, night, fDay, fNight], { role: 'source' });
            b.section('Fade amount', [time, slow, wave, manual, auto, pick], { role: 'logic' });
            b.section('Blend and show', [fade, out, bar], { role: 'output' });
        },
    },
    {
        id: 'canvas-drawing',
        file: 'graphics/canvas_drawing.json',
        title: 'Canvas drawing: bouncing blocks',
        description: 'A canvas cleared every frame, with three rectangles whose positions follow sines and noise over time, shown in a Frame. Sliders set the speed and block size.',
        category: 'graphics', profile: 'realtime', flow: 'realtime', level: 'intermediate',
        tags: ['canvas', 'drawing', 'animation', 'time'],
        packs: ['graphics', 'interface', 'math', 'basic'],
        guide: {
            steps: [
                'Press Play: three blocks move over the canvas.',
                'Drag Speed and Size; the animation follows at once.',
                'Open a Draw Rectangle node’s properties to change its color.',
            ],
            expected: 'The canvas is cleared each frame (autoclear), so the blocks leave no trail. Turn autoclear off to paint trails.',
        },
        build(b) {
            const time = b.node('basic/time', b.at(0, 20), { title: 'Time', role: 'source' });
            const speed = b.node('widget/hslider', b.at(0, 140), { title: 'Speed', props: { min: 0.2, max: 4, value: 1.2 }, role: 'input', size: [170, 40] });
            const sizeS = b.node('widget/hslider', b.at(0, 240), { title: 'Size', props: { min: 10, max: 120, value: 48 }, role: 'input', size: [170, 40] });
            const t = b.node('math/operation', b.at(1, 60), { title: 'time × speed', props: { OP: '*' }, role: 'logic' });
            b.link(time, 'in sec', t, 'A');
            b.link(speed, 0, t, 'B');

            const xWave = b.node('math/trigonometry', b.at(2, 0), { title: 'x wave', props: { amplitude: 200, offset: 230 }, role: 'logic', setup: (n) => n.addOutput('cos', 'number') });
            b.link(t, 0, xWave, 'v');
            const noise = b.node('math/noise', b.at(2, 160), { title: 'wobble', props: { min: 40, max: 420, speed: 0.8 }, role: 'source' });
            b.link(t, 0, noise, 'in');
            const fast = b.node('math/scale', b.at(1, 200), { title: '× 2.3', props: { factor: 2.3 }, role: 'logic' });
            b.link(t, 0, fast, 0);
            const yWave = b.node('math/trigonometry', b.at(2, 290), { title: 'y wave', props: { amplitude: 180, offset: 230 }, role: 'logic' });
            b.link(fast, 0, yWave, 'v');

            const canvas = b.node('graphics/canvas', b.at(3, -60), { title: 'Canvas 512²', props: { width: 512, height: 512, autoclear: true }, role: 'io' });
            const colors = ['#FF7A59', '#59C3FF', '#FFD166'];
            const rects = colors.map((color, i) => {
                const r = b.node('graphics/drawRectangle', b.at(3, 70 + i * 150), { title: ['Coral block', 'Sky block', 'Sun block'][i], props: { color, opacity: 0.9 }, role: 'io' });
                b.link(canvas, 0, r, 'canvas');
                b.link(sizeS, 0, r, 'w');
                b.link(sizeS, 0, r, 'h');
                return r;
            });
            b.link(xWave, 'sin', rects[0], 'x'); b.link(yWave, 0, rects[0], 'y');
            b.link(xWave, 'cos', rects[1], 'x'); b.link(noise, 0, rects[1], 'y');
            b.link(noise, 0, rects[2], 'x'); b.link(xWave, 'sin', rects[2], 'y');
            const frame = b.node('graphics/frame', b.at(4, 20), { title: 'Canvas view', role: 'output', size: [300, 300] });
            b.link(canvas, 0, frame, 0);

            b.note('Canvas drawing. The Canvas node owns a 512 × 512 drawing surface; each Draw Rectangle paints on it every frame, at a position computed from Time. The Frame shows the surface. Press Play.');
            b.section('Clock and sliders', [time, speed, sizeS], { role: 'input' });
            b.section('Motion', [t, xWave, noise, fast, yWave], { role: 'logic' });
            b.section('Draw', [canvas, ...rects], { role: 'io' });
            b.section('Show', [frame], { role: 'output' });
        },
    },
];
