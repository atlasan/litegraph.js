// Compiled execution ("@litegraph/litegraph/compile"; build/litegraph.compile.js and
// build_node/litegraph.compile.cjs, decision 0015). Load it beside any LiteGraph entry: it holds no
// core of its own and works on the LiteGraph of the realm.
// tools/check-types.mjs keeps this list equal to the bundle's runtime exports.
import type { LGraph, LGraphNode, LiteGraphClass } from './litegraph.cjs';

/** the value array of a plan; forms use the indices the accessors gave them */
export type CompiledValues = unknown[];

/** Resolves a node's slots while compiling. The first six return an index into the value array. */
export interface CompiledAccessors {
    readonly LiteGraph: LiteGraphClass;
    /** what `getInputData(index)` reads */
    in(index: number): number;
    /** what `getInputOrProperty(name, property)` reads */
    inOr(name: string, property?: string): number;
    /** what `getWidgetValue(name, map)` reads */
    widget(name: string, map?: (value: any) => unknown): number;
    /** an output the form sets in every step */
    out(index: number): number;
    /** an output the form may leave as it was */
    keep(index: number): number;
    /** a value read now; the plan is no longer current when `read()` gives another one */
    constant(read: () => unknown): number;
    /** the same, returned as the value itself */
    watch<T>(read: () => T): T;
    /** for a display node: runs after `flush()` wrote the values back, to work out what the node shows */
    onFlush(show: () => void): void;
}

/**
 * How a node type runs compiled: `static def = { compile: { closure } }` on the class that defines
 * `onExecute`. `closure` runs once per compilation and returns what one step does; it must set
 * exactly the values `onExecute` sets. Throw to refuse the node, with the reason as the message.
 * A property read while compiling is fixed until an edit; list in `state` the properties the node
 * itself writes. A subclass that overrides `onExecute` does not inherit the form.
 */
export interface CompiledForm<T extends LGraphNode = LGraphNode> {
    closure(node: T, io: CompiledAccessors): ((values: any[], time: number) => void) | void;
    state?: readonly string[];
}

/** Why a graph is not compiled; node, type and path are null when the graph itself is the reason. */
export interface CompileIssue { node: number | string | null; type: string | null; path: string | null; reason: string }

export interface CompiledPlan {
    ok: true;
    issues: CompileIssue[];
    /** runs one step; time in seconds, what nodes read as the graph's time */
    step(time: number): void;
    /** the current value of an output (an id finds nodes of the main graph; pass the node for inner ones) */
    value(node: LGraphNode | number | string, slot?: number): unknown;
    /** writes the values to outputs and links, where the engine, the editor and `getOutputValue` read them */
    flush(): void;
    /** false after an edit that could change the result */
    isCurrent(): boolean;
}
export interface RefusedPlan { ok: false; issues: CompileIssue[]; isCurrent(): boolean }

/** Compiles a main graph, or refuses it as a whole with every blocking node and reason. */
export declare function compileGraph(graph: LGraph): CompiledPlan | RefusedPlan;

export interface CompiledStepper {
    /** true when the last step ran compiled */
    readonly compiled: boolean;
    /** why it did not */
    readonly issues: CompileIssue[];
    /** the same as `graph.step(timing)` */
    step(timing?: { dt?: number; time?: number; fixed_dt?: number }): boolean;
    value(node: LGraphNode | number | string, slot?: number): unknown;
    /** call before reading links or outputs, saving values or stepping the graph directly */
    flush(): void;
}
/** Steps a graph compiled when it can be, on the engine when it cannot, and switches by itself after an edit. */
export declare function createCompiledStepper(graph: LGraph, options?: { onChange?: (state: { compiled: boolean; issues: CompileIssue[] }) => void }): CompiledStepper;

/** the compiled forms of the built-in node types, by type */
export declare const BUILTIN_COMPILED_FORMS: Readonly<Record<string, CompiledForm<any>>>;
