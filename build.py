import os
import subprocess
import json
import sys
import re
import shutil
import tempfile
from pathlib import Path

# Resolve inputs and output paths relative to this script.
os.chdir(os.path.dirname(os.path.abspath(__file__)))

def run_tool(name, *args, capture=False):
    local = os.path.join("node_modules", ".bin", name + (".cmd" if os.name == "nt" else ""))
    executable = os.path.abspath(local) if os.path.isfile(local) else shutil.which(name)
    if not executable:
        raise RuntimeError(f"Missing build tool {name}; run npm install first")
    return subprocess.run([executable, *args], check=True, text=True, encoding="utf-8",
                          stdout=subprocess.PIPE if capture else None)

# ** CAREFUL THIS NOT A STANDARD BUILDER nor BUILD **

# NEED FIX should exclude >>> "import  >> as being a string break the code ..

# BUILDER v 0.31
# will export .js bundled
# will export .mini.js bundled
# will export .full.js bundled with defaults, editor and extensions
# will export .cjs versions stripped of import and export, a cjs bundle working on node.js too

# npm install -g js-beautify
# npm install -g uglify-js

# Default options, can be overridden by command-line arguments
options = {
    "minify": True,
    "prettify": True,
    "update-version": False,
}

# Parse command-line arguments
for arg in sys.argv:
    if arg == "--no-minify":
        options["minify"] = False
    if arg == "--no-prettify":
        options["prettify"] = False
    if arg == "--update-version":
        options["update-version"] = True

# not including
# "./src/nodes/network_osc.js",

lib_js_files = [
    "./src/global.js",
    "./src/eventtarget.js",
    "./src/callbackhandler.js",
    "./src/litegraph.js",
    "./src/historyshare.js",
    "./src/steppacer.js",
    "./src/execution.js",
    "./src/diagnostics.js",
    "./src/invaliddata.js",
    "./src/commands.js",
    "./src/keybindings.js",
    "./src/settings.js",
    "./src/menus.js",
    "./src/extensionregistry.js",
    "./src/contextmenu.js",
    "./src/curveeditor.js",
    "./src/dragandscale.js",
    "./src/canvaspointer.js",
    "./src/linkconnector.js",
    "./src/reroute.js",
    "./src/reroutenode.js",
    "./src/lgraph.js",
    "./src/lgraphcanvas.js",
    "./src/lgraphgroup.js",
    "./src/lgraphnode.js",
    "./src/llink.js",
    "./src/subgraphdefs.js",
    "./src/graphloader.js",
    "./src/subgraph.js",
    "./src/librarymanager.js",
    "./src/widgets.js",
    "./src/valuetypes.js",
    "./src/panels.js",
    "./src/nodesearch.js",
    "./src/searchbox.js",
    "./src/references.js",
    "./src/packs.js",
    "./src/nodedefs.js",
    "./src/operators.js",
    "./src/namedevents.js",
    "./src/profiles.js",
    "./src/executionstate.js",
    "./src/tracevalues.js",
    "./src/executiontrace.js",
    "./src/executiondebugger.js",
    "./src/linkrender.js",
    "./src/minimap.js",
    "./src/layout.js",
    "./src/palette.js",
    "./src/init_litegraph.js",
]

lib_nodes_files = [
    "./src/nodes/datanodes.js",
    "./src/nodes/base.js",
    "./src/nodes/events.js",
    "./src/nodes/interface.js",
    "./src/nodes/input.js",
    "./src/nodes/math.js",
    "./src/nodes/math3d.js",
    "./src/nodes/strings.js",
    "./src/nodes/lists.js",
    "./src/nodes/logic.js",
    "./src/nodes/graphics.js",
    "./src/nodes/gltextures.js",
    "./src/nodes/glshaders.js",
    "./src/nodes/geometry.js",
    "./src/nodes/glfx.js",
    "./src/nodes/midi.js",
    "./src/nodes/audio.js",
    "./src/nodes/network.js",
    "./src/nodes/objects.js",
    "./src/nodes/libraries.js",
    "./src/nodes/html.js",
    "./src/nodes/watch.js",
    "./src/nodes/litegraph_nodes.js",
    "./src/nodes/libraries/socketio.js",
    "./src/nodes/others.js",
]

