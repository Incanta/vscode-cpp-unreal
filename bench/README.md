# Benchmark Harness

The `bench/` directory contains a lightweight latency harness for measuring
clangd response times on a real UE project. It is **optional** — neither CI
nor day-to-day development depends on it.

---

## What is Measured

Each scenario records the round-trip latency for a standard LSP request.

| Metric | Unit | Description |
|--------|------|-------------|
| **Cold open** | seconds | Time from LSP `initialize` to indexing complete with an empty `.cache/clangd/`. |
| **Warm open** | seconds | Time from LSP `initialize` to indexing complete with a populated cache. |
| **Go-to-definition p50 / p95** | ms | Round-trip latency for `textDocument/definition`. |
| **Find references p95** | ms | Round-trip latency for `textDocument/references`. |
| **Completion p50 / p95** | ms | Round-trip latency for `textDocument/completion`. |
| **Memory RSS** | MB | Peak resident set size of the `clangd` process (sampled every 500 ms). |

Scenarios are descriptor files under `bench/scenarios/` (the directory is
currently empty — populate it before running). Current scenario keys
recognised by the harness: `cold-open`, `warm-open`, `goto-def`, `find-refs`,
`completion`.

---

## Running the Harness

```powershell
node bench/run.js `
    --project=C:\Projects\MyGame\MyGame.uproject `
    --clangd-binary="C:\Program Files\LLVM\bin\clangd.exe" `
    --scenario=warm-open `
    --scenario=goto-def `
    --output=bench/results/my-run.json
```

| Option | Description |
|--------|-------------|
| `--scenario=<name>` | Scenario to run. Repeat to run multiple. |
| `--output=<path>` | Where to write results JSON. |
| `--project=<path>` | Absolute path to the `.uproject` file. |
| `--engine-root=<path>` | UE installation root. Auto-discovered if omitted. |
| `--clangd-binary=<path>` | Path to the clangd executable. |
| `--iterations=<n>` | Number of measured iterations (default 3). |
| `--warmup=<n>` | Warm-up iterations (not included in stats). |

---

## Comparing Against a Baseline

```powershell
node bench/compare.js `
    --baseline=bench/results/baseline.json `
    --actual=bench/results/my-run.json `
    --threshold=0.15
```

Exits with code `0` on success, `1` if any metric regresses by more than the
threshold (default 15%). A committed baseline lives at
`bench/results/baseline.json` for reference — update it when you intentionally
change steady-state perf.

---

## Limitations

- The scenario descriptors under `bench/scenarios/` are not committed today;
  the harness has hard-coded defaults but does not yet load richer scenarios
  from disk.
- Memory sampling is best-effort on Windows (`tasklist`-based).
- This harness measures clangd; it does not compare against any other
  language server. Performance comparisons between IDEs are out of scope.
