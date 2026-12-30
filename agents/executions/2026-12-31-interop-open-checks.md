# Open checks of the glTF format and the Node-RED runner

> **Date** 2026-12-31 · **Kind** execution · **Status** final · **Base** `wt/roadmaps-state-review-53bd75` @ `253ec229` · **Plan** [compatibility editor and packs](../plans/2026-12-25-compatibility-editor-and-packs.md), C6 and C9

Closes what the records of the [glTF format](2026-12-30-khr-interactivity-format.md) and the [Node-RED runner](2026-12-30-node-red-runner.md) left untried and could be checked here.

## glTF: the 58 invalid files that came back different

Each difference was read. The file breaks a rule and the writer repairs it, but most repairs were not reported.

| Kind | Now |
|---|---|
| An input is missing or has another type | Written with the type it needs, and reported (`repaired`) |
| A node comes before one it reads from | Sorted, and reported when read (`wrong-order`) |
| A variable or event reference that is empty or a fraction | Kept as it is and reported. It made a new variable before |
| Loops, broken wires, unusable values | As before: left out or set to the default, and reported |
| Notation only (5 files): key order, a socket as a number, a bare value, a wrong type note beside a wire | Written the usual way, not reported |

## Node-RED runner on Bun

Node-RED 5.0.12 on Bun 1.5.0 gave 20 of the 22 comparable flows. Function nodes lost their context, and an error in a Function node ended the process. The first happens without a message, so the runner refuses to start on Bun. `--allow-bun`, `NODE_RED_ALLOW_BUN=1` or `allowBun` lifts that.

## Verification

| Check | Result |
|---|---|
| Published glTF files, tree `2df474fc` | Valid: 174 of 174 equal, no repair reported. Invalid: 122 equal, 56 repaired, 9 refused |
| Runner tests with Node-RED 5.0.12 on Node 22 | 8 pass; 22 of 22 flows equal plain Node-RED |
| Local CI | See the merge commit |

Still untried: Node-RED 4.1, packs from a user folder, nodes that need a broker or an account, and opening a written file in another glTF tool.
