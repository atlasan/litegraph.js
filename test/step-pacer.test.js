import { jest } from "@jest/globals";
import { LiteGraph } from "../src/litegraph.js";
import { LGraph } from "../src/lgraph.js";
import { StepPacer } from "../src/steppacer.js";
import "../src/nodes/base.js";
import "../src/subgraph.js";
import "../src/nodes/events.js";
import "../src/nodes/math.js";

describe("step rates", () => {
    beforeAll(() => { LiteGraph.initialize(); });
    const getTime = LiteGraph.getTime;
    beforeEach(() => { jest.useFakeTimers({ doNotFake: ["performance"] }); LiteGraph.getTime = () => Date.now(); LiteGraph.debug_level = 0; });
    afterEach(() => { jest.useRealTimers(); LiteGraph.getTime = getTime; });

    const add = (graph, type, properties = {}, mode) => {
        const node = LiteGraph.createNode(type);
        Object.assign(node.properties, properties);
        graph.add(node);
        if (mode != null) node.mode = mode;
        return node;
    };

    test("what a rate can be", () => {
        for (const [value, rate] of [[60, 60], ["60", 60], [" 72 ", 72], ["Auto", "auto"], ["MAX", "max"], [1000, "max"], [Infinity, "max"], [0.5, 0.5]]) expect(StepPacer.normalize(value)).toBe(rate);
        for (const value of [0, -1, NaN, "", "fast", null, undefined, {}, [60], true]) expect(() => StepPacer.normalize(value)).toThrow(TypeError);
        expect(StepPacer.RATES).toEqual([240, 180, 120, 90, 72, 60, 30]);
        expect(() => new StepPacer(() => {}, "auto")).toThrow(/needs a graph/);
    });

    test("every preset gives its steps per second, without drift", () => {
        for (const rate of StepPacer.RATES) {
            let steps = 0;
            const pacer = new StepPacer(() => steps++, rate);
            pacer.start();
            pacer.start(); // twice is once
            jest.advanceTimersByTime(10000);
            pacer.stop();
            expect(Math.abs(steps - rate * 10)).toBeLessThanOrEqual(1);
            jest.advanceTimersByTime(1000);
            expect(Math.abs(steps - rate * 10)).toBeLessThanOrEqual(1);
        }
    });

    test("late steps are dropped, an error does not end it, and a step can stop or change it", () => {
        let steps = 0;
        const pacer = new StepPacer(() => { steps++; if (steps === 3) jest.setSystemTime(Date.now() + 1000); if (steps === 5) throw new Error("step 5"); if (steps === 8) pacer.stop(); }, 100);
        pacer.start();
        expect(() => jest.advanceTimersByTime(70)).toThrow("step 5");
        jest.advanceTimersByTime(200);
        expect(steps).toBe(8);
        expect(pacer.running).toBe(false);
        let count = 0;
        const other = new StepPacer(() => { if (++count === 2) other.rate = 10; }, 100);
        other.start();
        jest.advanceTimersByTime(1020);
        expect(count).toBe(12);
        expect(other.rate).toBe(10);
        other.stop();
    });

    test("a graph runs at a rate, changes it, and stops", () => {
        const graph = new LGraph(), hooks = [];
        graph.onBeforeStep = () => hooks.push("before");
        graph.onAfterStep = () => hooks.push("after");
        add(graph, "basic/time", {}, LiteGraph.ALWAYS);
        graph.start(0, { rate: 60 });
        expect(graph.step_rate).toBe(60);
        jest.advanceTimersByTime(1000);
        expect(Math.abs(graph.iteration - 60)).toBeLessThanOrEqual(1);
        expect(hooks.slice(0, 2)).toEqual(["before", "after"]);
        expect(() => graph.setStepRate("quick")).toThrow(TypeError);
        graph.pause();
        const held = graph.iteration;
        jest.advanceTimersByTime(500);
        expect(graph.iteration).toBe(held);
        graph.resume();
        const before = graph.iteration;
        expect(graph.setStepRate("120")).toBe(120);
        jest.advanceTimersByTime(1000);
        expect(Math.abs(graph.iteration - before - 120)).toBeLessThanOrEqual(1);
        graph.stop();
        const stopped = graph.iteration;
        jest.advanceTimersByTime(1000);
        expect(graph.iteration).toBe(stopped);
        expect(graph.step_rate).toBe(null);
        expect(graph.setStepRate(60)).toBe(null);
        expect("step_rate" in graph.serialize()).toBe(false);
        graph.start(10); // an interval as before
        expect(graph.step_rate).toBe(null);
        graph.stop();
    });

    test("auto takes the lowest preset at which no node loses work", () => {
        const graph = new LGraph(), rate = () => StepPacer.rateFor(graph);
        expect(rate()).toBe(30);
        const timer = add(graph, "events/timer", { interval: 1000 });
        expect(rate()).toBe(30);
        timer.properties.interval = 10; // 100 a second
        expect(rate()).toBe(120);
        timer.properties.interval = 1;
        expect(rate()).toBe("max");
        timer.mode = LiteGraph.NEVER;
        expect(rate()).toBe(30);
        const sum = add(graph, "math/operation", {}, LiteGraph.ON_REQUEST); // runs only when it is read
        expect(rate()).toBe(30);
        sum.mode = LiteGraph.ALWAYS;
        expect(rate()).toBe(60);
        const delay = add(graph, "events/delay", { time_in_ms: 12 });
        expect(rate()).toBe(90);
        delay.properties.time_in_ms = 5000;
        delay.addInput("time_in_ms", "number");
        const wait = add(graph, "basic/const", { value: 5 });
        wait.connect(0, delay, 1); // could be anything
        expect(rate()).toBe("max");
        graph.start(0, { rate: "auto" });
        expect(graph.step_rate).toBe("max");
        delay.disconnectInput(1);
        expect(graph.setStepRate("auto")).toBe(60);
        graph.stop();
    });

    test("a type says what it needs, inner graphs count, and a broken declaration gives the highest rate", () => {
        class Fast { static def = { execution: { rate: 200 } }; onExecute() {} }
        class Broken { static def = { execution: { rate: () => { throw new Error("no"); } } }; onExecute() {} }
        LiteGraph.registerNodeType("test/fast", Fast);
        LiteGraph.registerNodeType("test/broken", Broken);
        try {
            const graph = new LGraph(), sub = add(graph, "graph/subgraph");
            expect(StepPacer.rateFor(graph)).toBe(30);
            const inner = LiteGraph.createNode("test/fast");
            sub.subgraph.add(inner);
            expect(StepPacer.rateFor(graph)).toBe(240);
            sub.mode = LiteGraph.NEVER;
            expect(StepPacer.rateFor(graph)).toBe(30);
            add(graph, "test/broken");
            expect(StepPacer.rateFor(graph)).toBe("max");
        } finally { LiteGraph.unregisterNodeType("test/fast"); LiteGraph.unregisterNodeType("test/broken"); }
    });
});
