// built-in pack: node types registered below belong to "litegraph/nodejs-sys" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/nodejs-sys", version: LiteGraph.VERSION, title: "Node.js system", description: "Node.js file system and command nodes: read, write, list and run (runner and Node.js only; denied by the runner unless allowed).", tags: ["sys", "file", "node"], tier: "specialist", builtin: true });

/**
 * NodeJsSysHelper - shared helpers for the Node.js system nodes (libraries: LiteGraph.LibraryManager)
 */
class NodeJsSysHelper {
    static logError(nodeTitle, error) {
        LiteGraph.logDiagnostic("warn", "litegraph/nodejs-sys", `SysUtil Error: ${nodeTitle}: ${error.message || error} (line ${error.line || "?"})`);
    }
}

// Node-created children are owned independently of the public latest-process
// pointer. Concurrent commands remain supported when killPrevious is false.
function ownSystemChild(node, child, hooks = {}, task = {}) {
    node._ownedChildren ??= new Set();
    Object.assign(task, { child, active: true, finished: false, completed: false, cancelling: false });
    let resolve;
    task.closed = new Promise(done => { resolve = done; });
    node._ownedChildren.add(task);
    const stdout = data => { if (task.active) hooks.stdout?.(data); };
    const stderr = data => { if (task.active) hooks.stderr?.(data); };
    const error = cause => { if (task.active) hooks.error?.(cause); };
    child.stdout?.on("data", stdout);
    child.stderr?.on("data", stderr);
    child.on("error", error);
    child.once("close", code => {
        task.finished = true;
        try { if (task.active) hooks.close?.(code); }
        finally {
            task.active = false;
            child.stdout?.removeListener("data", stdout);
            child.stderr?.removeListener("data", stderr);
            child.removeListener("error", error);
            node._ownedChildren.delete(task);
            if (node.process === child) node.process = null;
            resolve();
        }
    });
    return task;
}

function stopSystemChild(node, task) {
    if (task.finished || task.cancelling) return task.closed;
    task.active = false;
    // exec completion can trigger another command before our close listener runs.
    // Wait for that close without trying to kill an already completed child.
    if (task.completed) return task.closed;
    try {
        if (task.child.kill() === false && !task.finished) throw new Error("Child process refused termination");
        task.cancelling = true;
        if (node.process === task.child) {
            node.process = null;
            node.setOutputData("processInstance", null);
        }
        return task.closed;
    } catch (error) { return Promise.reject(error); }
}

function releaseSystemResources(node) {
    node._query = node._commandIntent = node._processIntent = null;
    const children = [...(node._ownedChildren ?? [])];
    if (children.length) return Promise.allSettled(children.map(task => stopSystemChild(node, task))).then(results => {
        const errors = results.filter(result => result.status === "rejected").map(result => result.reason);
        if (errors.length === 1) throw errors[0];
        if (errors.length) throw new AggregateError(errors, "System resource cleanup failed");
    });
}

function execSystemQuery(node, childProcess, command) {
    return new Promise((resolve, reject) => {
        const child = childProcess.exec(command, (error, stdout, stderr) => {
            if (error) reject(new Error(stderr || error.message));
            else resolve(String(stdout));
        });
        ownSystemChild(node, child);
    });
}

// ------------------ Register Node.js Libraries ------------------ //
LiteGraph.LibraryManager.registerLibrary({
    key: "os",
    globalObject: "os",
    server: { npm: "os" }
});

LiteGraph.LibraryManager.registerLibrary({
    key: "fs",
    globalObject: "fs",
    server: { npm: "fs" }
});

LiteGraph.LibraryManager.registerLibrary({
    key: "diskusage",
    defaultExport: true,
    version: "1.1.3",
    globalObject: "diskusage",
    server: { npm: "diskusage" }
});

LiteGraph.LibraryManager.registerLibrary({
    key: "node-os-utils",
    defaultExport: true,
    version: "0.3.4",
    globalObject: "nodeOsUtils",
    server: { npm: "node-os-utils" }
});

LiteGraph.LibraryManager.registerLibrary({
    key: "ps-list",
    defaultExport: true,
    version: "latest",
    globalObject: "psList",
    server: { npm: "ps-list" }
});

LiteGraph.LibraryManager.registerLibrary({
    key: "child_process",
    globalObject: "child_process",
    server: { npm: "child_process" }
});

LiteGraph.LibraryManager.registerLibrary({
    key: "chalk",
    defaultExport: true,
    globalObject: "chalk",
    server: { npm: "chalk" }
});

LiteGraph.LibraryManager.registerLibrary({
    key: "node-windows",
    defaultExport: true,
    globalObject: "nodeWindows",
    server: { npm: "node-windows" }
});

LiteGraph.LibraryManager.registerLibrary({
    key: "node-linux-systemd",
    globalObject: "nodeLinuxSystemd",
    server: { npm: "node-linux-systemd" }
});

// Load libraries at runtime
// ["os", "fs", "diskusage", "node-os-utils", "ps-list", "child_process", "chalk"].forEach(lib => LiteGraph.LibraryManager.loadLibrary(lib));

/**
 * SysUtil_InfoNode - Retrieves System Information (OS, CPU, Memory, Network, Disk)
 */
class SysUtil_InfoNode {
    static title = "System Info";
    static def = {
        display_name: "System Information",
        description: "Read facts about the computer: system, processor, memory, disk and network.",
        usage: "Trigger refresh to read them; onRefresh fires when they are ready. Disk and network values need extra libraries. It works only in Node.js or Bun.",
        search_aliases: ["cpu", "memory", "disk usage", "hostname"],
        inputs: [{ name: "refresh", type: LiteGraph.ACTION, tooltip: "Reads the facts." }],
        outputs: [
            { name: "onRefresh", type: LiteGraph.EVENT, tooltip: "Fires when the facts are ready." },
            { name: "info", type: "object", tooltip: "An object with all facts." },
            { name: "os", type: "string", optional: true, tooltip: "The operating system." },
            { name: "cpuModel", type: "string", optional: true, tooltip: "The name of the processor." },
            { name: "memoryUsage", type: "string", optional: true, tooltip: "How much memory is in use." },
            { name: "uptime", type: "number", optional: true, tooltip: "How long the computer has been on." },
            { name: "hostname", type: "string", optional: true, tooltip: "The name of the computer." },
            { name: "ipAddress", type: "string", optional: true, tooltip: "The network address." },
            { name: "cpuLoad", type: "number", optional: true, tooltip: "How busy the processor is." },
            { name: "diskUsage", type: "string", optional: true, tooltip: "How full the disk is." },
            { name: "networkSpeed", type: "string", optional: true, tooltip: "The network traffic." },
        ],
        examples: ["Refresh every minute with a Timer and show cpuLoad on a Progress Bar."],
    };

    constructor() {
        this.runtime = "node";
        this.libraries = ["os","diskusage","node-os-utils"];
        this.addInput("refresh", LiteGraph.ACTION);
        this.addOutput("onRefresh", LiteGraph.EVENT);
        this.addOutput("info", "object");
        this.properties = {};
        this.cachedData = {};
        this.libsReady = false;
    }

    onGetOutputs() {
        return [
            ["os", "string"],
            ["cpuModel", "string"],
            ["memoryUsage", "string"],
            ["uptime", "number"],
            ["hostname", "string"],
            ["ipAddress", "string"],
            ["cpuLoad", "number"],
            ["diskUsage", "string"],
            ["networkSpeed", "string"]
        ].filter(([key]) => !this.outputs.some(o => o.name === key));
    }

    onAction(action) {
        if (action === "refresh") {
            this.fetchSystemInfo();
        }
    }