lib_nodejs_nodes_files = [
    "./src/nodes/nodejs_only/nodejs_network.js",
    "./src/nodes/nodejs_only/process.js",
    "./src/nodes/nodejs_only/nodejs_sys.js",
]

# lib_basicnodes_files = [
    # "./src/nodes/base.js",
    # "./src/nodes/events.js",
    # "./src/nodes/input.js",
    # "./src/nodes/math.js",
    # "./src/nodes/strings.js",
    # "./src/nodes/logic.js",
# ]

lib_editor_files = [
    "./src/litegraph-editor.js",
]

lib_extensions_files = [
    "./src/extensions/tool_panel.js",
    "./src/extensions/autoconnect.js",
    "./src/extensions/keyboard_helper.js",
    "./src/extensions/renamer.js",
    "./src/extensions/quick_connect.js",
    "./src/extensions/subgraph_tools.js",
    "./src/extensions/node_packs.js",
    "./src/extensions/view_tools.js",
    "./src/extensions/layout_geometry.js",
    "./src/extensions/layout_organization.js",
    "./src/extensions/node_pin.js",
    "./src/extensions/reroutes.js",
    "./src/extensions/link_tools.js",
    "./src/extensions/graph_status.js",
    "./src/extensions/selection_inspector.js",
    "./src/extensions/node_presets.js",
    "./src/extensions/settings_profiles.js",
    "./src/extensions/problems.js",
    "./src/extensions/execution_trace.js",
    "./src/extensions/flow_debugger.js",
    "./src/extensions/comfy_interop.js",
    "./src/extensions/bundled.js",
]

# Graphs of other node editors (package export "./interop"). Optional and in no other bundle.
lib_interop_files = [
    "./src/extensions/interop_core.js",
    "./src/extensions/interop_workbench.js",
    "./src/extensions/interop_unreal.js",
    "./src/extensions/interop_nodered.js",
    "./src/extensions/interop_reactflow.js",
    "./src/extensions/interop_nodemap.js",
    "./src/extensions/interop_wirelist.js",
    "./src/extensions/interop_n8n.js",
    "./src/extensions/interop_fbp.js",
    "./src/extensions/interop_khr.js",
    "./src/extensions/interop_comfyui.js",
    "./src/extensions/interop.js",
]

static_inclusions = [
]

# Define the lists of JS files to concatenate
js_files_lists = [
    {
        "output_filename": "litegraph.js",
        "js_files": lib_js_files + lib_nodes_files
    },
    {
        "output_filename": "litegraph.mini.js",
        "js_files": lib_js_files + lib_nodes_files
    },
    {
        "output_filename": "litegraph.full.js",
        "js_files": lib_js_files + lib_nodes_files + lib_editor_files + lib_extensions_files
    },
    {
        "output_filename": "litegraph_nodejs.full.js",
        "js_files": lib_js_files + lib_nodes_files + lib_nodejs_nodes_files + lib_editor_files + lib_extensions_files
    },
    {
        "output_filename": "litegraph.full.mini.js",
        "js_files": lib_js_files + lib_nodes_files + lib_editor_files + lib_extensions_files
    },
    {
        "output_filename": "litegraph.core.js",
        "js_files": lib_js_files
    },
    # The editor extensions as an ES module over a core bundle, for hosts that load the core
    # bundle themselves and keep the extensions out of their runtime. Registers nothing when
    # loaded: call registerBundledExtensions. Browser ESM only.
    {
        "output_filename": "litegraph.extensions.js",
        "js_files": lib_extensions_files,
        "esm_core": "./litegraph.js",
    },
    {
        "output_filename": "litegraph.extensions.mini.js",
        "js_files": lib_extensions_files,
        "esm_core": "./litegraph.mini.js",
    },
    # The same for graphs of other node editors: call registerInterop.
    {
        "output_filename": "litegraph.interop.js",
        "js_files": lib_interop_files,
        "esm_core": "./litegraph.js",
    },
    {
        "output_filename": "litegraph.interop.mini.js",
        "js_files": lib_interop_files,
        "esm_core": "./litegraph.mini.js",
    },
]

