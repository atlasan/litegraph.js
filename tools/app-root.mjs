import path from 'node:path';

/** true for a module inside a compiled Bun executable (`/$bunfs/` on Linux and macOS, `B:\~BUN\` on Windows) */
export const isCompiled = (moduleUrl) => /\/(\$bunfs|~BUN)\//i.test(decodeURIComponent(moduleUrl));

/**
 * The writable folder of an app (BUN-23): its source folder as before; inside an executable, whose
 * own files are read-only, `LG_HOME`, else the folder of the executable.
 */
export function dataRoot(moduleUrl, sourceRoot, { env = process.env, execPath = process.execPath } = {}) {
    if (!isCompiled(moduleUrl)) return sourceRoot;
    return env.LG_HOME ? path.resolve(env.LG_HOME) : path.dirname(execPath);
}
