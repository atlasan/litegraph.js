// The pack as others see it: what it is, what it needs, and how specialised it is.
export const manifest = {
    id: "acme-nodes",
    version: "1.0.0",
    title: "Acme nodes",
    description: "Three small nodes that show how to build a pack.",
    tier: "extended", // essential, extended, specialist or development: node profiles select by it
    tags: ["example"], // every node of the pack is also found by these words
    requires: { litegraph: ">=0.18" },
};
