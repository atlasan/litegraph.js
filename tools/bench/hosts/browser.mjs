// Serves the suite to a browser and, for the automated run, drives a headless Firefox.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findFirefox, launchFirefox } from '../../browser/firefox-bidi.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const benchRoot = fileURLToPath(new URL('../', import.meta.url));

/**
 * @param {Record<string, string>} mounts - URL prefix to directory (`{lib: "/path"}` serves /lib/...)
 * @param {number} [port] - 0 picks a free one
 */
export async function serve(mounts, port = 0) {
    const roots = { bench: benchRoot, native: path.join(benchRoot, '../native'), ...mounts };
    const server = createServer(async (request, response) => {
        // isolation gives the page a clock of 20 µs or better instead of 1 ms
        const headers = { 'cache-control': 'no-store', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'document-policy': 'js-profiling' };
        const [, prefix, ...rest] = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).split('/');
        const root = Object.hasOwn(roots, prefix) ? roots[prefix] : null;
        const file = root && path.join(root, ...rest);
        if (!file || path.relative(root, file).startsWith('..')) { response.writeHead(404, headers).end(); return; }
        try { response.writeHead(200, { ...headers, 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(await readFile(file)); }
        catch { response.writeHead(404, headers).end(); }
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
    return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

export const pageUrl = (origin, mount, build, options) => `${origin}/bench/hosts/page.html?base=/${mount}/&build=${build}&options=${encodeURIComponent(JSON.stringify(options))}`;

/** @returns {Promise<{run(mount, build, options): Promise<object>, close(): Promise<void>}|{error: string}>} */
export async function openFirefox(mounts) {
    const found = findFirefox();
    if (!found.executable) return { error: found.reason };
    const site = await serve(mounts);
    let browser;
    try { browser = await launchFirefox(found); } catch (error) { site.close(); return { error: error.message }; }
    const { contexts } = await browser.send('browsingContext.getTree', {});
    const { context } = contexts[0];
    await browser.send('browsingContext.setViewport', { context, viewport: { width: 1600, height: 1000 } });
    return {
        async run(mount, build, options) {
            await browser.send('browsingContext.navigate', { context, url: pageUrl(site.url, mount, build, options), wait: 'complete' });
            for (const started = Date.now(); Date.now() - started < 180000;) {
                await new Promise((resolve) => setTimeout(resolve, 150));
                let answer;
                try { answer = await browser.send('script.evaluate', { expression: 'window.benchResult ?? null', target: { context }, awaitPromise: false }, 60000); }
                catch (error) { return { error: `the page is stuck in one case: ${error.message}`, results: [] }; }
                if (answer.result?.value) return JSON.parse(answer.result.value);
            }
            return { error: 'no result within 180 s', results: [] };
        },
        async close() { await browser.close(); site.close(); },
    };
}