    async fetchSystemInfo() {
        const query = this._query = {};
        let os = LiteGraph.LibraryManager.getLib("os");
        let diskusage = LiteGraph.LibraryManager.getLib("diskusage");
        let network = LiteGraph.LibraryManager.getLib("node-os-utils");

        if (!os) return NodeJsSysHelper.logError(this.title, "Missing required system libraries.");

        try {
            const totalMem = os.totalmem();
            const freeMem = os.freemem();
            const usedMem = totalMem - freeMem;
            const memUsagePercent = ((usedMem / totalMem) * 100).toFixed(1);

            let data = {
                os: os.platform() + " " + os.release(),
                cpuModel: os.cpus()[0]?.model || "Unknown",
                memoryUsage: `${(usedMem / 1e9).toFixed(2)}GB / ${(totalMem / 1e9).toFixed(2)}GB (${memUsagePercent}%)`,
                uptime: os.uptime(),
                hostname: os.hostname(),
                ipAddress: Object.values(os.networkInterfaces())
                    .flat()
                    .filter(iface => iface.family === "IPv4" && !iface.internal)
                    .map(iface => iface.address)
                    .join(", ")
            };

            data.cpuLoad = await network?.cpu.loadavg();
            data.diskUsage = await diskusage?.check("/").then(info => {
                const totalDisk = info.total;
                const freeDisk = info.available;
                const usedDisk = totalDisk - freeDisk;
                const diskUsagePercent = ((usedDisk / totalDisk) * 100).toFixed(1);
                return `${(usedDisk / 1e9).toFixed(2)}GB / ${(totalDisk / 1e9).toFixed(2)}GB (${diskUsagePercent}%)`;
            });
            data.networkSpeed = await network?.netstat.inOut().then(net => {
                return typeof net === "object" && net.total ? 
                    `In: ${net.total.inputMb} MB/s, Out: ${net.total.outputMb} MB/s` : net;
            });

            if (this._query !== query) return;
            this.cachedData = data;
            this.updateOutputs(data);
            this.triggerSlot("onRefresh");
        } catch (error) {
            if (this._query !== query) return;
            NodeJsSysHelper.logError(this.title, error);
        }
    }

    updateOutputs(data) {
        Object.entries(data).forEach(([key, value]) => {
            this.setOutputData(key, value);
        });
        this.setOutputData("info", data);
    }
}
LiteGraph.registerNodeType("sys/info", SysUtil_InfoNode);

/**
 * SysUtil_ProcessListNode - Retrieves Running Processes
 */
class SysUtil_ProcessListNode {
    static title = "Process List";
    static def = {
        display_name: "List Processes",
        description: "List the running programs with their processor and memory use.",
        usage: "Trigger refresh; onRefresh fires when the list is ready. Set filterByName to keep only matching names. It needs the ps-list library. It works only in Node.js or Bun.",
        search_aliases: ["running programs", "task manager"],
        properties: {
            filterByName: { default: "", description: "The text while its input is not connected." },
        },
        inputs: [
            { name: "refresh", type: LiteGraph.ACTION, tooltip: "Reads the list." },
            { name: "filterByName", type: "string", tooltip: "Keep only programs with this text in their name." },
        ],
        outputs: [
            { name: "onRefresh", type: LiteGraph.EVENT, tooltip: "Fires when the list is ready." },
            { name: "processes", type: "array", tooltip: "One object per program." },
        ],
        examples: ["Filter by node to find the running Node.js programs."],
    };

    constructor() {
        this.runtime = "node";
        this.libraries = ["ps-list"];
        this.addInput("refresh", LiteGraph.ACTION);
        this.addInput("filterByName", "string", { param_bind: true });

        this.addOutput("onRefresh", LiteGraph.EVENT);
        this.addOutput("processes", "array");

        this.properties = {
            filterByName: ""
        };
        this.cachedData = [];
        this.libsReady = false;
    }

    onGetOutputs() {
        return [
            ["processes", "array"],
            ["onRefresh", LiteGraph.EVENT]
        ].filter(([key]) => !this.outputs.some(o => o.name === key));
    }

    onAction(action) {
        if (action === "refresh") {
            this.fetchProcessList();
        }
    }

    async fetchProcessList() {
        const query = this._query = {};
        let psList = LiteGraph.LibraryManager.getLib("ps-list");

        if (!psList || typeof psList !== "function") return NodeJsSysHelper.logError(this.title, "ps-list function unavailable.");

        try {
            let filter = this.getInputOrProperty("filterByName");

            let processes = await psList();
            if (!Array.isArray(processes)) return NodeJsSysHelper.logError(this.title, "Unexpected process list format.");

            let filteredProcesses = processes
                .filter(proc => proc && typeof proc === "object" && "name" in proc)
                .filter(proc => (filter ? proc.name.includes(filter) : true))
                .map(proc => ({
                    pid: proc.pid || "N/A",
                    name: proc.name || "Unknown",
                    cpu: proc.cpu || 0,
                    memory: proc.memory || 0
                }));

            if (this._query !== query) return;
            this.cachedData = filteredProcesses;
            this.updateOutputs(filteredProcesses);
            this.triggerSlot("onRefresh");
        } catch (error) {
            if (this._query !== query) return;
            NodeJsSysHelper.logError(this.title, error);
        }
    }

    updateOutputs(processes) {
        this.setOutputData("processes", processes);
    }
}
LiteGraph.registerNodeType("sys/processList", SysUtil_ProcessListNode);


