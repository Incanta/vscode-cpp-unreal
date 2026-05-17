# Building from Source

This guide covers everything needed to build `vscode-cpp-unreal` from source.

---

## Prerequisites

| Tool | Minimum version | Notes |
|------|----------------|-------|
| **Windows** | 10 / 11 (x64) | Currently the only supported platform. |
| **Node.js** | 20 (LTS) | `winget install OpenJS.NodeJS.LTS` or <https://nodejs.org/>. |
| **Git** | 2.35+ | For cloning. |
| **clangd** | 17+ | Runtime requirement for the extension. `winget install LLVM.LLVM` or download from [LLVM releases](https://github.com/llvm/llvm-project/releases). |

> **Note:** Visual Studio 2022 with the **Desktop development with C++**
> workload is required at *runtime* for UnrealBuildTool to generate the
> compilation database. It is not required to build the extension itself.

---

## Clone the Repository

```powershell
git clone https://github.com/Incanta/vscode-cpp-unreal.git
cd vscode-cpp-unreal
```

---

## Building the Extension

```powershell
cd extension
npm install
npm run build
```

This bundles `extension/src/extension.ts` into `extension/dist/extension.js`
via esbuild.

### Watch mode (development)

```powershell
npm run watch
```

Rebuilds on every save with sourcemaps enabled (no minification).

### Running the extension locally

Open the `extension/` directory in VS Code and press **F5**. This launches the
Extension Development Host with the extension loaded. Open an Unreal project
in the new window to exercise the activation flow.

---

## Running Tests

### Unit tests (Jest)

```powershell
cd extension
npm run test:unit
```

Covers `findUProjectFile`, `ExtensionConfig`, `BuildFileWatcher` debouncing.

### Integration test (manual)

A best-effort end-to-end script lives at
`extension/test/integration/pipeline.test.js`. It exercises UBT generation
and the clangd LSP initialize round-trip against a real UE project. Run it
with:

```powershell
node extension/test/integration/pipeline.test.js --project=<path-to-.uproject>
```

Set `UE_ENGINE_ROOT` if engine auto-discovery is disabled.

---

## Packaging the VSIX

```powershell
cd extension
npm run package
```

This calls `vsce package` and produces a `.vsix` in the extension directory.
Install locally via:

```powershell
code --install-extension vscode-cpp-unreal-*.vsix
```

The VSIX does **not** bundle clangd — users must install it separately. See
the [README](../README.md#requirements) for install steps.

---

## Troubleshooting

### `npm install` fails

Ensure you are using Node.js 20+ and that `npm` is on `PATH`. Some firewalls
block the npm registry; configure a proxy or use a mirror if necessary.

### `vsce package` complains about missing fields

Check that `extension/package.json` has all required marketplace fields:
`publisher`, `repository.url`, `bugs.url`, `license`. The `publisher` value
must match your VS Code Marketplace publisher ID before you publish; it is
fine for local development.
