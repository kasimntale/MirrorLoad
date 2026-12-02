# Phase 5: Performance optimization

Status: completed locally on 2026-11-06, subject to the limitations below. Phase 5 was explicitly
authorized on 2026-11-05, superseding the earlier Phase 4 stop instruction.
Phases 6 and 7, geographic routing, cloud services and release work remain excluded.

## Measurement conditions

Windows 10 10.0.19045 x64, Intel Core i5-5300U, four logical processors,
8,067 MiB OS-visible RAM. Available RAM is sampled for each experiment, not inferred
from installed capacity. Native builds are debug builds; Go uses its normal
optimized compiler settings. The fixture and generator share this laptop.
Background applications and OS caches are not controlled. No reboot-cold startup
or independently hosted target capacity is claimed.
The host power scheme was Balanced. Node 24.15.0, Go 1.27.3, Rust 1.99.1,
Playwright Core 1.64.1 and installed Edge 156.0.4314.58 were used. No browser,
runtime or system dependency was installed for Phase 5.
The system drive measured 499.50 GB total and 127.08 GB free during verification;
this is a recorded condition, not an implemented storage-pressure controller.

The Phase 3/4 startup and process-tree observations used different contexts,
browser patches and cache conditions. They are not before/after benchmarks.

## Reproducible tools

- `node scripts/http-benchmark.mjs 20`: progressive diagnostic at 10, 50, 100,
  250, 500 and 1,000 requested sessions. Uses the owned ephemeral loopback fixture,
  exact approved paths, 100 RPS ceiling, 50 ms startup interval, 250-500 ms pacing,
  768 MiB host reserve, production admission and cancellation. Stops at the first
  rejected/failed tier. Ctrl+C requests engine Stop through a benchmark-only marker.
- `node scripts/http-benchmark.mjs 180`: 30 seconds warm-up after full admission,
  180 seconds steady measurement, then Stop and 30 seconds cooldown per tier.
  At least 95% of steady samples must have the requested active count. A sampling
  gap over five seconds invalidates the run and requests Stop.
- `node scripts/browser-benchmark.mjs record 1`: three recorder cycles, five
  process-tree samples per cycle, genuine Chromium and actual cleanup assertions.
- `node scripts/browser-benchmark.mjs mirror 1` (then `mirror 2` only with headroom):
  separate master/worker measurements. Browser counts are never HTTP user counts.
- `node scripts/browser-benchmark.mjs desktop`: three native launches using a new
  benchmark profile followed by warm-profile launches; 60-second idle windows.
- `node scripts/native-http-performance.mjs 500`: native UI, real resource
  feedback, achieved users, repeated UI response checks and emergency Stop.
- `node scripts/summarize-performance.mjs`: summarize local measurement artifacts;
  this is a developer tool, not a product reporting/export feature.

Evidence goes to ignored `artifacts/performance/`. Windows measurement uses a
read-only, process-scoped PowerShell helper, without changing machine policy.
Samples contain process IDs/names, private bytes, working set and cumulative CPU
seconds; no command lines, credentials, browser profiles or personal paths.
Summed working set may count shared pages repeatedly. Private bytes are reported
separately. CPU percentages must use counter deltas divided by actual elapsed
time and logical CPU count; cumulative CPU seconds are not percentages.

The November 6 desktop artifact `browser-1793960310672` exposed reused parent
PIDs: two cycles incorrectly included unrelated system/OneDrive processes. Its
memory and CPU totals are invalidated; readiness and process-exit timings remain
valid. Native traversal and the PowerShell sampler now check creation chronology,
and browser CPU sampling rechecks root identity. Earlier browser samples contained
only expected browser components but predate this stronger ownership check; no
percentage improvement in physical RAM is inferred from summed working sets.
CPU is sampled, not an instantaneous peak; counters of processes that exit between
samples can be missed. Native sysinfo creation timestamps have second resolution.

HTTP diagnostics also sample Go heap, runtime-reserved memory and goroutine count.
Those include the co-located fixture/test harness and are not process RSS/private
memory. Host headroom is checked every second; crossing the reserve requests Stop.
The bounded fixture ledger tracks actual incoming requests and logical session IDs.
Each tier creates a fresh fixture, resetting its counters. Start-page `/a` avoids
the intentionally bounded cumulative cookie-input quota during long measurements;
cookie isolation and discovery remain separate regression tests.

## Profiling and initial findings

From `engines/load`, use the installed Go toolchain:

```text
go test ./internal/runner -run ^$ -bench BenchmarkLinks -benchmem -count 3
go test ./internal/runner -run ^$ -bench BenchmarkLinks -benchtime 3s -cpuprofile ../../artifacts/cpu.pprof -memprofile ../../artifacts/memory.pprof -o ../../artifacts/runner.test.exe
go tool pprof -top -alloc_space ../../artifacts/runner.test.exe ../../artifacts/memory.pprof
go tool pprof -top ../../artifacts/runner.test.exe ../../artifacts/cpu.pprof
```