class SysUtil_RunCommandNode {
    static title = "Run Command";
    static def = {
        display_name: "Run Command",
        description: "Run a command of the system shell.",
        usage: "Trigger run. By default the command stops after timeout and a new run stops the one before. Turn keepRunning on for a program that stays open. Never build the command from text you do not trust. It works only in Node.js or Bun.",
        search_aliases: ["shell", "terminal", "execute program"],
        properties: {
            command: { default: "", description: "The command while its input is not connected." },
            timeout: { default: 12000, description: "The longest time to run, in milliseconds." },
            keepRunning: { default: false, description: "Let the program run without a time limit." },
            killPrevious: { default: true, description: "Stop the previous run first." },
        },
        inputs: [
            { name: "run", type: LiteGraph.ACTION, tooltip: "Runs the command." },
            { name: "command", type: "string", tooltip: "The command line." },
            { name: "timeout", type: "number", tooltip: "The longest time to run, in milliseconds." },
            { name: "keepRunning", type: "boolean", tooltip: "Let the program run without a time limit." },
            { name: "killPrevious", type: "boolean", tooltip: "Stop the previous run first." },
        ],
        outputs: [
            { name: "stdout", type: "string", tooltip: "The text the program wrote." },
            { name: "stderr", type: "string", tooltip: "The error text it wrote." },
            { name: "exitCode", type: "number", tooltip: "The code it ended with. 0 usually means success." },
            { name: "processInstance", type: "object", tooltip: "The running process." },
            { name: "onData", type: LiteGraph.EVENT, tooltip: "Fires when text arrives." },
            { name: "onClose", type: LiteGraph.EVENT, tooltip: "Fires when the program ends." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when it fails." },
        ],
        examples: ["The command node --version gives the version in stdout."],
    };

    constructor() {
        this.runtime = "node";
        this.libraries = ["child_process"];
        this.addInput("run", LiteGraph.ACTION);
        this.addInput("command", "string", { param_bind: true });
        this.addInput("timeout", "number", { param_bind: true });
        this.addInput("keepRunning", "boolean", { param_bind: true });
        this.addInput("killPrevious", "boolean", { param_bind: true });

        this.addOutput("stdout", "string");
        this.addOutput("stderr", "string");
        this.addOutput("exitCode", "number");
        this.addOutput("processInstance", "object");
        this.addOutput("onData", LiteGraph.EVENT);
        this.addOutput("onClose", LiteGraph.EVENT);
        this.addOutput("onError", LiteGraph.EVENT);

        this.properties = {
            command: "",
            timeout: 12000, // Default timeout: 12 seconds
            keepRunning: false,
            killPrevious: true // Determines if previous process should be terminated
        };

        this.process = null; // Track running process
    }

    onGetOutputs() {
        return [
            ["stdout", "string"],
            ["stderr", "string"],
            ["exitCode", "number"],
            ["processInstance", "object"],
            ["onData", LiteGraph.EVENT],
            ["onClose", LiteGraph.EVENT],
            ["onError", LiteGraph.EVENT]
        ].filter(([key]) => !this.outputs.some(o => o.name === key));
    }

    onAction(action) {
        if (action === "run") {
            this.executeCommand();
        }
    }

    async executeCommand() {
        const intent = this._commandIntent = {};
        const childProcess = LiteGraph.LibraryManager.getLib("child_process");
        if (!childProcess) return NodeJsSysHelper.logError(this.title, "Missing child_process module.");
        const command = this.getInputOrProperty("command");
        const timeout = this.getInputOrProperty("timeout");
        const keepRunning = this.getInputOrProperty("keepRunning");
        const killPrevious = this.getInputOrProperty("killPrevious");
        try {
            if (typeof command !== "string" || !command) throw new TypeError("No command specified");
            if (!keepRunning && (!Number.isFinite(timeout) || timeout < 0)) throw new TypeError("Timeout must be a non-negative number");
            if (killPrevious) {
                await Promise.all([...(this._ownedChildren ?? [])].map(task => stopSystemChild(this, task)));
                if (this._commandIntent !== intent) return;
            }
            return keepRunning ? this.runPersistentCommand(command, childProcess) : this.runSingleExecution(command, timeout, childProcess);
        } catch (error) {
            if (this._commandIntent !== intent) return;
            NodeJsSysHelper.logError(this.title, error);
            this.setOutputData("stderr", String(error.message || error));
            this.triggerSlot("onError");
        }
    }

    runSingleExecution(command, timeout, childProcess) {
        const task = { active: true };
        const child = childProcess.exec(command, { timeout }, (error, stdout, stderr) => {
            if (!task.active) return;
            task.completed = true;
            const out = stdout?.toString().trim() || "";
            const err = stderr?.toString().trim() || "";
            this.setOutputData("stdout", out);
            this.setOutputData("stderr", error ? "Error " + this.title + " :: " + (error.message || error) + (err ? " :: stderr: " + err : "") : err);
            this.setOutputData("exitCode", error ? error.code : 0);
            if (this.process === child) {
                this.process = null;
                this.setOutputData("processInstance", null);
            }
            this.triggerSlot("onData");
            if (!task.active) return;
            this.triggerSlot("onClose");
            if (!task.active) return;
            if (error) {
                this.triggerSlot("onError");
                NodeJsSysHelper.logError(this.title, error);
            }
        });
        ownSystemChild(this, child, {}, task);
        this.process = child;
        this.setOutputData("processInstance", child);
        return child;
    }

    runPersistentCommand(command, childProcess) {
        const child = childProcess.spawn(command, { shell: true });
        ownSystemChild(this, child, {
            stdout: data => { this.setOutputData("stdout", data.toString().trim()); this.triggerSlot("onData"); },
            stderr: data => { this.setOutputData("stderr", data.toString().trim()); this.triggerSlot("onError"); },
            close: code => {
                this.setOutputData("exitCode", code);
                if (this.process === child) { this.process = null; this.setOutputData("processInstance", null); }
                this.triggerSlot("onClose");
            },
            error: error => {
                this.setOutputData("stderr", "Error " + this.title + " :: " + (error.message || error));
                this.triggerSlot("onError");
                NodeJsSysHelper.logError(this.title, error);
            },
        });
        this.process = child;
        this.setOutputData("processInstance", child);
        return child;
    }

}
LiteGraph.registerNodeType("sys/runCommand", SysUtil_RunCommandNode);


// class SysUtil_FileSystemNode {
//     static title = "File System";
//     static desc = "Performs file operations: Read, Write, Delete, Check Exists, List Directory";

//     constructor() {
//         this.addInput("do", LiteGraph.ACTION);
//         this.addInput("filePath", "string", { param_bind: true });
//         this.addInput("content", "string", { param_bind: true });
//         this.addInput("action", "string", { param_bind: true }); // "read", "write", "delete", "exists", "list"

//         this.addOutput("fileContent", "string");
//         this.addOutput("fileList", "array");
//         this.addOutput("exists", "boolean");
//         this.addOutput("onSuccess", LiteGraph.EVENT);
//         this.addOutput("onError", LiteGraph.EVENT);

//         this.properties = {
//             defaultFilePath: "",
//             defaultContent: "",
//             defaultAction: "read" // Default file action
//         };

//         this.fs = null; // Track File System module
//     }

//     onGetOutputs() {
//         return [
//             ["fileContent", "string"],
//             ["fileList", "array"],
//             ["exists", "boolean"],
//             ["onSuccess", LiteGraph.EVENT],
//             ["onError", LiteGraph.EVENT]
//         ].filter(([key]) => !this.outputs.some(o => o.name === key));
//     }

//     onAction(action) {
//         if (action === "do") {
//             this.handleFileOperation();
//         }
//     }

//     async handleFileOperation() {
//         this.fs = LiteGraph.LibraryManager.getLib("fs");
//         if (!this.fs) {
//             NodeJsSysHelper.logError(this.title, "Missing fs module.");
//             return;
//         }

//         let filePath = this.getInputOrProperty("filePath") || this.properties.defaultFilePath;
//         let content = this.getInputOrProperty("content") || this.properties.defaultContent;
//         let action = this.getInputOrProperty("action") || this.properties.defaultAction;

//         if (!filePath) {
//             NodeJsSysHelper.logError(this.title, "No file path specified.");
//             return;
//         }

//         try {
//             switch (action) {
//                 case "read":
//                     this.readFile(filePath);
//                     break;
//                 case "write":
//                     this.writeFile(filePath, content);
//                     break;
//                 case "delete":
//                     this.deleteFile(filePath);
//                     break;
//                 case "exists":
//                     this.checkFileExists(filePath);
//                     break;
//                 case "list":
//                     this.listDirectory(filePath);
//                     break;
//                 default:
//                     NodeJsSysHelper.logError(this.title, `Unknown action: ${action}`);
//             }
//         } catch (error) {
//             NodeJsSysHelper.logError(this.title, error);
//             this.triggerSlot("onError");
//         }
//     }

//     readFile(filePath) {
//         try {
//             let data = this.fs.readFileSync(filePath, "utf8");
//             this.setOutputData("fileContent", data);
//             this.triggerSlot("onSuccess");
//         } catch (error) {
//             NodeJsSysHelper.logError(this.title, `Error reading file: ${filePath}`);
//             this.triggerSlot("onError");
//         }
//     }

//     writeFile(filePath, content) {
//         try {
//             this.fs.writeFileSync(filePath, content, "utf8");
//             this.triggerSlot("onSuccess");
//         } catch (error) {
//             NodeJsSysHelper.logError(this.title, `Error writing to file: ${filePath}`);
//             this.triggerSlot("onError");
//         }
//     }

//     deleteFile(filePath) {
//         try {
//             if (this.fs.existsSync(filePath)) {
//                 this.fs.unlinkSync(filePath);
//                 this.triggerSlot("onSuccess");
//             } else {
//                 NodeJsSysHelper.logError(this.title, `File not found: ${filePath}`);
//                 this.triggerSlot("onError");
//             }
//         } catch (error) {
//             NodeJsSysHelper.logError(this.title, `Error deleting file: ${filePath}`);
//             this.triggerSlot("onError");
//         }
//     }

//     checkFileExists(filePath) {
//         try {
//             let exists = this.fs.existsSync(filePath);
//             this.setOutputData("exists", exists);
//             this.triggerSlot("onSuccess");
//         } catch (error) {
//             NodeJsSysHelper.logError(this.title, `Error checking file: ${filePath}`);
//             this.triggerSlot("onError");
//         }
//     }

//     listDirectory(filePath) {
//         try {
//             if (!this.fs.existsSync(filePath) || !this.fs.lstatSync(filePath).isDirectory()) {
//                 NodeJsSysHelper.logError(this.title, `Directory not found: ${filePath}`);
//                 this.triggerSlot("onError");
//                 return;
//             }
//             let files = this.fs.readdirSync(filePath);
//             this.setOutputData("fileList", files);
//             this.triggerSlot("onSuccess");
//         } catch (error) {
//             NodeJsSysHelper.logError(this.title, `Error listing directory: ${filePath}`);
//             this.triggerSlot("onError");
//         }
//     }
// }
// LiteGraph.registerNodeType("sys/fileSystem", SysUtil_FileSystemNode);

class SysUtil_FileBaseNode {
    constructor(actionTitle, actionDesc) {
        this.runtime = "node";
        this.libraries = ["fs"];
        this.title = actionTitle;
        this.desc = actionDesc;

        this.addInput("do", LiteGraph.ACTION);
        this.addInput("filePath", "string", { param_bind: true });

        this.addOutput("onSuccess", LiteGraph.EVENT);
        this.addOutput("onError", LiteGraph.EVENT);

        this.properties = {
            filePath: ""
        };
    }

