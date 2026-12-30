// Which node types a flow uses, and which of them may run. Nothing is allowed until it is named:
// a Node-RED node is ordinary Node.js code with all the rights of this process.

export const ALLOW_SETTING = 'NODE_RED_ALLOW';

/** parts of a flow file that hold other nodes or a text, and run no code of a node */
const STRUCTURE = new Set(['tab', 'subflow', 'group', 'comment', 'junction', 'global-config']);

const printable = (text) => String(text).replace(/[^\x20-\x7e]/g, '?').slice(0, 80);

/** @returns {Map<string, number>} node type -> how many; the same for used, disabled and loose nodes */
export function flowTypes(flows) {
  if (!Array.isArray(flows) || !flows.every((item) => item && typeof item === 'object' && typeof item.id === 'string' && typeof item.type === 'string')) {
    throw new Error('This is not a Node-RED flow: a list of objects with an id and a type is expected');
  }
  const own = new Set(flows.filter((item) => item.type === 'subflow').map((item) => `subflow:${item.id}`));
  const types = new Map();
  for (const { type } of flows) if (!STRUCTURE.has(type) && !own.has(type)) types.set(type, (types.get(type) ?? 0) + 1);
  return types;
}

/** "inject, function" or a list; "*" allows every type */
export const readAllowed = (value) => new Set((Array.isArray(value) ? value : [value ?? '']).flatMap((part) => part.split(',')).map((type) => type.trim()).filter(Boolean));

/** throws with every refused type and the setting that allows it */
export function assertAllowed(flows, allowed) {
  const types = flowTypes(flows);
  if (allowed.has('*')) return types;
  const refused = [...types].filter(([type]) => !allowed.has(type));
  if (refused.length) {
    const list = [...new Set([...allowed, ...refused.map(([type]) => type)])].map(printable).join(',');
    throw new Error(`This flow uses node types that are not allowed: ${refused.map(([type, count]) => `${printable(type)} (${count})`).join(', ')}. `
      + `They would run with all the rights of this process. If you trust the flow: --allow "${list}" or ${ALLOW_SETTING}, and * for every type.`);
  }
  return types;
}