Use a native executable suffix on each platform. No profiling HTTP listener is
added to the product. Profiles are local artifacts and are not checked into Git.
Baseline discovery allocated 152,776 bytes/op and 4,119 allocations/op for a
100 KiB tag-heavy page. CPU/allocation profiles identified HTML token processing
and a full body-to-string copy. Borrowing the existing byte buffer and using tag
and attribute accessors measured 38,056 bytes/op and 4,117 allocations/op.
Initial wall-clock runs overlapped other checks and are not comparable speed claims.
The change retains the same scope normalization, first-href handling and link bound.

Quiet reruns of the preserved before/after executables measured 2.340, 2.987 and
3.025 ms/op before, versus 1.535, 1.625 and 1.641 ms/op after. These are discovery
microbenchmarks, not application throughput or arbitrary-site improvements.

Snapshot scans (including a 1,000-entry synthetic state benchmark) and per-change
channels were measured but retained. Synthetic state benchmarks are not evidence
of 1,000 active network users. No unproven transport pooling or cookie sharing was
introduced; existing per-session jars and shared scoped transport remain intact.

## Resource feedback and scheduler

HTTP startup intervals are configurable from 50 to 60,000 ms, retaining the
20-starts/second ceiling and backward-compatible 50 ms default. Request pacing,
authorization limits, per-session deadlines and in-flight bounds remain separate.

Native HTTP runs receive approximately two-second resource samples through an
authenticated, run-ID-bound adapter. The UI cannot supply these measurements.
The sampler uses the existing cross-platform Rust sysinfo dependency and is
independent of UI progress polling. Two consecutive CPU-budget/headroom violations
pause new admissions and reduce aggregate request dispatch to at most half the
configured ceiling. Application process-tree memory above the profile budget also
triggers backpressure. Three healthy samples below 80% of CPU/memory budgets and at
least reserve+256 MiB permit recovery. The UI identifies the limiting resource.
A reserve breach or a ten-second telemetry lease
expiry cancels execution with a visible reason. Stop does not wait for the sampler.
Direct engine test adapters can omit native feedback; this is not native product
behavior or a claim of operating-system telemetry in unit tests.

Resident capacity now uses the conservative 2 MiB/session memory allowance;
CPU budgets constrain in-flight requests and measured admission pressure rather
than an arbitrary resident-session multiplier. The 10/50-session CPU profile
sampled 0.89 CPU-seconds over 5.41 wall-seconds (engine and fixture combined);
mutex delay was below 1 ms. Blocking predominantly represented pacing/rate waits.
Initial 250-user rejection by the old CPU estimate was therefore a policy limit,
not evidence of exhausted hardware. Progressive measurements must requalify the
new policy; authorization, rates, ramp-up and memory reserve are unchanged.
Configured, started/admitted, active and peak-active counts are distinct. The UI
shows the selected profile, admission warning and measured process-tree memory/CPU.
No configured count is silently rewritten. Metrics additionally distinguish fully
read HTTP errors, network failures, timeouts, response-size failures and cancellation.
p50/p95/p99 are power-of-two histogram upper bounds, not exact percentiles.

Default profiles retain Eco 35% CPU/20% memory, Balanced 55%/30%, Performance
75%/50%, and Custom 55%/30%, with 2,048 MiB reserve. Benchmarks explicitly use
Custom 90%/30% and 768 MiB reserve; these are not new product defaults. OS,
architecture, logical CPUs and total/available RAM come from the native adapter.
HTTP resident capacity and CPU-limited requests remain separate from Chromium
allocation estimates. The native application-memory budget includes the owned UI,
coordinator and child tree; it is not all reserved for HTTP workers. Disk space
does not currently influence admission. There is no fixed capacity claim for an
8 GB machine, and no guarantee based solely on total installed RAM.
Coordinator request slots remain CPU-budgeted and notifications remain coalesced;
bounded session pages and UI updates avoid rendering every request. UI/coordinator
headroom is protected by the host reserve and application-tree budget, rather than
assuming their capacity equals the HTTP resident-user or Chromium-context estimate.
There are no independently calibrated UI/coordinator maximum-capacity estimates.

The fixture records requests on arrival, session IDs, attempted response statuses,
aborted unwritten responses and write failures. A request cancelled before arrival
can be counted by the engine but absent at the fixture. A response header status
does not prove its body was read successfully. Successful requests, HTTP failures,
transport failures, timeouts, body failures and cancellations remain distinguishable.
Fixture success is not evidence of completed browser workflows.

## Browser measurements and cleanup

Three recorder cycles before/after removing the unused worker runtime measured
6,502/6,643/6,754 ms versus 3,530/5,327/4,478 ms startup. Peak process-tree private
bytes were 654-662 MB before and 465-481 MB after; contexts fell from two to one
and process count from 24 to 14. Chromium dominated the removed memory. No browser
or Node process is intentionally retained between runs. All measured cycles
returned to the pre-run coordinator/helper process set.

