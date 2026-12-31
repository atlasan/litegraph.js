import { LiteGraph } from "./litegraph.js";

/** steps per second people pick from: the usual screen rates and their parts */
const STEP_RATES = Object.freeze([240, 180, 120, 90, 72, 60, 30]);
/** timers do not fire more often: from here on a rate is the same as "max" */
const STEP_RATE_LIMIT = 1000;
/** what a graph that computes in its steps gets from "auto", and one that only waits for events */
const STEP_RATE_USUAL = 60, STEP_RATE_IDLE = 30;

/**
 * Calls `onStep` at a steady rate: `rate` times a second on average, without the drift of an interval
 * of whole milliseconds. Steps that come too late are dropped, not made up for.
 *
 * A rate is a number of steps per second, "max" (as often as timers fire, about 1000 in Node.js and
 * Bun and 250 in a browser) or, where there is a graph to look at, "auto" (`StepPacer.rateFor`).
 */
export class StepPacer {
    static RATES = STEP_RATES;

    /** the rate a setting or an option means: "auto", "max" or a number; throws a TypeError otherwise */
    static normalize(value) {
        const text = typeof value === "string" ? value.trim().toLowerCase() : value;
        if (text === "auto" || text === "max") return text;
        const rate = text === "" || (typeof text !== "string" && typeof text !== "number") ? NaN : Number(text);
        if (!(rate >= 0.01)) throw new TypeError(`A step rate is "max", "auto" or a number of steps per second (${STEP_RATES.join(", ")}, ...), not ${JSON.stringify(value) ?? String(value)}`);
        return rate >= STEP_RATE_LIMIT ? "max" : rate;
    }

    /**
     * The rate "auto" gives a graph: the lowest of `StepPacer.RATES` that no node loses work at.
     * A type says what it needs in `static def = { execution: { rate } }`: steps per second, or a
     * function of the node (the Timer: one step per interval). 60 when something computes in the
     * steps, 30 when the graph only waits for events, "max" when a node needs more than the presets.
     */
    static rateFor(graph) {
        const need = StepPacer.needOf(graph);
        return need > STEP_RATES[0] ? "max" : STEP_RATES.filter((rate) => rate >= need).pop();
    }

    /** the steps per second the nodes of a graph need, inner graphs included; Infinity when a node cannot tell */
    static needOf(graph) {
        let need = STEP_RATE_IDLE;
        for (const node of graph._nodes) {
            if (node.mode === LiteGraph.NEVER || node.mode === LiteGraph.BYPASS) continue;
            if (node.subgraph) { need = Math.max(need, StepPacer.needOf(node.subgraph)); continue; }
            if (node.mode !== LiteGraph.ALWAYS || !node.onExecute) continue;
            const { rate } = LiteGraph.ExecutionEngine.declarationOf(node) ?? {};
            let own = STEP_RATE_USUAL;
            if (rate != null) {
                try { own = Number(typeof rate === "function" ? rate(node) : rate); }
                catch { own = Infinity; }
                if (Number.isNaN(own)) own = Infinity;
            }
            need = Math.max(need, own);
        }
        return need;
    }

    constructor(onStep, rate = "max") {
        this.onStep = onStep;
        this.running = false;
        this._timer = null;
        this._tick = () => this._due();
        this.rate = rate;
    }

    get rate() { return this._rate; }

    /** a new rate counts from now on, also while running */
    set rate(value) {
        const rate = StepPacer.normalize(value);
        if (rate === "auto") throw new TypeError("StepPacer: \"auto\" needs a graph; pass StepPacer.rateFor(graph)");
        if (rate === this._rate) return;
        const { running } = this;
        this.stop();
        this._rate = rate;
        if (running) this.start();
    }

    start() {
        if (this.running) return;
        this.running = true;
        if (this._rate === "max") {
            this._timer = setInterval(() => this.onStep(), 0);
            return;
        }
        this._period = 1000 / this._rate;
        this._next = LiteGraph.getTime() + this._period;
        this._wait();
    }

    stop() {
        this.running = false;
        clearTimeout(this._timer); // clears an interval too
        this._timer = null;
    }

    // a wait longer than a timer can hold is made in parts
    _wait() { this._timer = setTimeout(this._tick, Math.min(Math.max(0, this._next - LiteGraph.getTime()), 0x7fffffff)); }

    _due() {
        const now = LiteGraph.getTime(), timer = this._timer;
        if (now >= this._next - 1) { // timers fire up to 1 ms early; the deadlines keep the average right
            this._next += this._period;
            if (this._next <= now) this._next = now + this._period;
            try { this.onStep(); }
            finally { if (this.running && this._timer === timer) this._wait(); } // unless the step stopped or restarted it
        } else this._wait();
    }
}
