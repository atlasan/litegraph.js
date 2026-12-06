import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/meta" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/meta", version: LiteGraph.VERSION, title: "LiteGraph", description: "Nodes that expose LiteGraph itself to a graph: the library object and the current graph.", tags: ["litegraph"], builtin: true });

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
    static desc = "LiteGraph object reference";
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
    static desc = "Graph object reference";
    onExecute(param, options) {
        this.setOutputData(0, this.graph);
        this.triggerSlot(1, param, null, options);
    }
    onAction(action, param, options){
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
                if(this.graph.onBeforeStep)
                    this.graph.onBeforeStep();
                this.graph.runStep(1, !this.graph.catch_errors);
                LiteGraph.logDiagnostic("trace", "litegraph/graph", "this.graph.runStep(1, !this.graph.catch_errors);",this,this.graph);
                if(this.graph.onAfterStep)
                    this.graph.onAfterStep();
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
