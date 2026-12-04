# Managed agent context evaluation

The desktop has an experimental managed-agent context policy. `legacy` is the default. Set the environment before launching Electron or the benchmark runner.

| Variable                       | Values                                               |
| ------------------------------ | ---------------------------------------------------- |
| `CHAREH_MANAGED_CONTEXT_MODE`  | `legacy`, `shadow`, `optimized`                      |
| `CHAREH_MANAGED_CONTEXT_STAGE` | `1` to `4`, default `4`                              |
| `BENCHMARK_MANAGED_MODEL`      | `chareh/ai` or `chareh/ai-fast` for the live harness |

Shadow mode calculates a candidate locally while sending the legacy request. Optimized mode sends the candidate. The managed adapter uses its existing preview and start payload path. The diagnostic log reports estimated section and schema sizes separately from reported step usage. Gateway corrections are reported by the gateway's existing `invalid_tool_batch` diagnostic.

## Acceptance status

Local checks cover phase snapshots, legacy prompt snapshots, guide eligibility, project-map changes, exact context deduplication, tool evidence, and managed transport regressions. The optional live dashboard harness records policy and model in its report.

Run the initial controlled matrix from PowerShell 7 with `./benchmarks/run-managed-context.ps1 -Repeats 2 -Model chareh/ai`. Set `CHAREH_LIVE_BENCHMARK=1`, `DEEPSEEK_API_KEY`, and `BENCHMARK_DATABASE_URL` for a disposable PostgreSQL database on `127.0.0.1` whose name contains `_benchmark_test`. The desktop also needs cached starter dependencies for offline npm install and Playwright Chromium.

The runner uses a fresh project per run and a new benchmark actor per scenario and variant. It compares the same desktop policy with evidence disabled, evidence alone, the direct range prompt, and adaptive effort. Compare evidence against baseline and each experiment against evidence alone. The three scenarios are a local heading change, a bug traced through imports, and that same bug surrounded by 300 unrelated modules. The agent is asked to verify with a production build so eligible effort transitions can appear in attempt diagnostics.

The output directory contains `matrix.json` with individual runs and `summary.json` with ledger charges per accepted result, grouped by observed first-step cache hits. Repetitions offer a chance for warm cache but do not guarantee it. Incomplete metering suppresses the cost ratio for its group. The elapsed acceptance time includes independent build and browser checks. The agent duration is recorded separately. Inspect attempt diagnostics to confirm that the effort variant actually switched before interpreting its results. The broader eight-scenario evaluation remains open.
