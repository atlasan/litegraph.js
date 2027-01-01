// Merging rounds, tables, and the checks that decide the exit code. Pure: no I/O.

/** the rounds of one column as one: the fastest time, and the check values seen */
export function merge({ label, variant, base, runs }) {
    const cases = {};
    for (const { results } of runs) for (const entry of results) {
        const kept = cases[entry.key];
        if (!kept || kept.error) { cases[entry.key] = { ...entry, times: entry.ns === undefined ? [] : [entry.ns] }; continue; }
        if (entry.ns === undefined) continue;
        kept.times.push(entry.ns);
        if (entry.ns < kept.ns) Object.assign(kept, { ns: entry.ns, medianNs: entry.medianNs, spread: entry.spread });
        if (entry.check !== kept.check) kept.check = `${kept.check} | ${entry.check}`;
    }
    const loads = runs.map((run) => run.loadMs).filter(Number.isFinite);
    return { label, variant, base, failed: runs.some((run) => run.error), loadMs: loads.length ? Math.min(...loads) : null, cases };
}

export function duration(ns) {
    if (ns === undefined) return '-';
    const [value, unit] = ns < 999.5 ? [ns, 'ns'] : ns < 999.5e3 ? [ns / 1e3, 'µs'] : ns < 999.5e6 ? [ns / 1e6, 'ms'] : [ns / 1e9, 's'];
    return `${value.toPrecision(3)} ${unit}`;
}
const value = (entry) => (!entry ? '-' : entry.error ? 'ERROR' : entry.skipped ? '-' : entry.bytes !== undefined ? `${entry.bytes} B` : duration(entry.ns));
export const number = (entry) => entry?.bytes ?? entry?.ns;

/** how many times the time of the plain code a case takes, or null */
export function timesPlain(column, entry) {
    const plain = entry?.plain ? column.cases[entry.plain]?.ns : undefined;
    return plain && entry.ns ? entry.ns / plain : null;
}
/** three digits are more than a time is good for */
export const ratio = (times) => `${times < 10 ? times.toFixed(1) : times < 100 ? times.toFixed(0) : Number(times.toPrecision(2))}x`;

/**
 * The cases of a column that belong to a curve: `[{group, sizes, lines: [{line, points, doubling}]}]`.
 * `doubling` is how many times longer the work takes on twice the size, from the three largest sizes:
 * 2 when the time follows the size, 4 when it follows its square.
 */
export function curves(column) {
    const groups = new Map();
    for (const entry of Object.values(column.cases)) {
        if (!entry.curve) continue;
        const { group, line, size } = entry.curve;
        if (!groups.has(group)) groups.set(group, new Map());
        const lines = groups.get(group);
        if (!lines.has(line)) lines.set(line, []);
        lines.get(line).push({ size, ns: entry.ns, error: entry.error });
    }
    return [...groups].map(([group, lines]) => ({
        group, sizes: [...new Set([...lines.values()].flat().map(({ size }) => size))].sort((a, b) => a - b),
        lines: [...lines].map(([line, points]) => ({ line, points, doubling: doubling(points) })),
    }));
}
function doubling(points) {
    const last = points.filter(({ ns }) => ns > 0).sort((a, b) => a.size - b.size).slice(-3).map(({ size, ns }) => [Math.log(size), Math.log(ns * size)]);
    if (last.length < 2) return null;
    const mean = (index) => last.reduce((sum, point) => sum + point[index], 0) / last.length, x = mean(0), y = mean(1);
    return 2 ** (last.reduce((sum, [a, b]) => sum + (a - x) * (b - y), 0) / last.reduce((sum, [a]) => sum + (a - x) ** 2, 0));
}
/** from here on a curve is called steep: between 2, what the size explains, and 4, its square */
const STEEP = 3;
export const growth = (times) => (times === null ? '-' : `${times.toFixed(1)}x${times >= STEEP ? ', steep' : ''}`);

const table = (head, rows, left) => {
    const widths = head.map((title, index) => Math.max(title.length, ...rows.map((row) => row[index].length)));
    const line = (row) => `| ${row.map((cell, index) => (index < left ? cell.padEnd(widths[index]) : cell.padStart(widths[index]))).join(' | ')} |`;
    return [line(head), `|${widths.map((width, index) => (index < left ? '-'.repeat(width + 2) : `${'-'.repeat(width + 1)}:`)).join('|')}|`, ...rows.map(line)];
};
const curveTables = (column) => curves(column).flatMap(({ group, sizes, lines }) => ['', `${group} (${column.label}, time per node)`, '',
    ...table(['nodes', ...sizes.map(String), 'twice the size'], lines.map(({ line, points, doubling }) => [
        line, ...sizes.map((size) => value(points.find((point) => point.size === size))), growth(doubling)]), 1)]);

