#!/usr/bin/env node
/**
 * Converts graph files between LiteGraph and the other node editors of the interop module
 * (src/extensions/interop.js). Uses the built library: run `bun run build` (or `npm run build`) first.
 * Also available as `lg convert`. See docs/guide.md#convert-files-on-the-command-line.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundlePath } from './local-build.mjs';

const LITEGRAPH = 'litegraph';

const HELP = `Usage: node tools/convert-graph.mjs <file...> [options]      (- reads standard input)

Reads graphs of other node editors into LiteGraph files, and writes them back.

  convert-graph.mjs flows.json -o flows.litegraph.json     Node-RED to LiteGraph
  convert-graph.mjs flows.litegraph.json -o flows.json     and back, with the edits made there
  convert-graph.mjs *.canvas -d converted                  several files into a folder
  convert-graph.mjs workflow.json --check                  only the report; writes nothing

Options:
  -f, --from <format>   what the files are; default: recognised by their content
  -t, --to <format>     what to write; default: LiteGraph for another editor's file, and that
                        editor's format for a LiteGraph file. The same format as the file writes it
                        again without its credentials
  -o, --out <file>      write one file here (default: standard output)
  -d, --out-dir <dir>   write each file into this folder, named after the source
      --check           read and convert, but write nothing
      --force           replace files that exist
      --keep-secrets    keep credentials when reading another editor's file; removed by default.
                        A LiteGraph file is written back with what it holds
      --set <name=value>  a LiteGraph setting, such as LiteGraph.Loader.MaxNodes=20000; repeatable
      --json            the report as JSON
      --quiet           no report, only errors
      --list            the formats
  -h, --help

The report goes to standard error, or to standard output with --check.
Exit code: 0 everything converted, 1 a file failed, 2 wrong arguments.

A node of one editor has no counterpart in another, so files are not converted from one foreign
format to a different one.`;

class UsageError extends Error {}

function readArgs(argv) {
    let parsed;
    try {
        parsed = parseArgs({ args: argv, allowPositionals: true, options: {
            from: { type: 'string', short: 'f' }, to: { type: 'string', short: 't' },
            out: { type: 'string', short: 'o' }, 'out-dir': { type: 'string', short: 'd' },
            check: { type: 'boolean' }, force: { type: 'boolean' }, 'keep-secrets': { type: 'boolean' },
            set: { type: 'string', multiple: true }, json: { type: 'boolean' }, quiet: { type: 'boolean' },
            list: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
        } });
    } catch (error) {
        throw new UsageError(error.message);
    }
    const { values, positionals: files } = parsed;
    if (values.help || values.list) return { ...values, files };
    if (!files.length) throw new UsageError('no file given');
    if (values.out && values['out-dir']) throw new UsageError('use --out or --out-dir, not both');
    if (files.length > 1 && !values['out-dir'] && !values.check) throw new UsageError('several files need --out-dir (or --check)');
    return { ...values, files };
}

/** the library and the formats, from the local build or the checked-in one; its log lines stay out of our output */
async function loadLibrary() {
    const log = { ...console };
    for (const level of ['log', 'info', 'debug', 'warn']) console[level] = () => {};
    try {
        const load = (file) => import(pathToFileURL(bundlePath(`build/${file}`)).href);
        const { LiteGraph } = await load('litegraph.js');
        const { Interop, registerInterop } = await load('litegraph.interop.js');
        if (typeof Interop?.load !== 'function') throw new Error('the built library is too old: run `bun run build` (or `npm run build`)');
        await LiteGraph.LibraryManager?.ready;
        registerInterop();
        return { LiteGraph, Interop, restore: () => Object.assign(console, log) };
    } catch (error) {
        Object.assign(console, log);
        throw error;
    }
}

