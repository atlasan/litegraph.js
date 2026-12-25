# Node lists

| File | From | Licence |
|---|---|---|
| `node-red-core.json` | [`@node-red/nodes`](https://github.com/node-red/node-red) 4.1.18: names, ports, default settings and the first sentence of each help text | Apache-2.0, copyright OpenJS Foundation and other contributors |

Generated, not edited by hand. To renew it, install the package without its scripts in a folder of its own, then:

```bash
node tools/palette.mjs node-red <folder>/node_modules/@node-red/nodes -o apps/compat/palettes/node-red-core.json --force
```

[Guide](../../../docs/guide.md#create-nodes-of-another-editor)
