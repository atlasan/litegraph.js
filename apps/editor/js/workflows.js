// Named saves are private to the current browser profile and editor origin.
export const workflowPrefix = "litegraph.workflow:";

export function workflowGroups(groups, storage) {
    const folders = [{ id: "demos", title: "Demos", items: [] },
        ...groups.map(group => ({ ...group, id: "demos/" + group.id }))];
    if (!storage) return folders;
    const items = [];
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(workflowPrefix)) items.push({ key, title: key.slice(workflowPrefix.length) });
    }
    items.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
    if (items.length) folders.unshift({ id: "local", title: "My workflows", items });
    const recovery = [];
    if (!items.length && storage.getItem("graphdemo_save")) recovery.push({ key: "graphdemo_save", title: "Last save" });
    if (storage.getItem("litegraphg demo backup")) recovery.push({ key: "litegraphg demo backup", title: "Auto backup" });
    if (recovery.length) folders.push({ id: "recovery", title: "Recovery", items: recovery });
    return folders;
}

export function workflowName(graph) {
    const titles = [graph.extra?.workflowName, graph._groups[0]?.title, graph._nodes[0]?.title];
    return titles.find(title => typeof title === "string" && title.trim())?.trim() || "Workflow";
}

export function workflowFilename(name) {
    let stem = name.replace(/[\\/:*?"<>|]/g, "-").replace(/\p{Cc}/gu, " ").trim()
        .replace(/(\.json)+$/i, "").replace(/^[. ]+|[. ]+$/g, "");
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) stem = "_" + stem;
    return (Array.from(stem).slice(0, 60).join("").trimEnd() || "Workflow") + ".json";
}
