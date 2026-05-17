# Known Issues

This document tracks known incompatibilities between stock `clangd` (with
clang's MSVC compatibility layer) and Unreal Engine code patterns.

> Items marked ⚠️ are mitigated by the bundled `.clangd` template.
> Items marked ❌ are open with no mitigation today.

## Parser / Sema issues

| # | Issue | Affected code | Status | Notes |
|---|---|---|---|---|
| 1 | `GENERATED_BODY()` macro produces spurious member-lookup errors | All UCLASS/USTRUCT files | ❌ | Cosmetic; navigation usually still works. |
| 2 | `UFUNCTION` with specifiers may show phantom errors | `*.h` UFunction declarations | ❌ | Cosmetic. |
| 3 | `TBitArray<>` template depth exceeds default limit | Engine containers | ⚠️ | Add `-ftemplate-depth=256` to `.clangd` `CompileFlags.Add`. |
| 4 | `__cdecl` on template instantiation warnings | Widespread | ⚠️ | `-Wno-ignored-calling-convention` in the default `.clangd`. |
| 5 | `/Zc:strictStrings-` accepted by MSVC, rejected by clang | All TUs | ⚠️ | Stripped via `CompileFlags.Remove` in the default `.clangd`. |
| 6 | `#pragma intrinsic` unknown warning | Core/Math headers | ⚠️ | `-Wno-unknown-pragmas` in the default `.clangd`. |
| 7 | `__declspec(noinline)` on lambda warning | Widespread | ⚠️ | `-Wno-ignored-attributes` in the default `.clangd`. |

## Navigation issues

| # | Issue | Notes |
|---|---|---|
| 8 | `goto-def` on `UCLASS` lands at the macro expansion, not the class body | clangd limitation around macro-generated code. |
| 9 | `find-refs` misses references in `.generated.h` if UHT not run | Run `Unreal C++: Run Unreal Header Tool` from the Command Palette to materialise generated headers. |
| 10 | Rename across modules may miss Blueprint metadata fields | Out of scope. |

## Performance issues

| # | Issue | Notes |
|---|---|---|
| 11 | Cold index of engine source can take 15–40 min | Stock clangd background index. Subsequent opens are fast — clangd persists shards to `.cache/clangd/index/`. |
| 12 | Memory usage can exceed 4 GB during engine cold index | Lower `--background-index-priority` or pause indexing on lower-end machines. |

## Adding to this list

When you find a new incompatibility, open an issue with:
- The minimal `.cpp`/`.h` that reproduces it
- The clang diagnostic text (if applicable)
- Whether it affects navigation, completion, or diagnostics
