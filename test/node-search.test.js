import { LiteGraph } from '../src/litegraph.js';
import { NodeSearch } from '../src/nodesearch.js';

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    const reg = (type, def, slots = {}) => {
        class N { static def = def; constructor() { for (const [n, t] of slots.in ?? []) this.addInput(n, t); for (const [n, t] of slots.out ?? []) this.addOutput(n, t); } }
        LiteGraph.registerNodeType(type, N);
        for (const [, t] of slots.in ?? []) LiteGraph.registerNodeAndSlotType(type, t);
        for (const [, t] of slots.out ?? []) LiteGraph.registerNodeAndSlotType(type, t, true);
    };
    reg('qs/add', { display_name: 'Add', description: 'sum of two numbers', search_aliases: ['plus'], inputs: [{ name: 'a', type: 'number' }, { name: 'b', type: 'number' }], outputs: [{ name: 'sum', type: 'number' }], source: 'core' });
    reg('qs/adder_deluxe', { display_name: 'Deluxe Adder', description: 'adds' , source: 'pack-x' });
    reg('qs/text/concat', { display_name: 'Concat', description: 'joins strings', search_aliases: ['join'], source: 'core' }, { in: [['a', 'string']], out: [['s', 'string']] });
    reg('qs/old_add', { display_name: 'Old Add', deprecated: true });
    reg('qs/beta_add', { display_name: 'Beta Add', experimental: true });
});

const types = () => Object.keys(LiteGraph.registered_node_types).filter((t) => t.startsWith('qs/'));
const search = (q) => LiteGraph.nodeSearch.search(q, { types: types() }).map((r) => r.type);

test('parseQuery separates words from i:/o:/c:/s: filters', () => {
    const q = NodeSearch.parseQuery('Add  i:Number c:math s:core extra');
    expect(q.terms).toEqual(['add', 'extra']);
    expect(q.filters).toMatchObject({ i: ['number'], o: [], c: ['math'], s: ['core'] });
    const empty = NodeSearch.parseQuery('');
    expect(empty.terms).toEqual([]);
    expect(empty.phrases).toEqual([]);
    expect(empty.tokens).toEqual([]);
    expect(empty.filters).toMatchObject({ i: [], o: [], c: [], s: [] });
});

test('ranking: exact title beats prefix beats alias beats description', () => {
    expect(search('add')).toEqual(['qs/add', 'qs/beta_add', 'qs/adder_deluxe']); // exact, whole word, word prefix
    expect(search('plus')).toEqual(['qs/add']);               // alias
    expect(search('joins')).toEqual(['qs/text/concat']);       // description
    expect(search('add sum')).toEqual(['qs/add']);              // every word must match
    expect(search('nothing-like-this')).toEqual([]);
});

test('filters narrow by slot types, category and source', () => {
    expect(search('i:number')).toEqual(['qs/add']);            // from the declared def inputs
    expect(search('i:string')).toEqual(['qs/text/concat']);    // from the slot-type registry
    expect(search('o:string')).toEqual(['qs/text/concat']);
    expect(search('c:qs/text')).toEqual(['qs/text/concat']);
    expect(search('c:qs').length).toBeGreaterThan(2);           // sub-categories included
    expect(search('s:pack-x')).toEqual(['qs/adder_deluxe']);
    expect(search('add s:core')).toEqual(['qs/add']);
});

test('definition filters: deprecated hidden by default, settings toggle them, custom filters dispose', () => {
    expect(search('old')).toEqual([]);
    expect(search('beta')).toEqual(['qs/beta_add']);
    LiteGraph.settings.set('LiteGraph.Search.ShowDeprecated', true);
    LiteGraph.settings.set('LiteGraph.Search.ShowExperimental', false);
    try {
        expect(search('old')).toEqual(['qs/old_add']);
        expect(search('beta')).toEqual([]);
    } finally {
        LiteGraph.settings.reset('LiteGraph.Search.ShowDeprecated');
        LiteGraph.settings.reset('LiteGraph.Search.ShowExperimental');
    }
    const dispose = LiteGraph.nodeSearch.registerFilter({ id: 'test.no-text', predicate: (def) => !def.type.startsWith('qs/text') });
    expect(search('concat')).toEqual([]);
    dispose();
    expect(search('concat')).toEqual(['qs/text/concat']);
    expect(LiteGraph.nodeSearch.listFilters().map((f) => f.id)).toEqual(expect.arrayContaining(['core.deprecated', 'core.experimental']));
});

test('o: and i: match a type without a def that was never created (state audit D-8)', () => {
    class Plain { constructor() { this.addInput('x', 'vec9'); this.addOutput('y', 'quaternion9'); } }
    LiteGraph.registerNodeType('qs/plain_probe', Plain); // no def slots; outputs are not in the registry
    expect(search('o:quaternion9')).toEqual(['qs/plain_probe']);
    expect(search('i:vec9')).toEqual(['qs/plain_probe']);
    expect(search('o:vec9')).toEqual([]);
});

test('a type whose constructor throws is left out of slot filters, not the search', () => {
    class Broken { constructor() { throw new Error('needs a host'); } }
    LiteGraph.registerNodeType('qs/broken_probe', Broken);
    expect(search('o:quaternion9')).toEqual(['qs/plain_probe']);
    expect(search('broken')).toEqual(['qs/broken_probe']);
});

