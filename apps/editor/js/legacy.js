const { LiteGraph, LGraph, LGraphCanvas } = window;
const canvas = document.querySelector("#legacy-graph");
const graph = window.graph = new LGraph();
const graphcanvas = window.graphcanvas = new LGraphCanvas(canvas, graph);
const status = document.querySelector("#status");
const play = document.querySelector("#play");
const file = document.querySelector("#file");

graphcanvas.background_image = "imgs/grid.png";
window.addEventListener("resize", () => graphcanvas.resize());
graphcanvas.resize();

function stop() {
    graph.stop();
    play.textContent = "Play";
}

document.querySelector("#demo").addEventListener("click", () => {
    stop();
    graph.clear();
    const value = LiteGraph.createNode("basic/const");
    const watch = LiteGraph.createNode("basic/watch");
    value.pos = [65, 110];
    watch.pos = [330, 110];
    value.setProperty("value", 42);
    graph.add(value);
    graph.add(watch);
    value.connect(0, watch, 0);
    graphcanvas.ds.reset();
    graphcanvas.setDirty(true, true);
    status.textContent = "Press Step to see 42 in Watch.";
});

document.querySelector("#step").addEventListener("click", () => graph.runStep());
play.addEventListener("click", () => {
    if (graph.status === LGraph.STATUS_RUNNING) {
        stop();
    } else {
        graph.start();
        play.textContent = "Stop";
    }
});

document.querySelector("#open").addEventListener("click", () => file.click());
file.addEventListener("change", async () => {
    const selected = file.files[0];
    file.value = "";
    if (!selected) return;
    try {
        const workflow = JSON.parse(await selected.text());
        if (!Array.isArray(workflow?.nodes)) throw new Error("Expected a workflow with a nodes array");
        stop();
        const error = graph.configure(workflow);
        graphcanvas.ds.reset();
        graphcanvas.setDirty(true, true);
        status.textContent = error ? "Opened with missing or incompatible nodes" : "Workflow opened";
    } catch (error) {
        status.textContent = `Could not open workflow: ${error.message}`;
    }
});

document.querySelector("#download").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(graph.serialize(), null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "workflow.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});
