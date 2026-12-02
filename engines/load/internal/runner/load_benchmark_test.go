package runner

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"runtime"
	"strconv"
	"testing"
	"time"

	"mirrorload.local/coordinator/internal/fixture"
)

// Opt-in, owned-loopback-only diagnostic. The invoking harness supplies measured
// host resources; admission, pacing and authorization remain production rules.
func TestLocalPerformance(t *testing.T) {
	if os.Getenv("MIRRORLOAD_BENCHMARK") != "local-fixture-only" {
		t.Skip("explicit local benchmark opt-in required")
	}
	fmt.Printf("BENCHMARK_PID %d\n", os.Getpid())
	var resources Resources
	if err := json.Unmarshal([]byte(os.Getenv("MIRRORLOAD_BENCHMARK_RESOURCES")), &resources); err != nil {
		t.Fatal(err)
	}
	seconds, err := strconv.Atoi(os.Getenv("MIRRORLOAD_BENCHMARK_SECONDS"))
	if err != nil || seconds < 15 || seconds > 240 {
		t.Fatal("benchmark duration must be 15-240 seconds")
	}
	warmup := time.Duration(0)
	if seconds >= 180 {
		warmup = 30 * time.Second
	}
	for _, users := range []int{10, 50, 100, 250, 500, 1000} {
		if _, err := os.Stat(os.Getenv("MIRRORLOAD_BENCHMARK_STOP")); err == nil {
			t.Fatal("host pressure or operator Stop; no new tier admitted")
		}
		fresh, err := os.ReadFile(os.Getenv("MIRRORLOAD_BENCHMARK_RESOURCE_FILE"))
		if err != nil {
			t.Fatal("fresh resource measurement unavailable", err)
		}
		if err = json.Unmarshal(fresh, &resources); err != nil {
			t.Fatal(err)
		}
		f, err := fixture.Start()
		if err != nil {
			t.Fatal(err)
		}
		c, scope := configuration(f.URL, users)
		scope.MaxUsers = 1000 // Explicit grant only to this test-owned listener.
		c.Resources = resources
		c.Profile = "custom"
		c.Target = f.URL + "/a" // Stable response; no cumulative cookie-update exhaustion.
		c.Navigation = "start"
		c.DurationSeconds = seconds + 120
		c.PaceMinMs, c.PaceMaxMs = 250, 500
		c.MaxNavigations = 10000
		r, err := New(c, scope, true)
		if err != nil {
			f.Close()
			t.Logf("TIER_REJECTED requested=%d reason=%q; higher tiers not attempted", users, err)
			break
		}
		ctx, cancel := context.WithTimeout(context.Background(), time.Duration(seconds+125)*time.Second)
		startedAt := time.Now().UnixMilli()
		if err := r.Start(ctx); err != nil {
			cancel()
			f.Close()
			t.Fatal(err)
		}
		var peakHeap, peakSys uint64
		peakGoroutines, steadySamples, fullSamples := 0, 0, 0
		deadline := time.Now().Add(time.Duration(seconds)*time.Second + time.Duration(users)*50*time.Millisecond + warmup)
		var steadyAt time.Time
		lastSample := time.Now().UnixMilli()
		for time.Now().Before(deadline) {
			time.Sleep(time.Second)
			now := time.Now().UnixMilli()
			if now-lastSample > 5000 || now < lastSample {
				r.Stop()
				cancel()
				f.Close()
				t.Fatal("timing interruption invalidated measurement; workload cancelled")
			}
			lastSample = now
			if _, err := os.Stat(os.Getenv("MIRRORLOAD_BENCHMARK_STOP")); err == nil {
				r.Stop()
				cancel()
				f.Close()
				t.Fatal("host pressure or operator Stop; workload cancelled")
			}
			s := r.Snapshot(0)
			var m runtime.MemStats
			runtime.ReadMemStats(&m)
			peakHeap, peakSys = max(peakHeap, m.HeapAlloc), max(peakSys, m.Sys)
			peakGoroutines = max(peakGoroutines, runtime.NumGoroutine())
			if s.Started == users && steadyAt.IsZero() {
				steadyAt = time.Now().Add(warmup)
				deadline = steadyAt.Add(time.Duration(seconds) * time.Second)
			}
			if !steadyAt.IsZero() && !time.Now().Before(steadyAt) {
				steadySamples++
				if s.Active == users {
					fullSamples++
				}
			}
			if s.Metrics.Failed > 0 || s.FailedUsers > 0 {
				r.Stop()
				cancel()
				f.Close()
				t.Fatalf("tier %d unstable: %+v", users, s.Metrics)
			}
		}
		beforeStop := r.Snapshot(0)
		began := time.Now()
		r.Stop()
		stopMs := time.Since(began).Seconds() * 1000
		cancel()
		final := r.Snapshot(0)
		observed := f.Snapshot()
		time.Sleep(250 * time.Millisecond)
		quiet := f.Snapshot().Requests == observed.Requests
		observed = f.Snapshot()
		f.Close()
		result := map[string]any{"requested": users, "admitted": final.Started, "peakActive": final.PeakActive, "durationMs": final.ElapsedMs, "rateLimit": c.MaxRPS, "metrics": final.Metrics, "steadySamples": steadySamples, "fullSamples": fullSamples, "stopMs": stopMs, "quietAfterStop": quiet, "fixtureRequests": observed.Requests, "fixtureSessions": len(observed.Sessions), "isolationErrors": observed.IsolationErrors, "peakCombinedGoHeapBytes": peakHeap, "peakCombinedGoSysBytes": peakSys, "peakCombinedGoroutines": peakGoroutines, "activeBeforeStop": beforeStop.Active, "activeAfterStop": final.Active}
		result["startedAt"], result["endedAt"], result["resources"] = startedAt, time.Now().UnixMilli(), resources
		result["warmupSeconds"], result["steadySeconds"], result["steadyStartedAt"] = warmup.Seconds(), seconds, steadyAt.UnixMilli()
		result["fixtureStatuses"], result["fixtureAbortedResponses"], result["fixtureWriteFailures"] = observed.Statuses, observed.AbortedResponses, observed.WriteFailures
		encoded, _ := json.Marshal(result)
		fmt.Println("BENCHMARK_RESULT " + string(encoded))
		if final.Metrics.Cancelled == 0 && (observed.Statuses[200] != observed.Requests || observed.WriteFailures != 0 || observed.AbortedResponses != 0) {
			t.Fatal("fixture response status reconciliation failed")
		}
		if final.Active != 0 || final.Metrics.InFlight != 0 || !quiet || stopMs > 5000 || final.Metrics.Total != final.Metrics.Success+final.Metrics.Failed+final.Metrics.Cancelled || observed.Requests > final.Metrics.Total || final.Metrics.Total-observed.Requests > final.Metrics.Cancelled || observed.IsolationErrors != 0 || len(observed.Sessions) != users || steadySamples == 0 || float64(fullSamples)/float64(steadySamples) < .95 {
			t.Fatal("tier failed reconciliation, cleanup or active-session gate; no higher tier attempted")
		}
		for cooling := time.Duration(0); cooling < warmup; cooling += time.Second {
			time.Sleep(time.Second)
			if _, err := os.Stat(os.Getenv("MIRRORLOAD_BENCHMARK_STOP")); err == nil {
				t.Fatal("benchmark stopped during cooldown")
			}
		}
	}
}
