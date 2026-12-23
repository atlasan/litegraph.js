// Read a pinned, trusted frontend checkout as JSON data only. No ComfyUI imports or graph execution.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { LiteGraph } from '../../src/litegraph.js'
import { LGraph } from '../../src/lgraph.js'
import { ComfyInterop } from '../../src/extensions/comfy_interop.js'

const root = process.argv[2]
if (!root) throw new Error('Provide the path to a ComfyUI_frontend checkout')
LiteGraph.initialize()
await LiteGraph.LibraryManager.ready
LiteGraph.logging_set_level(0)

const directories = [
  'src/lib/litegraph/src/__fixtures__/assets',
  ...['groups', 'inputs', 'links', 'reroute', 'selection', 'smartGuides', 'subgraphs', 'widgets']
    .map(name => 'browser_tests/assets/' + name)
]

function roundTrip(doc, version) {
  const graph = new LGraph()
  if (ComfyInterop.importWorkflow(graph, doc).error) throw new Error('configure reported errors')
  return JSON.parse(JSON.stringify(ComfyInterop.exportWorkflow(graph, { version })))
}

// Sort by identity, keeping repeated IDs visible. Slot order and widget array order matter.
function sortRows(rows) {
  rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
}
function fields(doc) {
  const result = {
    groups: [], properties: [], nodes: [], wires: [], slots: [], widgets: [],
    parents: [], routes: [], floating: [], presentation: [], ports: []
  }
  function visit(graph, path) {
    for (const g of graph.groups ?? []) result.groups.push([path, g.title, g.bounding, g.color])
    for (const n of graph.nodes ?? []) {
      result.nodes.push([path, n.id, n.type, n.mode ?? 0])
      result.properties.push([path, n.id, n.properties ?? {}])
      result.widgets.push([path, n.id, n.widgets_values ?? []])
      result.slots.push([path, n.id,
        (n.inputs ?? []).map(i => [i.name, i.type, i.link ?? null]),
        (n.outputs ?? []).map(o => [o.name, o.type, [...(o.links ?? [])].sort()])])
    }
    const parents = new Map((graph.extra?.linkExtensions ?? []).map(e => [e.id, e.parentId]))
    for (const link of graph.links ?? []) {
      const row = Array.isArray(link) ? link :
        [link.id, link.origin_id, link.origin_slot, link.target_id, link.target_slot, link.type]
      result.wires.push([path, ...row])
      result.parents.push([path, row[0], link.parentId ?? parents.get(row[0]) ?? null])
      const style = Array.isArray(link) ? graph.extra?.linkPresentation?.[row[0]] ?? {} : link
      if (style.hidden != null || style.label != null)
        result.presentation.push([path, row[0], style.hidden, style.label])
    }
    for (const r of graph.reroutes ?? graph.extra?.reroutes ?? [])
      result.routes.push([path, r.id, r.parentId ?? null, r.pos, [...(r.linkIds ?? [])].sort(), r.floating ?? null])
    for (const f of graph.floatingLinks ?? []) result.floating.push([path, f])
    for (const sub of graph.definitions?.subgraphs ?? []) {
      const child = [...path, sub.id]
      result.ports.push([child, sub.inputs ?? [], sub.outputs ?? [], sub.widgets ?? []])
      visit(sub, child)
    }
  }
  visit(doc, [])
  for (const rows of Object.values(result)) sortRows(rows)
  return result
}

function compare(source, target) {
  const a = fields(source), b = fields(target)
  return Object.keys(a).filter(key => !isDeepStrictEqual(a[key], b[key]))
}

function probe(file, source) {
  const result = { file }
  const cycle = file === 'browser_tests/assets/subgraphs/self-referencing-subgraph.json'
  try {
    const same = roundTrip(source, source.version)
    const other = roundTrip(source, source.version === 1 ? 0.4 : 1)
    const reopened = roundTrip(other, source.version)
    result.converted = compare(source, other)
    result.repeat = compare(same, roundTrip(same, source.version))
    result.direct = compare(source, same)
    result.viaOther = compare(source, reopened)
    if (process.argv.includes('--documents')) result.docs = { source, same, other, reopened }
  } catch (error) {
    result.error = error.message
    if (process.argv.includes('--documents')) result.docs = { source }
  }
  // This fixture intentionally contains a cycle. Differences are observations, not assertions.
  if (cycle ? result.error !== 'configure reported errors' : result.error !== undefined) {
    process.exitCode = 1
  }
  console.log(JSON.stringify(result))
}

for (const dir of directories) {
  for (const name of readdirSync(join(root, dir)).sort()) {
    if (!name.endsWith('.json')) continue
    const file = dir + '/' + name
    const doc = JSON.parse(readFileSync(join(root, file), 'utf8'))
    if (Array.isArray(doc.nodes) && [0.4, 1].includes(doc.version)) probe(file, doc)
  }
}

// The sampled 0.4 workflows don't exercise both presentation encodings.
const nodes = [
  { id: 1, outputs: [{ name: 'x', type: 'number', links: [1] }] },
  { id: 2, inputs: [{ name: 'x', type: 'number', link: 1 }] }
].map(n => ({ ...n, type: 'Probe' + n.id, pos: [n.id * 200, 0], size: [120, 60],
  flags: {}, order: n.id - 1, mode: LiteGraph.ALWAYS, properties: {} }))
const style = { hidden: true, label: 'gain' }
probe('synthetic/presentation04', { version: 0.4, last_node_id: 2, last_link_id: 1, nodes,
  links: [[1, 1, 0, 2, 0, 'number']], extra: { linkPresentation: { 1: style } } })
probe('synthetic/presentation1', { version: 1, nodes,
  state: { lastNodeId: 2, lastLinkId: 1, lastGroupId: 0, lastRerouteId: 0 },
  links: [{ id: 1, origin_id: 1, origin_slot: 0, target_id: 2, target_slot: 0, type: 'number', ...style }] })
