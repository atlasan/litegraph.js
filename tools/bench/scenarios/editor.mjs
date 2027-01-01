// What an editor does around the canvas: search, the minimap, a long undo history.
export default [
    {
        id: 'editor/search', title: 'Search every node type for a word, as each key press does', unit: 'search', sizes: [1],
        setup({ LiteGraph }) {
            const search = LiteGraph.nodeSearch, words = ['add', 'str', 'vector', 'event tim', 'mth'];
            let turn = 0;
            const find = (word) => search.search(word, { limit: 50 });
            const count = (result) => (Array.isArray(result) ? result : result.results).length;
            return { run: () => find(words[turn++ % words.length]), check: () => words.map((word) => count(find(word))).every((found) => found > 0) };
        },
    },
    {
        id: 'editor/undo-long', title: 'Undo and redo with 40 entries behind them, the editor default', unit: 'pair', sizes: [1000],
        setup({ graphs, LiteGraph }, size) {
            const { graph, nodes } = graphs.document(size);
            LiteGraph.actionHistory_enabled = true;
            for (let turn = 1; turn <= 40; turn++) graph.transact('edit', () => { nodes[turn].pos[0] = turn; graph.onGraphChanged({ action: 'move', doSave: true }); });
            return {
                run: () => { graph.actionHistoryBack(); graph.actionHistoryForward(); },
                check: () => graph.getNodeById(nodes[40].id).pos[0],
                teardown: () => { LiteGraph.actionHistory_enabled = false; },
            };
        },
    },
    {
        id: 'editor/minimap', title: 'Draw the minimap', unit: 'draw', sizes: [900, 5000], needs: ['canvas'],
        setup({ graphs, LGraphCanvas, mount }, size) {
            const { graph } = graphs.document(size);
            const element = document.createElement('canvas');
            element.width = 800;
            element.height = 600;
            mount.append(element);
            const canvas = new LGraphCanvas(element, graph);
            canvas.stopRendering();
            canvas.draw(true, true);
            const minimap = canvas.showMinimap({ container: mount });
            return { run: () => minimap.draw(), check: () => minimap.redraws > 0, teardown: () => { minimap.dispose(); canvas.dispose?.(); element.remove(); } };
        },
    },
];
