// built-in pack: node types registered below belong to "litegraph/nodejs-process" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/nodejs-process", version: LiteGraph.VERSION, title: "Node.js process", description: "Node.js process and host information (runner and Node.js only).", tags: ["process", "node"], tier: "specialist", builtin: true });

class NodeProcessInfo {
    static title = "Process info";
    static def = {
        display_name: "Process Information",
        description: "Read facts about the running Node.js process and its computer.",
        usage: "Read info while the graph runs. It holds the platform, the memory use and the running time. It works only in Node.js or Bun.",
        search_aliases: ["node version", "memory", "uptime"],
        inputs: [],
        outputs: [{ name: "info", type: "object", tooltip: "An object with the facts." }],
        examples: ["Connect info to Get Path with platform to choose a command for the system."],
    };
    constructor() {
        this.runtime = "node";
        this.libraries = ["os"];
        this.addOutput("info", "object");
        this.output = null;
    }

    onPostConstruct() {
        this.os = LiteGraph.LibraryManager.getLib("os");
        this.output = this.getSystemInfo();
    }

    getSystemInfo() {
        return {
            platform: this.os.platform(),
            arch: this.os.arch(),
            cpuCores: this.os.cpus().length,
            freeMemory: this.os.freemem(),
            totalMemory: this.os.totalmem(),
            uptime: this.os.uptime(),
        };
    }

    onExecute() {
        this.output = this.getSystemInfo();
        this.setOutputData(0, this.output);
    }
}

LiteGraph.registerNodeType("sys/processInfo", NodeProcessInfo);
LiteGraph.registerNodeReplacement({ old_type: "server/process/NodeProcessInfo", new_type: "sys/processInfo", auto: true, reason: "renamed in the catalog cleanup (Wave 4e)" });

LiteGraph.declareNodeExecution(["sys/processInfo"], { pure: "volatile" }); // reads the machine when asked

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("sys/processInfo", ["node", "sys"]);

LiteGraph.packs.close("litegraph/nodejs-process");
