import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { dataRoot, isCompiled } from '../app-root.mjs';

test('the data folder is the source folder, or a writable one for an executable', () => {
    const source = 'file:///repo/apps/runner/server/config.js';
    const options = { env: {}, execPath: path.resolve('/opt/lg/runner') };
    assert.equal(dataRoot(source, '/repo/apps/runner/', options), '/repo/apps/runner/');
    assert.equal(dataRoot(source, '/repo/apps/runner/', { ...options, env: { LG_HOME: '/data' } }), '/repo/apps/runner/', 'LG_HOME moves only executables');
    for (const compiled of ['file:///$bunfs/root/apps/runner/server/config.js', 'file:///%24bunfs/root/config.js', 'file:///B:/~BUN/root/config.js']) {
        assert.ok(isCompiled(compiled), compiled);
        assert.equal(dataRoot(compiled, '/x', options), path.resolve('/opt/lg'));
        assert.equal(dataRoot(compiled, '/x', { ...options, env: { LG_HOME: '/data' } }), path.resolve('/data'));
    }
});