# --- Headless entry (litegraph.headless.js / .cjs, package export "./headless") -------------------
# Loads and runs saved graphs without a canvas, DOM or editor: the core modules minus the ones
# below, and the node families that only compute. Derived from lib_js_files, so a new core module
# joins the headless bundle unless it is listed here. src/litegraph.js reads the left-out names
# with `typeof`; tools/check-build.mjs fails if one of these modules reaches the bundle.
HEADLESS_EXCLUDED = [
    "./src/contextmenu.js",
    "./src/curveeditor.js",
    "./src/dragandscale.js",
    "./src/canvaspointer.js",
    "./src/linkconnector.js",
    "./src/lgraphcanvas.js",
    "./src/widgets.js",
    "./src/panels.js",
    "./src/searchbox.js",
    "./src/linkrender.js",
    "./src/minimap.js",
]
lib_headless_nodes_files = [
    "./src/nodes/datanodes.js",
    "./src/nodes/base.js",
    "./src/nodes/events.js",
    "./src/nodes/math.js",
    "./src/nodes/math3d.js",
    "./src/nodes/strings.js",
    "./src/nodes/lists.js",
    "./src/nodes/logic.js",
    "./src/nodes/objects.js",
]
js_files_lists.append({
    "output_filename": "litegraph.headless.js",
    "js_files": [f for f in lib_js_files if f not in HEADLESS_EXCLUDED] + lib_headless_nodes_files,
})
# --- end headless entry ----------------------------------------------------------------------------

# Compiled execution (package export "./compile", decision 0016): no core module inside, it works on
# the LiteGraph the page or process already loaded.
js_files_lists.append({
    "output_filename": "litegraph.compile.js",
    "js_files": ["./src/compile/forms.js", "./src/compile/plan.js", "./src/compile/mixed.js"],
    # what its modules share with each other is not public
    "public": ["BUILTIN_COMPILED_FORMS", "compileGraph", "createCompiledStepper"],
})

# Core exports the extension sources import from other modules.
EXTENSION_CORE_IMPORTS = ["LiteGraph", "ExecutionTrace", "ExecutionDebugger", "LinkConnector", "PanelBuilder", "PanelHost", "SubgraphDefs"]


def make_extensions_module(path, core):
    """Imports the core bundle instead of the core modules and drops the side-effect registrations."""
    with open(path, "r", encoding="utf-8") as f:
        data = f.read()
    data = re.sub(r'^registerExtension_\w+\(\);\s*$', '', data, flags=re.MULTILINE)
    # the concatenation dropped the sources' own imports: what they take from the core has to be in the list
    for source in lib_extensions_files:
        with open(source, "r", encoding="utf-8") as f:
            imports = re.findall(r'^import\s+\{([^}]*)\}\s+from\s+"\.\./[^"]*";', f.read(), flags=re.MULTILINE)
        for name in ",".join(imports).split(","):
            if name.strip() and name.strip() not in EXTENSION_CORE_IMPORTS:
                raise ValueError(f"{source} imports {name.strip()} from the core: add it to EXTENSION_CORE_IMPORTS and export it")
    header = f'import {{ {", ".join(EXTENSION_CORE_IMPORTS)} }} from "{core}";\n'
    with open(path, "w", encoding="utf-8") as f:
        f.write(header + data)

# Shared by the modules, the node files or the extensions only: their exports stay out of the bundles' public API.
INTERNAL_MODULES = ["./src/nodes/datanodes.js", "./src/historyshare.js", "./src/tracevalues.js", "./src/extensions/tool_panel.js", "./src/extensions/layout_geometry.js"]