In the first original recorder cycle, component peaks were approximately 401 MB
private/834 MB working set for Chromium, 193/147 MB for Node and 50/11 MB for the
coordinator, with console/identity helpers adding overhead. Peaks need not coincide.
Node/runtime overhead remains; no unmeasured pooling or bundling optimization was
introduced. Active-browser process trees and an idle desktop are different states,
so the older Phase 3/4 1.04/1.23 GB observations do not establish a leak or regression.

Three mirror cycles with one master and one worker measured 4,711-5,593 ms startup,
650-685 MB peak private bytes and 771-817 ms Stop. With one master and two workers,
startup was 5,590-5,675 ms, private bytes 701-726 MB and Stop 862-949 ms. These are
short deterministic lifecycle experiments, not 90-second browser capacity tests.
Ordinary browser session minimums remain unchanged; guided integration separately
exercises 90-second sessions and actual action/DOM assertions.

The later recorder repeat (`browser-1793960518484`) measured actual Chromium
launches at 494-595 ms, context creation at 51-74 ms, and context-close events
207-258 ms after browser shutdown began. Full browser closure took 549-630 ms;
coordinator-observed Stop took 589-702 ms. Context-close event timing is not a
standalone `context.close()` benchmark. Three cycles passed owned-process cleanup.
These timings are not substituted for the earlier paired before/after experiment.

The initial desktop shutdown measurement included a ten-second wait for a CDP
reply after its WebView was destroyed. That number was invalidated. The native
driver now observes the owned host process exit. Repeated browser failure-injection
runs also exposed intermittent forced shutdowns before assertion evidence was
written. Explicit context-first closing did not resolve this and was reverted.
A longer supervisor grace was tested but successful closes stayed below the old
deadline, so that unproven change was also reverted. Final regression results and
remaining limitations are recorded in BENCHMARKS and PROGRESS.

## Verification status

Pre-change checks: Go tests/vet, 22 frontend tests (after sandbox worker-start
timeouts), two browser boundary tests, nine workflow tests and nine Rust tests
passed. Pre-change native Phase 1/2 acceptance passed.

After changes: frontend tests (22), frontend/browser typechecks, browser boundary
tests (2), workflow/SQLite tests (9), Go tests/vet, coordinator smoke/build, frontend
build, Rust tests (10), format/lint and native debug build passed. Native Phase 1/2,
Mirror (two workers) and Guided (one worker) regression passed. Standalone Guided
integration also exercised two workers, 90-second sessions, variables, partial
failure, validation errors and cancellation. Final Mirror regression after the
accounting fix passed 29 real actions and one intentional failure with full cleanup.
Three bounded 50-session start/Stop cycles returned to the baseline two goroutines;
post-GC heap observations were 443,792, 464,136 and 467,016 bytes. This short sequence
is not evidence of an indefinitely stable heap or proof of a leak.

The corrected desktop baseline and native 500-session responsiveness results are
recorded in [BENCHMARKS](BENCHMARKS.md). The final sustained run passed 10, 50, 100,
250 and 500 users, each with a 180-second steady window and exact fixture counters.
At 500, all 23,157 requests succeeded, mean latency was 0.433 ms, p95/p99 histogram
upper bounds were 2/8 ms, and Stop took 2.09 ms. Peak combined engine/fixture memory
was 72.14 MB private, 33.79 MB working set, 8.55 MB Go heap and 511 goroutines.
The 1,000-user tier was rejected by a fresh memory/profile capacity of 799; it was
not executed. Highest verified sustained concurrency is 500 HTTP sessions, not
500 browsers and not an independently hosted capacity maximum.

Only one full sustained repetition was completed; diagnostic and native repeats
provide additional bounded evidence, not the preferred three sustained repetitions.
The fixture shares host resources, background applications are uncontrolled,
latencies omit pacing/rate-queue time, CPU peaks are sampled and working sets may
double-count shared pages. Historical and invalidated measurements are retained
with reasons. Browser failure-injection initially had intermittent forced cleanup;
the final five-scenario suite passed without relaxing the cleanup deadline. Active
coordinator reconnection is not supported; existing restart/error behavior remains.
No indefinite soak, release-build benchmark or reboot-cold measurement is claimed.

Go compile-only checks passed with CGO disabled for `linux/amd64`, `darwin/amd64`
and `darwin/arm64`. The existing CI matrix retains Windows, Linux and macOS jobs,
and now includes workflow tests. No remote CI execution is claimed. Windows Go
race detection was not run because the installed MSVC toolchain does not provide
the GCC-compatible toolchain it requires; no extra compiler was installed.

Windows 11, macOS ARM64/x64 and Linux runtime validation remain unperformed.

Phase 6 Monitoring and Reporting and Phase 7 Private Beta have not begun.
Development is paused pending explicit next-phase authorization.
