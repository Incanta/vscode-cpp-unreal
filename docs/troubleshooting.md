# Troubleshooting

## IntelliSense not working at all

**Symptoms:** No completions, no go-to-definition, no hover.

**Check:**
1. Open the Output panel → select `clangd` from the dropdown.
2. If the channel is empty, the language server didn't start. Check the
   `Unreal C++` channel for activation errors.
3. If you see `clangd binary not found`, install clangd
   (`winget install LLVM.LLVM`) or set `unrealCpp.clangdPath`.

---

## "Could not locate Unreal Engine installation"

**Cause:** The extension can't find your UE engine root.

**Fix (in order):**
1. Set `unrealCpp.enginePath` in workspace settings to the UE root (the
   folder containing `Engine/`).
2. If using a source build, make sure `GenerateProjectFiles.bat` is present
   in your engine root.
3. Verify your `.uproject` has `"EngineAssociation": "5.X"` matching an
   installed version.

---

## "Failed to generate compile_commands.json"

**Cause:** UBT exited with an error.

**Fix:**
1. Open Output → `Unreal C++` for the full UBT error.
2. Common causes:
   - Missing Visual Studio 2022 with the **Desktop development with C++**
     workload — install from the Visual Studio Installer.
   - `.uproject` references a plugin that's not installed — install it or
     remove from `.uproject`.
   - Engine not built (source builds only) — run `Setup.bat` and
     `GenerateProjectFiles.bat` first.

---

## IntelliSense is slow / still indexing after several minutes

**Cause:** Cold indexing of the full UE engine is expected to take time on
first open.

**What to expect:**
- First open with empty cache: 15–40 min for the full engine (depending on
  CPU/disk).
- Subsequent opens: fast — clangd reads shards from `.cache/clangd/index/`.
- The status bar shows `$(sync~spin) Unreal C++: Indexing …` during
  background indexing.

**Tip:** Run `Unreal C++: Show Index Status` to see how much has been written.

---

## Go-to-definition works but find-references is slow

**Cause:** Find-references requires the full background index to be built.

**Fix:** Wait for the status bar to show `$(check) Unreal C++` (background
index complete).

---

## `.generated.h` files not found

**Cause:** UHT hasn't been run yet, so generated headers don't exist.

**Fix:** Run `Unreal C++: Run Unreal Header Tool` from the Command Palette.
This triggers UHT via UBT, which generates `*.generated.h` files into
`Intermediate/`.

---

## MSVC ABI / template errors in engine headers

**Cause:** clang's MSVC compatibility layer has known gaps with some UE
constructs.

**Mitigation:**
1. These are usually in engine files you don't edit — suppressing them won't
   affect navigation.
2. Add the diagnostic ID to `.clangd`'s `Diagnostics.Suppress` list.

**Known issues matrix:** [docs/known-issues.md](known-issues.md)

---

## Extension uses wrong build target / too many files in compile_commands.json

**Fix:** Use `Unreal C++: Switch Build Target` from the Command Palette to
change between `Editor`, `Game`, and `Server` targets. The `Editor` target is
recommended for day-to-day development as it includes the most source files.

---

## Clearing the index to recover disk space

clangd's index can grow large. To clear it:

1. Run `Unreal C++: Clear clangd Index` from the Command Palette.
2. Or delete `<workspaceFolder>/.cache/clangd/` manually.

The extension will restart clangd, which will re-index on next access.
