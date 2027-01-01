// The settings of a graph worker, read from the environment. `warn(message)` gets what is not understood.

/** whether a setting that is on or off is on; off is the default */
export const isOn = (value) => ['1', 'true', 'on'].includes(value?.trim().toLowerCase());

/**
 * Steps per second of a running graph: RUNNER_STEP_RATE ("max", "auto" or a number), else
 * RUNNER_STEP_INTERVAL (milliseconds between two steps; 0 is "max").
 */
export function stepRate(env, StepPacer, warn) {
  const setting = env.RUNNER_STEP_RATE?.trim();
  if (setting) {
    try { return StepPacer.normalize(setting); }
    catch (error) { warn(`RUNNER_STEP_RATE is ignored: ${error.message}`); }
  }
  const interval = Number(env.RUNNER_STEP_INTERVAL);
  return interval > 0 ? StepPacer.normalize(Math.max(0.01, 1000 / interval)) : 'max';
}

/**
 * What runs compiled, as options for createCompiledStepper; null for nothing. RUNNER_COMPILED is 0,
 * 1 (all that can be), "graph" (the whole graph or nothing), or a comma-separated list of node types,
 * prefixes ending in "/" and packs ("pack:<id>"); a "-" before one leaves it to the engine.
 */
export function compiledScope(env) {
  const setting = env.RUNNER_COMPILED?.trim() ?? '';
  if (['', '0', 'false', 'off'].includes(setting.toLowerCase())) return null;
  if (['1', 'true', 'on', 'mixed'].includes(setting.toLowerCase())) return {};
  if (setting.toLowerCase() === 'graph') return { mixed: false };
  const options = {};
  for (const entry of setting.split(',').map((text) => text.trim()).filter(Boolean)) {
    const out = entry.startsWith('-'), name = out ? entry.slice(1).trim() : entry;
    if (!name) continue;
    const rule = options[out ? 'exclude' : 'include'] ??= { types: [], packs: [] };
    if (name.startsWith('pack:')) rule.packs.push(name.slice(5)); else rule.types.push(name);
  }
  return options;
}
