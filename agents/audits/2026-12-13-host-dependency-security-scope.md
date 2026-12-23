# Host dependency audit scope during RC2 preparation

> **Date** 2026-12-13 · **Kind** audit · **Status** final · **Base** `LG/dev` @ `ca6dd1c0`; host `nunu_litegraph` @ `3db87fd25`

A production-dependency audit was added to the deep RC2 verification. This records the actual result separately from the LiteGraph release CI audit; it is not a host security-clearance claim. The host package manifest is identical to `07a83144a`, and this release task installed or upgraded no host dependencies. The host ignores `package-lock.json`; the installed local lock predates this task. A clean-source build using those installed dependencies identifies shipped bytes, not a fully locked clean-install reproduction.

## Findings

| ID | Severity / scope | Finding and evidence | Since |
|---|---|---|---|
| HDS-1 | Four high and nine moderate package entries; existing host tree | `npm audit --omit=dev --json` reports 13 flagged package entries, zero critical. Some entries propagate findings from the same dependency chain and are not independent CVEs. The high entries are JSHint and its Lodash/Minimatch/ShellJS chain. Other flagged packages are cli, codemirror, glob, glsl-editor, got, jszip, nice-color-palettes, tern and three-bmfont-text. | Open dependency debt; no blind `npm audit fix` or proposed downgrades applied. Review minimal compatible updates and the exact installed/browser entry points separately. |
| HDS-2 | Reproduction / dependency provenance | The host's ignored local lock and copied installed modules must not be described as a committed dependency lock. RC2 publication evidence includes exact source and emitted-asset hashes; source and direct versions alone do not lock every transitive install. | Existing workflow; record the installed audit snapshot/fingerprint and preserve emitted artifacts. A lockfile policy change is separate from this compatibility release. |

## Entry-point observations

- High findings in Lodash require the vulnerable template/import-key path, including attacker-controlled import names or inherited polluted keys ([reviewed advisory](https://github.com/advisories/GHSA-r5fr-rjxr-66jc)). JSHint's distributed browser file contains Lodash, while no `_.template()` call was found in the maintained JSHint source entry inspected. This is bounded static triage, not proof that all uses of the library are safe. [Host bundle configuration](https://github.com/atlasan/nunuStudio_LiteGraph/blob/3db87fd253079bf4e85107bd363340af66bf4cf3/webpack.config.js#L70) copies JSHint's distributed browser artifact; replacing an installed nested Lodash alone would not demonstrate that this embedded artifact was rebuilt.
- The nested CodeMirror flagged by npm is under glsl-editor. The editor imports the GLSL mode function from `glsl-editor/glsl.js` and supplies its separately loaded CodeMirror ([editor entry](https://github.com/atlasan/nunuStudio_LiteGraph/blob/3db87fd253079bf4e85107bd363340af66bf4cf3/source/editor/Main.js#L6), [copied CodeMirror](https://github.com/atlasan/nunuStudio_LiteGraph/blob/3db87fd253079bf4e85107bd363340af66bf4cf3/webpack.config.js#L86)). That mode file does not import the nested JavaScript mode implicated by [the CodeMirror advisory](https://github.com/advisories/GHSA-4gw3-8f77-f72c). Do not equate the package-tree count with a verified exploit in the shipped editor.
- The maintained JSZip import is the web ZIP exporter ([ProjectExporters.js](https://github.com/atlasan/nunuStudio_LiteGraph/blob/3db87fd253079bf4e85107bd363340af66bf4cf3/source/editor/ProjectExporters.js#L90)). It writes fixed export entry names. The [reported JSZip issue](https://github.com/advisories/GHSA-36fh-84j7-cv5h) concerns loading crafted ZIP archives through `loadAsync`; no such call was found in maintained production source. Existing package debt remains and should receive a compatible update review.
- ShellJS, Minimatch, Glob and Got findings need their Node/CLI or filesystem/network entry points assessed rather than being assumed to describe the standalone browser player. This pass did not attempt a complete exploitability analysis or declare them harmless.

The exact installed affected versions and advisory identifiers are summarized with host RC2 publication provenance. Raw local npm output stays outside the worktree. The library clean-clone release CI independently reports **audit 0** for its configured production/optional dependency scope; that result must not be presented as the host's audit result or as an audit of every development tool.

## Verdict

RC2 introduces no host dependency change, and no new reachable exploit was demonstrated in this limited entry-point review. The host dependency audit is nevertheless **not clean**. Preserve that qualification in release records and tag annotations, and track dependency remediation as separate compatibility-sensitive work. Release tags identify checked code/artifact checkpoints; they do not certify all dependencies or hardware/platforms.
