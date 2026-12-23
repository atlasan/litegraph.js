// The pure parts of the native audit (tested in tools/tests/native-audit.test.mjs).

/** how far a value may move from the baseline: `up` is a worse, larger value (a factor) */
const BUDGETS = { 'explain.': 1.05, 'size.': 1.1, 'start.': 1.6, 'step.': 1.6 };

export const isTiming = (name) => name.startsWith('start.') || name.startsWith('step.');

/** every value is "smaller is better": fail over budget, say so when it clearly improved */
export function verdict(name, value, baseline) {
    if (!Number.isFinite(value)) return { status: 'fail', value, detail: 'not measured' };
    if (baseline === undefined) return { status: 'info', value, detail: `${value} (no baseline)` };
    const budget = Object.entries(BUDGETS).find(([prefix]) => name.startsWith(prefix))?.[1] ?? 1.1;
    const detail = `${value} (baseline ${baseline}, budget ${Number((baseline * budget).toFixed(2))})`;
    if (value > baseline * budget) return { status: 'fail', value, baseline, detail };
    return { status: 'pass', value, baseline, detail: value < baseline / budget ? `${detail}; improved, consider --update-baseline` : detail };
}

/** counts from `bun compile --explain=json`: one JSON object per line among other output */
export function parseExplain(text) {
    const causes = [];
    for (const line of text.split('\n')) {
        if (!line.startsWith('{')) continue;
        try { const entry = JSON.parse(line); if (entry.rank) causes.push(entry); } catch { /* another line */ }
    }
    if (!causes.length) return null;
    return { causes: causes.length, inLoop: causes.filter((entry) => entry.runs === 'in-loop').length, top: causes.slice(0, 40).map(({ rank, line, function: name, why, source, fix }) => ({ rank, line, function: name, why, source: source?.trim(), fix })) };
}

export const STATUSES = ['done', 'in progress', 'proposed', 'needs decision', 'deferred'];

/** the plan's step tables: `| A1 | **Title.** ... | check | status |` under `## Track ...` headings */
export function planProgress(markdown) {
    const tracks = [];
    for (const line of markdown.split('\n')) {
        if (line.startsWith('## ')) { if (line.startsWith('## Track')) tracks.push({ track: line.slice(3), steps: [] }); else tracks.push(null); continue; }
        const cells = line.split(/(?<!\\)\|/).map((cell) => cell.trim());
        if (!tracks.at(-1) || !/^[A-Z]\d+$/.test(cells[1] ?? '')) continue;
        const status = STATUSES.find((name) => cells.at(-2).toLowerCase().startsWith(name));
        if (!status) throw new Error(`step ${cells[1]}: status "${cells.at(-2)}" is not one of ${STATUSES.join(', ')}`);
        tracks.at(-1).steps.push({ id: cells[1], title: (/\*\*(.+?)[.:]?\*\*/.exec(cells[2])?.[1] ?? cells[2]).replaceAll('`', ''), status, record: /\]\(([^)]+)\)/.exec(cells.at(-2))?.[1] ?? null });
    }
    const real = tracks.filter(Boolean);
    const steps = real.flatMap((track) => track.steps);
    const first = (status) => steps.find((step) => step.status === status);
    return { tracks: real, waiting: steps.filter((step) => step.status === 'needs decision'), next: first('in progress') ?? first('proposed') ?? null };
}