describe('index and matcher (node search plan, step 3)', () => {
    const ns = () => LiteGraph.nodeSearch;
    const value = (text) => NodeSearch._value(text);
    const tier = (term, text, fuzzy = 'typo') => NodeSearch._matchValue(term, value(text), fuzzy)?.score ?? null;

    test('normalize folds case and accents; tokenize splits punctuation and camelCase', () => {
        expect(NodeSearch.normalize('Café ÉTÉ')).toBe('cafe ete');
        expect(NodeSearch.tokenize('toUpperCase')).toEqual(['to', 'upper', 'case']);
        expect(NodeSearch.tokenize('JSONParse')).toEqual(['json', 'parse']);
        expect(NodeSearch.tokenize('math3d/vec3-to-xyz')).toEqual(['math3d', 'vec3', 'to', 'xyz']);
        expect(NodeSearch.tokenize('Vec3->XYZ')).toEqual(['vec3', 'xyz']);
        expect(value('To Upper').initials).toBe('tu');
    });

    test('editDistance counts a transposition as one edit and stops early', () => {
        expect(NodeSearch.editDistance('clmap', 'clamp')).toBe(1);
        expect(NodeSearch.editDistance('smothstep', 'smoothstep')).toBe(1);
        expect(NodeSearch.editDistance('abc', 'xyz', 1)).toBe(2);
        expect(NodeSearch.editDistance('a', 'abcdef', 2)).toBe(3);
    });

    test('tiers rank exact > first word > word > prefix > word prefix > initials > substring > typo > subsequence', () => {
        const scores = [
            tier('clamp', 'Clamp'),               // exact
            tier('json', 'JSON Parse'),           // first word
            tier('parse', 'JSON Parse'),          // whole word
            tier('clam', 'Clamp'),                // value prefix
            tier('par', 'JSON Parse'),            // word prefix
            tier('tuc', 'toUpperCase'),           // initials
            tier('tu', 'toUpperCase'),            // prefix of the initials
            tier('ppe', 'toUpperCase'),           // substring
            tier('clmap', 'Clamp'),               // typo
            tier('mltpy', 'Multiply'),            // subsequence
        ];
        expect(scores.every((s) => s !== null)).toBe(true);
        expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    });

    test('typos need 4 letters for one edit and 8 for two; fuzzy levels switch tiers off', () => {
        expect(tier('clmp', 'Clamp')).not.toBeNull();            // one edit at 4 letters
        expect(tier('clp', 'Clamp')).toBeGreaterThan(0);          // 3 letters: subsequence only
        expect(tier('xlp', 'Clamp')).toBeNull();
        expect(tier('trigonmetri', 'Trigonometry')).not.toBeNull(); // two edits at 11 letters
        expect(tier('clmpa', 'Clamp')).toBeNull();               // two edits at 5 letters
        expect(tier('clmap', 'Clamp', 'subsequence')).toBeNull();
        expect(tier('mltpy', 'Multiply', 'off')).toBeNull();
        expect(tier('add', 'math3d/vec3-dot')).toBeNull();       // letters too scattered
    });

    test('initials and fuzzy tiers skip descriptions; search returns title ranges', () => {
        ns().invalidate();
        expect(search('sotn')).toEqual([]);                       // "sum of two numbers" is a description
        const [hit] = ns().search('deluxe add', { types: types() });
        expect(hit.type).toBe('qs/adder_deluxe');
        expect(hit.ranges).toEqual([[0, 6], [7, 10]]);            // "Deluxe" and "Add" of "Deluxe Adder"
    });

    test('words in query order earn a bonus', () => {
        const order = (q) => ns().scoreDefinition(LiteGraph.getNodeDefinition('qs/beta_add'), NodeSearch.parseQuery(q)).score;
        expect(order('beta add')).toBeGreaterThan(order('add beta'));
    });

    test('configure: fuzzy level and field weights; the setting applies when configure leaves it unset', () => {
        try {
            expect(search('concta')).toEqual(['qs/text/concat']);
            LiteGraph.settings.set('LiteGraph.Search.Fuzzy', 'off');
            expect(search('concta')).toEqual([]);
            ns().configure({ fuzzy: 'typo' });
            expect(search('concta')).toEqual(['qs/text/concat']);
            ns().configure({ weights: { description: 0 } });
            expect(search('strings')).toEqual([]);
        } finally {
            ns().configure({ fuzzy: null, weights: { description: 0.25 } });
            LiteGraph.settings.reset('LiteGraph.Search.Fuzzy');
        }
        expect(search('strings')).toEqual(['qs/text/concat']);
    });

    test('entries follow the definition: refresh, unregister, tags and keywords', () => {
        expect(search('stitch')).toEqual([]);
        LiteGraph.declareNodeSearch('qs/text/concat', { keywords: ['stitch'] });
        expect(search('stitch')).toEqual(['qs/text/concat']);
        class Temp { static title = 'Temporary Thing'; }
        LiteGraph.registerNodeType('qs/temp', Temp);
        expect(search('temporary')).toEqual(['qs/temp']);
        LiteGraph.unregisterNodeType('qs/temp');
        expect(search('temporary')).toEqual([]);
    });

    test('slot types are resolved once per registry version: no probe construction while typing', () => {
        let built = 0;
        class Counted { constructor() { built++; this.addInput('x', 'counted_in'); } }
        LiteGraph.registerNodeType('qs/counted', Counted);
        for (const q of ['c', 'co', 'cou', 'count']) search(q);
        expect(built).toBe(0);                                    // words never probe
        for (const q of ['i:counted_in', 'cou i:counted_in', 'count i:counted_in']) expect(search(q)).toEqual(['qs/counted']);
        expect(built).toBeLessThanOrEqual(1);                     // probed once at most, then cached
        LiteGraph.registerNodeAndSlotType('qs/counted', 'other_in');
        expect(search('i:other_in')).toEqual(['qs/counted']);     // a new registry entry is seen
    });
});

