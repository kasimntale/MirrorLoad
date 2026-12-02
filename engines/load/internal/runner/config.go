package runner

import (
	"errors"
	"fmt"
)

type Resources struct {
	CPUs          int `json:"cpus"`
	TotalMiB      int `json:"totalMiB"`
	AvailableMiB  int `json:"availableMiB"`
	CPUPercent    int `json:"cpuPercent"`
	MemoryPercent int `json:"memoryPercent"`
	ReserveMiB    int `json:"reserveMiB"`
}
type Config struct {
	RampUpMs         int       `json:"rampUpMs,omitempty"`
	ResourceFeedback bool      `json:"resourceFeedback,omitempty"`
	Target           string    `json:"target"`
	Mode             string    `json:"mode"`
	Users            int       `json:"users"`
	DurationSeconds  int       `json:"durationSeconds"`
	PaceMinMs        int       `json:"paceMinMs"`
	PaceMaxMs        int       `json:"paceMaxMs"`
	TimeoutMs        int       `json:"timeoutMs"`
	MaxRPS           int       `json:"maxRps"`
	Navigation       string    `json:"navigation"`
	MaxNavigations   int       `json:"maxNavigations"`
	Profile          string    `json:"profile"`
	Resources        Resources `json:"resources"`
}
type Admission struct {
	MaxUsers int `json:"maxUsers"`
	InFlight int `json:"inFlight"`
}

func (c Config) Validate(s Scope) (Admission, error) {
	fail := func() (Admission, error) {
		return Admission{}, errors.New("invalid configuration or resource budget; check users, duration, pacing, timeout, rate and authorized scope")
	}
	if e := s.Validate(); e != nil {
		return Admission{}, e
	}
	if c.RampUpMs != 0 && (c.RampUpMs < 50 || c.RampUpMs > 60000) {
		return fail()
	}
	u, e := Normalize(c.Target, nil)
	if e != nil || !s.Allows(u) {
		return Admission{}, errors.New("starting URL is outside authorized scope")
	}
	if c.Mode != "independent" || c.Users < 1 || c.Users > s.MaxUsers || c.DurationSeconds < 1 || c.DurationSeconds > 1800 || c.PaceMinMs < 10 || c.PaceMaxMs < c.PaceMinMs || c.PaceMaxMs > 60000 || c.TimeoutMs < 50 || c.TimeoutMs > 30000 || c.MaxRPS < 1 || c.MaxRPS > s.MaxRPS || c.MaxNavigations < 1 || c.MaxNavigations > 10000 || (c.Navigation != "start" && c.Navigation != "discover") {
		return fail()
	}
	if c.Profile != "eco" && c.Profile != "balanced" && c.Profile != "performance" && c.Profile != "custom" {
		return fail()
	}
	r := c.Resources
	if r.TotalMiB > int(^uint(0)>>1)/100 {
		return fail()
	}
	if r.CPUs < 1 || r.CPUs > 4096 || r.TotalMiB < 1 || r.AvailableMiB < 1 || r.AvailableMiB > r.TotalMiB || r.CPUPercent < 10 || r.CPUPercent > 90 || r.MemoryPercent < 10 || r.MemoryPercent > 70 || r.ReserveMiB < 256 || r.ReserveMiB > 65536 {
		return fail()
	}
	memory := min(r.TotalMiB*r.MemoryPercent/100, r.AvailableMiB-r.ReserveMiB)
	// Resident, mostly waiting sessions are memory-budgeted. CPU limits work in
	// flight, not logical user count; measured native pressure pauses admission.
	// Retain the conservative 2 MiB/session allowance, not a capacity promise.
	capacity := max(0, memory/2)
	if c.Users > capacity {
		return Admission{}, fmt.Errorf("requested %d HTTP users exceed the current memory/profile budget of %d; lower users or adjust Settings", c.Users, capacity)
	}
	return Admission{MaxUsers: capacity, InFlight: min(c.Users, max(1, r.CPUs*r.CPUPercent*4/100))}, nil
}