def concatenate_js_files(js_files, output_filename, output_folder, remove_imports=False):
    concatenated_data = "" #"// readable version\n"
    for js_file in js_files:
        print(f"Processing {js_file} ", end="")
        try:
            with open(js_file, "r", encoding="utf-8") as f:
                file_data = f.read()
                # if remove_imports:
                #     file_data = re.sub(r'import\s+.*?;\n', '', file_data)
                if remove_imports:
                    # Regular expression to match import statements at the beginning of a line
                    file_data = re.sub(r'^\s*import\s+[^"\'].*?;\s*\n', '', file_data, flags=re.MULTILINE)
                if js_file in INTERNAL_MODULES:
                    file_data, _ = strip_esm_exports(file_data)
                concatenated_data += file_data + "\n"
                print("\033[92mOK\033[0m")
        except FileNotFoundError:
            raise

    print(f"Concatenated JS files saving to: {output_filename}")
    output_path = os.path.join(output_folder, output_filename)
    with open(output_path, "w", encoding="utf-8") as output_file:
        output_file.write(concatenated_data)
    print(f"Concatenated JS files saved to: {output_filename}")

    if options["prettify"] and ".mini." not in output_filename:
        run_tool("js-beautify", output_path, "-r")

def keep_public_exports(path, names):
    """Drops `export` from every declaration that is not one of `names`."""
    with open(path, "r", encoding="utf-8") as f:
        data = f.read()
    data = re.sub(r'(?m)^export\s+((?:class|function|const)\s+(\w+))',
                  lambda match: match.group(0) if match.group(2) in names else match.group(1), data)
    with open(path, "w", encoding="utf-8") as f:
        f.write(data)

def pack_js_files(input_filepath, output_filename, output_folder, minify=True):
    if minify:
        print(f"Processing {input_filepath} ", end="")
        if os.path.exists(input_filepath):
            minified_js = run_tool("uglifyjs", input_filepath, "-c", capture=True)
            if not minified_js.stdout.strip():
                raise RuntimeError(f"Minifier returned empty output for {input_filepath}")
            packed_data = "/*packed*/\n" + minified_js.stdout + "\n"
            print("\033[92mMinified\033[0m")
        else:
            print("\033[91mJS File not found\033[0m")
            return
    else:
        with open(input_filepath, "r", encoding="utf-8") as input_file:
            packed_data = input_file.read()

    with open(os.path.join(output_folder, output_filename), "w", encoding="utf-8") as output_file:
        output_file.write(packed_data)
    print(f"Concatenated and minified JS files saved to: {output_filename}")

def update_version(version, command=""):
    version_parts = version.split('.')
    if "--minor" in command:
        version_parts[1] = str(int(version_parts[1]) + 1)
    elif "--major" in command:
        version_parts[0] = str(int(version_parts[0]) + 1)
        version_parts[1] = '0'
        version_parts[2] = '0'
    else:
        version_parts[2] = str(int(version_parts[2]) + 1)
    return '.'.join(version_parts)

def update_version_in_files(version, files):
    for file_path in files:
        try:
            with open(file_path, 'r') as file:
                data = file.read()
                data = re.sub(r'("version": )"\d+\.\d+\.\d+"', r'\g<1>"{}"'.format(version), data, count=1)
                # class field `VERSION = "x.y.z";` (an older `this.VERSION =` form is accepted too)
                data = re.sub(r'^(\s*(?:this\.)?VERSION = )"[^"]*";', r'\g<1>"{}";'.format(version), data, flags=re.M)
            with open(file_path, 'w') as file:
                file.write(data)
            print(f"Version updated in file: {file_path}")
        except FileNotFoundError:
            print(f"File not found: {file_path}")

def get_version_from_package_json():
    try:
        with open('package.json', 'r') as file:
            data = json.load(file)
            return data.get('version')
    except (FileNotFoundError, json.JSONDecodeError):
        sys.exit()