    onAction(action) {
        if (action === "do") {
            this.handleFileOperation();
        }
    }

    async handleFileOperation() {
        let fs = LiteGraph.LibraryManager.getLib("fs");
        if (!fs) return;

        let filePath = this.getInputOrProperty("filePath");
        if (!filePath) {
            NodeJsSysHelper.logError(this.title, "No file path specified.");
            this.triggerSlot("onError");
            return;
        }

        this.performOperation(fs, filePath);
    }

    performOperation(fs, filePath) {
        throw new Error("performOperation must be implemented by subclasses");
    }
}

class SysUtil_FileReadNode extends SysUtil_FileBaseNode {
    static title = "File read";
    static def = {
        display_name: "Read File",
        description: "Read a text file on the computer that runs the graph.",
        usage: "Set filePath and trigger do. Then onSuccess or onError fires. The path is read from the folder where the program started unless it is complete. It works only in Node.js or Bun.",
        search_aliases: ["open file", "load text"],
        properties: {
            filePath: { default: "", description: "The path while its input is not connected." },
        },
        inputs: [
            { name: "do", type: LiteGraph.ACTION, tooltip: "Starts the work." },
            { name: "filePath", type: "string", tooltip: "The path of the file." },
        ],
        outputs: [
            { name: "onSuccess", type: LiteGraph.EVENT, tooltip: "Fires when it worked." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when it failed." },
            { name: "fileContent", type: "string", tooltip: "The text of the file." },
        ],
        examples: ["Read settings.json and connect fileContent to JSON Parse."],
    };
    constructor() {
        super("Read File", "Reads content from a file.");
        this.addOutput("fileContent", "string");
    }

    performOperation(fs, filePath) {
        try {
            let data = fs.readFileSync(filePath, "utf8");
            this.setOutputData("fileContent", data);
            this.triggerSlot("onSuccess");
        } catch (error) {
            NodeJsSysHelper.logError(this.title, `Error reading file: ${filePath}`);
            this.triggerSlot("onError");
        }
    }
}
LiteGraph.registerNodeType("sys/fileRead", SysUtil_FileReadNode);


class SysUtil_FileWriteNode extends SysUtil_FileBaseNode {
    static title = "File write";
    static def = {
        display_name: "Write File",
        description: "Write text to a file on the computer that runs the graph.",
        usage: "Set filePath and content and trigger do. A file with that name is replaced. Then onSuccess or onError fires. The path is read from the folder where the program started unless it is complete. It works only in Node.js or Bun.",
        search_aliases: ["save file", "store text"],
        properties: {
            filePath: { default: "", description: "The path while its input is not connected." },
            content: { default: "", description: "The text while its input is not connected." },
        },
        inputs: [
            { name: "do", type: LiteGraph.ACTION, tooltip: "Starts the work." },
            { name: "filePath", type: "string", tooltip: "The path of the file." },
            { name: "content", type: "string", tooltip: "The text to write." },
        ],
        outputs: [
            { name: "onSuccess", type: LiteGraph.EVENT, tooltip: "Fires when it worked." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when it failed." },
        ],
        examples: ["Write a result to result.txt when an event arrives."],
    };
    constructor() {
        super("Write File", "Writes content to a file.");
        this.addInput("content", "string", { param_bind: true });
        this.properties.content = "";
    }

    performOperation(fs, filePath) {
        let content = this.getInputOrProperty("content");
        try {
            fs.writeFileSync(filePath, content, "utf8");
            this.triggerSlot("onSuccess");
        } catch (error) {
            NodeJsSysHelper.logError(this.title, `Error writing to file: ${filePath}`);
            this.triggerSlot("onError");
        }
    }
}
LiteGraph.registerNodeType("sys/fileWrite", SysUtil_FileWriteNode);


class SysUtil_FileDeleteNode extends SysUtil_FileBaseNode {
    static title = "File delete";
    static def = {
        display_name: "Delete File",
        description: "Delete a file on the computer that runs the graph.",
        usage: "Set filePath and trigger do. The file is removed at once and cannot be brought back. Then onSuccess or onError fires. The path is read from the folder where the program started unless it is complete. It works only in Node.js or Bun.",
        search_aliases: ["remove file"],
        properties: {
            filePath: { default: "", description: "The path while its input is not connected." },
        },
        inputs: [
            { name: "do", type: LiteGraph.ACTION, tooltip: "Starts the work." },
            { name: "filePath", type: "string", tooltip: "The path of the file." },
        ],
        outputs: [
            { name: "onSuccess", type: LiteGraph.EVENT, tooltip: "Fires when it worked." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when it failed." },
        ],
        examples: ["Delete a temporary file after its last use."],
    };
    constructor() {
        super("Delete File", "Deletes a file.");
    }

    performOperation(fs, filePath) {
        try {
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                this.triggerSlot("onSuccess");
            } else {
                NodeJsSysHelper.logError(this.title, `File not found: ${filePath}`);
                this.triggerSlot("onError");
            }
        } catch (error) {
            NodeJsSysHelper.logError(this.title, `Error deleting file: ${filePath}`);
            this.triggerSlot("onError");
        }
    }
}
LiteGraph.registerNodeType("sys/fileDelete", SysUtil_FileDeleteNode);


class SysUtil_FileExistsNode extends SysUtil_FileBaseNode {
    static title = "File exists";
    static def = {
        display_name: "File Exists",
        description: "Check whether a file exists on the computer that runs the graph.",
        usage: "Set filePath and trigger do, then read exists. onSuccess fires in both cases, because the check itself worked. It works only in Node.js or Bun.",
        search_aliases: ["check file", "find file"],
        properties: {
            filePath: { default: "", description: "The path while its input is not connected." },
        },
        inputs: [
            { name: "do", type: LiteGraph.ACTION, tooltip: "Starts the work." },
            { name: "filePath", type: "string", tooltip: "The path of the file." },
        ],
        outputs: [
            { name: "onSuccess", type: LiteGraph.EVENT, tooltip: "Fires when it worked." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when it failed." },
            { name: "exists", type: "boolean", tooltip: "True when the file exists." },
        ],
        examples: ["Check for settings.json before you read it."],
    };
    constructor() {
        super("File Exists", "Checks if a file exists.");
        this.addOutput("exists", "boolean");
    }

    performOperation(fs, filePath) {
        try {
            let exists = fs.existsSync(filePath);
            this.setOutputData("exists", exists);
            this.triggerSlot("onSuccess");
        } catch (error) {
            NodeJsSysHelper.logError(this.title, `Error checking file: ${filePath}`);
            this.triggerSlot("onError");
        }
    }
}
LiteGraph.registerNodeType("sys/fileExists", SysUtil_FileExistsNode);


class SysUtil_FileListNode extends SysUtil_FileBaseNode {
    static title = "File list";
    static def = {
        display_name: "List Folder",
        description: "List the names in a folder on the computer that runs the graph.",
        usage: "Set filePath to a folder and trigger do. Then onSuccess or onError fires. The path is read from the folder where the program started unless it is complete. It works only in Node.js or Bun.",
        search_aliases: ["directory", "list files", "folder contents"],
        properties: {
            filePath: { default: "", description: "The path while its input is not connected." },
        },
        inputs: [
            { name: "do", type: LiteGraph.ACTION, tooltip: "Starts the work." },
            { name: "filePath", type: "string", tooltip: "The path of the folder." },
        ],
        outputs: [
            { name: "onSuccess", type: LiteGraph.EVENT, tooltip: "Fires when it worked." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when it failed." },
            { name: "fileList", type: "array", tooltip: "The names of the files and folders inside." },
        ],
        examples: ["List a folder of images and go through the names with For Each."],
    };
    constructor() {
        super("List Directory", "Lists files in a directory.");
        this.addOutput("fileList", "array");
    }

    performOperation(fs, filePath) {
        try {
            if (!fs.existsSync(filePath) || !fs.lstatSync(filePath).isDirectory()) {
                NodeJsSysHelper.logError(this.title, `Directory not found: ${filePath}`);
                this.triggerSlot("onError");
                return;
            }
            let files = fs.readdirSync(filePath);
            this.setOutputData("fileList", files);
            this.triggerSlot("onSuccess");
        } catch (error) {
            NodeJsSysHelper.logError(this.title, `Error listing directory: ${filePath}`);
            this.triggerSlot("onError");
        }
    }
}
LiteGraph.registerNodeType("sys/fileList", SysUtil_FileListNode);


// Ensure required Node.js `child_process` library is available
LiteGraph.LibraryManager.registerLibrary({
    key: "child_process",
    globalObject: "child_process",
    server: { npm: "child_process" }
});
LiteGraph.LibraryManager.loadLibrary("child_process");

class SysUtil_ProcessControlNode {
    static title = "Process Control";
    static def = {
        display_name: "Control Program",
        description: "Start, stop and restart a program, and read what it writes.",
        usage: "Set processCommand and args and trigger start. Use this for a program that keeps running. It gets the environment of the graph and the values in envVars. It works only in Node.js or Bun.",
        search_aliases: ["spawn", "start program", "kill process"],
        properties: {
            processCommand: { default: "", description: "The program while its input is not connected." },
            args: { default: [], description: "The arguments while their input is not connected." },
            envVars: { default: {}, description: "The variables while their input is not connected." },
        },
        inputs: [
            { name: "start", type: LiteGraph.ACTION, tooltip: "Starts the program." },
            { name: "kill", type: LiteGraph.ACTION, tooltip: "Stops the program." },
            { name: "restart", type: LiteGraph.ACTION, tooltip: "Stops and starts it again." },
            { name: "processCommand", type: "string", tooltip: "The program to start." },
            { name: "args", type: "array", tooltip: "A list of arguments." },
            { name: "envVars", type: "object", tooltip: "Extra environment variables, as an object." },
        ],
        outputs: [
            { name: "processInstance", type: "object", tooltip: "The running process." },
            { name: "stdout", type: "string", tooltip: "The text it wrote." },
            { name: "stderr", type: "string", tooltip: "The error text it wrote." },
            { name: "status", type: "string", tooltip: "Its state as text." },
            { name: "exitCode", type: "number", tooltip: "The code it ended with." },
            { name: "onStarted", type: LiteGraph.EVENT, tooltip: "Fires when it starts." },
            { name: "onStopped", type: LiteGraph.EVENT, tooltip: "Fires when it stops." },
            { name: "onRestarted", type: LiteGraph.EVENT, tooltip: "Fires when it was restarted." },
            { name: "onSuccess", type: LiteGraph.EVENT, tooltip: "Fires when it ends without an error." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when it fails." },
            { name: "onDataUpdate", type: LiteGraph.EVENT, tooltip: "Fires when text arrives." },
        ],
        examples: ["Start node with the argument server.js and stop it with kill."],
    };

    constructor() {
        this.runtime = "node";
        this.libraries = ["child_process"];
        this.addInput("start", LiteGraph.ACTION);
        this.addInput("kill", LiteGraph.ACTION);
        this.addInput("restart", LiteGraph.ACTION);
        this.addInput("processCommand", "string", { param_bind: true });
        this.addInput("args", "array", { param_bind: true });
        this.addInput("envVars", "object", { param_bind: true });

        this.addOutput("processInstance", "object");
        this.addOutput("stdout", "string");
        this.addOutput("stderr", "string");
        this.addOutput("status", "string");
        this.addOutput("exitCode", "number");
        this.addOutput("onStarted", LiteGraph.EVENT);
        this.addOutput("onStopped", LiteGraph.EVENT);
        this.addOutput("onRestarted", LiteGraph.EVENT);
        this.addOutput("onSuccess", LiteGraph.EVENT);
        this.addOutput("onError", LiteGraph.EVENT);
        this.addOutput("onDataUpdate", LiteGraph.EVENT);

        this.properties = {
            processCommand: "",
            args: [],
            envVars: {}
        };

        this.process = null; // Track process instance
        this.updateProcessStatus();
    }

    onGetOutputs() {
        return [
            ["processInstance", "object"],
            ["stdout", "string"],
            ["stderr", "string"],
            ["status", "string"],
            ["exitCode", "number"],
            ["onStarted", LiteGraph.EVENT],
            ["onStopped", LiteGraph.EVENT],
            ["onRestarted", LiteGraph.EVENT],
            ["onSuccess", LiteGraph.EVENT],
            ["onError", LiteGraph.EVENT],
            ["onDataUpdate", LiteGraph.EVENT]
        ].filter(([key]) => !this.outputs.some(o => o.name === key));
    }

    onExecute() {
        // Ensure process status is up-to-date every frame
        this.updateProcessStatus();
    }

    onAction(action) {
        let child_process = LiteGraph.LibraryManager.getLib("child_process");
        if (!child_process) {
            NodeJsSysHelper.logError(this.title, "Missing child_process module.");
            return;
        }

        let processCommand = this.getInputOrProperty("processCommand");
        let args = this.getInputOrProperty("args");
        let envVars = this.getInputOrProperty("envVars");

        if (!processCommand && action === "start") {
            NodeJsSysHelper.logError(this.title, "No process command specified.");
            return;
        }

        try {
            switch (action) {
                case "start":
                    this.startProcess(child_process, processCommand, args, envVars);
                    break;
                case "kill":
                    this.killProcess();
                    break;
                case "restart":
                    this.restartProcess(child_process, processCommand, args, envVars);
                    break;
                default:
                    NodeJsSysHelper.logError(this.title, `Unknown action: ${action}`);
            }
        } catch (error) {
            NodeJsSysHelper.logError(this.title, error);
            this.triggerSlot("onError");
        }
    }

    async startProcess(childProcess, command, args, envVars, intent = this._processIntent = {}) {
        if (this.process) return this.process;
        try {
            if (typeof command !== "string" || !command) throw new TypeError("No process command specified");
            if (args != null && !Array.isArray(args)) throw new TypeError("Process args must be an array");
            if (envVars != null && (typeof envVars !== "object" || Array.isArray(envVars))) throw new TypeError("Process envVars must be an object");
            if (this._processIntent !== intent) return;
            const child = childProcess.spawn(command, args ?? [], { env: { ...process.env, ...envVars }, shell: true });
            ownSystemChild(this, child, {
                stdout: data => { this.setOutputData("stdout", data.toString().trim()); this.triggerSlot("onDataUpdate"); },
                stderr: data => { this.setOutputData("stderr", data.toString().trim()); this.triggerSlot("onDataUpdate"); },
                close: code => {
                    if (this.process === child) { this.process = null; this.setOutputData("processInstance", null); }
                    this.updateProcessStatus();
                    this.setOutputData("exitCode", code);
                    this.setOutputData("status", "stopped");
                    this.triggerSlot("onStopped"); this.triggerSlot("onSuccess");
                },
                error: error => {
                    NodeJsSysHelper.logError(this.title, error);
                    this.setOutputData("status", "error");
                    this.triggerSlot("onError");
                },
            });
            this.process = child;
            this.setOutputData("processInstance", child);
            this.updateProcessStatus();
            this.triggerSlot("onStarted"); this.triggerSlot("onSuccess");
            return child;
        } catch (error) {
            if (this._processIntent !== intent) return;
            NodeJsSysHelper.logError(this.title, error);
            this.triggerSlot("onError");
        }
    }

    async killProcess(intent = this._processIntent = {}) {
        const child = this.process;
        if (!child) {
            NodeJsSysHelper.logError(this.title, "No running process to kill.");
            this.triggerSlot("onError");
            return false;
        }
        try {
            const task = [...(this._ownedChildren ?? [])].find(item => item.child === child);
            if (!task) throw new Error("Process handle is not owned by this node");
            await stopSystemChild(this, task);
            if (this._processIntent !== intent) return false;
            this.updateProcessStatus();
            this.setOutputData("status", "killed");
            this.triggerSlot("onStopped"); this.triggerSlot("onSuccess");
            return true;
        } catch (error) {
            if (this._processIntent !== intent) return false;
            NodeJsSysHelper.logError(this.title, error);
            this.triggerSlot("onError");
            return false;
        }
    }

    async restartProcess(childProcess, command, args, envVars) {
        const intent = this._processIntent = {};
        if (this.process && !await this.killProcess(intent)) return;
        if (this._processIntent !== intent) return;
        const child = await this.startProcess(childProcess, command, args, envVars, intent);
        if (child && this._processIntent === intent && this.process === child) this.triggerSlot("onRestarted");
    }

    updateProcessStatus() {
        if (this.process) {
            this.setOutputData("status", "running");
        } else {
            this.setOutputData("status", "stopped");
        }
    }
}
LiteGraph.registerNodeType("sys/processControl", SysUtil_ProcessControlNode);


class SysUtil_LogNode {
    static title = "Log";
    static def = {
        display_name: "Write Log",
        description: "Write a message to the console, and to a file if you want.",
        usage: "Trigger log with a message. Turn logToFile on to add each line to filePath. It works only in Node.js or Bun.",
        search_aliases: ["logger", "log file", "debug output"],
        properties: {
            message: { default: "log message", type: "string", description: "The message while its input is not connected." },
            level: { default: "info", type: "enum", values: ["info", "warn", "error", "debug"], description: "How important the message is." },
            truncateConsoleOutput: { default: true, type: "boolean", description: "Shorten long messages on the console." },
            truncateLength: { default: 500, type: "number", description: "The longest text on the console." },
            logToFile: { default: false, type: "boolean", description: "Also write to the file." },
            filePath: { default: "logs/system.log", type: "string", description: "The path of the log file." },
        },
        inputs: [
            { name: "log", type: LiteGraph.ACTION, tooltip: "Writes the message." },
            { name: "message", type: "*", tooltip: "The message." },
            { name: "filePath", type: "string", tooltip: "The path of the log file." },
        ],
        outputs: [
            { name: "onLogged", type: LiteGraph.EVENT, tooltip: "Fires after the message was written." },
            { name: "formattedLog", type: "string", tooltip: "The line with its time and level." },
        ],
        examples: ["Log the exit code of Run Command with the level error."],
    };

