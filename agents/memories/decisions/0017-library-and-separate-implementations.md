# 0017: A library, and separate implementations around it

> **Date** 2026-12-30 · **Kind** decision · **Status** accepted

## Context

The [compatibility editor plan](../../plans/2026-12-25-compatibility-editor-and-packs.md) asked (CE-2) whether Node-RED's own node code may run in our example runner. The same question returns for every foreign system. The C# port (D13) asked where an implementation in another language belongs.

## Options

| Option | For | Against |
|---|---|---|
| A. Foreign hosts inside `apps/runner`, allowed by node name | One server; foreign and native nodes in one graph | Every host's rules, dependencies and risks end up in one runner |
| B. A dedicated runner or compatibility layer per foreign system | Each has its own dependencies, security rules and checks; one can be dropped without touching the others | More folders; shared parts must stay in the library or an extension |

## Decision

**B**, decided by the user on 2026-12-30. LiteGraph is a library with these layers:

| Layer | Place | Depends on |
|---|---|---|
| Library | `src/` | nothing |
| Node packs | `src/nodes/` | library |
| Extensions | `src/extensions/` | library |
| Example editor, example runner | `apps/editor/`, `apps/runner/` | library, packs, extensions |
| Every further editor, runner or compatibility layer | its own folder `apps/<name>/` | library, packs, extensions; never another app |

- Node-RED and every other foreign system get a dedicated runner or layer each. `apps/runner` runs LiteGraph nodes only and never foreign code.
- A layer brings its own dependencies and its own security defaults. Refusing by default and allowing by name still applies inside each one.
- An implementation in another language follows the same rule: the C# port is `apps/csharp/`, marked unmaintained and unchecked.

## Consequences

- `apps/runner` needs no setting for foreign code. It must refuse foreign node types by name, also inside subgraphs (C5).
- The Node-RED pack host (C6) becomes its own app.
- Reading, editing and writing foreign graphs stays in the optional interop extension, which runs no foreign code.