describe('query language (node search plan, step 4)', () => {
    /** the 0.18 parser, kept here to prove that old queries parse the same way */
    const parse018 = (text) => {
        const query = { terms: [], filters: { i: [], o: [], c: [], s: [] } };
        for (const token of String(text ?? '').trim().split(/\s+/)) {
            if (!token) continue;
            const match = /^([ioIOcCsS]):(.+)$/.exec(token);
            if (match) query.filters[match[1].toLowerCase()].push(match[2].toLowerCase());
            else query.terms.push(token.toLowerCase());
        }
        return query;
    };

    test('every query without the new syntax parses as in 0.18', () => {
        const old = [
            '', '   ', 'add', 'Add  i:Number c:math s:core extra', 'O:String', 'c:math/trig sin', 'vec3-length', 'nothing-like-this',
            'a-b c_d', 'x:y', 'http://example', '-', '- add', '-1', '3-4', 'i:number,string', 'math/clamp', 'toUpperCase', 'ÉTÉ',
            'i:a i:b o:c', 'tab\tseparated', 'S:core-x', 'e:mail', 'é:x',
        ];
        for (const text of old) {
            const expected = parse018(text);
            const q = NodeSearch.parseQuery(text);
            expect({ text, terms: q.terms, filters: { i: q.filters.i, o: q.filters.o, c: q.filters.c, s: q.filters.s } }).toEqual({ text, ...expected });
            expect(q.phrases).toEqual([]);
            expect(q.exclude.terms).toEqual([]);
        }
    });

    test('tokens keep their positions in the text', () => {
        const text = 'add  -c:math "to upper" #pure is:fav p:"my pack" i: -vec3';
        const q = NodeSearch.parseQuery(text);
        expect(q.tokens.map((t) => [t.kind, t.prefix ?? null, t.value, t.negate])).toEqual([
            ['term', null, 'add', false], ['filter', 'c', 'math', true], ['phrase', null, 'to upper', false], ['filter', 't', 'pure', false],
            ['filter', 'is', 'fav', false], ['filter', 'p', 'my pack', false], ['filter', 'i', '', false], ['term', null, 'vec3', true],
        ]);
        for (const token of q.tokens) expect(text.slice(token.start, token.end)).toBe(token.raw);
        expect(q.phrases).toEqual(['to upper']);
        expect(q.filters).toMatchObject({ c: [], t: ['pure'], is: ['fav'], p: ['my pack'], i: [''] });
        expect(q.exclude).toMatchObject({ terms: ['vec3'], filters: { c: ['math'] } });
    });

    test('an unclosed quote runs to the end (still typing); an empty one is ignored', () => {
        expect(NodeSearch.parseQuery('"to upp').phrases).toEqual(['to upp']);
        expect(NodeSearch.parseQuery('add ""').tokens.map((t) => t.raw)).toEqual(['add']);
        expect(NodeSearch.parseQuery('c:"my cat').filters.c).toEqual(['my cat']);
    });

    test('phrases match words next to each other, in order', () => {
        expect(search('"deluxe adder"')).toEqual(['qs/adder_deluxe']);
        expect(search('"adder deluxe"')).toEqual(['qs/adder_deluxe']);   // the type's words, in that order
        expect(search('"add deluxe"')).toEqual([]);
        expect(search('"of two"')).toEqual(['qs/add']);                   // anywhere, the description too
        expect(search('"two of"')).toEqual([]);
        const [hit] = LiteGraph.nodeSearch.search('"deluxe ad"', { types: types() });
        expect(hit.ranges).toEqual([[0, 9]]);                             // highlighted in the title
    });

    test('a leading - excludes words, phrases and prefixes', () => {
        expect(search('add')).toContain('qs/adder_deluxe');
        expect(search('add -deluxe')).not.toContain('qs/adder_deluxe');
        expect(search('add -delu')).not.toContain('qs/adder_deluxe');     // a word start is enough
        expect(search('add -"deluxe adder"')).not.toContain('qs/adder_deluxe');
        expect(search('add -s:core')).not.toContain('qs/add');
        expect(search('add -sum')).toContain('qs/add');                   // descriptions do not exclude
        expect(search('-c:qs/text c:qs')).not.toContain('qs/text/concat');
        expect(search('i: c:qs')).toEqual(expect.arrayContaining(['qs/add', 'qs/text/concat']));
        expect(search('-i: c:qs')).not.toContain('qs/add');
        expect(search('-i: c:qs')).toContain('qs/adder_deluxe');
    });

    test('#tag and t:tag match a tag or its start', () => {
        LiteGraph.declareNodeSearch(['qs/text/concat'], { tags: ['textual'] });
        expect(search('#textual')).toEqual(['qs/text/concat']);
        expect(search('t:text')).toEqual(['qs/text/concat']);
        expect(search('#text -t:textual')).toEqual([]);
        expect(search('#nope')).toEqual([]);
    });

    test('p: matches a pack id', () => {
        const all = Object.keys(LiteGraph.registered_node_types);
        const def = all.map((t) => LiteGraph.getNodeDefinition(t)).find((d) => d?.pack?.id);
        expect(def).toBeTruthy();
        const id = def.pack.id;
        const hits = LiteGraph.nodeSearch.search(`p:${id}`);
        expect(hits.length).toBeGreaterThan(0);
        for (const hit of hits) expect(hit.def.pack.id.toLowerCase()).toContain(id.toLowerCase());
        expect(LiteGraph.nodeSearch.search(`-p:${id}`).some((hit) => hit.def.pack?.id === id)).toBe(false);
    });

    test('is: flags read favourites and recents, and lift the hiding filters', () => {
        expect(search('is:deprecated')).toEqual(['qs/old_add']);          // hidden by default, asked for here
        expect(search('old -is:deprecated')).toEqual([]);
        expect(search('is:exp')).toEqual(['qs/beta_add']);                // a unique start names the flag
        expect(search('is:nonsense')).toEqual([]);
        LiteGraph.settings.set('LiteGraph.Palette.Favorites', ['qs/add']);
        LiteGraph.settings.set('LiteGraph.Palette.Recent', ['qs/text/concat', 'qs/add']);
        try {
            expect(search('is:favorite')).toEqual(['qs/add']);
            expect(search('is:favourite')).toEqual(['qs/add']);
            expect(search('is:recent').sort()).toEqual(['qs/add', 'qs/text/concat']);
            expect(search('is:recent -is:fav')).toEqual(['qs/text/concat']);
        } finally {
            LiteGraph.settings.reset('LiteGraph.Palette.Favorites');
            LiteGraph.settings.reset('LiteGraph.Palette.Recent');
        }
        expect(NodeSearch.resolveFlag('fav')).toBe('favorite');
        expect(NodeSearch.resolveFlag('e')).toBe('experimental');
    });

    test('registerQueryPrefix adds a prefix the parser and the search know; built-ins stay', () => {
        const ns = LiteGraph.nodeSearch;
        expect(NodeSearch.parseQuery('src:pack-x').terms).toEqual(['src:pack-x']); // unknown: a word
        const dispose = ns.registerQueryPrefix('src', { describe: 'exact source', match: (def, value) => String(def.source ?? '').toLowerCase() === value });
        try {
            expect(NodeSearch.parseQuery('SRC:Pack-X').filters.src).toEqual(['pack-x']);
            expect(search('src:pack-x')).toEqual(['qs/adder_deluxe']);
            expect(search('add -src:core')).not.toContain('qs/add');
            expect(ns.listQueryPrefixes().map((p) => p.prefix)).toEqual(['i', 'o', 'c', 's', 'p', 't', 'is', 'src']);
            expect(ns.listQueryPrefixes().find((p) => p.prefix === 'is').values).toEqual(['favorite', 'recent', 'deprecated', 'experimental', 'unsupported', 'all']);
        } finally {
            dispose();
        }
        expect(NodeSearch.parseQuery('src:pack-x').terms).toEqual(['src:pack-x']);
        expect(() => ns.registerQueryPrefix('c', { match: () => true })).toThrow(/built in/);
        expect(() => ns.registerQueryPrefix('9x', { match: () => true })).toThrow(TypeError);
        expect(() => ns.registerQueryPrefix('ok', {})).toThrow(TypeError);
    });

    test('a bare filters object (the 0.18 shape) still works with matchesFilters', () => {
        const def = LiteGraph.getNodeDefinition('qs/add');
        expect(NodeSearch.matchesFilters(def, { i: ['number'], o: [], c: [], s: [] })).toBe(true);
        expect(NodeSearch.matchesFilters(def, { i: ['string'], o: [], c: [], s: [] })).toBe(false);
        expect(LiteGraph.nodeSearch.matchesQueryFilters(def, { i: [], o: [], c: ['qs'], s: [] })).toBe(true);
    });
});