    constructor() {
        this.runtime = "node";
        this.libraries = ["fs", "chalk"];
        this.addInput("log", LiteGraph.ACTION);
        this.addInput("message", "*", { param_bind: true });
        // this.addInput("logToFile", "boolean", { param_bind: true });
        this.addInput("filePath", "string", { param_bind: true });

        this.addOutput("onLogged", LiteGraph.EVENT);
        this.addOutput("formattedLog", "string");

        this.addProperty("message", "log message", "string");
        this.addProperty("level", "info", "enum", { values: ["info", "warn", "error", "debug"] });
        this.addProperty("truncateConsoleOutput", true, "boolean");
        this.addProperty("truncateLength", 500, "number"); // Cutoff for console display
        this.addProperty("logToFile", false, "boolean");
        this.addProperty("filePath", "logs/system.log", "string");

        this.fs = null;
        this.chalk = null;

        this.updateNodeStyle();
    }

    updateNodeStyle() {
        const levelColors = {
            info: "#3498db", // Blue
            warn: "#f1c40f", // Yellow
            error: "#e74c3c", // Red
            debug: "#9b59b6" // Purple
        };
        this.color = levelColors[this.properties.level] || "#bdc3c7"; // Default gray
        this.title = `Log (${this.properties.level.toUpperCase()})`;
    }

