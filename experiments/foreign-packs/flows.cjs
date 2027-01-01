// Small Node-RED flows. Each node is wired to the next one unless it says otherwise; the messages go to the first node.
const f = (name, nodes, msgs, wait = 80) => ({
    name,
    nodes,
    msgs,
    wait
});
module.exports = [
    f('function', [{
        type: 'function',
        func: "msg.payload=msg.payload*2;return msg;",
        outputs: 1
    }], [{
        payload: 4
    }]),
    f('function-context', [{
        type: 'function',
        func: "let n=(context.get('n')||0)+1;context.set('n',n);flow.set('last',n);msg.payload=[n,flow.get('last')];return msg;",
        outputs: 1
    }], [{
        payload: 1
    }, {
        payload: 1
    }, {
        payload: 1
    }]),
    f('function-2out', [{
        type: 'function',
        func: "return [msg,{payload:'b'}];",
        outputs: 2,
        wires: [
            ['sink'],
            ['sink']
        ]
    }], [{
        payload: 'a'
    }]),
    f('function-multi', [{
        type: 'function',
        func: "return [[{payload:1},{payload:2},{payload:3}]];",
        outputs: 1
    }], [{
        payload: 0
    }]),
    f('function-async', [{
        type: 'function',
        func: "setTimeout(()=>{node.send({payload:'late'});node.done()},20);node.send({payload:'early'});",
        outputs: 1
    }], [{
        payload: 0
    }]),
    f('switch', [{
        type: 'switch',
        property: 'payload',
        propertyType: 'msg',
        rules: [{
            t: 'gt',
            v: '5',
            vt: 'num'
        }, {
            t: 'else'
        }],
        checkall: 'true',
        outputs: 2,
        wires: [
            ['t'],
            ['sink']
        ]
    }, {
        id: 't',
        type: 'template',
        field: 'payload',
        fieldType: 'msg',
        syntax: 'mustache',
        template: 'big {{payload}}',
        output: 'str',
        wires: [
            ['sink']
        ]
    }], [{
        payload: 9
    }, {
        payload: 2
    }]),
    f('change', [{
        type: 'change',
        rules: [{
            t: 'set',
            p: 'payload',
            pt: 'msg',
            to: '$uppercase(payload)',
            tot: 'jsonata'
        }, {
            t: 'set',
            p: 'topic',
            pt: 'msg',
            to: 'x',
            tot: 'str'
        }, {
            t: 'move',
            p: 'a',
            pt: 'msg',
            to: 'b',
            tot: 'msg'
        }, {
            t: 'delete',
            p: 'c',
            pt: 'msg'
        }]
    }], [{
        payload: 'hey',
        a: 1,
        c: 2
    }]),
    f('range', [{
        type: 'range',
        minin: '0',
        maxin: '10',
        minout: '0',
        maxout: '100',
        action: 'scale',
        round: true,
        property: 'payload'
    }], [{
        payload: 3.33
    }]),
    f('json', [{
        type: 'json',
        property: 'payload',
        action: '',
        pretty: false
    }], [{
        payload: '{"a":[1,2]}'
    }, {
        payload: {
            b: 1
        }
    }]),
    f('xml', [{
        type: 'xml',
        property: 'payload',
        attr: '',
        chr: ''
    }], [{
        payload: '<a><b>1</b></a>'
    }]),
    f('yaml', [{
        type: 'yaml',
        property: 'payload'
    }], [{
        payload: 'a: [1, 2]'
    }]),
    f('csv', [{
        type: 'csv',
        sep: ',',
        hdrin: true,
        hdrout: 'none',
        multi: 'one',
        ret: '\\n',
        temp: '',
        skip: '0',
        strings: true
    }], [{
        payload: 'a,b\n1,2\n3,4\n'
    }]),
    f('html', [{
        type: 'html',
        property: 'payload',
        outproperty: 'payload',
        tag: 'li',
        ret: 'text',
        as: 'single'
    }], [{
        payload: '<ul><li>x</li><li>y</li></ul>'
    }]),
    f('split-join', [{
        type: 'split',
        splt: '\\n',
        spltType: 'str',
        arraySplt: 1,
        arraySpltType: 'len',
        stream: false,
        addname: ''
    }, {
        type: 'function',
        func: 'msg.payload*=10;return msg;',
        outputs: 1
    }, {
        type: 'join',
        mode: 'auto',
        build: 'array',
        property: 'payload',
        propertyType: 'msg',
        key: 'topic',
        joiner: '\\n',
        joinerType: 'str',
        accumulate: false,
        timeout: '',
        count: '',
        reduceRight: false
    }], [{
        payload: [1, 2, 3]
    }]),
    f('sort', [{
        type: 'sort',
        order: 'descending',
        as_num: true,
        target: 'payload',
        targetType: 'msg',
        msgKey: 'payload',
        msgKeyType: 'elem',
        seqKey: 'payload',
        seqKeyType: 'msg'
    }], [{
        payload: [2, 10, 1]
    }]),
    f('rbe', [{
        type: 'rbe',
        func: 'rbe',
        gap: '',
        start: '',
        inout: 'out',
        septopics: true,
        property: 'payload',
        topi: 'topic'
    }], [{
        payload: 1
    }, {
        payload: 1
    }, {
        payload: 2
    }]),
    f('delay', [{
        type: 'delay',
        pauseType: 'delay',
        timeout: '30',
        timeoutUnits: 'milliseconds',
        rate: '1',
        nbRateUnits: '1',
        rateUnits: 'second',
        randomFirst: '1',
        randomLast: '5',
        randomUnits: 'seconds',
        drop: false,
        outputs: 1
    }], [{
        payload: 'd'
    }], 120),
    f('trigger', [{
        type: 'trigger',
        op1: '1',
        op2: '0',
        op1type: 'str',
        op2type: 'str',
        duration: '40',
        extend: false,
        overrideDelay: false,
        units: 'ms',
        reset: '',
        bytopic: 'all',
        topic: 'topic',
        outputs: 1
    }], [{
        payload: 't'
    }], 140),
    f('fan-out-clone', [{
        type: 'function',
        func: 'return msg;',
        outputs: 1,
        wires: [
            ['m', 'sink']
        ]
    }, {
        id: 'm',
        type: 'function',
        func: 'msg.payload.x=99;return msg;',
        outputs: 1,
        wires: [
            ['sink']
        ]
    }], [{
        payload: {
            x: 1
        }
    }]),
    f('batch', [{
        type: 'batch',
        mode: 'count',
        count: 2,
        overlap: 0,
        interval: 10,
        allowEmptySequence: false,
        topics: []
    }], [{
        payload: 1
    }, {
        payload: 2
    }]),
    f('contrib-random', [{
        type: 'random',
        low: '5',
        high: '5',
        inte: 'true',
        property: 'payload'
    }], [{
        payload: 0
    }]),
    f('contrib-moment', [{
        type: 'moment',
        topic: '',
        input: 'payload',
        inputType: 'msg',
        inTz: 'UTC',
        adjAmount: 0,
        adjType: 'days',
        adjDir: 'add',
        format: 'YYYY',
        locale: 'en',
        output: 'payload',
        outputType: 'msg',
        outTz: 'UTC'
    }], [{
        payload: '2020-05-05T00:00:00Z'
    }]),
    f('catch', [{
        type: 'function',
        func: "throw new Error('boom')",
        outputs: 1,
        wires: [
            []
        ]
    }, {
        id: 'c',
        type: 'catch',
        scope: null,
        uncaught: false,
        wires: [
            ['sink']
        ]
    }], [{
        payload: 1
    }]),
    f('link', [{
        type: 'link out',
        mode: 'link',
        links: ['li'],
        wires: []
    }, {
        id: 'li',
        type: 'link in',
        links: [],
        wires: [
            ['sink']
        ]
    }], [{
        payload: 'via link'
    }]),
];
module.exports.expand = (flow, z) => {
    const p = z + '-';
    const out = [];
    flow.nodes.forEach((n, i) => {
        const id = p + (n.id ?? i);
        const next = i + 1 < flow.nodes.length ? String(flow.nodes[i + 1].id ?? i + 1) : 'sink';
        out.push({
            ...n,
            id,
            z,
            ...(n.links ? {
                links: n.links.map(l => p + l)
            } : {}),
            wires: (n.wires ?? [
                [next]
            ]).map(w => w.map(t => p + t))
        })
    });
    return out
};
module.exports.clean = m => {
    const c = JSON.parse(JSON.stringify(m));
    delete c._msgid;
    if (c.parts) delete c.parts.id;
    if (c.error?.source) c.error = {
        message: c.error.message,
        type: c.error.source.type
    };
    return JSON.stringify(c)
};