# Architecture

This document describes the internal design of `vscode-cpp-unreal` — a VS Code
extension that wires up stock `clangd` for Unreal Engine 5 C++ projects.

---

## Table of Contents

1. [Two-Layer Architecture](#two-layer-architecture)
2. [Project Discovery](#project-discovery)
3. [UBT Invocation and compile_commands.json Generation](#ubt-invocation-and-compile_commandsjson-generation)
4. [Staleness and Auto-Regeneration](#staleness-and-auto-regeneration)
5. [clangd Discovery](#clangd-discovery)
6. [Default `.clangd` Deployment](#default-clangd-deployment)
7. [LSP Lifecycle](#lsp-lifecycle)
8. [Background Index](#background-index)

---

## Two-Layer Architecture

```
┌─────────────────────────────────────────────────────┐
│            VS Code Extension (TypeScript)            │
│  • Discovers .uproject and UE installation           │
│  • Drives UBT → compile_commands.json                │
│  • Watches build files; manages LSP lifecycle        │
│  • Deploys a default .clangd to the workspace        │
└──────────────────────┬──────────────────────────────┘
                       │  LSP (JSON-RPC over stdio)
                       ▼
┌─────────────────────────────────────────────────────┐
│                   Stock clangd                       │
│  • Indexing, completion, navigation, diagnostics     │
│  • Persists background index to                      │
│    <workspaceFolder>/.cache/clangd/index/            │
└─────────────────────────────────────────────────────┘
```

The extension shell is intentionally thin: VS Code API surface, UBT
orchestration, server lifecycle. All language intelligence lives inside
**clangd**, which the user installs themselves (via `winget install LLVM.LLVM`
or equivalent) and which the extension auto-discovers on PATH or in common
install locations.

---

## Project Discovery

When the extension activates it locates the Unreal project and engine
installation through a waterfall:

### 1. `.uproject` Discovery

The extension scans the workspace root for a `*.uproject` file. If none is
found, the extension stays inactive — `unrealCpp.active` is set to `false` and
none of the Unreal C++ commands appear in the palette.

### 2. UE Installation Discovery

Engine discovery, in priority order:

| Priority | Method | Details |
|----------|--------|---------|
| 1 | **User config** | `unrealCpp.enginePath` workspace/user setting. |
| 2 | **`.uproject` association — registry** | The `EngineAssociation` field maps to an installed engine via `HKLM\SOFTWARE\EpicGames\Unreal Engine\<version>` (launcher) or `HKCU\SOFTWARE\Epic Games\Unreal Engine\Builds\{GUID}` (source build). |
| 3 | **`LauncherInstalled.dat`** | Reads `%PROGRAMDATA%\Epic\UnrealEngineLauncher\LauncherInstalled.dat` for launcher-installed builds. |
| 4 | **Source-build walk** | Walks up from the `.uproject` looking for `GenerateProjectFiles.bat` (an engine source-tree marker). |
| 5 | **Common install paths** | Probes `C:\Program Files\Epic Games\UE_5.*`, `D:\Epic Games\UE_5.*`, `E:\Epic Games\UE_5.*`. |

If all steps fail the extension surfaces an error notification asking the user
to set `unrealCpp.enginePath`.

---

## UBT Invocation and compile_commands.json Generation

Once the engine root is known, the extension invokes UnrealBuildTool to
produce a Clang-style compilation database:

```
<EngineRoot>\Engine\Binaries\DotNET\UnrealBuildTool\UnrealBuildTool.exe
  -mode=GenerateClangDatabase
  <TargetName> Win64 Development
  -Project=<absolute path>\<Project>.uproject
  -OutputDir=<projectRoot>
```

### Target name resolution

The extension scans `<projectRoot>/Source/**/*.Target.cs` to discover real
target names. It prefers a target whose name ends with the configured suffix
(`Editor`, `Server`, or empty for `Game`). If no matching target is found it
falls back to the configured project name (e.g. `MyGameEditor`).

### Key flags

| Flag | Meaning |
|------|---------|
| `-mode=GenerateClangDatabase` | UBT emits `compile_commands.json` instead of building. No compilation occurs, but include paths, defines, and response files are resolved exactly as a real build would. |
| `<TargetName> Win64 Development` | Target name, platform, configuration. The default is `<Project>Editor` on Win64 / Development. Override via `unrealCpp.buildTarget` and `unrealCpp.buildConfiguration`. |
| `-Project=` | Absolute path to the `.uproject` file. Required for projects outside the engine tree. |
| `-OutputDir=` | Directory where `compile_commands.json` is written. Always the workspace root so clangd's default lookup finds it. |

---

## Staleness and Auto-Regeneration

`compile_commands.json` is invalidated when any of the following change:

- `*.Build.cs`
- `*.Target.cs`
- `*.uproject`
- `*.uplugin`

The extension hashes the mtimes of all such files in the project tree
(skipping `node_modules`, `Binaries`, `Intermediate`, and hidden dirs) into a
SHA-256 digest. The digest, build target, and configuration are persisted to
`<projectRoot>/.cache/vscode-cpp-unreal/compile-commands-meta.json`.

On activation the extension recomputes the digest and re-runs UBT only if the
metadata is missing, the target/configuration changed, or the digest changed.
During a session a `vscode.FileSystemWatcher` triggers regeneration with a 2
second debounce.

---

## clangd Discovery

The extension locates the clangd executable in this order:

1. `unrealCpp.clangdPath` setting (if non-empty and the file exists).
2. `clangd` / `clangd.exe` on `PATH` (via `where`/`which`).
3. Windows common install locations:
   - `C:\Program Files\LLVM\bin\clangd.exe`
   - `C:\Program Files (x86)\LLVM\bin\clangd.exe`
   - `%LOCALAPPDATA%\Programs\LLVM\bin\clangd.exe`

If none of these resolve, the extension shows an error with install
instructions (`winget install LLVM.LLVM`, LLVM releases page).

---

## Default `.clangd` Deployment

On first activation, if the workspace doesn't already contain a `.clangd`
file, the extension copies its bundled template
(`resources/default.clangd`) to the workspace root. This file:

- Removes MSVC-only flags clang rejects (`/Zc:strictStrings-`, `/Ob3`, etc.)
- Suppresses noisy UE-specific diagnostics
  (`inconsistent-missing-override`, etc.)
- Enables inlay hints with sensible defaults
- Sets `Index: Background: Build`

Subsequent activations leave the user's `.clangd` alone.

See [clangd-config.md](clangd-config.md) for the full annotated template.

---

## LSP Lifecycle

```
VS Code activates extension
    │
    ▼
Discover .uproject → resolve engine root
    │
    ▼
Generate or refresh compile_commands.json (if stale)
    │
    ▼
Locate clangd (setting → PATH → common paths)
    │
    ▼
Deploy default .clangd if missing
    │
    ▼
Spawn clangd (stdio) with:
    argv = unrealCpp.clangdArguments + optional --log
    cwd  = workspace root
    │
    ▼
LSP initialize → initialized
    │
    ▼
Forward textDocument/clangd.fileStatus to the status bar
    │
    ▼
Watch *.Build.cs / *.Target.cs / *.uproject / *.uplugin
    On change (debounced 2s) → regenerate compile_commands.json
    (clangd notices the change via its own file watcher)
    │
    ▼
On deactivate: LSP shutdown → server stops
```

### Crash handling

The LSP client tracks a restart budget: up to 5 unscheduled restarts within
60 seconds of uptime each. After 60 stable seconds the budget resets. If the
server exits 5 times in quick succession the extension stops trying and
surfaces an error.

---

## Background Index

Stock clangd writes its background index to
`<workspaceFolder>/.cache/clangd/index/` (one shard file per translation
unit). This survives clangd restarts and VS Code reloads — cold-open after the
first index is fast.

- **Clear clangd Index** command deletes the entire `.cache/clangd/`
  directory and restarts the server.
- **Show Index Status** reports total size and shard count of that directory
  (best-effort; stock clangd has no LSP request for this).

The extension does not manage a shared engine-tier index. That would require a
forked clangd; if you need it, see the git history for the original prototype
design or run clangd with `--enable-config` and point a shared index location
via environment-specific scripts.
