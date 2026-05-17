# Contributing

Thank you for your interest in contributing to `vscode-cpp-unreal`!

---

## Table of Contents

1. [Repository Layout](#repository-layout)
2. [Setting Up](#setting-up)
3. [TypeScript Code Style](#typescript-code-style)
4. [Tests](#tests)
5. [Pull Request Process](#pull-request-process)

---

## Repository Layout

```
vscode-cpp-unreal/
├── extension/             ← VS Code extension (TypeScript)
│   ├── src/
│   │   ├── extension.ts   ← activation, command registration
│   │   ├── lspClient.ts   ← LSP client lifecycle / restart budget
│   │   ├── ubt/           ← UBT runner + compile_commands.json staleness
│   │   ├── watcher/       ← Build-file watcher
│   │   ├── status/        ← Status bar
│   │   ├── config/        ← Settings access
│   │   └── utils/         ← UE install discovery, clangd finder, logger
│   ├── test/
│   │   ├── unit/          ← Jest unit tests
│   │   └── integration/   ← End-to-end pipeline test (manual)
│   ├── resources/
│   │   └── default.clangd ← Template deployed to user workspaces
│   └── package.json
├── docs/                  ← Architecture / config / troubleshooting docs
├── scripts/               ← PowerShell helpers (packaging, bench)
├── bench/                 ← Optional latency harness
└── .github/workflows/     ← CI (lint / build / unit-test / VSIX)
```

---

## Setting Up

```powershell
git clone https://github.com/YOUR_FORK/vscode-cpp-unreal.git
cd vscode-cpp-unreal/extension
npm install
npm run build
```

Open `extension/` in VS Code and press **F5** to launch the Extension
Development Host.

---

## TypeScript Code Style

- **Linter:** `npm run lint` runs ESLint. Fix all warnings before submitting.
- **Indentation:** 2 spaces (no tabs).
- **Quotes:** Single quotes; use double only inside strings that contain `'`.
- **Semicolons:** Required.
- **Types:** `strict` mode in `tsconfig.json`. Avoid `any`; prefer explicit
  types or `unknown`.
- **Async:** Use `async`/`await` rather than raw Promises or callbacks.
- **VS Code API:** Dispose of all disposables in `deactivate()`. Register
  disposables with `context.subscriptions`. Do **not** push
  `new vscode.Disposable(() => deactivate())` — VS Code already calls
  `deactivate()` on extension unload.

---

## Tests

### Unit tests

```powershell
cd extension
npm run test:unit
```

Add tests under `extension/test/unit/`. The current suite covers
`findUProjectFile`, `ExtensionConfig`, and `BuildFileWatcher` debouncing.

### Integration test

`extension/test/integration/pipeline.test.js` is a best-effort end-to-end
check. It requires a real UE project, optionally `UE_ENGINE_ROOT`, and a
clangd binary on PATH or at `extension/bin/clangd.exe`. CI does not run it
today.

---

## Pull Request Process

1. **Fork** the repository and create a feature branch from `develop`:

   ```powershell
   git checkout -b feature/my-feature develop
   ```

2. **Make your changes** following the code style guidelines above.

3. **Run lint and tests** locally before pushing:

   ```powershell
   cd extension
   npm run lint
   npm run test:unit
   npm run build
   ```

4. **Open a PR** against `develop`. In the PR description:
   - Summarise *what* changed and *why*.
   - Link any relevant issues.
   - Mention any new settings or commands added.

5. **CI must pass** (lint, build, unit tests, VSIX packaging).

6. **Merging:** Maintainers merge using **squash merge**.