def get_new_version():
    version_number = get_version_from_package_json()
    # --update-version alone syncs src/litegraph.js to package.json; add --patch, --minor or --major to bump
    for arg in sys.argv:
        if "--minor" in arg:
            version_number = update_version(version_number, "--minor")
        elif "--major" in arg:
            version_number = update_version(version_number, "--major")
        elif "--patch" in arg:
            version_number = update_version(version_number, "--patch")
    return version_number

def strip_esm_exports(data):
    class_names = []
    var_names = []
    const_names = []
    let_names = []
    function_names = []

    def export_default_class_replacer(match):
        class_name = match.group(1)
        class_names.append(class_name)
        return f'class {class_name}'

    def export_class_replacer(match):
        class_name = match.group(1)
        class_names.append(class_name)
        return f'class {class_name}'
    
    def export_var_replacer(match):
        var_name = match.group(1)
        var_names.append(var_name)
        return f'var {var_name}'
    
    def export_const_replacer(match):
        const_name = match.group(1)
        const_names.append(const_name)
        return f'const {const_name}'
    
    def export_let_replacer(match):
        let_name = match.group(1)
        let_names.append(let_name)
        return f'let {let_name}'

    def export_function_replacer(match):
        function_name = match.group(1)
        function_names.append(function_name)
        return f'function {function_name}'

    def export_default_replacer(match):
        return match.group(1)

    # Strip export keywords and collect class/function names
    data = re.sub(r'(?m)^export\s+default\s+class\s+([a-zA-Z0-9_]+)', export_default_class_replacer, data)
    data = re.sub(r'(?m)^export\s+class\s+([a-zA-Z0-9_]+)', export_class_replacer, data)
    data = re.sub(r'(?m)^export\s+var\s+([a-zA-Z0-9_]+)', export_var_replacer, data)
    data = re.sub(r'(?m)^export\s+const\s+([a-zA-Z0-9_]+)', export_const_replacer, data)
    data = re.sub(r'(?m)^export\s+let\s+([a-zA-Z0-9_]+)', export_let_replacer, data)
    data = re.sub(r'export\s+default\s+([a-zA-Z0-9_]+)', export_default_replacer, data)
    data = re.sub(r'(?m)^export\s+function\s+([a-zA-Z0-9_]+)', export_function_replacer, data)
    data = re.sub(r'export\s+\{([a-zA-Z0-9_,\s]+)\};', r'\1;', data)
    names = list(dict.fromkeys(class_names + function_names + var_names + const_names + let_names))
    return data, names

def convert_es6_to_commonjs(data):
    data, names = strip_esm_exports(data)
    data = re.sub(r'import\s+([a-zA-Z0-9_,{}\s*]+)\s+from\s+["\']([a-zA-Z0-9_./-]+)["\'];', lambda match: "var " + match.group(1).strip() + " = require('" + match.group(2).strip() + "');", data)

    if names:
        exports = '\n'.join(f'exports.{name} = {name};' for name in names)
        data += '\n' + exports

    return data

def uncomment_nodejs_code(input_code):
    pattern = r"//>>NODEJS_ENABLE_CODE_START>>\n(.*?)//<<NODEJS_ENABLE_CODE_END<<"

    def uncomment(match):
        code_block = match.group(1)
        uncommented_code = re.sub(r"^//", "", code_block, flags=re.MULTILINE)
        return f"//>>NODEJS_ENABLE_CODE_START>>\n{uncommented_code}//<<NODEJS_ENABLE_CODE_END<<"

    return re.sub(pattern, uncomment, input_code, flags=re.DOTALL)

def reprocess_files_for_node(input_filepath, output_filepath):
    print(f"Reprocessing {input_filepath} for Node.js", end=" ")
    try:
        with open(input_filepath, "r", encoding="utf-8") as file:
            data = file.read()
        new_data = convert_es6_to_commonjs(data)
        new_data = uncomment_nodejs_code(new_data)
        with open(output_filepath, "w", encoding="utf-8") as output_file:
            output_file.write(new_data)
        print("\033[92mDone\033[0m")
    except FileNotFoundError:
        print("\033[91mJS File not found\033[0m")