function applySettings({ LiteGraph }, options) {
    for (const entry of options.set ?? []) {
        const at = entry.indexOf('=');
        const name = entry.slice(0, at);
        if (at < 1 || !LiteGraph.settings.list().some((setting) => setting.id === name)) throw new UsageError(`--set ${entry}: no such setting`);
        let value = entry.slice(at + 1);
        try { value = JSON.parse(value); } catch { /* a text */ }
        const reason = LiteGraph.settings.check(name, value);
        if (reason) throw new UsageError(`--set ${entry}: ${reason}`);
        LiteGraph.settings.set(name, value);
    }
}

function pickFormat({ Interop }, id, option) {
    if (id === undefined || id === LITEGRAPH) return id;
    const format = Interop.formats().find((entry) => entry.id === id);
    if (!format) throw new UsageError(`--${option} ${id}: no such format (--list shows them)`);
    if (option === 'to' && !format.support.export) throw new UsageError(`--to ${id}: ${format.title} can be read, but not written yet`);
    return id;
}

/** a saved LiteGraph document; other editors' files are asked for first */
const isDocument = (json) => !!json && typeof json === 'object' && Array.isArray(json.nodes) && (Array.isArray(json.links) || 'last_node_id' in json || 'state' in json);

/**
 * Converts one text.
 * @returns {{ok: boolean, from: string|null, to: string|null, text: string, counts: object|null, issues: object[]}}
 */
export function convertText(library, text, { from, to, keepSecrets = false } = {}) {
    const { LiteGraph, Interop } = library;
    const issues = [];
    const add = (list) => issues.push(...list.map(({ level = 'warn', code, message }) => ({ level, code, message })));
    const fail = (code, message, extra = {}) => ({ ok: false, from: from ?? null, to: to ?? null, text: '', counts: null, ...extra, issues: [...issues, { level: 'error', code, message }] });
    const graph = new LiteGraph.LGraph();
    let counts;

    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    from ??= !Interop.detect(text).length && isDocument(json) ? LITEGRAPH : undefined;
    if (from === LITEGRAPH) {
        if (json === undefined) return fail('bad-json', 'The text is not valid JSON');
        const loaded = graph.configureValidated(json, { source: 'file' });
        if (!loaded.ok) return fail('refused', loaded.report.issues[0]?.message ?? 'The document was refused');
        // nodes of other editors are known here; any other missing type stays a placeholder and is not written
        add(loaded.report.issues.map(({ code, message }) => ({ code, message })));
        const held = Interop.writable(graph);
        to ??= held.length === 1 ? held[0].id : undefined;
        if (!to) {
            return held.length ? fail('several-formats', `This graph has nodes of ${held.map((entry) => `${entry.title} (${entry.id})`).join(', ')}: choose one with --to`)
                : fail('no-foreign-nodes', 'This LiteGraph file has no nodes of another editor that can be written');
        }
        counts = { nodes: graph._nodes.length, wires: Object.keys(graph.links).length, groups: graph._groups.length };
    } else {
        const result = Interop.load(graph, text, { ...(from ? { format: from } : {}), keepSecrets });
        add(result.issues);
        if (!result.ok) return { ok: false, from: result.format ?? from ?? null, to: to ?? null, text: '', counts: null, issues };
        from = result.format;
        ({ counts } = result);
        to ??= LITEGRAPH;
    }
    if (to === LITEGRAPH) return { ok: true, from, to, text: `${JSON.stringify(graph.serialize(), null, 2)}\n`, counts, issues };
    if (from !== LITEGRAPH && from !== to) {
        return fail('no-counterpart', `Nodes of ${from} have no counterpart in ${to}. Convert to ${LITEGRAPH}, or back to ${from}`, { counts });
    }
    const written = Interop.write(graph, { format: to });
    add(written.issues);
    return { ok: written.ok, from, to, text: written.ok ? `${written.text}\n` : '', counts, issues };
}

function outputName(file, to) {
    const base = file === '-' ? 'stdin' : path.basename(file).replace(/\.(json|txt|canvas)$/i, '').replace(/\.litegraph$/i, '');
    if (to === LITEGRAPH) return `${base}.litegraph.json`;
    return to === 'json-canvas' ? `${base}.canvas` : `${base}.json`;
}

