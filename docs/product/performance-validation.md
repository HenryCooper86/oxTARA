# Large-project performance validation

## Reproduce

Run `npm run benchmark:core`, `npm run benchmark:browser`, and `npm run test:performance-harness`. JSON reports, including hardware/runtime metadata, are written to `artifacts/performance/`. CI runs these commands and uploads the reports. Browser measurements use a real clock, a temporary loopback origin and a disposable Chrome profile; they do not access an installed desktop application or existing project data.

The deterministic synthetic fixtures contain 100, 1,000 and 5,000 threats, ten threats per asset, two linked attack paths per threat, two damage scenarios per asset, one linked control per threat, and an architecture graph. The serialized sizes are approximately 0.24, 2.39 and 12.03 MiB. Tests verify import validity, repeatability, summary counts and record links. These are scaling workloads, not a claim that they represent every customer's project.

Core measurements warm each operation once and collect seven samples, reporting median and p95. The edit measurement uses the real mutation/history path with a repeated edit label; it mainly represents coalesced typing. Its save scheduler is deliberately a no-op. Browser persistence measurements mount the actual provider and assessment components, import, perform five edits, save to localStorage and reopen at 100 and 1,000 threats. They assert that the latest edit survives. The 5,000-threat browser workload measures the real search component independently, avoiding localStorage quota assumptions.

Each browser workload now runs one discarded warm-up and 20 measured trials, with a fresh React root and fixture each time. Persistence trials clear only the disposable origin's localStorage and verify a trial-specific latest edit after save/reopen. Search paging, focus and selection assertions run on every trial, including warm-up. The report retains every trial, plus median, nearest-rank p95 and maximum. Each persistence trial performs five sequential edits, so edit summaries pool 100 correlated measurements; other operations have 20 samples. Even-sized medians average the middle two values. These are small-sample, warm-runtime observations in one browser process, not independent cold launches or a statistical guarantee about customer tail latency. Fixture construction and serialization before import are excluded from the browser timers; parse/validation during import is included.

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

The repeated browser run on the same local hardware on 2026-11-17 produced the following measurements. The earlier numbers above were single-run observations; differences here are not attributed to a new production optimization.

| Workload | Operation | Median | p95 | Maximum |
| --- | --- | ---: | ---: | ---: |
| 1,000 threats | Import/render | 27.8 ms | 29.6 ms | 29.6 ms |
| 1,000 threats | Edit (100 measurements) | 14.4 ms | 18.9 ms | 20.3 ms |
| 1,000 threats | Save | 10.5 ms | 11.3 ms | 13.0 ms |
| 1,000 threats | Reopen | 41.4 ms | 45.0 ms | 45.3 ms |
| 5,000 threats | Open search | 7.4 ms | 8.7 ms | 8.7 ms |
| 5,000 threats | Context query | 31.0 ms | 33.4 ms | 33.8 ms |

On 2026-11-18, a local Chrome pilot imported the 1,000-threat fixture through **Import project**. It opened **Risk register** and **Review draft** six times at a 1,440 px viewport, timing each switch from the click through two animation frames. After one warm-up, median times across five openings fell from 247 ms to 21 ms for assessments and from 152 ms to 31 ms for findings. Each screen now renders up to 100 of the 2,000 assessment rows or 2,250 findings. These measurements cover the local development build. Search, review counts and exports use all matching records across pages.

## Regression gates and remaining evidence

`scripts/performance-budgets.mjs` defines broad shared-runner ceilings: core medians 150–600 ms depending on operation; browser p95 import/mount/save/reopen 1,500 ms, edits 500 ms, search open/query 500 ms, and at most 200 rendered options in every trial. Browser gates recompute summaries from raw trials and reject incomplete sampling, invalid values, inconsistent summaries and slow p95 even when the median is fast. The maximum is recorded for inspection, not gated. These are coarse regression gates, not UX targets. The local engineering target for the 5,000-threat core context query was below 50 ms: the baseline failed and the optimized implementation passed.

Follow-up acceptance requires native macOS/Windows runtime measurements, release startup and filesystem persistence, lower-spec hardware, and representative real projects (including unusually deep/long records and different query patterns). Whole-project cloning and summary work still scale with project size. The current work addresses the measured search bottleneck; it does not establish a universal maximum project size.
