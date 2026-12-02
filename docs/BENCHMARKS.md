# Benchmark protocol

## Phase 6 conservative reporting observation

On November 8, six alternating reporting-off/on trials used fresh local fixtures,
five HTTP sessions, 20 RPS ceiling and 20 requests/session. Every trial reconciled
100 requests. Reporting-on cumulative RPS: 19.802, 20, 20; off: 19.992, 20, 19.996.
Observed polling-to-terminal times: on 5,201.6/5,005.9/5,053.9 ms, off
5,250.0/5,102.8/5,101.0 ms. Polling time is not engine latency or a speed improvement.
Evidence: `artifacts/report-integration/1794136487759/result.json`.

This bounded correctness/overhead screen does not establish CPU/memory overhead
or behavior at maximum capacity. An earlier run overlapped builds and timed out;
it is excluded. A duration-boundary attempt had one dispatch cancelled before
fixture receipt, so the comparable scenario uses natural fixed-count completion.
Phase 5 sustained evidence below remains unchanged. No large benchmark was rerun.

**Phase 5 local verification is complete. Highest verified sustained concurrency:
500 HTTP sessions.** Diagnostic results are distinguished from sustained
measurements. See [the performance guide](PHASE-5-IMPLEMENTATION.md).

## Initial diagnostic - 2026-11-05

Windows 10 x64, four logical CPUs, 8,067 MiB RAM; Custom CPU 90%, memory 30%,
reserve 768 MiB, measured available memory. Owned loopback `/a`, 100 RPS ceiling,
50 ms ramp, 250-500 ms pacing, approximately 20 seconds after ramp, one run per tier.
Engine and fixture share a process. Counts include ramp and Stop.

| Requested | Admitted / peak active | Requests / fixture | RPS | Mean ms / p95 upper ms | Stop ms | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 10 / 10 | 547 / 547 | 25.97 | 0.886 / 4 | 0.512 | Passed; one cancellation |
| 50 | 50 / 50 | 2,203 / 2,203 | 95.57 | 0.615 / 4 | 0.193 | Passed |
| 100 | 100 / 100 | 2,354 / 2,354 | 93.99 | 0.700 / 4 | 1.158 | Passed |
| 250 | 0 / 0 | 0 / 0 | N/A | N/A | N/A | Hardware/profile rejection |
| 500 | Not attempted | N/A | N/A | N/A | N/A | Stopped after rejection |
| 1,000 | Not attempted | N/A | N/A | N/A | N/A | Stopped after rejection |

Zero failed requests, zero isolation errors and no activity after Stop. Peak combined
Go heap was 3.60 MB, runtime Sys 17.88 MB and goroutines 116 at 100 users; these
include the fixture and are not private bytes or RSS. Evidence is in
`artifacts/performance/1793871355671/`. This initial diagnostic did not establish
sustained capacity; the later sustained qualification is recorded below.

## After admission-policy refinement: diagnostic

Same host, loopback workload, rate ceiling, pacing and ramp; fresh available-memory
measurements. Evidence: `artifacts/performance/1793895454098/`. One 20-second
post-ramp interval per tier, not a sustained-capacity claim.

| Requested | Admitted / peak active | Requests / fixture | RPS | Mean ms | p50 / p95 / p99 upper ms | Stop ms |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 10 / 10 | 550 / 550 | 26.16 | 1.913 | 1 / 4 / 64 | 0 (timer resolution) |
| 50 | 50 / 50 | 2,149 / 2,149 | 93.29 | 0.533 | 1 / 4 / 8 | 0.550 |
| 100 | 100 / 100 | 2,306 / 2,306 | 92.07 | 0.703 | 1 / 4 / 16 | 1.779 |
| 250 | 250 / 250 | 3,180 / 3,180 | 96.27 | 0.532 | 1 / 4 / 8 | 1.138 |
| 500 | 500 / 500 | 4,297 / 4,297 | 95.41 | 0.472 | 1 / 2 / 8 | 2.275 |
| 1,000 | 0 / 0 | 0 / 0 | N/A | N/A | N/A | Fresh memory admission rejected |

All completed requests succeeded; zero HTTP errors, network failures, timeouts,
body failures, isolation errors or cancellations. Traffic was quiet after Stop.
Peak combined heap at 500 was 8,078,280 bytes, runtime Sys 30,460,152 bytes and
511 goroutines. Measured durations including ramp were 21.024, 23.036, 25.046,
33.032 and 45.038 seconds. Per-tier process CPU/private/RSS cannot be retrospectively
aligned precisely in this older artifact; the sustained harness adds timestamps.

An intervening run (`1793873771832`) passed through 250 but had a 7,333-second
host-sampling gap during 500 and eventually timed out. Its 500 tier is invalid,
not evidence of capacity or a memory leak. The harness now cancels on a five-second
sampling gap. The cause of that host interruption was not established.