describe('type compatibility (node search plan, step 5)', () => {
    const qc = () => Object.keys(LiteGraph.registered_node_types).filter((t) => t.startsWith('qc/'));
    const ctxSearch = (q, context, options = {}) => LiteGraph.nodeSearch.search(q, { types: qc(), context, ...options });
    beforeAll(() => {
        // slots declared in the definition (the precise path) and added by the constructor alike
        const reg = (type, inputs, outputs = [], declare = true) => {
            class N { constructor() { for (const [n, t] of inputs) this.addInput(n, t); for (const [n, t] of outputs) this.addOutput(n, t); } }
            if (declare) N.def = { inputs: inputs.map(([name, t]) => ({ name, type: t })), outputs: outputs.map(([name, t]) => ({ name, type: t })) };
            LiteGraph.registerNodeType(type, N);
        };
        reg('qc/exact', [['flag', 'boolean'], ['x', 'number']], [['y', 'number']]);
        reg('qc/multi', [['v', 'number,string']], [['s', 'string']]);
        reg('qc/any', [['in', '*']], [['out', '*']]);
        reg('qc/text', [['s', 'string']], [['n', 'number']]);
        reg('qc/on_event', [['go', LiteGraph.ACTION]], [['done', LiteGraph.EVENT]]);
        // no definition slots: the search knows its types from the slot-type registry only
        reg('ql/legacy', [['any', '*'], ['n', 'number']], [], false);
        LiteGraph.registerNodeAndSlotType('ql/legacy', '*');
        LiteGraph.registerNodeAndSlotType('ql/legacy', 'number');
    });

    test('slotMatch grades: exact, member, wildcard, none; events meet events', () => {
        const m = NodeSearch.slotMatch;
        expect(m('number', 'number')).toBe(3);
        expect(m('NUMBER', 'number')).toBe(3);
        expect(m('number', 'number,string')).toBe(2);
        expect(m('number', 'string|number', 'output')).toBe(2);
        expect(m('number', '*')).toBe(1);
        expect(m('number', '')).toBe(1);
        expect(m('number', 0)).toBe(1);
        expect(m('number', 'string')).toBe(0);
        expect(m(LiteGraph.EVENT, LiteGraph.ACTION)).toBe(3);
        expect(m('_event_', LiteGraph.ACTION)).toBe(3);
        expect(m('event', '-1')).toBe(3);
        expect(m(LiteGraph.EVENT, '*')).toBe(0);
        expect(m('number', LiteGraph.ACTION)).toBe(0);
    });

    test('LiteGraph.isValidConnection has the final word: related when it accepts more, 0 when it refuses', () => {
        const original = LiteGraph.isValidConnection;
        try {
            LiteGraph.isValidConnection = function (a, b) { return (a === 'int' && b === 'number') || original.call(this, a, b); };
            expect(NodeSearch.slotMatch('int', 'number')).toBe(1.5);         // a host's rule
            expect(NodeSearch.slotMatch('int', 'number', 'output')).toBe(0); // number → int is not accepted
            LiteGraph.isValidConnection = () => false;
            expect(NodeSearch.slotMatch('number', 'number')).toBe(0);
        } finally {
            LiteGraph.isValidConnection = original;
        }
        expect(NodeSearch.slotMatch('number', 'number')).toBe(3);
    });

    test('from a number output: exact before multi-type before wildcard, each with its slot and group', () => {
        const results = ctxSearch('', { from: 'output', type: 'number' });
        expect(results.map((r) => r.type)).toEqual(['qc/exact', 'qc/multi', 'qc/any']);
        expect(results.map((r) => r.group)).toEqual(['match', 'match', 'generic']);
        expect(results[0].slot).toEqual({ index: 1, name: 'x', type: 'number', grade: 3 }); // not the first input
        expect(results[1].slot).toMatchObject({ index: 0, grade: 2 });
    });

    test('no-probe search uses only known slots for link contexts and query filters', () => {
        let constructed = 0;
        class Dynamic {
            constructor() {
                constructed++;
                this.addInput('in', 'number');
                this.addOutput('out', 'number');
            }
        }
        const type = 'qc/dynamic-no-probe';
        LiteGraph.registerNodeType(type, Dynamic);
        try {
            const search = LiteGraph.nodeSearch;
            const context = { from: 'output', type: 'number' };
            const noProbe = { types: [type], probe: false };
            expect(search.search('', { ...noProbe, context })).toEqual([]);
            expect(search.search('i:number o:number', noProbe)).toEqual([]);
            expect(search.search('-i:text', noProbe)[0].type).toBe(type);
            expect(constructed).toBe(0);
            expect(search.search('', { types: ['qc/exact'], probe: false, context })[0].slot).toMatchObject({ index: 1 });
            expect(search.search('', { types: [type], context })[0].slot).toMatchObject({ index: 0 });
            expect(constructed).toBe(1);
        } finally {
            LiteGraph.unregisterNodeType(type);
        }
    });

    test('a type known only from the slot-type registry: the type without an index, the slot found on the instance', () => {
        const [hit] = LiteGraph.nodeSearch.search('', { types: ['ql/legacy'], context: { from: 'output', type: 'number' } });
        expect(hit.slot).toMatchObject({ index: -1, name: null, type: 'number', grade: 3 });
        const legacy = LiteGraph.createNode('ql/legacy');
        expect(LiteGraph.nodeSearch.bestNodeSlot(legacy, { from: 'output', type: 'number' })).toEqual({ index: 1, name: 'n', type: 'number', grade: 3 });
        const node = LiteGraph.createNode('qc/exact');
        expect(LiteGraph.nodeSearch.bestNodeSlot(node, { from: 'output', type: 'number' })).toEqual({ index: 1, name: 'x', type: 'number', grade: 3 }); // not the first input
        expect(LiteGraph.nodeSearch.bestNodeSlot(node, { from: 'input', type: 'number' })).toMatchObject({ index: 0, name: 'y' });
        expect(LiteGraph.nodeSearch.bestNodeSlot(node, { from: 'output', type: 'quaternion42' })).toBeNull();
    });

    test('towards an input: the node needs an output that gives the type', () => {
        const results = ctxSearch('', { from: 'input', type: 'number' });
        expect(results.map((r) => r.type)).toEqual(['qc/exact', 'qc/text', 'qc/any']);
        expect(results[1].slot).toMatchObject({ index: 0, name: 'n' });
    });

    test('an event output finds action inputs only', () => {
        expect(ctxSearch('', { from: 'output', type: LiteGraph.EVENT }).map((r) => r.type)).toEqual(['qc/on_event']);
        expect(ctxSearch('', { from: 'input', type: LiteGraph.ACTION }).map((r) => r.type)).toEqual(['qc/on_event']);
    });

    test('no result offers a slot the canvas would refuse', () => {
        // the qs/ fixtures declare def slots their constructors do not add; the search box checks the real slot
        const all = Object.keys(LiteGraph.registered_node_types).filter((t) => !t.startsWith('qs/'));
        for (const type of ['number', 'string', 'boolean', '*', LiteGraph.EVENT, 'vec3', 'number,string']) {
            for (const from of ['output', 'input']) {
                for (const result of LiteGraph.nodeSearch.search('', { types: all, context: { from, type } })) {
                    if (result.slot.index < 0) continue;
                    const node = LiteGraph.createNode(result.type);
                    const slot = from === 'output' ? node.inputs[result.slot.index] : node.outputs[result.slot.index];
                    expect({ type: result.type, from, index: result.slot.index, found: !!slot }).toEqual({ type: result.type, from, index: result.slot.index, found: true });
                    const ok = from === 'output' ? LiteGraph.isValidConnection(type === '*' ? '*' : type, slot.type) : LiteGraph.isValidConnection(slot.type, type);
                    expect({ type: result.type, from, wanted: type, ok }).toEqual({ type: result.type, from, wanted: type, ok: true });
                }
            }
        }
    });

    test('nothing connects: no results, or the other matches with fallback', () => {
        expect(ctxSearch('', { from: 'output', type: 'quaternion42' }).map((r) => r.type)).toEqual(['qc/any']); // only the wildcard
        expect(ctxSearch('text', { from: 'output', type: 'quaternion42' })).toEqual([]);
        const others = ctxSearch('exact', { from: 'output', type: 'quaternion42' }, { fallback: true });
        expect(others.map((r) => [r.type, r.group, r.slot])).toEqual([['qc/exact', 'other', null]]);
    });

    test('i: and o: accept compatible slots and rank exact types first', () => {
        expect(ctxSearch('i:number').map((r) => r.type)).toEqual(['qc/exact', 'qc/multi', 'qc/any']);
        expect(ctxSearch('o:string').map((r) => r.type)).toEqual(['qc/multi', 'qc/any']);
        expect(ctxSearch('-i:number').map((r) => r.type)).toEqual(['qc/on_event', 'qc/text']);
    });
});

