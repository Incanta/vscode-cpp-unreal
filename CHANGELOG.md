# Changelog

All notable changes to `vscode-cpp-unreal` will be documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
This project adheres to [Semantic Versioning](https://semver.org/).

---

## [Unreleased]

### Added
- Initial extension scaffolding (TypeScript, VS Code extension host)
- LSP client wired to stock `clangd` via stdio with automatic restart budget
- Auto-detection of UE installation via Windows Registry, `LauncherInstalled.dat`,
  source-build walk, and common-paths probe
- UBT-driven `compile_commands.json` generation with content-hash staleness
  check and debounced auto-refresh
- Build file watcher for `*.Build.cs`, `*.Target.cs`, `*.uproject`, `*.uplugin`
- Status bar with indexing/ready/error states (driven by clangd's
  `textDocument/clangd.fileStatus` notifications)
- Commands: Restart Server, Regenerate Compile Commands, Clear clangd Index,
  Show Index Status, Run UHT, Switch Build Target
- Default `.clangd` template deployed to project root on first activation —
  bundles UE5-friendly MSVC flag fixups and diagnostic suppressions
- clangd discovery via user setting, PATH, and common Windows install
  locations with installation hints when not found
- CI: lint, build, unit tests, VSIX packaging
