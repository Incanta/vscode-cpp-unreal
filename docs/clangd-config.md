# `.clangd` Configuration Reference

The extension ships a `default.clangd` template tuned for UE5 projects. To
customize, copy it to your project root (next to `*.uproject`) as `.clangd`.

## Automatic placement

`vscode-cpp-unreal` writes a default `.clangd` to your project root on first
activation if none exists. You can then edit it freely — the extension will
not overwrite it on subsequent activations.

## Full template

```yaml
CompileFlags:
  # Flags appended to every compile command
  Add:
    - -std=c++17                     # UE5 requires C++17
    - -Wno-unknown-pragmas           # MSVC pragmas clang doesn't know
    - -Wno-ignored-attributes        # __declspec(noinline) etc.
    - -Wno-ignored-calling-convention
    - -Wno-microsoft-template
    - -Wno-microsoft-enum-value
    - -Wno-deprecated-declarations

  # Flags stripped from UBT-generated compile_commands.json
  # These are MSVC-only and rejected by clang
  Remove:
    - /Zc:strictStrings-
    - /Zc:inline
    - /Zc:forScope
    - /GR-
    - /EHsc
    - /d1FastFail
    - /d2ssa-pre
    - /experimental:external
    - /external:anglebrackets
    - /external:W0
    - /wd4577
    - /wd4996
    - /Ob3

Diagnostics:
  # Suppress specific diagnostic IDs (use clang diagnostic names)
  Suppress:
    - pp_including_mainfile_in_preamble   # noisy in preamble builds
    - inconsistent-missing-override       # too common in UE engine code
    - microsoft-pure-definition
  # Set to None to disable unused-includes hints (UE headers can look unused)
  UnusedIncludes: None

Index:
  # Build the background index (required for cross-TU navigation)
  Background: Build

InlayHints:
  Enabled: true
  ParameterNames: true
  DeducedTypes: true
  Designators: true

Hover:
  ShowAKA: true
```

## Common customizations

### Silence a noisy diagnostic

```yaml
Diagnostics:
  Suppress:
    - my-diagnostic-name
```

Run `clang --explain-diagnostic=<id>` to find the diagnostic name.

### Point to a non-default engine installation

Set `unrealCpp.enginePath` in VS Code workspace settings:

```json
{
  "unrealCpp.enginePath": "D:\\Epic Games\\UE_5.3"
}
```

### Use a different build configuration for IntelliSense

```json
{
  "unrealCpp.buildTarget": "Game",
  "unrealCpp.buildConfiguration": "Development"
}
```

### Disable automatic compile command regeneration

```json
{
  "unrealCpp.autoRegenerateCompileCommands": false
}
```

Then use `Unreal C++: Regenerate Compile Commands` from the Command Palette
manually.

### Override clangd flags

```json
{
  "unrealCpp.clangdArguments": [
    "--background-index",
    "--clang-tidy=0",
    "--header-insertion=never",
    "--pch-storage=memory"
  ]
}
```

### Use a specific clangd binary

```json
{
  "unrealCpp.clangdPath": "C:\\Program Files\\LLVM\\bin\\clangd.exe"
}
```
