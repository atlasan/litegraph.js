import { ExecutionEngine } from "./execution.js";
import { LiteGraph } from "./litegraph.js";

let calls = 0;

/**
 * Events called by name. A receiver is a node with a `name` property that is added here while it is
 * in a graph; a call reaches it as the action `receive`, with the values in `options.event_values`.
 *
 * A name is looked up in the graph of the caller first and then in the graphs around it, up to the
 * root. The nearest graph that has the name answers, with all its receivers in the order they were
 * added. An inner graph can so replace an event of the document around it.
 */
export class NamedEvents {
    /** graph -> the nodes that receive events by name, in the order they were added */
    static get _receivers() { return LiteGraph._named_event_receivers; }

    static add(graph, node) {
        const nodes = NamedEvents._receivers.get(graph);
        if (nodes) nodes.add(node);
        else NamedEvents._receivers.set(graph, new Set([node]));
    }

    static remove(graph, node) {
        NamedEvents._receivers.get(graph)?.delete(node);
    }

    /** The receivers in one graph, not in those around or inside it. */
    static in(graph) {
        return [...(NamedEvents._receivers.get(graph) ?? [])].filter((node) => node.graph === graph);
    }

    /** The receivers a call of `name` from `graph` reaches; `accepts` leaves some out of the search. */
    static find(graph, name, accepts = () => true) {
        for (let around = graph; around; around = around._subgraph_node?.graph) {
            const found = NamedEvents.in(around).filter((node) => node.properties.name === name && accepts(node));
            if (found.length) return found;
        }
        return [];
    }

    /** The names a call from `graph` can use, nearest graph first. */
    static names(graph, accepts = () => true) {
        const names = new Set();
        for (let around = graph; around; around = around._subgraph_node?.graph) {
            for (const node of NamedEvents.in(around)) if (accepts(node)) names.add(node.properties.name);
        }
        return [...names];
    }

    /**
     * Calls an event, each receiver in a call scope of its own, so it reads current data.
     * @param {LGraph} graph - where the call comes from
     * @param {string} name
     * @param {Object<string, any>} [values] - by parameter name
     * @param {any} [param] - what the event carries
     * @returns {number} the receivers with this name, muted ones too
     */
    static call(graph, name, values = {}, param) {
        const receivers = NamedEvents.find(graph, name);
        for (const node of receivers) {
            if (node.graph) NamedEvents.deliver(node, values, param); // an earlier receiver may have removed it
        }
        return receivers.length;
    }

    static deliver(node, values, param) {
        if (node.mode === LiteGraph.NEVER) return ExecutionEngine.drop(node, "mode", { message: `${node.type} ${node.id}: the node is NEVER; the event is not delivered` });
        ExecutionEngine.inScope(ExecutionEngine.scopeFor(node, `e${++calls}`), () => node.actionDo("receive", param, { event_values: values }));
        return true;
    }
}