/** the base column a column is compared with */
export const baseOf = (report, column) => (column.base ? null : report.columns.find((other) => other.base && other.label === column.label));

export function formatReport(report, cases) {
    const head = ['case', 'per'], rows = [];
    const jobs = report.columns.map((column) => !column.base && Object.values(column.cases).some((entry) => timesPlain(column, entry)));
    for (const [index, column] of report.columns.entries()) {
        head.push(report.ref ? `${column.label} ${column.variant}` : column.label);
        if (jobs[index]) head.push('times plain');
        if (baseOf(report, column)) head.push('change');
    }
    for (const { key, scenario } of cases) {
        if (scenario.curve && !report.ref) continue; // in the tables of curves; a comparison needs every case
        const row = [key, scenario.unit];
        for (const [index, column] of report.columns.entries()) {
            const entry = column.cases[key], base = baseOf(report, column);
            row.push(value(entry));
            if (jobs[index]) { const times = timesPlain(column, entry); row.push(times ? ratio(times) : '-'); }
            if (base) { const before = number(base.cases[key]), after = number(entry); row.push(before && after !== undefined ? `${(before / Math.max(after, 1e-9)).toFixed(2)}x` : '-'); }
        }
        if (row.slice(2).some((cell) => cell !== '-')) rows.push(row);
    }
    const loads = ['load library', 'process'];
    for (const [index, column] of report.columns.entries()) { loads.push(column.loadMs == null ? '-' : `${column.loadMs.toFixed(0)} ms`); if (jobs[index]) loads.push(''); if (baseOf(report, column)) loads.push(''); }
    rows.push(loads);
    const calls = report.columns.flatMap((column) => Object.values(column.cases).filter((entry) => entry.counters && !entry.curve).map((entry) => `${entry.key} ${column.variant}: ${Object.entries(entry.counters).map(([name, count]) => `${count} ${name}`).join(', ')}`));
    return [
        `${report.commit}${report.dirty ? ' + changes' : ''} · Node ${report.node} · ${report.cpu} · load ${report.load.toFixed(1)} of ${report.cpus} · best of ${report.rounds} rounds${report.ref ? ' · change: above 1x is better' : ''}`, '',
...table(head, rows, 2), ...report.columns.filter((column) => !column.base).flatMap(curveTables),
        ...(calls.length ? ['', ...calls] : []), '',
    ].join('\n');
}

/** cases whose check value differs between columns, or from the case they must repeat: something else was computed */
export function mismatches(report) {
    const seen = {};
    for (const column of report.columns) for (const entry of Object.values(column.cases)) if (entry.check !== undefined) (seen[entry.key] ??= new Set()).add(entry.check);
    const unlike = report.columns.flatMap((column) => Object.values(column.cases).filter(({ check, plain, like }) => {
        const expected = column.cases[plain ?? like]?.check;
        return check !== undefined && expected !== undefined && check !== expected;
    }).map(({ key, check, plain, like }) => `${column.label} ${key}: another result than ${plain ?? like} (${check} / ${column.cases[plain ?? like].check})`));
    return [...Object.entries(seen).filter(([, values]) => values.size > 1).map(([key, values]) => `${key}: results differ (${[...values].join(' / ')})`), ...unlike];
}

/** the middle time of the rounds, or the only one */
const middle = (entry) => (entry.times?.length > 1 ? [...entry.times].sort((a, b) => a - b)[entry.times.length >> 1] : number(entry));

/**
 * Cases slower than their base column by more than `limit`, in the best round and in the middle one:
 * a busy moment of the machine rarely moves both.
 */
export function slower(report, limit) {
    return report.columns.flatMap((column) => {
        const base = baseOf(report, column);
        return base ? Object.values(column.cases).filter((entry) => {
            const before = base.cases[entry.key];
            return number(entry) > number(before) * limit && middle(entry) > middle(before) * limit;
        }).map((entry) => `${column.label} ${entry.key}: ${(number(entry) / number(base.cases[entry.key])).toFixed(2)} times the time of ${base.variant}`) : [];
    });
}

/** allocation over budget: 1.5 times the stored value and 128 bytes, since V8 optimizes a little differently each run */
export function budgetVerdicts(report, budgets) {
    const problems = [];
    for (const entry of Object.values(report.columns[0].cases)) {
        const budget = budgets.bytes?.[entry.key];
        if (entry.bytes === undefined || budget === undefined) continue;
        if (entry.bytes > budget * 1.5 + 128) problems.push(`${entry.key}: ${entry.bytes} bytes per op, the budget is ${budget} (--update-budgets accepts the new value)`);
    }
    return problems;
}
