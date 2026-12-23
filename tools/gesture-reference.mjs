#!/usr/bin/env node
// Gesture tables of the guide, generated from the one table in src/keybindings.js
// (DEFAULT_GESTURES), which the Keyboard Shortcuts panel (`?`) lists too.
//
//   bun run docs:gestures                 rewrites the blocks in docs/guide.md
//   node tools/gesture-reference.mjs --check   exits 1 when they differ from the table
//
// A block sits between `<!-- gestures:NAME:start -->` and `<!-- gestures:NAME:end -->`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_GESTURES, renderGestureTable } from '../src/keybindings.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GUIDE = path.join(ROOT, 'docs/guide.md');

/** block name → the gesture groups it shows */
export const BLOCKS = { canvas: ['canvas', 'link'], reroute: ['reroute'] };

/** @returns {string} the guide text with every block rendered from the table */
export function renderGuide(text, rows = DEFAULT_GESTURES) {
    for (const [name, groups] of Object.entries(BLOCKS)) {
        const start = `<!-- gestures:${name}:start -->`;
        const end = `<!-- gestures:${name}:end -->`;
        const from = text.indexOf(start);
        const to = text.indexOf(end);
        if (from < 0 || to < from) throw new Error(`docs/guide.md has no ${start} … ${end} block`);
        text = text.slice(0, from + start.length) + '\n' + renderGestureTable(groups, rows) + '\n' + text.slice(to);
    }
    return text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const current = fs.readFileSync(GUIDE, 'utf8');
    const next = renderGuide(current);
    if (process.argv.includes('--check')) {
        if (next !== current) {
            console.error('the gesture tables in docs/guide.md differ from src/keybindings.js: run bun run docs:gestures');
            process.exit(1);
        }
        console.log('docs/guide.md gesture tables are fresh');
    } else {
        fs.writeFileSync(GUIDE, next);
        console.log(next === current ? 'gesture tables unchanged' : 'rewrote the gesture tables in docs/guide.md');
    }
}