Private beta objective: sustain 500–1,000 lightweight sessions on measured capable
hardware. Long-term objective: 2,000+. Never infer capacity from configured users
or this development machine. Browser contexts have a separate budget and benchmark.

## Controlled experiment

1. Use a local instrumented target initially; no public websites. Record authorization,
   fixture version/response behavior, commit, dependency versions, OS/architecture,
   CPUs, RAM, available memory/disk, power mode and concurrent background load.
2. Specify homepage, approved navigation or workflow workload, response sizes,
   protocol/TLS, pacing distribution/seed, timeouts, connection limits, requested
   users, request-rate ceiling, profile and adaptive thresholds. Closed-loop
   sessions wait for completion plus pacing; this is not a fixed arrival-rate model.
3. Establish idle baseline for 60 seconds. Ramp gradually, warm for 30 seconds,
   measure steady state for 180 seconds, then stop/cool down for 30 seconds.
   Repeat each attempted tier three times; retain variation, not just best runs.
4. Attempt 10, 50, 100, 250, 500 and 1,000 users in order. An unsafe tier is skipped
   with measured reason, never marked passed. Do not disable safeguards to reach it.
5. Capture actual active sessions and in-flight requests over time; min/median/max,
   time at requested level, dispatch/terminal rates, failures/cancellations/statuses,
   p50/p95/p99 plus sample count, bytes, process-tree CPU/RSS, host pressure, Go heap,
   goroutines, handles/descriptors, queue depths/drops, and stop-to-quiescence latency.
6. Reconcile generator attempts with fixture ledger, accounting explicitly for
   redirects and connections canceled before the target receives a request. Separate
   generator bottlenecks from target saturation. Co-located target CPU/memory is
   measured independently and not attributed to the generator.

## Sustained qualification

Final evidence: `artifacts/performance/1793984568826/`, November 6. Same Windows
host, Custom 90% CPU/30% memory, 768 MiB reserve, 100 RPS ceiling, 50 ms ramp and
250-500 ms pacing. One complete progressive sustained run, plus earlier diagnostic
and native repeats. The preferred three complete sustained repetitions were not
performed; these results do not establish statistical variation or maximum capacity.

| Requested | Admitted / peak active | Duration s | Successes / fixture requests | RPS | Mean ms | p50 / p95 / p99 upper ms | Stop ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 10 / 10 | 211.306 | 5,591 / 5,591 | 26.46 | 0.542 | 1 / 2 / 8 | 0 (timer resolution) |
| 50 | 50 / 50 | 213.565 | 20,854 / 20,854 | 97.65 | 0.452 | 1 / 4 / 8 | 0.563 |
| 100 | 100 / 100 | 216.887 | 20,504 / 20,504 | 94.54 | 0.669 | 1 / 4 / 16 | 1.507 |
| 250 | 250 / 250 | 224.175 | 20,842 / 20,842 | 92.97 | 0.773 | 1 / 4 / 16 | 3.052 |
| 500 | 500 / 500 | 236.511 | 23,157 / 23,157 | 97.91 | 0.433 | 1 / 2 / 8 | 2.088 |
| 1,000 | 0 / 0 | Not run | 0 / 0 | N/A | N/A | N/A | Admission rejected |

At each admitted tier, every steady sample had the requested active count (181,
181, 181, 180 and 181 samples). All terminal requests were successful responses:
zero HTTP errors, network failures, timeouts, body failures or cancellations.
Fixture status-200 counts equalled the request totals, with zero aborted responses,
write failures or isolation errors. Stop left zero active users/in-flight requests
and no later fixture traffic. The 1,000-user request was rejected because fresh
memory/profile admission allowed 799 users. This conservative policy result is not
proof of an absolute hardware limit. No 1,000-user traffic result is claimed.

| Users | Peak sampled CPU % | Peak private MB | Peak working set MB | Peak Go heap MB / Sys MB | Peak goroutines | Process samples |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 0.72 | 55.43 | 16.40 | 3.34 / 13.68 | 20 | 34 |
| 50 | 1.57 | 56.59 | 18.08 | 3.59 / 17.88 | 67 | 36 |
| 100 | 2.21 | 58.02 | 19.62 | 3.62 / 17.88 | 120 | 35 |
| 250 | 2.26 | 62.95 | 24.66 | 5.11 / 22.07 | 273 | 35 |
| 500 | 1.97 | 72.14 | 33.79 | 8.55 / 30.46 | 511 | 39 |

Process samples use creation-time-validated ownership, approximately five seconds
plus collection scheduling/overhead. Go heap/Sys and goroutines are sampled each
second. Minimum host available memory across 1,268 samples was 921 MiB, above the
768 MiB reserve; no pressure/timing stop was triggered. Source/tooling SHA-256 values
and build conditions are preserved with the raw artifact. Engine and fixture share
hardware and a process; the table does not establish independently hosted capacity.

