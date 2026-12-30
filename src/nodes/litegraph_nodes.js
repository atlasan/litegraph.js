import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/meta" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/meta", version: LiteGraph.VERSION, title: "LiteGraph", description: "Nodes that expose LiteGraph itself to a graph: the library object and the current graph.", tags: ["litegraph"], tier: "development", builtin: true });

const steppingGraphs = new WeakSet();

//LiteGraph library related nodes

// --------------------------

class LGLibrary{
    constructor(){
        this.addOutput("ref", "object");
        this._value = null;
        this._properties = [];
        this.setOutputData(0, LiteGraph);
    }
    static title = "LGLib";
    static def = {
        display_name: "LiteGraph Library",
        description: "Get the LiteGraph library object.",
        usage: "Use it with Pick Property or Call Method to inspect the library while you develop. Changes to the object affect the whole page.",
        search_aliases: ["library object", "reflection"],
        inputs: [],
        outputs: [{ name: "ref", type: "object", tooltip: "The library object." }],
        examples: ["Connect ref to Pick Property and choose VERSION to read the version."],
    };
    onExecute(param, options) {
        this.setOutputData(0, LiteGraph);
    }
    onAction(action, param, options){
        // should probably execute on action
    }
    onGetInputs() {
        //return [["in", 0]];
    }
    onGetOutputs() {
        //return [["out", 0]];
    }
    getTitle() {
        return "LiteGraph";
    }
}
LiteGraph.registerNodeType("litegraph/litegraph", LGLibrary);


// --------------------------

class LGGraph{
    constructor(){
        this.addInput("start", LiteGraph.ACTION);
        this.addInput("stop", LiteGraph.ACTION);
        this.addInput("step", LiteGraph.ACTION);
        this.addOutput("ref", "object");
        this.addOutput("stepped", LiteGraph.EVENT);
        this._value = null;
        this._properties = [];
        this.setOutputData(0, this.graph);
    }
    static title = "Graph";
    static def = {
        display_name: "Current Graph",
        description: "Get the graph that holds this node, and start, stop or step it.",
        usage: "Trigger start, stop or step. Stepped fires after a step. A step that starts while the graph is already in a step does nothing.",
        search_aliases: ["graph object", "run graph", "reflection"],
        inputs: [
            { name: "start", type: LiteGraph.ACTION, tooltip: "Starts the graph." },
            { name: "stop", type: LiteGraph.ACTION, tooltip: "Stops the graph." },
            { name: "step", type: LiteGraph.ACTION, tooltip: "Runs one step." },
        ],
        outputs: [
            { name: "ref", type: "object", tooltip: "The graph object." },
            { name: "stepped", type: LiteGraph.EVENT, tooltip: "Fires after a step." },
        ],
        examples: ["Connect a Button to step to run the graph one step at a time."],
    };
    onAdded(graph) { this.setOutputData(0, graph); }
    onConfigure() { this.setOutputData(0, this.graph); }
    onRemoved() { this.setOutputData(0, undefined); }
    onExecute(param, options) {
        this.setOutputData(0, this.graph);
        this.triggerSlot(1, param, null, options);
    }
    onAction(action, param, options){
        const graph = this.graph;
        if (!graph) return;
        LiteGraph.logDiagnostic("trace", "litegraph/graph", "GraphAction",action);
        switch(action){
            case "start":
                this.graph.start();
                LiteGraph.logDiagnostic("trace", "litegraph/graph", "this.graph.start();",this,this.graph);
            break;
            case "stop":
                this.graph.stop();
                LiteGraph.logDiagnostic("trace", "litegraph/graph", "this.graph.stop();",this,this.graph);
            break;
            case "step":
                if (graph._stepping || steppingGraphs.has(graph)) return;
                steppingGraphs.add(graph);
                try {
                    graph.processCallbackHandlers("onBeforeStep", { def_cb: graph.onBeforeStep });
                    graph.runStep(1, !graph.catch_errors);
                    graph.processCallbackHandlers("onAfterStep", { def_cb: graph.onAfterStep });
                } finally {
                    steppingGraphs.delete(graph);
                }
            break;
        }
    }
    onGetInputs() {
        //return [["in", 0]];
    }
    onGetOutputs() {
        //return [["out", 0]];
    }
    getTitle() {
        return "Graph";
    }
}
LiteGraph.registerNodeType("litegraph/graph", LGGraph);

LiteGraph.packs.close("litegraph/meta");