def build(output):
    build_folder = output / "build"
    build_node_folder = output / "build_node"
    build_folder.mkdir(parents=True, exist_ok=True)
    build_node_folder.mkdir(parents=True, exist_ok=True)

    for entry in js_files_lists:
        filename = entry["output_filename"]
        minify = options["minify"] and ".mini." in filename
        concatenate_js_files(entry["js_files"], filename, build_folder, remove_imports=True)
        if "public" in entry:
            keep_public_exports(build_folder / filename, entry["public"])
        if "esm_core" in entry:
            make_extensions_module(build_folder / filename, entry["esm_core"])
            pack_js_files(build_folder / filename, filename, build_folder, minify=minify)
            continue
        pack_js_files(build_folder / filename, filename, build_folder, minify=minify)

        node_filename = filename.replace(".js", ".cjs")
        concatenate_js_files(entry["js_files"], node_filename, build_node_folder, remove_imports=True)
        node_path = build_node_folder / node_filename
        if "public" in entry:
            keep_public_exports(node_path, entry["public"])
        reprocess_files_for_node(node_path, node_path)
        pack_js_files(node_path, node_filename, build_node_folder, minify=minify)


def stage_package(stage):
    manifest = json.loads(Path("package.json").read_text(encoding="utf-8"))
    # Keep the same package exports and filenames as the milestone snapshot.
    for name in ["package.json", "README.md", "LICENSE", *manifest["files"]]:
        source = Path(name)
        destination = stage / source
        if destination.exists():  # build and build_node were just generated
            continue
        destination.parent.mkdir(parents=True, exist_ok=True)
        if source.is_dir():
            shutil.copytree(source, destination)
        else:
            shutil.copyfile(source, destination)


def build_distribution(milestone):
    state = Path(".lg")
    output = Path(".") if milestone else state / "local-build"
    state.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="build-", dir=state) as temporary:
        stage = Path(temporary)
        build(stage)
        if not milestone:
            stage_package(stage)
        # Replace complete files after all build steps succeed.
        for file in stage.rglob("*"):
            if file.is_file():
                destination = output / file.relative_to(stage)
                destination.parent.mkdir(parents=True, exist_ok=True)
                os.replace(file, destination)
    print("Milestone snapshot refreshed" if milestone else f"Local package built in {output}")

def build_classic():
    output = Path(".lg/classic-build")
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="build-", dir=output) as temporary:
        stage = Path(temporary)
        filename = "litegraph.classic.js"
        concatenate_js_files(lib_js_files + lib_nodes_files, filename, stage, remove_imports=True)
        path = stage / filename
        data, exports = strip_esm_exports(path.read_text(encoding="utf-8"))
        globals_to_expose = (
            "LiteGraph", "LGraph", "LGraphNode", "LGraphCanvas", "LGraphGroup",
            "LLink", "LGraphTexture", "ContextMenu", "CurveEditor", "DragAndScale",
        )
        if missing := set(globals_to_expose).difference(exports):
            raise RuntimeError(f"Missing classic script globals: {', '.join(sorted(missing))}")
        globals_js = ", ".join(globals_to_expose)
        path.write_text(
            '(function () {\n'
            '"use strict";\n'
            'if (globalThis.LiteGraph) {\n'
            '    throw new Error("Load litegraph.classic.js as the only LiteGraph build on the page.");\n'
            '}\n'
            f'{data}\nObject.assign(globalThis, {{ {globals_js} }});\n'
            '})();\n',
            encoding="utf-8",
        )
        os.replace(path, output / filename)
    print(f"Classic browser script built at {output / filename}")


if options["update-version"]:
    update_version_in_files(get_new_version(), ["src/litegraph.js", "package.json"])

if "--classic" in sys.argv:
    build_classic()
else:
    build_distribution(milestone="--milestone" in sys.argv)