The earlier sustained attempt (`1793958787828`) passed 10 and 50 but stopped while
publishing a resource sample before the next tier. Its 10/50 counts were 5,599 and
21,081, both exact and successful. No low-memory or sampling-gap condition occurred.
The corrected harness records stop reasons and retries transient Windows file
sharing failures for at most 200 ms before failing closed. The final full run passed.

Sustained run counters, RPS and request-latency summaries include ramp and warm-up;
the 95% active-session gate applies specifically to the subsequent 180-second
steady window. Latency measures request execution, excluding time waiting for a
rate/concurrency slot. Sampling CPU peaks is not the same as observing every CPU
spike. Engine/fixture counters and Go memory are collected in one process; their
individual CPU/private-byte shares cannot be separated by this harness.

## Desktop baseline with corrected ownership - 2026-11-06

Evidence: `artifacts/performance/browser-1793984189839/`. Windows 10 x64 debug
desktop, same four-logical-CPU/8,067 MiB host, Balanced power plan. Three 60-second
idle windows; 18 process samples each, two-second delay plus collection overhead.
CPU is normalized to all four logical processors using actual sample timestamps.

| Launch state | Ready ms | Shutdown ms | Average / peak sampled CPU % | Peak private MB | Peak summed working set MB |
| --- | --- | --- | --- | --- | --- |
| New benchmark profile, process cold | 3,768.6 | 213.1 | 0.094 / 0.906 | 226.21 | 385.25 |
| Warm profile | 4,170.5 | 125.9 | 0.166 / 1.610 | 220.37 | 377.15 |
| Warm profile | 3,164.5 | 158.3 | 0.334 / 2.428 | 217.41 | 381.44 |

MB here means decimal bytes/1,000,000, unlike the MiB admission budgets. No reboot
or OS cache flush was performed. These are repeated baselines, not a demonstrated
startup optimization. The Phase 3/4 historical startup figures are not comparable.
No matching sampled process identities remained after the three shutdowns.

In the second cycle, component peaks were: Tauri host 8.90 MB private/31.11 MB
working set; coordinator 47.70/8.43 MB; WebView2 150.50/312.83 MB; console helpers
13.27/24.78 MB. Component peaks need not coincide. Working sets can double-count
shared pages; private bytes are committed private memory, not unique resident RAM.
The UI reports application-tree resident memory, not these private-byte counters.

The earlier `browser-1793960310672` CPU/memory totals are invalid because reused
parent PIDs included unrelated processes. The sampler and native telemetry now
check creation chronology. Its timing results were not affected. The still-earlier
`browser-1793872950803` shutdown timing included a destroyed-CDP reply timeout and
is invalid; readiness and memory observations were separate. Neither invalid
measurement is used as a claimed improvement.

## Native responsiveness and browser lifecycle

With the final native accounting fix, 500 actual HTTP sessions produced 3,908
fixture requests, zero request failures, 100.1 ms Stop and a maximum observed UI
roundtrip of 26.35 ms over 15 one-second checks. Native application-tree samples
were 403-428 MiB resident. This short native check is not a sustained-capacity run.
Earlier 100/500 checks passed too; the final result supersedes their timing summary.

The separate recorder and mirror measurements, component interpretation and
context timings are in [the performance guide](PHASE-5-IMPLEMENTATION.md#browser-measurements-and-cleanup).
One master plus two workers is the highest browser configuration exercised here,
not a maximum hardware capacity claim. Browser contexts are not HTTP sessions.

## Proposed capacity acceptance

A tier passes only if the requested sessions are active for at least 95% of the
steady interval, actual concurrency is reported, configured rate ceilings hold,
fixture/counter reconciliation succeeds, no scope leak or crash occurs, and memory
and queues remain within the recorded profile budgets. For a healthy deterministic
fixture, unexpected attempt failures must be below 1%; deliberate injected failures
belong in separate robustness runs. Adaptive reductions mean the configured tier
was not sustained, even when the application remains stable.

Cancellation target: no new admission after stop is observed, quiescence within
5 seconds, forced child cleanup by 10 seconds. UI target: stop control remains
usable and snapshots render within one second under the benchmark workload.
Record idle and post-run resource baselines; repeat cycles and investigate monotonic
retained-memory/goroutine/handle growth. Heap/RSS retention alone is not proof of a leak.
These initial thresholds are reviewable acceptance goals, not measured promises.

Do not set a universal latency SLO for arbitrary targets. Measure generator overhead
with a fast controlled fixture and separate queue delay from network duration.
Document histogram bounds/precision and timeout omissions. Closed-loop measurements
can underrepresent latency during stalls; disclose coordinated-omission limitations.

Phase 5 stores sanitized raw samples, metadata and summaries under a dedicated
benchmark-results location with retention limits, alongside the exact invocation.
Large traces remain release/CI artifacts. Publish failed and skipped runs too.
Browser and hybrid runs separately record browser revisions, contexts, page count,
master inclusion and subresource traffic so totals cannot be mistaken for HTTP users.
