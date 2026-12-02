package runner

import (
	"context"
	"math"
	"runtime"
	"testing"
	"time"

	"mirrorload.local/coordinator/internal/fixture"
)

func TestResourcePressureHysteresisAndStop(t *testing.T) {
	c, s := configuration("http://127.0.0.1:12345", 10)
	r, err := New(c, s, true)
	if err != nil {
		t.Fatal(err)
	}
	sample := ResourceSample{AvailableMiB: 1000, CPUPercent: 80}
	for i := 0; i < 2; i++ {
		if err := r.Observe(sample); err != nil {
			t.Fatal(err)
		}
	}
	if !r.Snapshot(0).AdmissionPaused {
		t.Fatal("sustained CPU pressure did not pause admissions")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if r.admissionReady(ctx) {
		t.Fatal("cancelled admission proceeded")
	}
	sample.CPUPercent = 10
	for i := 0; i < 2; i++ {
		_ = r.Observe(sample)
	}
	if !r.Snapshot(0).AdmissionPaused {
		t.Fatal("recovered without hysteresis")
	}
	_ = r.Observe(sample)
	if r.Snapshot(0).AdmissionPaused {
		t.Fatal("did not recover")
	}
	ctx, cancel = context.WithCancel(context.Background())
	defer cancel()
	r.cancel = cancel
	sample.AvailableMiB = c.Resources.ReserveMiB - 1
	_ = r.Observe(sample)
	if ctx.Err() == nil || r.Snapshot(0).ResourceWarning == "" {
		t.Fatal("reserve breach did not cancel and explain")
	}
	if r.Observe(ResourceSample{AvailableMiB: 1000, CPUPercent: math.NaN()}) == nil {
		t.Fatal("invalid sample accepted")
	}
}

func TestTelemetryExpiryCancels(t *testing.T) {
	c, s := configuration("http://127.0.0.1:12345", 1)
	r, _ := New(c, s, true)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	r.cancel = cancel
	r.observed = time.Now().Add(-11 * time.Second)
	go r.resourceWatch(ctx)
	select {
	case <-ctx.Done():
	case <-time.After(2 * time.Second):
		t.Fatal("expired telemetry did not cancel")
	}
}

func TestPressureDispatchClockIsSharedAndCancellable(t *testing.T) {
	c, s := configuration("http://127.0.0.1:12345", 1)
	r, _ := New(c, s, true)
	r.snapshot.AdmissionPaused = true
	ticks := time.NewTicker(5 * time.Millisecond)
	defer ticks.Stop()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	began := time.Now()
	for i := 0; i < 4; i++ {
		if !r.rateReady(ctx, ticks.C) {
			t.Fatal("unexpected cancellation")
		}
	}
	if time.Since(began) < 60*time.Millisecond {
		t.Fatal("pressure dispatched faster than half the 100 RPS ceiling")
	}
	cancel()
	if r.rateReady(ctx, ticks.C) {
		t.Fatal("cancelled rate wait dispatched")
	}
	r.snapshot.AdmissionPaused = false
	_ = r.Observe(ResourceSample{AvailableMiB: 4096, ApplicationMiB: 3000, CPUPercent: 1})
	_ = r.Observe(ResourceSample{AvailableMiB: 4096, ApplicationMiB: 3000, CPUPercent: 1})
	if !r.Snapshot(0).AdmissionPaused {
		t.Fatal("application memory budget not enforced")
	}
}

func TestRampBounds(t *testing.T) {
	c, s := configuration("http://127.0.0.1:12345", 1)
	for _, ramp := range []int{-1, 1, 49, 60001} {
		c.RampUpMs = ramp
		if _, err := New(c, s, true); err == nil {
			t.Fatal("unsafe ramp accepted", ramp)
		}
	}
}

func TestResidentAndRequestBudgetsAreIndependent(t *testing.T) {
	c, s := configuration("http://127.0.0.1:12345", 500)
	s.MaxUsers = 1000
	a, err := c.Validate(s)
	if err != nil || a.MaxUsers < 500 || a.InFlight > c.Resources.CPUs*c.Resources.CPUPercent*4/100 {
		t.Fatal("resident and in-flight budgets coupled", a, err)
	}
	c.Resources.AvailableMiB = c.Resources.ReserveMiB + 999
	if _, err := c.Validate(s); err == nil {
		t.Fatal("insufficient resident memory admitted")
	}
	c.Resources.TotalMiB = int(^uint(0) >> 1)
	if _, err := c.Validate(s); err == nil {
		t.Fatal("overflowing memory telemetry accepted")
	}
}

func TestPressurePausesRealAdmissionsAndStopRemainsPrompt(t *testing.T) {
	f, err := fixture.Start()
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	c, s := configuration(f.URL, 10)
	c.RampUpMs = 100
	c.MaxNavigations = 1000
	r := launch(t, c, s)
	pressure := ResourceSample{AvailableMiB: 1000, CPUPercent: 90}
	_ = r.Observe(pressure)
	_ = r.Observe(pressure)
	time.Sleep(150 * time.Millisecond)
	before := r.Snapshot(0).Started
	time.Sleep(250 * time.Millisecond)
	if r.Snapshot(0).Started != before {
		t.Fatal("new sessions admitted during sustained pressure")
	}
	began := time.Now()
	r.Stop()
	if time.Since(began) > time.Second || r.Snapshot(0).Active != 0 {
		t.Fatal("Stop blocked behind admission backpressure")
	}
}

func TestRepeatedCancellationRetention(t *testing.T) {
	baseline := runtime.NumGoroutine()
	for cycle := 0; cycle < 3; cycle++ {
		func() {
			f, err := fixture.Start()
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			c, s := configuration(f.URL, 50)
			c.Target = f.URL + "/a"
			c.Navigation = "start"
			c.MaxNavigations = 10000
			r, err := New(c, s, true)
			if err != nil {
				t.Fatal(err)
			}
			if err = r.Start(context.Background()); err != nil {
				t.Fatal(err)
			}
			defer r.Stop()
			deadline := time.Now().Add(6 * time.Second)
			for r.Snapshot(0).Started < 50 && time.Now().Before(deadline) {
				time.Sleep(25 * time.Millisecond)
			}
			if r.Snapshot(0).Active != 50 {
				t.Fatal("soak did not reach requested users")
			}
			began := time.Now()
			r.Stop()
			if time.Since(began) > time.Second {
				t.Fatal("slow soak cancellation")
			}
			got := r.Snapshot(0)
			if got.Active != 0 || got.Metrics.InFlight != 0 {
				t.Fatal("unfinished work after Stop")
			}
			before := f.Snapshot().Requests
			time.Sleep(100 * time.Millisecond)
			if f.Snapshot().Requests != before {
				t.Fatal("traffic continued after Stop")
			}
		}()
		time.Sleep(100 * time.Millisecond)
		runtime.GC()
		var memory runtime.MemStats
		runtime.ReadMemStats(&memory)
		t.Logf("cycle=%d retained_heap_bytes=%d goroutines=%d baseline_goroutines=%d", cycle, memory.HeapAlloc, runtime.NumGoroutine(), baseline)
		if runtime.NumGoroutine() > baseline+5 {
			t.Fatal("goroutines retained after closed run and fixture")
		}
	}
}
