// Undo history: every saved edit takes a snapshot of the document.
export default [
    {
        id: 'history/edit', title: 'One recorded edit in a document', unit: 'edit', sizes: [100, 1000],
        setup({ graphs, LiteGraph }, size) {
            const { graph, nodes } = graphs.document(size);
            LiteGraph.actionHistory_enabled = true;
            let turn = 0;
            return {
                run: () => graph.transact('edit', () => { nodes[0].pos[0] = ++turn; graph.onGraphChanged({ action: 'move', doSave: true }); }),
                check: () => graph.history.actionHistoryVersions.length > 0,
                teardown: () => { LiteGraph.actionHistory_enabled = false; },
            };
        },
    },
    {
        id: 'history/undo', title: 'Undo and redo one edit', unit: 'pair', sizes: [100],
        setup({ graphs, LiteGraph }, size) {
            const { graph } = graphs.document(size);
            LiteGraph.actionHistory_enabled = true;
            for (let turn = 1; turn < 4; turn++) graph.transact('edit', () => { graph._nodes[0].pos[0] = turn; graph.onGraphChanged({ action: 'move', doSave: true }); });
            return {
                run: () => { graph.actionHistoryBack(); graph.actionHistoryForward(); },
                check: () => graph._nodes[0].pos[0],
                teardown: () => { LiteGraph.actionHistory_enabled = false; },
            };
        },
    },
];