describe('ranking and usage (node search plan, step 6)', () => {
    const ns = () => LiteGraph.nodeSearch;
    const DAY = 24 * 3600 * 1000;
    beforeAll(() => {
        // three tools with the same text score for "tool": ties fall back to the title
        for (const [type, title, category] of [['qr/alpha', 'Tool Alpha', 'zeta'], ['qr/beta', 'Tool Beta', 'alpha'], ['qr/gamma', 'Tool Gamma', 'mid']]) {
            class N { static def = { display_name: title, category }; }
            LiteGraph.registerNodeType(type, N);
        }
    });
    afterEach(() => {
        ns().usage.clear({ favorites: true });
        ns().configure({ preset: null, sort: null, weights: null, halfLife: 0 });
        for (const id of ['LiteGraph.Search.Weights', 'LiteGraph.Search.Sort', 'LiteGraph.Search.RememberUsage']) LiteGraph.settings.reset(id);
    });
    const tools = (q = 'tool', options = {}) => ns().search(q, { types: ['qr/alpha', 'qr/beta', 'qr/gamma'], ...options }).map((r) => r.type);

    test('record keeps recents newest first in a ring and counts each type', () => {
        const usage = ns().usage;
        expect(usage.record('qr/beta')).toBe(true);
        usage.record('qr/alpha');
        usage.record('qr/beta');
        expect(usage.recent().slice(0, 2)).toEqual(['qr/beta', 'qr/alpha']);
        expect(usage.count('qr/beta')).toBe(2);
        for (let i = 0; i < 40; i++) usage.record(`qr/ring${i}`);
        expect(usage.recent()).toHaveLength(usage.constructor.RECENT_LIMIT);
        expect(usage.recent()[0]).toBe('qr/ring39');
        expect(usage.record('')).toBe(false);
    });

    test('frecency halves every half-life', () => {
        const usage = ns().usage;
        const now = Date.UTC(2026, 0, 1);
        usage.record('qr/alpha', { now });
        usage.record('qr/alpha', { now });
        expect(usage.frecency('qr/alpha', now)).toBeCloseTo(2);
        expect(usage.frecency('qr/alpha', now + 14 * DAY)).toBeCloseTo(1);
        ns().configure({ halfLife: 7 * DAY });
        expect(usage.frecency('qr/alpha', now + 14 * DAY)).toBeCloseTo(0.5);
        // a use after the decay starts from what is left
        usage.record('qr/alpha', { now: now + 14 * DAY });
        expect(usage.frecency('qr/alpha', now + 14 * DAY)).toBeCloseTo(1.5);
        expect(usage.count('qr/alpha')).toBe(3);
    });

    test('favourites, recents and frequency lift equal text matches', () => {
        expect(tools()).toEqual(['qr/alpha', 'qr/beta', 'qr/gamma']); // ties: by title
        ns().usage.record('qr/gamma');
        expect(tools()[0]).toBe('qr/gamma');
        ns().usage.toggleFavorite('qr/beta');
        expect(tools()[0]).toBe('qr/beta');                            // a favourite outweighs one use
        const results = ns().search('tool', { types: ['qr/beta', 'qr/gamma'] });
        expect(results.map((r) => r.favorite)).toEqual([true, false]);
        // the palette sees the same favourites and recents
        expect(LiteGraph.palette.favorites()).toEqual(['qr/beta']);
        expect(LiteGraph.palette.recent()[0]).toBe('qr/gamma');
        LiteGraph.palette.recordUse('qr/alpha');
        expect(ns().usage.count('qr/alpha')).toBe(1);
    });

    test('a type used often last month ranks below one used this week', () => {
        const now = Date.UTC(2026, 5, 1);
        for (let i = 0; i < 4; i++) ns().usage.record('qr/alpha', { now: now - 60 * DAY });
        ns().usage.record('qr/gamma', { now: now - DAY });
        LiteGraph.settings.set('LiteGraph.Palette.Recent', []);    // frequency alone
        expect(tools('tool', { now, sort: 'frequent' })[0]).toBe('qr/gamma');
        expect(tools('tool', { now })[0]).toBe('qr/gamma');
        expect(ns().usage.frecency('qr/alpha', now)).toBeLessThan(ns().usage.frecency('qr/gamma', now));
    });

    test('RememberUsage off: nothing is recorded, recents and frequency stop ranking, favourites still do', () => {
        ns().usage.record('qr/gamma');
        LiteGraph.settings.set('LiteGraph.Search.RememberUsage', false);
        expect(ns().usage.record('qr/beta')).toBe(false);
        expect(ns().usage.count('qr/beta')).toBe(0);
        expect(tools()[0]).toBe('qr/alpha');
        ns().usage.toggleFavorite('qr/gamma');
        expect(tools()[0]).toBe('qr/gamma');
    });

    test('clear forgets recents and counts and keeps favourites unless asked', () => {
        ns().usage.record('qr/gamma');
        ns().usage.toggleFavorite('qr/beta');
        ns().usage.clear();
        expect(ns().usage.recent()).toEqual([]);
        expect(ns().usage.count('qr/gamma')).toBe(0);
        expect(ns().usage.favorites()).toEqual(['qr/beta']);
        ns().usage.clear({ favorites: true });
        expect(ns().usage.favorites()).toEqual([]);
    });

    test('sort modes: relevance, az, category, recent, frequent; from the option, configure or the setting', () => {
        ns().usage.record('qr/beta');
        ns().usage.record('qr/gamma');
        ns().usage.record('qr/beta');
        expect(tools('tool', { sort: 'relevance' })).toEqual(['qr/beta', 'qr/gamma', 'qr/alpha']);
        expect(tools('tool', { sort: 'az' })).toEqual(['qr/alpha', 'qr/beta', 'qr/gamma']);
        expect(tools('tool', { sort: 'category' })).toEqual(['qr/beta', 'qr/gamma', 'qr/alpha']); // alpha, mid, zeta
        expect(tools('tool', { sort: 'recent' })).toEqual(['qr/beta', 'qr/gamma', 'qr/alpha']);
        expect(tools('tool', { sort: 'frequent' })).toEqual(['qr/beta', 'qr/gamma', 'qr/alpha']);
        LiteGraph.settings.set('LiteGraph.Search.Sort', 'az');
        expect(ns().sortMode).toBe('az');
        expect(tools()).toEqual(['qr/alpha', 'qr/beta', 'qr/gamma']);
        ns().configure({ sort: 'category' });
        expect(tools()[0]).toBe('qr/beta');
        expect(() => ns().configure({ sort: 'random' })).toThrow(RangeError);
        expect(() => LiteGraph.settings.set('LiteGraph.Search.Sort', 'random')).toThrow(RangeError);
        // a better text match still leads in relevance order
        expect(ns().search('gamma', { types: ['qr/alpha', 'qr/beta', 'qr/gamma'], sort: 'relevance' })[0].type).toBe('qr/gamma');
    });

    test('presets: strict drops typos and habits, habit lets usage beat a small text difference', () => {
        ns().usage.toggleFavorite('qr/gamma');
        expect(tools()[0]).toBe('qr/gamma');
        ns().configure({ preset: 'strict' });
        expect(ns().fuzzy).toBe('off');
        expect(tools()[0]).toBe('qr/alpha');                       // favourites do not rank
        expect(ns().search('concta', { types: ['qs/text/concat'] })).toEqual([]);
        ns().configure({ preset: null });
        LiteGraph.settings.set('LiteGraph.Search.Weights', 'habit');
        expect(ns().preset).toBe('habit');
        expect(ns().weights.favorite).toBe(NodeSearch.PRESETS.habit.weights.favorite);
        // "Tool A" is a closer match for alpha (word prefix) than for gamma (initials); habit wins it back
        const habit = ns().search('tool a', { types: ['qr/alpha', 'qr/gamma'] }).map((r) => r.type);
        expect(habit[0]).toBe('qr/gamma');
        // configure overrides sit on top of the preset, and null drops them
        ns().configure({ weights: { favorite: 0 } });
        expect(ns().weights.favorite).toBe(0);
        ns().configure({ weights: { favorite: null } });
        expect(ns().weights.favorite).toBe(NodeSearch.PRESETS.habit.weights.favorite);
        expect(() => ns().configure({ preset: 'nope' })).toThrow(RangeError);
    });

    test('registerRanker adds points; a failing ranker adds nothing; the disposer removes it', () => {
        const dispose = ns().registerRanker('test.gamma', (def) => (def.type === 'qr/gamma' ? 1 : 0), { weight: 50 });
        const broken = ns().registerRanker('test.broken', () => { throw new Error('no'); });
        expect(ns().listRankers()).toEqual(expect.arrayContaining([{ id: 'test.gamma', weight: 50 }]));
        expect(tools()[0]).toBe('qr/gamma');
        dispose();
        broken();
        expect(tools()[0]).toBe('qr/alpha');
        expect(() => ns().registerRanker('', () => 0)).toThrow(TypeError);
    });

    test('the source node of a connection: its category earns a bonus; deprecated types lose points', () => {
        const state = ns().rankState({ node: { type: 'qr/gamma' } });
        expect(ns().rankBonus(LiteGraph.getNodeDefinition('qr/gamma'), state)).toBe(ns().weights.sameCategory);
        expect(ns().rankBonus(LiteGraph.getNodeDefinition('qr/alpha'), state)).toBe(0);
        expect(ns().rankBonus(LiteGraph.getNodeDefinition('qs/old_add'))).toBe(-ns().weights.deprecated);
        expect(ns().rankBonus(LiteGraph.getNodeDefinition('qs/beta_add'))).toBe(-ns().weights.experimental);
    });

    test('an empty query lists favourites and recents first', () => {
        ns().usage.record('qr/beta');
        ns().usage.toggleFavorite('qr/gamma');
        expect(tools('')).toEqual(['qr/gamma', 'qr/beta', 'qr/alpha']);
    });
});

