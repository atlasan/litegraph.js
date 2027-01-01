// The `bench/*` node pack: nodes that do almost nothing, so a scenario times the engine around
// them. Anything a user would build uses the base nodes instead (packs/graphs.mjs).

export function registerProbePack(LiteGraph) {
    LiteGraph.MAX_NUMBER_OF_NODES = 1e6; // the default, 1000, refuses further nodes with only a log line
    if (LiteGraph.registered_node_types['bench/add']) return;
    const define = (name, Class, def) => {
        Class.title = name;
        Class.def = def;
        LiteGraph.registerNodeType(`bench/${name}`, Class);
    };

    /** a new value every step */
    define('source', class {
        constructor() { this.addOutput('out', 'number'); this.value = 0; }
        onExecute() { this.setOutputData(0, ++this.value); }
    });
    /** a value that is set once: what a constant or an idle input looks like to the engine */
    define('still', class {
        constructor() { this.addOutput('out', 'number'); }
        onExecute() { if (!this.done) { this.done = true; this.setOutputData(0, 1); } }
    });
    /** whatever the host puts in `value` */
    define('value', class {
        constructor() { this.addOutput('out', 0); this.value = null; }
        onExecute() { this.setOutputData(0, this.value); }
    }, { compile: { closure: (node, io) => { const out = io.out(0); return (values) => { values[out] = node.value; }; } } });
    /** whatever the host puts in `next`, sent only when it is another value: an input that changes now and then */
    define('input', class {
        constructor() { this.addOutput('out', 0); this.next = 0; }
        onExecute() { if (this.next !== this.sent) this.setOutputData(0, this.sent = this.next); }
    }, { compile: { closure: (node, io) => { const out = io.out(0); return (values) => { values[out] = node.next; }; } } });
    /** keeps what it reads, as an output does; `reader` is the same without a compiled form */
    const output = () => class {
        constructor() { this.addInput('in', 0); }
        onExecute() { this.value = this.getInputData(0); }
    };
    define('output', output(), { compile: { closure: (node, io) => { const a = io.in(0); return (values) => { node.value = values[a]; }; } } });
    define('reader', output());
    /** one function as a node */
    define('apply', class {
        constructor() { this.addInput('in', 0); this.addOutput('out', 0); }
        onExecute() { this.setOutputData(0, this.compute(this.getInputData(0))); }
    });
    const add = () => class {
        constructor() { this.addInput('a', 'number'); this.addInput('b', 'number'); this.addOutput('out', 'number'); }
        onExecute() { this.setOutputData(0, ((this.getInputData(0) ?? 0) + (this.getInputData(1) ?? 0)) % 1048573); }
    };
    define('add', add());
    /** the same node declared pure: ON_REQUEST under `ancestors`, run only on newer data */
    define('pure', add(), { execution: { pure: true } });
    /** reads its inputs and writes its output by name, as many user nodes do */
    define('named', class {
        constructor() { this.addInput('a', 'number'); this.addInput('b', 'number'); this.addOutput('out', 'number'); }
        onExecute() { this.setOutputData('out', ((this.getInputData('a') ?? 0) + (this.getInputData('b') ?? 0)) % 1048573); }
    });
    /** ends a chain and keeps a running sum, the check value */
    define('sink', class {
        constructor() { this.addInput('in', 'number'); this.sum = 0; }
        onExecute() { this.sum = (this.sum + (this.getInputData(0) ?? 0)) % 1048573; }
    });
    /** fires one event per step */
    define('emitter', class {
        constructor() { this.addOutput('event', LiteGraph.EVENT); }
        onExecute() { this.triggerSlot(0, 1); }
    });
    /** passes an event on */
    define('relay', class {
        constructor() { this.addInput('event', LiteGraph.ACTION); this.addOutput('event', LiteGraph.EVENT); this.count = 0; }
        onAction(action, param) { this.count++; this.triggerSlot(0, param); }
    });
    /** a node full of widgets, for drawing and serialization */
    define('widgets', class {
        constructor() {
            this.addInput('in', 'number');
            this.addOutput('out', 'number');
            this.addProperty('gain', 0.5, 'number');
            this.addProperty('name', 'text', 'string');
            this.addWidget('number', 'gain', 0.5, null, { property: 'gain', min: 0, max: 1 });
            this.addWidget('slider', 'level', 0.25, null, { min: 0, max: 1 });
            this.addWidget('toggle', 'on', true);
            this.addWidget('combo', 'mode', 'a', null, { values: ['a', 'b', 'c'] });
            this.addWidget('text', 'name', 'text', null, { property: 'name' });
        }
        onExecute() { this.setOutputData(0, (this.getInputData(0) ?? 0) * this.properties.gain); }
    });
}
