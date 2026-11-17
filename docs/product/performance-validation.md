# Large-project performance validation

## Reproduce

Run `npm run benchmark:core`, `npm run benchmark:browser`, and `npm run test:performance-harness`. JSON reports, including hardware/runtime metadata, are written to `artifacts/performance/`. CI runs these commands and uploads the reports. Browser measurements use a real clock, a temporary loopback origin and a disposable Chrome profile; they do not access an installed desktop application or existing project data.

The deterministic synthetic fixtures contain 100, 1,000 and 5,000 threats, ten threats per asset, two linked attack paths per threat, two damage scenarios per asset, one linked control per threat, and an architecture graph. The serialized sizes are approximately 0.24, 2.39 and 12.03 MiB. Tests verify import validity, repeatability, summary counts and record links. These are scaling workloads, not a claim that they represent every customer's project.

Core measurements warm each operation once and collect seven samples, reporting median and p95. The edit measurement uses the real mutation/history path with a repeated edit label; it mainly represents coalesced typing. Its save scheduler is deliberately a no-op. Browser persistence measurements mount the actual provider and assessment components, import, perform five edits, save to localStorage and reopen at 100 and 1,000 threats. They assert that the latest edit survives. The 5,000-threat browser workload measures the real search component independently, avoiding localStorage quota assumptions. Browser timings are single-run observations, not percentile estimates.

## Measured changes

Local measurements on 2026-11-17: Apple M5 Max, 18 logical CPUs, 64 GiB RAM, arm64 Darwin 27.2.0, Node 22.22.2, headless Chrome 157.0.0.0, actual viewport 1366 × 757. Results vary with machine load and runtime.

At 5,000 threats, Node core median timings were:

| Operation | Before (f3f5011) | After |
| --- | ---: | ---: |
| Label query (`gateway`) | 86.9 ms | 20.5 ms |
| Context query (`gateway firmware`) | 139.7 ms | 34.5 ms |
| Reference query (`AP-10`) | 72.6 ms | 10.2 ms |
| Parse and validate | 19.6 ms | 19.9 ms |
| Load and summarize | 79.8 ms | 84.0 ms |
| Edit through mutation/history | 42.2 ms | 42.4 ms |
| Serialize | 17.1 ms | 15.5 ms |

The optimization prepares query state once per ranking pass, rejects nonmatching subsequences before scoring and scores only matching query positions. Label matches no longer undergo redundant context scoring. An independent exhaustive alignment oracle verifies scores and stable ranking, including repeated characters and Unicode; the public matching behavior is preserved.

The search list now renders at most 200 options per page. It still ranks and retains all results. Previous/Next buttons, arrow-key page crossings and wraparound provide access to every result. Tests cover focus, query reset, selecting a far-away record and skipping disabled-only pages. In a local 5,000-threat run, opening search took 13.8 ms and applying the context query took 40.0 ms. An earlier unpaged browser observation was 392.8 ms and 148.4 ms with 22,549 initial options; that observation already included an intermediate scorer optimization, so it is **not** a clean f3f5011 browser baseline. The Node before/after comparison above is the clean production-code comparison.

The 1,000-threat browser provider observation was 49.6 ms to import/render, 18.0–31.4 ms per edit, 14.2 ms to save and 57.5 ms to reopen. These numbers describe Chrome/localStorage and component rendering/layout. They do not measure paint completion, native launch, IPC, filesystem durability or installer performance. No native speed improvement is claimed.

## Regression gates and remaining evidence

`scripts/performance-budgets.mjs` defines broad shared-runner ceilings: core medians 150–600 ms depending on operation; browser import/mount/save/reopen 1,500 ms, edits 500 ms, search open/query 500 ms, and at most 200 rendered options. These are coarse regression gates, not UX targets. The local engineering target for the 5,000-threat core context query was below 50 ms: the baseline failed and the optimized implementation passed. Gate tests reject missing workloads, invalid timings, insufficient samples and unbounded rendering.

Follow-up acceptance requires native macOS/Windows runtime measurements, release startup and filesystem persistence, lower-spec hardware, repeated browser samples for tail latency, and representative real projects (including unusually deep/long records and different query patterns). Whole-project cloning and summary work still scale with project size. The current work addresses the measured search bottleneck; it does not establish a universal maximum project size.