describe('matching details (search polish)', () => {
    test('a short subsequence must sit close: "add" is not a·u·d·io d·elay', () => {
        const value = (text) => NodeSearch._value(text);
        expect(NodeSearch._matchFuzzy('add', value('audio delay'), 'typo', NodeSearch.letterMask('add'))).toBeNull();
        expect(NodeSearch._matchFuzzy('clp', value('Clamp'), 'typo', NodeSearch.letterMask('clp'))).not.toBeNull();
        // the tightest window wins, not the first letters found
        expect(NodeSearch._tightestSubsequence('abc', 'a x b abc')).toEqual([6, 7, 8]);
    });

    test('title ranges point at the letters as written when normalizing changes the length', () => {
        const entry = (title) => ({ def: { title } });
        expect(NodeSearch._toOriginalRanges([[3, 5]], entry('ﬁlter'))).toEqual([[2, 4]]);
        expect(NodeSearch._toOriginalRanges([[0, 1]], entry('ﬁlter'))).toEqual([[0, 1]]); // half a ligature: the whole letter
        expect(NodeSearch._toOriginalRanges([[6, 8]], entry('한국어 노드'))).toEqual([[2, 3]]);
        expect(NodeSearch._toOriginalRanges([[0, 4]], entry('Café'))).toEqual([[0, 4]]);
    });

    test('is:favorite and is:recent use the usage key of provider items', () => {
        const context = { favorites: () => new Set(['presets:double']), recent: () => new Set() };
        expect(NodeSearch.QUERY_FLAGS.favorite({ type: 'math/sum', _searchKey: 'presets:double' }, context)).toBe(true);
        expect(NodeSearch.QUERY_FLAGS.favorite({ type: 'presets:double' }, context)).toBe(true);
        expect(NodeSearch.QUERY_FLAGS.favorite({ type: 'math/sum', _searchKey: 'presets:other' }, context)).toBe(false);
    });

    test('a node from the same pack as the source gets the samePack points', () => {
        const search = new NodeSearch();
        const def = { type: 'p/a', category: 'x', pack: { id: 'pk' } };
        const state = { ...search.rankState(), source: { category: 'y', pack: { id: 'pk' } } };
        expect(search.rankBonus(def, state)).toBe(search.weights.samePack);
    });

    test('a provider whose items() is not iterable is skipped', () => {
        const search = new NodeSearch();
        search.registerSearchProvider({ id: 'broken', items: () => 42, create: () => null });
        expect(search.providerItems({}, true)).toEqual([]);
        expect(search.listSearchProviders()).toEqual([{ id: 'broken', kind: 'broken', title: 'broken', detachable: true }]);
    });
});

