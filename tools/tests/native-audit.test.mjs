import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseExplain, planProgress, verdict } from '../native/core.mjs';

const planFile = fileURLToPath(new URL('../../agents/plans/2026-12-23-native-compilation.md', import.meta.url));

test('a value is judged against its baseline and budget', () => {
    assert.equal(verdict('size.runnerMB', 100, 96).status, 'pass');
    assert.equal(verdict('size.runnerMB', 120, 96).status, 'fail');
    assert.equal(verdict('explain.causes', 4200, 3900).status, 'fail', 'compiler findings have a tight budget');
    assert.equal(verdict('step.engineVsEmitted', 300, 250).status, 'pass', 'timings have a wide one');
    assert.match(verdict('step.engineVsEmitted', 100, 250).detail, /improved/);
    assert.equal(verdict('new', 1, undefined).status, 'info');
    assert.equal(verdict('size.runnerMB', NaN, 96).status, 'fail');
});

test('compiler findings are counted from the explain output', () => {
    const text = 'noise\n{"accesses":{}}\n{"rank":1,"runs":"in-loop","why":"changed-shape","line":3,"source":" delete a.b; "}\n{"rank":2,"runs":"once"}\n{ broken';
    const result = parseExplain(text);
    assert.deepEqual([result.causes, result.inLoop, result.top[0].source], [2, 1, 'delete a.b;']);
    assert.equal(parseExplain('nothing'), null);
});

test('the plan has valid statuses, and every finished step links its record', () => {
    const { tracks } = planProgress(readFileSync(planFile, 'utf8'));
    assert.ok(tracks.length >= 2);
    for (const step of tracks.flatMap((track) => track.steps)) {
        if (step.status !== 'done') continue;
        assert.ok(step.record, `${step.id} is done without a record`);
        assert.ok(existsSync(path.resolve(path.dirname(planFile), step.record.split('#')[0])), `${step.id}: ${step.record}`);
    }
    assert.throws(() => planProgress('## Track A\n| A1 | **X** | check | nearly |'), /status/);
});
