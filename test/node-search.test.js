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
            expect(ns.listQueryPrefixes().find((p) => p.prefix === 'is').values).toEqual(['favorite', 'recent', 'deprecated', 'experimental']);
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
