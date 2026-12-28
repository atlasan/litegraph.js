// The format `comfyui` of the interop module (src/extensions/interop_comfyui.js) on real workflows:
// unchanged files must come back equal; edited, copied and newly built ones must pass ComfyUI's own
// schema and have links that agree with the slots. Needs a build, schema/ and fixtures/ (see README).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { bundlePath } from '../../tools/local-build.mjs'
import { zComfyWorkflow, zComfyWorkflow1 } from './schema/workflowSchema.ts'

const load = (name) => import(pathToFileURL(bundlePath(`build/${name}`)).href)
const print = console.log
for (const level of ['log', 'info', 'debug', 'warn']) console[level] = () => {}
const { LGraph } = await load('litegraph.js')
const { Interop, registerInterop } = await load('litegraph.interop.js')
registerInterop({ only: ['comfyui'] })

const here = path.dirname(fileURLToPath(import.meta.url))
const files = fs.readdirSync(path.join(here, 'fixtures'), { recursive: true }).filter((name) => name.endsWith('.json')).sort()
const failures = []
let checks = 0
const check = (label, run) => {
  checks++
  try { run() } catch (error) { failures.push(`${label}: ${String(error.message).split('\n').slice(0, 12).join('\n    ')}`) }
}
const valid = (doc) => {
  const result = (doc.version === 1 ? zComfyWorkflow1 : zComfyWorkflow).safeParse(doc)
  assert(result.success, result.success ? '' : JSON.stringify(result.error.issues.slice(0, 3)))
}
/** every slot names its links and every link its slots; returns what disagrees */
const loose = (doc) => {
  const links = new Map(doc.links.filter(Boolean).map((link) => (Array.isArray(link) ? link : [link.id, link.origin_id, link.origin_slot, link.target_id, link.target_slot])).map((link) => [link[0], link]))
  const nodes = new Map(doc.nodes.map((node) => [String(node.id), node]))
  const out = []
  if (links.size !== doc.links.filter(Boolean).length) out.push('a link number is used twice')
  if (nodes.size !== doc.nodes.length) out.push('a node number is used twice')
  for (const [id, from, output, to, input] of links.values()) {
    if (nodes.get(String(to))?.inputs?.[input]?.link !== id) out.push(`link ${id} is not on its input`)
    if (!nodes.get(String(from))?.outputs?.[output]?.links?.includes(id)) out.push(`link ${id} is not on its output`)
  }
  for (const node of doc.nodes) {
    for (const input of node.inputs ?? []) if (input.link != null && !links.has(input.link)) out.push(`${node.id} names link ${input.link}`)
    for (const output of node.outputs ?? []) for (const id of output.links ?? []) if (!links.has(id)) out.push(`${node.id} names link ${id}`)
  }
  return out
}
const write = (graph, options = {}) => {
  const { ok, text, issues } = Interop.write(graph, { format: 'comfyui', verify: true, ...options })
  assert(ok, issues[0]?.message)
  assert(!issues.some((issue) => issue.code === 'not-verified'), issues.map((issue) => issue.message).join('; '))
  return JSON.parse(text)
}

