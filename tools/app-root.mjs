import path from 'node:path';

/** true for a module inside a compiled Bun executable (`/$bunfs/` on Linux and macOS, `B:\~BUN\` on Windows) */
export const isCompiled = (moduleUrl) => /\/(\$bunfs|~BUN)\//i.test(decodeURIComponent(moduleUrl));

/** the folder in an executable that holds what was built into it, at its path in the repository */
const EMBEDDED = /^.*\/(?:(?:\$|%24)bunfs|(?:~|%7E)BUN)\/root\//i;

/**
 * The repository folder as a URL, for a module at `up` ("../../") below it. `bun compile` keeps each
 * module's own path, but `bun build --compile` gives every module bundled into an entry point the URL
 * of that entry point: there only the embedded folder itself is a safe start.
 */
export const repositoryUrl = (moduleUrl, up) => new URL(EMBEDDED.exec(moduleUrl)?.[0] ?? new URL(up, moduleUrl));

/** a CommonJS bundle as `require` gives it; `bun build --compile` wraps its exports in `default` */
export function requireBundle(require, file) {
    const loaded = require(file), names = Object.keys(loaded);
    return names.length === 1 && names[0] === 'default' ? loaded.default : loaded;
}

/**
 * The writable folder of an app (BUN-23): its source folder as before; inside an executable, whose
 * own files are read-only, `LG_HOME`, else the folder of the executable.
 */
export function dataRoot(moduleUrl, sourceRoot, { env = process.env, execPath = process.execPath } = {}) {
    if (!isCompiled(moduleUrl)) return sourceRoot;
    return env.LG_HOME ? path.resolve(env.LG_HOME) : path.dirname(execPath);
}
