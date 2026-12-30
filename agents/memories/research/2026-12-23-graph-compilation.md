# Compiling node graphs: state of the art

> **Date** 2026-12-23 · **Kind** research · **Status** final · **Base** `LG/dev` @ `d03d7e62`

How other tools make graphs fast, what native JavaScript compilers offer now, and what follows for litegraph. Vendor pages are marked **V**, secondary sources and search extracts **S**. Numbers from others were not reproduced.

## Graph tools

| Tool | Approach | Lesson |
|---|---|---|
| Houdini compiled blocks ([docs](https://www.sidefx.com/docs/houdini/model/compile), V) | Only node types changed to allow it compile; no outside references; gains come from threads and avoided copies. A badge marks nodes that block compiling | Opt-in per node type, and show the user which node blocks it |
| Unreal Blueprint ([5.0 release notes](https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-5.0-release-notes?application_version=5.0), S) | Bytecode VM; the Blueprint-to-C++ path was removed in 5.0. Epic's reason was not found | A second execution path is a lasting cost: test it against the first |
| RNBO ([C++ export](https://rnbo.cycling74.com/learn/the-cpp-source-code-target-overview), S) | A patch exports to C++ for other hosts; some Max objects are left out | Export is a product feature of its own, with a stated subset |
| litegraph shader nodes | Graph to GLSL through `onGetCode` | Host contract G already plans a typed form of this |

## Techniques

| Technique | Speed | Needs code strings | Fits here |
|---|---|---|---|
| Interpreting the graph | slowest | no | The engine: keeps hooks, events, live editing |
| Pre-resolved closures | 2 to 4× over interpreting and 2 to 7× behind generated code in one [struct decoder](https://github.com/jonahsnider/wpilog-parser/pull/83) (V, the author's machine) | no | First target. Works under a strict content policy |
| Generated JavaScript | fastest in JavaScript | at run time yes, as a built file no | The exporter |
| Generated C or WebAssembly | level with generated JavaScript on our numeric graph (C only) | no | Not now |

Our gap between closures and generated code is about 2×; the gain over the engine is far larger than in that decoder, because the engine does much more per node than a plain interpreter.

## Native JavaScript compilers

| Compiler | State | Use here |
|---|---|---|
| Bun 1.5 `bun compile` ([docs](https://bun.com/docs/compiler/aot), V) | Experimental, released 2026-12-18; whole language and npm; host platform only | Measured by the suite |
| Porffor ([repository](https://github.com/CanadaHonk/porffor), S) | JavaScript to C; maturity not verified | Watch |
| Static Hermes (S) | Through C to native; release state not verified | Watch |

One [comparison of these compilers](https://github.com/jlucaso1/js-compiled) (S) exists, but its Bun entry appears to be the older packaging command.

## What follows

1. Compile per node type by declaration, refuse a graph as a whole, and name each blocking node.
2. Closures first, generated files second, C and WebAssembly only on evidence.
3. The engine stays the reference, with a differential test in the gate.
4. Repeat the measurements: a new Bun release can change the picture, so `bun run check:native --upstream` reports it.
