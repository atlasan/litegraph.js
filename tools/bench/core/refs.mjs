// Another commit's sources beside the working tree's, for a before/after comparison.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';

/**
 * Extracts `ref` to `<folder>/<commit>/` once; later runs reuse it. Its bundles are the tracked
 * milestone bundles of that commit (build/, build_node/), which can be older than its src/.
 */
export function extractRef(root, ref, folder) {
    const git = (...argv) => execFileSync('git', ['-C', root, ...argv], { maxBuffer: 1 << 30 });
    const commit = git('rev-parse', '--verify', `${ref}^{commit}`).toString().trim();
    const dir = path.join(folder, commit);
    if (!existsSync(dir)) {
        const partial = `${dir}.${process.pid}`;
        mkdirSync(partial, { recursive: true });
        try {
            const files = ['package.json', 'src', 'build', 'build_node', 'apps', 'tools'];
            execFileSync('tar', ['-x', '-C', partial], { input: git('archive', '--format=tar', commit, ...files) });
            symlinkSync(path.join(root, 'node_modules'), path.join(partial, 'node_modules'), 'junction');
            renameSync(partial, dir);
        } catch (error) { rmSync(partial, { recursive: true, force: true }); throw error; }
    }
    return { name: `${ref}${commit.startsWith(ref) ? '' : ` (${commit.slice(0, 8)})`}`, dir, commit };
}