    onPropertyChanged(name, value) {
        if (name === "level") {
            this.updateNodeStyle();
        }
        return true;
    }

    onGetOutputs() {
        return [
            ["onLogged", LiteGraph.EVENT],
            ["formattedLog", "string"]
        ].filter(([key]) => !this.outputs.some(o => o.name === key));
    }

    onAction(action) {
        if (action === "log") {
            this.writeLog();
        }
    }

    async writeLog() {
        this.fs = LiteGraph.LibraryManager.getLib("fs");
        this.chalk = LiteGraph.LibraryManager.getLib("chalk");

        if (!this.chalk && typeof console !== "undefined") {
            LiteGraph.logDiagnostic("warn", "sys/log", "SysUtil_LogNode: Chalk library is missing, proceeding without styling.");
        }

        let message = this.getInputOrProperty("message"); // Message can be any data type
        let level = this.properties.level.toLowerCase();
        let logToFile = this.getInputOrProperty("logToFile");
        let filePath = this.getInputOrProperty("filePath");

        if (message === undefined) {
            NodeJsSysHelper.logError(this.title, "No message provided for logging.");
            return;
        }

        const timestamp = new Date().toISOString();
        const logLevels = {
            info: this.chalk ? this.chalk.blue("[INFO]") : "[INFO]",
            warn: this.chalk ? this.chalk.yellow("[WARN]") : "[WARN]",
            error: this.chalk ? this.chalk.red("[ERROR]") : "[ERROR]",
            debug: this.chalk ? this.chalk.magenta("[DEBUG]") : "[DEBUG]"
        };

        let logLevelTag = logLevels[level] || logLevels.info;
        let formattedLog = `${timestamp} ${logLevelTag} ${this.formatMessage(message)}`;

        // Print to console (with truncation for long data)
        if (typeof console !== "undefined") {
            if (this.properties.truncateConsoleOutput && formattedLog.length > this.properties.truncateLength) {
                console.log(formattedLog.substring(0, this.properties.truncateLength) + " ... (truncated)");
            } else {
                console.log(formattedLog);
            }
        }

        this.setOutputData("formattedLog", formattedLog);
        this.triggerSlot("onLogged");

        // Save full log to file
        if (logToFile && this.fs) {
            try {
                this.fs.appendFileSync(filePath, formattedLog + "\n", "utf8");
            } catch (error) {
                NodeJsSysHelper.logError(this.title, `Error writing log to file: ${filePath}`);
            }
        }
    }

