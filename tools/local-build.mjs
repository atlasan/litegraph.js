import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCompiled, repositoryUrl } from './app-root.mjs';

const root = fileURLToPath(repositoryUrl(import.meta.url, '../'));
export const localBuildRoot = path.join(root, '.lg', 'local-build');

// Fresh clones can run the bundled apps from the checked-in milestone.
export function bundlePath(relative) {
    const local = path.join(localBuildRoot, relative);
    // an executable holds the local build only, and may name its files .js instead of .cjs
    return isCompiled(import.meta.url) || existsSync(local) ? local : path.join(root, relative);
}
