import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { dataRoot, isCompiled, repositoryUrl } from '../../../tools/app-root.mjs';

export const repositoryRoot = fileURLToPath(repositoryUrl(import.meta.url, '../../../'));
export const runnerRoot = path.join(repositoryRoot, 'apps/runner/');
// an executable reads no .env: a file beside it must not change the runner's policy
if (!isCompiled(import.meta.url)) dotenv.config({ path: path.join(runnerRoot, '.env') });
export const workflowsDir = path.resolve(dataRoot(import.meta.url, runnerRoot), process.env.WORKFLOWS_DIR || 'workflows');

export function resolveWorkflow(file) {
  if (typeof file !== 'string' || !file || path.isAbsolute(file) || file.includes('\\') || file.split('/').includes('..') || !file.toLowerCase().endsWith('.json')) {
    throw new Error('Expected a relative JSON workflow path');
  }
  const root = fs.realpathSync(workflowsDir);
  const resolved = fs.realpathSync(path.resolve(root, file));
  const relative = path.relative(root, resolved);
  if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative) || !fs.statSync(resolved).isFile()) {
    throw new Error('Workflow must be a file inside WORKFLOWS_DIR');
  }
  return { graphId: relative.split(path.sep).join('/'), filePath: resolved };
}
