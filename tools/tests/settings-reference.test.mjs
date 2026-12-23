// Generated settings reference (reroutes plan R9): docs/settings.md matches the settings registry
// of the core and the bundled extensions.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { DOC, anchor, loadSettings, renderSettings } from '../settings-reference.mjs';

const LiteGraph = await loadSettings();
const page = renderSettings(LiteGraph);

test('docs/settings.md is fresh (run npm run docs:settings after adding or changing a setting)', () => {
    assert.equal(fs.readFileSync(DOC, 'utf8'), page);
});

test('the reference lists every setting once, with its default and who defines it', () => {
    const ids = LiteGraph.settings.list().map((def) => def.id);
    assert.ok(ids.length > 100);
    for (const id of ids) {
        assert.equal(page.split('`' + id + '`<br>').length - 1, 1, id);
    }
    assert.match(page, /\| `LiteGraph\.Canvas\.Reroute\.DoubleClick`<br>[^|]+\| combo \| `select-chain` \| `select-chain` [^|]+<br>`remove` [^|]+\|[^|]+\| litegraph\.reroutes \|/);
    assert.match(page, /\| `LiteGraph\.Canvas\.Reroute\.HitRadius`<br>[^|]+\| number \| `9` \| [^|]*\|[^|]+\| core \|/);
    assert.match(page, /\| `LiteGraph\.Compat\.RerouteNodesOnLoad`<br>[^|]+\| combo \| `keep` \|/);
});

test('group links point at the group headings', () => {
    const headings = new Set([...page.matchAll(/^## (.+)$/gm)].map(([, text]) => anchor(text)));
    const links = [...page.matchAll(/\]\(#([^)]+)\)/g)].map(([, id]) => id);
    assert.ok(links.length > 10);
    for (const id of links) assert.ok(headings.has(id), id);
    assert.equal(anchor('LiteGraph › Canvas › Reroute'), 'litegraph--canvas--reroute');
});
