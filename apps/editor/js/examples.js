// Examples library (FLW-22): the editor's Demo menu, built from apps/editor/examples/index.json and
// the templates of the active packs (LiteGraph.packs.listTemplates()). No DOM access at import, so
// tools/tests/examples.test.mjs can use exampleGroups().

/** Loads the examples manifest; `base` is the folder that holds index.json and the example files. */
export async function fetchExampleManifest(base = "examples/") {
    const response = await fetch(`${base}index.json`);
    if (!response.ok) throw new Error(`examples manifest: HTTP ${response.status}`);
    return response.json();
}

/**
 * Groups the manifest's examples and the packs' templates by category, in the manifest's category
 * order, leaving out empty and hidden categories (`wip`) unless `includeHidden`.
 * @returns {{id: string, title: string, items: {id: string, title: string, description: string, url: string|null, data: object|null, pack: string|null}[]}[]}
 */
export function exampleGroups(manifest, templates = [], { base = "examples/", includeHidden = false } = {}) {
    const categories = manifest?.categories ?? [];
    const known = new Map(categories.map((c) => [c.id, c]));
    const items = new Map();
    const add = (category, item) => {
        if (!items.has(category)) items.set(category, []);
        items.get(category).push(item);
    };
    for (const ex of manifest?.examples ?? []) {
        add(ex.category, { id: ex.id, title: ex.title, description: ex.description ?? "", url: base + ex.file, data: null, pack: null, ...(ex.guide ? { guide: ex.guide } : {}) });
    }
    for (const t of templates) {
        add(t.category, { id: `${t.pack}:${t.id}`, title: t.title, description: t.description ?? "", url: t.url, data: t.data, pack: t.pack });
    }
    const order = [...categories.map((c) => c.id), ...[...items.keys()].filter((id) => !known.has(id))];
    return order
        .filter((id) => items.has(id) && (includeHidden || !known.get(id)?.hidden))
        .map((id) => ({ id, title: known.get(id)?.title ?? id, items: items.get(id) }));
}

/** The shared toolbar demo picker. Slash-separated category IDs form collapsible subcategories. */
export function createDemoMenu(container, onChoose, shortcuts = [], { title = "Demo", onDelete } = {}) {
    const doc = container.ownerDocument;
    const menu = doc.createElement("details");
    menu.className = "lg-demo-menu";
    const toggle = doc.createElement("summary");
    toggle.textContent = title;
    const panel = doc.createElement("div");
    panel.className = "lg-demo-list";
    menu.append(toggle, panel);
    container.prepend(menu);
    menu.addEventListener("focusout", (event) => {
        if (!menu.contains(event.relatedTarget)) menu.open = false;
    });
    doc.addEventListener("pointerdown", (event) => {
        if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
    const placePanel = () => {
        if (!menu.open) return;
        const { left, bottom } = toggle.getBoundingClientRect();
        panel.style.left = `${Math.min(left, Math.max(4, doc.documentElement.clientWidth - panel.offsetWidth - 4))}px`;
        panel.style.top = `${bottom + 4}px`;
    };
    menu.addEventListener("toggle", placePanel);
    doc.defaultView.addEventListener("resize", placePanel);
    menu.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !menu.open) return;
        event.stopPropagation();
        menu.open = false;
        toggle.focus();
    });

    function addItem(parent, item) {
        const button = doc.createElement("button");
        button.type = "button";
        button.textContent = item.pack ? `${item.title} (${item.pack})` : item.title;
        if (item.description) button.title = item.description;
        if (item.id) button.dataset.example = item.id;
        if (item.key) button.dataset.workflow = item.key;
        button.addEventListener("click", () => {
            toggle.focus();
            menu.open = false;
            onChoose(item);
        });
        if (item.key && onDelete && parent.dataset.folder === "local") {
            const row = doc.createElement("div");
            row.className = "lg-workflow-row";
            const remove = doc.createElement("button");
            remove.type = "button";
            remove.textContent = "×";
            remove.title = "Delete " + item.title;
            remove.setAttribute("aria-label", remove.title);
            remove.addEventListener("click", () => onDelete(item));
            row.append(button, remove);
            parent.append(row);
        } else parent.append(button);
    }

    return (groups) => {
        panel.replaceChildren();
        for (const item of shortcuts) addItem(panel, item);
        const sections = new Map();
        const section = (id, title) => {
            if (sections.has(id)) return sections.get(id);
            const split = id.lastIndexOf("/");
            const parentId = split === -1 ? "" : id.slice(0, split);
            const parent = parentId ? section(parentId, parentId.split("/").at(-1)) : panel;
            const category = doc.createElement("details");
            const summary = doc.createElement("summary");
            const label = parentId ? title.replace(/^Flows: /, "") : title;
            summary.textContent = label.charAt(0).toUpperCase() + label.slice(1);
            category.dataset.folder = id;
            category.open = id === "local";
            category.append(summary);
            parent.append(category);
            sections.set(id, category);
            return category;
        };
        for (const group of groups) {
            const category = section(group.id, group.title);
            for (const item of group.items) addItem(category, item);
        }
    };
}

/** Explain an example using text-only DOM, including steps, expected results and relevant settings. */
export function renderExampleHelp(container, item) {
    container.replaceChildren();
    container.hidden = !item;
    if (!item) return;
    const doc = container.ownerDocument;
    const el = (tag, text, parent = container) => {
        const node = doc.createElement(tag);
        node.textContent = text;
        parent.appendChild(node);
        return node;
    };
    el("summary", item.title);
    el("p", item.description || "Explore the nodes in this example.");
    const guide = item.guide;
    if (!guide) return;
    if (guide.steps?.length) {
        const list = el("ol", "");
        for (const step of guide.steps) el("li", step, list);
    }
    if (guide.expected) el("p", "Expected: " + guide.expected);
    if (guide.settings?.length) el("p", "Try: " + guide.settings.join(" · "));
}
