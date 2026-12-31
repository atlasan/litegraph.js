// Undo entries are whole documents. Two entries in a row are nearly the same document, so an entry
// keeps the parts of the entry before it that did not change, and a copy of those that did.

const copy = (value) => (typeof value === "object" && value !== null ? JSON.parse(JSON.stringify(value)) : value);

/** whether `value` would be saved as `stored`, which is JSON data: key order counts, undefined fields do not */
function sameSaved(stored, value) {
    if (stored === value) return true;
    if (typeof stored !== "object" || typeof value !== "object" || stored === null || value === null) return false;
    if (Array.isArray(stored)) {
        if (!Array.isArray(value) || stored.length !== value.length) return false;
        for (let index = 0; index < stored.length; index++) if (!sameSaved(stored[index], value[index])) return false;
        return true;
    }
    // a class may save as something else than its fields (toJSON, typed arrays): it is copied instead
    const proto = Object.getPrototypeOf(value);
    if ((proto !== Object.prototype && proto !== null) || typeof value.toJSON === "function") return false;
    const keys = Object.keys(stored), others = Object.keys(value);
    let at = 0;
    for (let index = 0; index < others.length; index++) {
        const key = others[index], now = value[key];
        if (now === undefined) continue;
        if (key !== keys[at++]) return false;
        const was = stored[key];
        if (was !== now && (typeof now !== "object" || !sameSaved(was, now))) return false;
    }
    return at === keys.length;
}

/** the id of a saved node, group or link (a link may be saved as an array) */
const idOf = (item) => (Array.isArray(item) ? item[0] : item?.id);

function storeItem(item, stored) {
    if (stored !== undefined && sameSaved(stored, item)) return stored;
    if (!item?.subgraph || typeof item.subgraph !== "object") return copy(item);
    const made = copy({ ...item, subgraph: 0 }); // 0 keeps the place of the field
    made.subgraph = storeDocument(item.subgraph, stored?.subgraph);
    return made;
}

function storeList(list, stored) {
    let byId = null, same = list.length === stored.length;
    const made = list.map((item, index) => {
        const id = idOf(item);
        let old = stored[index];
        if (old === undefined || idOf(old) !== id) { // something was added or removed before it
            byId ??= new Map(stored.map((entry) => [idOf(entry), entry]));
            old = byId.get(id);
        }
        const entry = storeItem(item, old);
        if (entry !== stored[index]) same = false;
        return entry;
    });
    return same ? stored : made;
}

const LISTS = new Set(["nodes", "links", "groups"]);

/**
 * A document as an undo entry keeps it: JSON data of its own, except for what it shares with the
 * entry before it (unchanged nodes, links and groups, also inside subgraphs, and unchanged fields).
 * Entries are therefore read, never written; copy one before changing it.
 * @param {object} data - the serialized graph; not changed, and not kept
 * @param {object} [stored] - what this function returned for the entry before
 */
export function storeDocument(data, stored) {
    const made = {};
    for (const key of Object.keys(data)) {
        const value = data[key], old = stored?.[key];
        if (value === undefined || typeof value === "function") continue;
        made[key] = LISTS.has(key) && Array.isArray(value)
            ? storeList(value, Array.isArray(old) ? old : [])
            : old !== undefined && sameSaved(old, value) ? old : copy(value);
    }
    return made;
}