    formatMessage(message) {
        if (typeof message === "object") {
            try {
                // Reject ancestor cycles before native serialization (Bun can spend seconds detecting them).
                // Repeated sibling references are ordinary JSON and must remain valid.
                const ancestors = [];
                return JSON.stringify(message, function(key, value) {
                    if (value === null || typeof value !== "object") return value;
                    while (ancestors.length && ancestors[ancestors.length - 1] !== this) ancestors.pop();
                    if (ancestors.includes(value)) throw new TypeError("Circular log value");
                    ancestors.push(value);
                    return value;
                }, 2);
            } catch {
                return "[Invalid JSON]";
            }
        }
        return String(message);
    }
}
LiteGraph.registerNodeType("sys/log", SysUtil_LogNode);


class SysUtil_ServiceManagerNode {
    static title = "Service Manager";
    static def = {
        display_name: "Control Service",
        description: "Start, stop or restart a system service on Windows or Linux.",
        usage: "Set serviceName and trigger an action. The account that runs the graph needs the rights for it, and the node needs the library node-windows or node-linux-systemd. It works only in Node.js or Bun.",
        search_aliases: ["systemd", "windows service", "daemon"],
        properties: {
            serviceName: { default: "", description: "The name while its input is not connected." },
        },
        inputs: [
            { name: "start", type: LiteGraph.ACTION, tooltip: "Starts the service." },
            { name: "stop", type: LiteGraph.ACTION, tooltip: "Stops the service." },
            { name: "restart", type: LiteGraph.ACTION, tooltip: "Restarts the service." },
            { name: "serviceName", type: "string", tooltip: "The name of the service." },
        ],
        outputs: [
            { name: "serviceStatus", type: "string", tooltip: "The state of the service." },
            { name: "responseLog", type: "string", tooltip: "The answer of the system." },
            { name: "onStarted", type: LiteGraph.EVENT, tooltip: "Fires when it has started." },
            { name: "onStopped", type: LiteGraph.EVENT, tooltip: "Fires when it has stopped." },
            { name: "onRestarted", type: LiteGraph.EVENT, tooltip: "Fires when it was restarted." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when the action fails." },
        ],
        examples: ["Restart nginx after you write a new settings file."],
    };

    constructor() {
        this.runtime = "node";
        this.platform = typeof process !== "undefined" && !process.browser ? process.platform : null;
        if (this.platform === "win32") {
            this.libraries = ["node-windows"];
        } else if (this.platform === "linux") {
            this.libraries = ["node-linux-systemd"];
        }
        this.addInput("start", LiteGraph.ACTION);
        this.addInput("stop", LiteGraph.ACTION);
        this.addInput("restart", LiteGraph.ACTION);
        this.addInput("serviceName", "string", { param_bind: true });

        this.addOutput("serviceStatus", "string");
        this.addOutput("responseLog", "string");
        this.addOutput("onStarted", LiteGraph.EVENT);
        this.addOutput("onStopped", LiteGraph.EVENT);
        this.addOutput("onRestarted", LiteGraph.EVENT);
        this.addOutput("onError", LiteGraph.EVENT);

        this.properties = { serviceName: "" };
        this.currentStatus = "unknown";

        // Prevent execution in browsers
        if (typeof process === "undefined" || process.browser) {
            LiteGraph.logDiagnostic("warn", "sys/serviceManager", `${this.title}: Running in browser. Service management is disabled.`);
            return;
        }

        this.windowsService = null;
        this.linuxService = null;
    }

    onPostConstruct() {
        if (!["win32", "linux"].includes(this.platform)) {
            throw new Error(`Service adapters do not support platform ${this.platform}`);
        }
        this.initializeLibrary();
    }

    initializeLibrary() {
        if (typeof process === "undefined") return;
        if (this.platform === "win32") {
            this.windowsService = LiteGraph.LibraryManager.getLib("node-windows");
        } else if (this.platform === "linux") {
            this.linuxService = LiteGraph.LibraryManager.getLib("node-linux-systemd");
        }
    }

    onExecute() {
        if (typeof process === "undefined") return;
        let serviceName = this.getInputOrProperty("serviceName");
        if (serviceName) {
            this.updateServiceStatus(serviceName);
        }
    }

    onAction(action) {
        if (typeof process === "undefined") {
            LiteGraph.logDiagnostic("warn", "sys/serviceManager", `${this.title}: Running in browser. Actions are disabled.`);
            return;
        }

        let serviceName = this.getInputOrProperty("serviceName");
        if (!serviceName) {
            NodeJsSysHelper.logError(this.title, "No service name provided.");
            return;
        }

        try {
            switch (action) {
                case "start":
                    this.controlService(serviceName, "start");
                    break;
                case "stop":
                    this.controlService(serviceName, "stop");
                    break;
                case "restart":
                    this.controlService(serviceName, "restart");
                    break;
                default:
                    NodeJsSysHelper.logError(this.title, `Unknown action: ${action}`);
            }
        } catch (error) {
            NodeJsSysHelper.logError(this.title, error);
            this.triggerSlot("onError");
        }
    }

    updateServiceStatus(serviceName) {
        this.setOutputData("serviceStatus", this._statusService === serviceName ? this.currentStatus : "unknown");
    }

    triggerEvent(action) {
        const events = { start: "onStarted", stop: "onStopped", restart: "onRestarted" };
        if (Object.hasOwn(events, action)) this.triggerSlot(events[action]);
    }

    controlService(serviceName, action) {
        return this.platform === "win32" ? this.controlWindowsService(serviceName, action) : this.controlLinuxService(serviceName, action);
    }

    reportServiceResult(serviceName, action, platform) {
        this._statusService = serviceName;
        this.currentStatus = action === "stop" ? "stopped" : "running";
        this.setOutputData("serviceStatus", this.currentStatus);
        this.setOutputData("responseLog", `${platform} service ${serviceName} ${action} executed.`);
        this.triggerEvent(action);
    }

    controlWindowsService(serviceName, action) {
        if (!this.windowsService) return NodeJsSysHelper.logError(this.title, "Windows service management library not available.");
        const svc = new this.windowsService.Service({ name: serviceName });
        svc[action]();
        this.reportServiceResult(serviceName, action, "Windows");
    }

    controlLinuxService(serviceName, action) {
        const query = this._query = {};
        return Promise.resolve().then(() => {
            if (this._query !== query) return;
            if (!this.linuxService) throw new Error("Linux service management library not available");
            return this.linuxService[action](serviceName);
        }).then(() => {
            if (this._query === query) this.reportServiceResult(serviceName, action, "Linux");
        }).catch(error => {
            if (this._query !== query) return;
            NodeJsSysHelper.logError(this.title, error);
            this.triggerSlot("onError");
        });
    }

}
LiteGraph.registerNodeType("sys/serviceManager", SysUtil_ServiceManagerNode);


class SysUtil_ServiceListNode {
    static title = "Service List";
    static def = {
        display_name: "List Services",
        description: "List the services of a Windows or Linux system.",
        usage: "Trigger refresh; onListed fires when the list is ready. Set filter to keep only matching names. It works only in Node.js or Bun.",
        search_aliases: ["systemd services", "windows services"],
        properties: {
            filter: { default: "", description: "The text while its input is not connected." },
        },
        inputs: [
            { name: "refresh", type: LiteGraph.ACTION, tooltip: "Reads the list." },
            { name: "filter", type: "string", tooltip: "Keep only services with this text in their name." },
        ],
        outputs: [
            { name: "services", type: "array", tooltip: "The services." },
            { name: "onListed", type: LiteGraph.EVENT, tooltip: "Fires when the list is ready." },
            { name: "onError", type: LiteGraph.EVENT, tooltip: "Fires when it fails." },
        ],
        examples: ["Filter by ssh to see whether remote access is running."],
    };

