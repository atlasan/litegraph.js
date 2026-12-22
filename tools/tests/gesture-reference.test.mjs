// The gesture tables of docs/guide.md are generated from src/keybindings.js (DEFAULT_GESTURES),
// the table the Keyboard Shortcuts panel lists.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { DEFAULT_GESTURES, GESTURE_GROUPS, GestureTable } from '../../src/keybindings.js';
import { GUIDE, BLOCKS, renderGuide } from '../gesture-reference.mjs';

test('the guide gesture tables match the table (run bun run docs:gestures after changing it)', () => {
    const text = fs.readFileSync(GUIDE, 'utf8');
    assert.equal(renderGuide(text), text);
});

test('every row is complete, unique and in a known group the guide shows', () => {
    const shown = new Set(Object.values(BLOCKS).flat());
    const ids = new Set();
    for (const row of DEFAULT_GESTURES) {
        for (const field of ['id', 'group', 'where', 'gesture', 'does', 'from']) assert.ok(row[field], `${row.id}: ${field}`);
        assert.ok(GESTURE_GROUPS[row.group] && shown.has(row.group), `${row.id}: group ${row.group}`);
        assert.ok(!ids.has(row.id), `duplicate ${row.id}`);
        ids.add(row.id);
        for (const id of row.settings ?? []) assert.match(id, /^LiteGraph\./, `${row.id}: ${id}`);
    }
});

test('a gesture table takes added rows and removes them again', () => {
    const table = new GestureTable();
    const before = table.list().length;
    const remove = table.add({ id: "host.x", group: "canvas", where: "Canvas", gesture: "click", does: "does x" });
    assert.equal(table.list("canvas").length, DEFAULT_GESTURES.filter((r) => r.group === "canvas").length + 1);
    assert.throws(() => table.add({ id: "host.x", group: "canvas", where: "a", gesture: "b", does: "c" }), /already registered/);
    assert.throws(() => table.add({ id: "host.y" }), TypeError);
    remove();
    assert.equal(table.list().length, before);
});
