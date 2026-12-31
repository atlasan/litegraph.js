import { LiteGraph } from "../src/litegraph.js";
import { LGraph } from "../src/lgraph.js";
import "../src/nodes/base.js";
import "../src/nodes/events.js";
import { InvalidData } from "../src/invaliddata.js";
import { NamedEvents } from "../src/namedevents.js";

/**
 * An editor page loads a bundle and modules from `src/`: two copies of every class around one
 * LiteGraph object. What a node of one copy records has to be there for a graph of the other.
 */
describe("two copies of the core in one page", () => {
    test("a problem a node of the other copy reported is in the graph's list", async () => {
        const other = (await import("../src/invaliddata.js?copy=2")).InvalidData;
        expect(other).not.toBe(InvalidData);
        const graph = new LGraph();
        const node = LiteGraph.createNode("basic/jsonparse");
        graph.add(node);
        other.report(node, { slot: "json", reason: "not valid JSON" });
        expect(graph.getInvalidDataNodes()).toEqual([node]);
        expect(graph.diagnostics.list({ source: "invalid-data" })).toHaveLength(1);
        node.clearInvalidData();
        expect(other.listOf(node)).toEqual([]);
        expect(graph.diagnostics.list({ source: "invalid-data" })).toHaveLength(0);
    });

    test("an event called by name reaches a receiver the other copy added", async () => {
        const other = (await import("../src/namedevents.js?copy=2")).NamedEvents;
        expect(other).not.toBe(NamedEvents);
        const graph = new LGraph();
        const receiver = { graph, properties: { name: "ping" } };
        other.add(graph, receiver);
        expect(NamedEvents.find(graph, "ping")).toEqual([receiver]);
        other.remove(graph, receiver);
        expect(NamedEvents.find(graph, "ping")).toEqual([]);
    });
});