    constructor() {
        this.runtime = "node";
        this.platform = typeof process !== "undefined" && !process.browser ? process.platform : null;
        this.libraries = ["child_process"];
        this.addInput("refresh", LiteGraph.ACTION);
        this.addInput("filter", "string", { param_bind: true });

        this.addOutput("services", "array");
        this.addOutput("onListed", LiteGraph.EVENT);
        this.addOutput("onError", LiteGraph.EVENT);

        this.properties = { filter: "" };

        if (typeof process === "undefined" || process.browser) {
            LiteGraph.logDiagnostic("warn", "sys/serviceList", `${this.title}: Running in browser. Service listing is disabled.`);
            return;
        }

        this.windowsService = null;
        this.linuxService = null;
    }

    onPostConstruct() {
        if (!["win32", "linux"].includes(this.platform)) {
            throw new Error(`Service adapters do not support platform ${this.platform}`);
        }
        this.initializeLibrary();
    }

    initializeLibrary() {
        if (typeof process === "undefined") return;
        if (this.platform === "win32") {
            this.windowsService = LiteGraph.LibraryManager.isLibraryLoaded("node-windows") ? LiteGraph.LibraryManager.getLib("node-windows") : null;
        } else if (this.platform === "linux") {
            this.linuxService = LiteGraph.LibraryManager.isLibraryLoaded("node-linux-systemd") ? LiteGraph.LibraryManager.getLib("node-linux-systemd") : null;
        }
    }

    onAction(action) {
        if (typeof process === "undefined") {
            LiteGraph.logDiagnostic("warn", "sys/serviceList", `${this.title}: Running in browser. Actions are disabled.`);
            return;
        }

        if (action === "refresh") {
            this.listServices();
        }
    }

    async listServices() {
        if (typeof process === "undefined") return;
        const query = this._query = {};
        const filter = this.getInputOrProperty("filter");

        try {
            let services = [];
            if (this.platform === "win32") {
                services = await this.listWindowsServices();
            } else {
                services = await this.listLinuxServices();
            }

            if (this._query !== query) return;
            if (filter) {
                services = services.filter(svc => svc.name.toLowerCase().includes(filter.toLowerCase()));
            }

            this.setOutputData("services", services);
            this.triggerSlot("onListed");
        } catch (error) {
            if (this._query !== query) return;
            NodeJsSysHelper.logError(this.title, error);
            this.triggerSlot("onError");
        }
    }

    async listWindowsServices() {
        return new Promise((resolve, reject) => {
            let nodeWindows = this.windowsService;
    
            if (nodeWindows && nodeWindows.list) {
                try {
                    nodeWindows.list((error, services) => {
                        if (error) {
                            NodeJsSysHelper.logError(this.title, `node-windows service list error: ${error.message}`);
                            return this.fallbackListWindowsServices().then(resolve).catch(reject);
                        }
    
                        if (!Array.isArray(services)) {
                            NodeJsSysHelper.logError(this.title, "Unexpected format from node-windows.");
                            return reject("Invalid service list format.");
                        }
    
                        let formattedServices = services
                            .filter(service => service && typeof service === "object")
                            .map(service => ({
                                name: service.name || "Unknown",
                                displayName: service.displayName || service.name || "Unknown",
                                status: service.status || "unknown",
                                description: service.description || "No description"
                            }));
    
                        resolve(formattedServices);
                    });
                } catch (error) {
                    NodeJsSysHelper.logError(this.title, `node-windows service list error: ${error.message}`);
                    this.fallbackListWindowsServices().then(resolve).catch(reject);
                }
            } else {
                LiteGraph.logDiagnostic("warn", "sys/serviceList", `${this.title}: node-windows not available. Using fallback method.`);
                this.fallbackListWindowsServices().then(resolve).catch(reject);
            }
        });
    }
    
    
    async fallbackListWindowsServices() {
        const childProcess = LiteGraph.LibraryManager.getLib("child_process");
        if (!childProcess) throw new Error("Missing child_process module");
        const stdout = await execSystemQuery(this, childProcess, "sc query type= service");
        return stdout.split(/\r?\n\s*\r?\n/).flatMap(block => {
            const name = block.match(/SERVICE_NAME:\s+([^\r\n]+)/);
            const display = block.match(/DISPLAY_NAME:\s+([^\r\n]+)/);
            const state = block.match(/STATE\s+:\s+\d+\s+(\S+)/);
            return name && state ? [{ name: name[1].trim(), displayName: display?.[1].trim() || name[1].trim(), status: state[1] }] : [];
        });
    }

    async listLinuxServices() {
        const childProcess = LiteGraph.LibraryManager.getLib("child_process");
        if (!childProcess) throw new Error("Missing child_process module");
        const systemctl = this.commandExists("systemctl");
        const command = systemctl ? "systemctl list-units --type=service --no-pager --no-legend --plain" :
            this.commandExists("service") ? "service --status-all" : null;
        if (!command) throw new Error("No valid command found for listing services");
        const stdout = await execSystemQuery(this, childProcess, command);
        return stdout.split(/\r?\n/).flatMap(line => {
            if (systemctl) {
                const parts = line.trim().split(/\s+/);
                return parts.length >= 4 && parts[0].endsWith(".service") ? [{ name: parts[0], status: parts[2] === "active" ? "running" : "stopped" }] : [];
            }
            const match = line.match(/^\s*\[\s*([-+?])\s*\]\s*(.+)$/);
            return match ? [{ name: match[2], status: match[1] === "+" ? "running" : match[1] === "-" ? "stopped" : "unknown" }] : [];
        });
    }

    commandExists(cmd) {
        const childProcess = LiteGraph.LibraryManager.getLib("child_process");
        try {
            childProcess.execFileSync("sh", ["-c", 'command -v "$1"', "litegraph", cmd], { stdio: "ignore" });
            return true;
        } catch { return false; }
    }

}
LiteGraph.registerNodeType("sys/serviceList", SysUtil_ServiceListNode);

for (const ctor of [SysUtil_InfoNode, SysUtil_ProcessListNode, SysUtil_RunCommandNode,
    SysUtil_FileBaseNode, SysUtil_ProcessControlNode, SysUtil_LogNode, SysUtil_ServiceManagerNode, SysUtil_ServiceListNode]) {
    ctor.prototype._releaseResources = function () { return releaseSystemResources(this); };
    ctor.prototype.onRemoved = function () { return releaseSystemResources(this); };
    ctor.prototype.onConfigure = function () {
        const cleanup = releaseSystemResources(this);
        if (this.graph) this.graph._trackCleanup(cleanup);
        else cleanup?.catch(error => NodeJsSysHelper.logError(this.title, error));
        return cleanup;
    };
}

// nodes that only react to events (no onExecute)
LiteGraph.declareNodeExecution([
    "sys/fileDelete", "sys/fileExists", "sys/fileList", "sys/fileRead", "sys/fileWrite",
    "sys/info", "sys/log", "sys/processList", "sys/runCommand", "sys/serviceList",
], { default_mode: LiteGraph.ON_EVENT });

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("sys/", ["node", "sys"]);

LiteGraph.packs.close("litegraph/nodejs-sys");
