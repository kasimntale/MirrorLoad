package runner

import (
	"context"
	"errors"
	"math"
	"time"
)

// Host measurements are supplied by the native adapter, never inferred from
// configured users. CPU is normalized across logical processors.
type ResourceSample struct {
	AvailableMiB   int     `json:"availableMiB"`
	ApplicationMiB int     `json:"applicationMiB"`
	CPUPercent     float64 `json:"cpuPercent"`
}

func (r *Run) Observe(sample ResourceSample) error {
	if sample.AvailableMiB < 0 || sample.AvailableMiB > r.config.Resources.TotalMiB || sample.ApplicationMiB < 0 || math.IsNaN(sample.CPUPercent) || math.IsInf(sample.CPUPercent, 0) || sample.CPUPercent < 0 || sample.CPUPercent > 100 {
		return errors.New("invalid resource measurement")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.snapshot.State == "completed" || r.snapshot.State == "cancelled" {
		return nil
	}
	r.observed = time.Now()
	r.snapshot.Resources = &sample
	reserve := r.config.Resources.ReserveMiB
	memoryBudget := r.config.Resources.TotalMiB * r.config.Resources.MemoryPercent / 100
	if sample.AvailableMiB < reserve {
		r.snapshot.ResourceWarning = "Available memory fell below the configured reserve; execution cancelled"
		if r.cancel != nil {
			r.cancel()
		}
	} else if sample.AvailableMiB < reserve+128 || sample.ApplicationMiB > memoryBudget || sample.CPUPercent > float64(r.config.Resources.CPUPercent) {
		r.pressureSamples++
		r.recoverySamples = 0
		if r.pressureSamples >= 2 {
			r.snapshot.AdmissionPaused = true
			cause := "CPU budget"
			if sample.AvailableMiB < reserve+128 {
				cause = "available memory headroom"
			} else if sample.ApplicationMiB > memoryBudget {
				cause = "application memory budget"
			}
			r.snapshot.ResourceWarning = "Resource pressure (" + cause + "): new admissions paused; request dispatch reduced to at most half the configured rate"
		}
	} else {
		r.pressureSamples = 0
		if sample.AvailableMiB >= reserve+256 && sample.ApplicationMiB <= memoryBudget*8/10 && sample.CPUPercent < float64(r.config.Resources.CPUPercent)*.8 {
			r.recoverySamples++
			if r.recoverySamples >= 3 {
				r.snapshot.AdmissionPaused = false
				r.snapshot.ResourceWarning = ""
				r.pressureNext = time.Time{}
			}
		} else {
			r.recoverySamples = 0
		}
	}
	r.signal()
	return nil
}

// A single shared admission clock reduces dispatch under pressure; per-user
// sleeps would not bound aggregate traffic when many sessions are resident.
func (r *Run) rateReady(ctx context.Context, ticks <-chan time.Time) bool {
	for {
		select {
		case <-ctx.Done():
			return false
		case <-ticks:
		}
		if ctx.Err() != nil {
			return false
		}
		r.mu.Lock()
		now := time.Now()
		if r.snapshot.AdmissionPaused && now.Before(r.pressureNext) {
			r.mu.Unlock()
			continue
		}
		if r.snapshot.AdmissionPaused {
			r.pressureNext = now.Add(2 * time.Second / time.Duration(r.config.MaxRPS))
		}
		r.mu.Unlock()
		return true
	}
}

func (r *Run) resourceWatch(ctx context.Context) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			r.mu.Lock()
			if time.Since(r.observed) > 10*time.Second {
				r.snapshot.ResourceWarning = "Native resource telemetry expired; execution cancelled"
				r.cancel()
				r.signal()
				r.mu.Unlock()
				return
			}
			r.mu.Unlock()
		}
	}
}

func (r *Run) admissionReady(ctx context.Context) bool {
	for ctx.Err() == nil {
		r.mu.Lock()
		paused := r.snapshot.AdmissionPaused
		r.mu.Unlock()
		if !paused {
			return true
		}
		if !wait(ctx, 100*time.Millisecond) {
			return false
		}
	}
	return false
}
