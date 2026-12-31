// The result of a run as one HTML file: no scripts, nothing loaded, both colour themes.
import { baseOf, duration, number, ratio, timesPlain } from './report.mjs';

const escape = (text) => String(text).replace(/[&<>"]/g, (letter) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[letter]);

const STYLE = `
:root{color-scheme:light dark;--bg:light-dark(#fcfcfb,#1a1a19);--ink:light-dark(#0b0b0b,#fff);--soft:light-dark(#52514e,#c3c2b7);--line:light-dark(#e1e0d9,#2c2c2a);--mark:light-dark(#257de0,#338ced)}
*{box-sizing:border-box}body{margin:0 auto;max-width:1100px;padding:32px 16px;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
h1{font-size:32px;line-height:1.1;margin:0 0 8px}h2{font-size:20px;margin:36px 0 8px}p{color:var(--soft);max-width:70ch;margin:0 0 12px}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:7px 10px;border-bottom:1px solid var(--line);white-space:nowrap}th:first-child,td:first-child{text-align:left}th{color:var(--soft);font-weight:500}
.bar{width:34%;min-width:180px;text-align:left}.track{position:relative;display:block;height:12px;background:linear-gradient(var(--soft),var(--soft)) 50% 0/1px 100% no-repeat}
.track i{position:absolute;top:1px;height:10px;background:var(--mark);border-radius:0 4px 4px 0}.track i.less{border-radius:4px 0 0 4px}
svg{display:block}polyline{fill:none;stroke:var(--mark);stroke-width:2;stroke-linejoin:round}circle{fill:var(--mark)}small{color:var(--soft)}`;

/** how many times faster, on a scale where the middle is "the same" and each side ends at 8 times */
function changeBar(times) {
    const width = Math.min(50, (Math.abs(Math.log2(times)) / 3) * 50);
    return `<span class="track" title="${times.toFixed(2)} times as fast"><i${times < 1 ? ' class="less"' : ''} style="${times < 1 ? 'right' : 'left'}:50%;width:${width.toFixed(1)}%"></i></span>`;
}

function sparkline(values) {
    const top = Math.max(...values), low = Math.min(...values), at = (value, index) => [4 + (index * 112) / (values.length - 1), top === low ? 12 : 20 - ((value - low) / (top - low)) * 16];
    const points = values.map(at), [x, y] = points.at(-1);
    return `<svg width="120" height="24" role="img" aria-label="${values.length} runs, from ${duration(values[0])} to ${duration(values.at(-1))}"><polyline points="${points.map((point) => point.map((n) => n.toFixed(1)).join(',')).join(' ')}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"/></svg>`;
}

/** the best time of each case in the past runs of the same machine and target, oldest first */
function trends(report, past, label) {
    const found = {};
    for (const run of past) {
        if (run.cpu !== report.cpu || run.date > report.date) continue;
        const column = run.columns.find((entry) => entry.label === label && !entry.base);
        for (const { key, ns } of Object.values(column?.cases ?? {})) if (ns !== undefined) (found[key] ??= []).push(ns);
    }
    return found;
}

/**
 * @param {object} report - the result of a run (`.lg/bench/latest.json`)
 * @param {object[]} [past] - earlier results; those of the same processor become the trend
 */
export function renderHtml(report, past = []) {
    const sections = report.columns.filter((column) => !column.base).map((column) => {
        const base = baseOf(report, column), history = trends(report, past, column.label);
        const shown = Object.values(column.cases).filter((entry) => entry.error || number(entry) !== undefined);
        const jobs = shown.some((entry) => timesPlain(column, entry));
        const trending = shown.some(({ key }) => history[key]?.length > 2);
        const text = (entry) => (!entry ? '–' : entry.error ? `error: ${escape(entry.error.slice(0, 80))}` : entry.bytes !== undefined ? `${entry.bytes} B` : duration(entry.ns));
        const rows = shown.map((entry) => {
            const before = base?.cases[entry.key], times = number(before) / number(entry), values = history[entry.key]?.slice(-20) ?? [];
            const slower = timesPlain(column, entry), plain = jobs ? `<td>${slower ? ratio(slower).replace('x', '×') : ''}</td>` : '';
            const compared = base ? `<td>${text(before)}</td>` : '';
            const change = !base ? '' : Number.isFinite(times) ? `<td>${times.toFixed(2)}×</td><td class="bar">${changeBar(times)}</td>` : '<td>–</td><td></td>';
            return `<tr><td>${escape(entry.key)} <small>per ${escape(entry.unit ?? '')}</small></td>${compared}<td>${text(entry)}</td>${plain}${change}${trending ? `<td>${values.length > 2 ? sparkline(values) : ''}</td>` : ''}</tr>`;
        });
        return `<h2>${escape(column.label)}</h2><div class="scroll"><table><thead><tr><th>Case</th>${base ? `<th>${escape(base.variant)}</th>` : ''}<th>Now</th>${jobs ? '<th>Times plain</th>' : ''}${base ? '<th>Speed</th><th class="bar">Slower | faster</th>' : ''}${trending ? '<th>Last runs</th>' : ''}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
    });
    const facts = [`commit ${report.commit}${report.dirty ? ' with changes' : ''}`, report.ref ? `compared with ${report.ref}` : '', `Node ${report.node}`, report.cpu, `load ${report.load.toFixed(1)} of ${report.cpus}`, `best of ${report.rounds} rounds`].filter(Boolean);
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>LiteGraph performance</title><style>${STYLE}</style></head><body>
<h1>LiteGraph performance</h1><p>${escape(facts.join(' · '))}. ${escape(report.date.slice(0, 16).replace('T', ' '))} UTC.</p>
<p>Differences under 15% mean nothing in one run.${report.ref ? ' A bar to the right is faster, one to the left slower; its full length is eight times.' : ''}</p>
${sections.join('\n')}
</body></html>
`;
}
