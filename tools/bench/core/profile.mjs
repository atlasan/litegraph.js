// Self time per function and per line from a V8 .cpuprofile.
export function summarizeProfile(text, limit = 25) {
    const { nodes, samples, timeDeltas } = JSON.parse(text);
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const self = new Map();
    let total = 0;
    samples.forEach((id, index) => {
        const { functionName, url, lineNumber } = byId.get(id).callFrame;
        if (functionName === '(idle)' || functionName === '(program)') return;
        const name = `${functionName || '(anonymous)'}  ${url ? `${url.split('/').slice(-2).join('/')}:${lineNumber + 1}` : ''}`;
        self.set(name, (self.get(name) ?? 0) + timeDeltas[index]);
        total += timeDeltas[index];
    });
    const lines = new Map();
    let ticks = 0;
    for (const { callFrame, positionTicks } of nodes) for (const { line, ticks: count } of positionTicks ?? []) {
        if (!callFrame.url.includes('/src/') && !callFrame.url.includes('/build/')) continue;
        const name = `${callFrame.url.split('/').slice(-2).join('/')}:${line}  ${callFrame.functionName}`;
        lines.set(name, (lines.get(name) ?? 0) + count);
        ticks += count;
    }
    const table = (map, sum) => [...map].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name, time]) => `${((time / sum) * 100).toFixed(1).padStart(5)}%  ${name}`).join('\n');
    return `Functions\n${table(self, total)}\n\nLines of the library\n${table(lines, ticks)}`;
}