let read = 0
for (const name of files) {
  const text = fs.readFileSync(path.join(here, 'fixtures', name), 'utf8')
  const source = JSON.parse(text)
  if (!Array.isArray(source.nodes) || !source.nodes.length) continue
  read++
  const open = () => {
    const graph = new LGraph()
    const result = Interop.load(graph, text, { format: 'comfyui', keepSecrets: true })
    assert(result.inserted, result.issues.at(-1)?.message)
    return graph
  }
  const wasValid = (source.version === 1 ? zComfyWorkflow1 : zComfyWorkflow).safeParse(source).success
  const before = loose(source)
  const sound = (doc) => {
    if (wasValid) valid(doc)
    assert.deepEqual(loose(doc).filter((entry) => !before.includes(entry)), [])
  }
  check(`${name}, unchanged`, () => assert.deepEqual(write(open()), source))
  check(`${name}, edited`, () => {
    const graph = open()
    graph._nodes[0].pos = [graph._nodes[0].pos[0] + 500, graph._nodes[0].pos[1]]
    graph._nodes[0].title = 'Renamed'
    if (graph._nodes.length > 1) graph.remove(graph._nodes.at(-1))
    const doc = write(graph)
    assert.equal(doc.nodes.length, Math.max(1, source.nodes.length - 1))
    sound(doc)
  })
  check(`${name}, twice in one graph`, () => {
    const graph = open()
    Interop.load(graph, text, { format: 'comfyui', keepSecrets: true, pos: [3000, 0] })
    const doc = write(graph)
    assert.equal(doc.nodes.length, 2 * source.nodes.length)
    if (wasValid) valid(doc)
    if (!before.length) assert.deepEqual(loose(doc), [])
  })
  check(`${name}, nodes kept and placed again`, () => {
    const graph = open()
    const { ok, entry, issues } = Interop.keep(graph, graph._nodes)
    assert(ok, issues.at(-1)?.message)
    const remove = Interop.addPalette({ litegraph_palette: 1, format: 'comfyui', types: [entry] })
    const made = new LGraph()
    const result = Interop.create(made, 'comfyui', entry.id)
    remove()
    assert(result.ok, result.issues[0]?.message)
    const doc = write(made)
    assert.equal(doc.nodes.length, source.nodes.length)
    if (wasValid) valid(doc)
  })
}

// a workflow built from a server's node list
Interop.addPalette(fs.readFileSync(path.join(here, '../../test/fixtures/interop/comfyui-object-info.json'), 'utf8'))
check('a new text-to-image workflow', () => {
  const graph = new LGraph()
  const make = (type, pos, values = {}) => {
    const { ok, node, issues } = Interop.create(graph, 'comfyui', type, { pos })
    assert(ok, issues[0]?.message)
    for (const [key, value] of Object.entries(values)) node.setProperty(key, value)
    return node
  }
  const wire = (from, output, to, input) => from.connect(from.findOutputSlot(output), to, to.findInputSlot(input))
  const model = make('CheckpointLoaderSimple', [0, 0])
  const [good, bad] = [make('CLIPTextEncode', [350, 0], { text: 'a lighthouse' }), make('CLIPTextEncode', [350, 200], { text: 'blurry' })]
  const latent = make('EmptyLatentImage', [350, 400], { width: 768 })
  const sampler = make('KSampler', [700, 0], { seed: 42, steps: 25 })
  const [decode, save] = [make('VAEDecode', [1050, 0]), make('SaveImage', [1400, 0])]
  for (const text of [good, bad]) wire(model, 'CLIP', text, 'clip')
  for (const [from, output, input] of [[model, 'MODEL', 'model'], [good, 'CONDITIONING', 'positive'], [bad, 'CONDITIONING', 'negative'], [latent, 'LATENT', 'latent_image']]) wire(from, output, sampler, input)
  wire(sampler, 'LATENT', decode, 'samples')
  wire(model, 'VAE', decode, 'vae')
  wire(decode, 'IMAGE', save, 'images')
  const { issues } = Interop.write(graph, { format: 'comfyui' })
  assert.deepEqual(issues, [])
  const doc = write(graph)
  valid(doc)
  assert.deepEqual(loose(doc), [])
  assert.equal(doc.links.length, 9)
  assert.deepEqual(doc.nodes.find((node) => node.type === 'KSampler').widgets_values, [42, 'randomize', 25, 8, 'euler', 'normal', 1])
})

for (const failure of failures) print(`  FAIL ${failure}`)
print(`interop format comfyui: ${checks - failures.length}/${checks} checks on ${read} workflows and one new one`)
process.exit(failures.length ? 1 : 0)