describe('operator symbols (editor feedback plan, item 2)', () => {
    beforeAll(() => {
        class Cmp { static def = { display_name: 'A>B', outputs: [{ name: 'A>B', type: 'boolean' }] }; constructor() { this.addOutput('A>B', 'boolean'); } }
        class Cond { static def = { display_name: 'Condition', outputs: [{ name: 'true', type: 'boolean' }] }; static '@OP' = { type: 'enum', values: ['>', '<', '==', '!=', '<=', '>=', '&&', '||'] }; constructor() { this.addOutput('true', 'boolean'); } }
        class Conv { static def = { display_name: 'Data->Tex' }; }
        class Ease { static def = { display_name: 'Ease-In' }; }
        LiteGraph.registerNodeType('qo/cmp', Cmp);
        LiteGraph.registerNodeType('qo/cond', Cond);
        LiteGraph.registerNodeType('qo/data_to_tex', Conv);
        LiteGraph.registerNodeType('qo/ease', Ease);
    });
    const ops = (q) => LiteGraph.nodeSearch.search(q, { types: Object.keys(LiteGraph.registered_node_types).filter((t) => t.startsWith('qo/')) }).map((r) => r.type);

    test('operators match whole: ">" finds comparisons, not "->"', () => {
        expect(ops('>')).toEqual(['qo/cmp', 'qo/cond']);
        expect(ops('<=')).toEqual(['qo/cond']);
        expect(ops('a>b')).toEqual(['qo/cmp', 'qo/cond']);
        expect(ops('->')).toEqual(['qo/data_to_tex']);
        expect(NodeSearch.operatorTokens('A>=B')).toEqual(['>=']);
        expect(NodeSearch.operatorTokens('Ease-In', { free: true })).toEqual([]);
    });

    test('words find operators, and "gives <type>" filters outputs', () => {
        expect(ops('greater')).toEqual(expect.arrayContaining(['qo/cmp', 'qo/cond']));
        expect(ops('not equal')).toEqual(['qo/cond']);
        expect(ops('and')).toEqual(['qo/cond']);
        const q = NodeSearch.parseQuery('gives boolean >');
        expect(q.filters.o).toEqual(['boolean']);
        expect(q.terms).toEqual(['>']);
        expect(ops('gives boolean >')).toEqual(['qo/cmp', 'qo/cond']);
        // a hyphenated word is still a text search
        expect(ops('ease')).toEqual(['qo/ease']);
        expect(NodeSearch.parseQuery('gives').terms).toEqual(['gives']);
    });

    test('both are settings: LiteGraph.Search.Operators and LiteGraph.Search.TypeWords', () => {
        LiteGraph.settings.set('LiteGraph.Search.Operators', false);
        LiteGraph.settings.set('LiteGraph.Search.TypeWords', false);
        try {
            expect(ops('->')).toEqual(['qo/data_to_tex']); // plain text again
            expect(ops('<=')).toEqual([]);
            expect(NodeSearch.parseQuery('gives boolean').terms).toEqual(['gives', 'boolean']);
        } finally {
            LiteGraph.settings.reset('LiteGraph.Search.Operators');
            LiteGraph.settings.reset('LiteGraph.Search.TypeWords');
        }
    });
});