/** writes a file, whole or not at all; an existing one only with --force */
function writeOutput(file, text, force) {
    if (!force) {
        try {
            fs.writeFileSync(file, text, { flag: 'wx' });
        } catch (error) {
            if (error.code === 'EEXIST') throw new Error(`${file} exists (--force replaces it)`, { cause: error });
            throw error;
        }
        return;
    }
    const temporary = `${file}.${process.pid}.tmp`;
    try {
        fs.writeFileSync(temporary, text, { flag: 'wx' });
        fs.renameSync(temporary, file);
    } catch (error) {
        fs.rmSync(temporary, { force: true });
        throw error;
    }
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
/** text from a file must not reach the terminal as control codes */
// eslint-disable-next-line no-control-regex
const printable = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');

function describe({ file, output, ok, from, to, counts, issues }) {
    const head = ok
        ? `${file}: ${from} → ${to}, ${plural(counts.nodes, 'node')}, ${plural(counts.wires, 'wire')}, ${plural(counts.groups, 'group')}${output ? ` → ${output}` : ''}`
        : `${file}: not converted`;
    return [head, ...issues.map((issue) => `  ${issue.level}: ${issue.message}`)].map(printable).join('\n');
}

export async function main(argv = process.argv.slice(2)) {
    let library;
    try {
        const options = readArgs(argv);
        if (options.help) {
            process.stdout.write(`${HELP}\n`);
            return 0;
        }
        library = await loadLibrary();
        applySettings(library, options);
        if (options.list) {
            const formats = library.Interop.formats().map(({ id, title, support }) => ({ id, title, read: support.import > 0, write: support.export > 0 }));
            process.stdout.write(options.json ? `${JSON.stringify(formats, null, 2)}\n` : `${formats.map((entry) => `${entry.id.padEnd(12)} ${entry.title}${entry.write ? '' : ' (read only)'}`).join('\n')}\n`);
            return 0;
        }
        const [from, to] = [pickFormat(library, options.from, 'from'), pickFormat(library, options.to, 'to')];
        const maxSize = library.LiteGraph.settings.get('LiteGraph.Loader.MaxDocumentSize');
        const reports = [];
        const planned = new Set();
        for (const file of options.files) {
            let report = { file, output: null, ok: false, from: from ?? null, to: to ?? null, counts: null, issues: [] };
            try {
                if (file !== '-' && fs.statSync(file).size > 4 * maxSize) throw new Error('the file is larger than LiteGraph.Loader.MaxDocumentSize allows');
                const input = fs.readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, '');
                const { text, ...result } = convertText(library, input, { from, to, ...(options['keep-secrets'] ? { keepSecrets: true } : { keepSecrets: undefined }) });
                report = { ...report, ...result };
                if (result.ok && !options.check) {
                    if (options.out || options['out-dir']) {
                        const output = options.out ?? path.join(options['out-dir'], outputName(file, result.to));
                        if (planned.has(output)) throw new Error(`${output} was already written from another source with this name`);
                        planned.add(output);
                        if (options['out-dir']) fs.mkdirSync(options['out-dir'], { recursive: true });
                        writeOutput(output, text, options.force);
                        report.output = output;
                    } else process.stdout.write(text);
                }
            } catch (error) {
                report = { ...report, ok: false, issues: [...report.issues, { level: 'error', code: 'file', message: error.message }] };
            }
            reports.push(report);
        }
        const failed = reports.filter((report) => !report.ok);
        const stream = options.check ? process.stdout : process.stderr;
        const shown = options.quiet ? failed : reports;
        if (options.json) stream.write(`${JSON.stringify(reports, null, 2)}\n`);
        else if (shown.length) stream.write(`${shown.map(describe).join('\n')}\n${reports.length > 1 && !options.quiet ? `${reports.length - failed.length} of ${reports.length} converted\n` : ''}`);
        return failed.length ? 1 : 0;
    } catch (error) {
        process.stderr.write(`convert-graph: ${error.message}\n`);
        return error instanceof UsageError ? 2 : 1;
    } finally {
        library?.restore();
    }
}

export { loadLibrary };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
