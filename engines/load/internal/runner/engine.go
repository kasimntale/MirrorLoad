package runner

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	mathrand "math/rand"
	"mime"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"sync"
	"time"

	"golang.org/x/net/html"
)

const BodyLimit = 256 * 1024

type Session struct {
	ID       string `json:"id"`
	State    string `json:"state"`
	Path     string `json:"path"`
	Requests int    `json:"requests"`
	Error    string `json:"error"`
}
type Metrics struct {
	HTTPErrors      int         `json:"httpErrors"`
	NetworkFailures int         `json:"networkFailures"`
	Timeouts        int         `json:"timeouts"`
	BodyFailures    int         `json:"bodyFailures"`
	P99Ms           float64     `json:"p99Ms"`
	Total           int         `json:"total"`
	Success         int         `json:"success"`
	Failed          int         `json:"failed"`
	Cancelled       int         `json:"cancelled"`
	Status          map[int]int `json:"status"`
	RPS             float64     `json:"rps"`
	AverageMs       float64     `json:"averageMs"`
	P50Ms           float64     `json:"p50Ms"`
	P95Ms           float64     `json:"p95Ms"`
	Samples         int         `json:"samples"`
	InFlight        int         `json:"inFlight"`
	PeakInFlight    int         `json:"peakInFlight"`
}
type Snapshot struct {
	StartedAt       string          `json:"startedAt,omitempty"`
	EndedAt         string          `json:"endedAt,omitempty"`
	Profile         string          `json:"profile"`
	AdmissionPaused bool            `json:"admissionPaused"`
	ResourceWarning string          `json:"resourceWarning"`
	Resources       *ResourceSample `json:"resources,omitempty"`
	ID              string          `json:"id"`
	Sequence        uint64          `json:"sequence"`
	State           string          `json:"state"`
	Configured      int             `json:"configured"`
	Started         int             `json:"started"`
	Active          int             `json:"active"`
	PeakActive      int             `json:"peakActive"`
	Completed       int             `json:"completed"`
	FailedUsers     int             `json:"failedUsers"`
	CancelledUsers  int             `json:"cancelledUsers"`
	ElapsedMs       int64           `json:"elapsedMs"`
	Metrics         Metrics         `json:"metrics"`
	Sessions        []Session       `json:"sessions"`
	SessionOffset   int             `json:"sessionOffset"`
}

type Run struct {
	observed        time.Time
	pressureSamples int
	recoverySamples int
	pressureNext    time.Time
	mu              sync.Mutex
	config          Config
	scope           Scope
	fixture         bool
	admission       Admission
	snapshot        Snapshot
	sessions        []Session
	cancel          context.CancelFunc
	done            chan struct{}
	changed         chan struct{}
	started         time.Time
	ended           time.Time
	sum             float64
	histogram       [18]int // power-of-two millisecond upper bounds, final overflow bucket.
}

func ID() string {
	b := make([]byte, 16)
	if _, e := rand.Read(b); e != nil {
		panic(e)
	}
	return hex.EncodeToString(b)
}
func New(c Config, s Scope, fixture bool) (*Run, error) {
	a, e := c.Validate(s)
	if e != nil {
		return nil, e
	}
	s.Paths = append([]string{}, s.Paths...)
	r := &Run{config: c, scope: s, fixture: fixture, admission: a, done: make(chan struct{}), changed: make(chan struct{}), sessions: make([]Session, c.Users)}
	r.snapshot = Snapshot{ID: ID(), State: "ready", Profile: c.Profile, Configured: c.Users, Metrics: Metrics{Status: map[int]int{}}}
	for i := range r.sessions {
		r.sessions[i] = Session{ID: ID(), State: "pending"}
	}
	return r, nil
}
func (r *Run) signal() { r.snapshot.Sequence++; close(r.changed); r.changed = make(chan struct{}) }
func (r *Run) Start(parent context.Context) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.snapshot.State != "ready" {
		return errors.New("test has already started")
	}
	if time.Now().Unix() >= r.scope.Expires {
		return errors.New("authorization expired")
	}
	ctx, cancel := context.WithDeadline(parent, time.Unix(r.scope.Expires, 0))
	r.cancel = cancel
	r.started = time.Now()
	r.observed = r.started
	r.snapshot.State = "running"
	r.signal()
	go r.execute(ctx)
	if r.config.ResourceFeedback {
		go r.resourceWatch(ctx)
	}
	return nil
}
func (r *Run) Stop() {
	r.mu.Lock()
	if r.cancel == nil {
		if r.snapshot.State == "ready" {
			r.snapshot.State = "cancelled"
			r.ended = time.Now()
			for i := range r.sessions {
				r.sessions[i].State = "cancelled"
			}
			r.signal()
			close(r.done)
		}
		r.mu.Unlock()
		return
	}
	if r.snapshot.State == "running" {
		r.snapshot.State = "stopping"
		r.cancel()
		r.signal()
	}
	done := r.done
	r.mu.Unlock()
	<-done
}
func (r *Run) Wait() { <-r.done }
func (r *Run) Snapshot(offset int) Snapshot {
	r.mu.Lock()
	defer r.mu.Unlock()
	s := r.snapshot
	end := time.Now()
	if !r.ended.IsZero() {
		end = r.ended
		s.EndedAt = r.ended.UTC().Format(time.RFC3339Nano)
	}
	if !r.started.IsZero() {
		s.StartedAt = r.started.UTC().Format(time.RFC3339Nano)
		s.ElapsedMs = end.Sub(r.started).Milliseconds()
	}
	s.Active = 0
	s.Completed = 0
	s.FailedUsers = 0
	s.CancelledUsers = 0
	for _, v := range r.sessions {
		switch v.State {
		case "running":
			s.Active++
		case "completed":
			s.Completed++
		case "failed":
			s.FailedUsers++
		case "cancelled":
			s.CancelledUsers++
		}
	}
	// Actual admission count includes sessions cancelled before their first request.
	s.Started = r.snapshot.Started
	s.Metrics.Status = map[int]int{}
	for k, v := range r.snapshot.Metrics.Status {
		s.Metrics.Status[k] = v
	}
	if s.ElapsedMs > 0 {
		s.Metrics.RPS = float64(s.Metrics.Success+s.Metrics.Failed+s.Metrics.Cancelled) * 1000 / float64(s.ElapsedMs)
	}
	if s.Metrics.Samples > 0 {
		s.Metrics.AverageMs = r.sum / float64(s.Metrics.Samples)
		s.Metrics.P50Ms = r.percentile(.5)
		s.Metrics.P95Ms = r.percentile(.95)
		s.Metrics.P99Ms = r.percentile(.99)
	}
	offset = max(0, min(offset, len(r.sessions)))
	s.SessionOffset = offset
	s.Sessions = append([]Session{}, r.sessions[offset:min(offset+100, len(r.sessions))]...)
	return s
}
func (r *Run) percentile(q float64) float64 {
	want := int(math.Ceil(float64(r.snapshot.Metrics.Samples) * q))
	n := 0
	for i, c := range r.histogram {
		n += c
		if n >= want {
			return math.Pow(2, float64(i))
		}
	}
	return 0
}

// One coalesced snapshot per 250ms at most. Long-poll waits for change; no event queue.
func (r *Run) Next(ctx context.Context, seq uint64) Snapshot {
	r.mu.Lock()
	ch := r.changed
	current := r.snapshot.Sequence
	r.mu.Unlock()
	if current <= seq {
		select {
		case <-ch:
		case <-ctx.Done():
		case <-time.After(time.Second):
		}
	}
	wait(ctx, 250*time.Millisecond)
	return r.Snapshot(0)
}
func wait(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return ctx.Err() == nil
	}
}

func (r *Run) execute(ctx context.Context) {
	defer r.cancel()
	transport := Transport(r.scope.Origin, r.fixture, r.admission.InFlight)
	defer transport.CloseIdleConnections()
	gate := make(chan struct{}, r.admission.InFlight)
	// Global paced tokens: no accumulated burst, redirects use the same gate and clock.
	ticks := time.NewTicker(time.Second / time.Duration(r.config.MaxRPS))
	defer ticks.Stop()
	var wg sync.WaitGroup
	ramp := r.config.RampUpMs
	if ramp == 0 {
		ramp = 50
	}
	for i := range r.sessions {
		if ctx.Err() != nil {
			break
		}
		if i > 0 && !wait(ctx, time.Duration(ramp)*time.Millisecond) {
			break
		}
		if !r.admissionReady(ctx) {
			break
		}
		r.mu.Lock()
		if ctx.Err() != nil {
			r.mu.Unlock()
			break
		}
		r.sessions[i].State = "running"
		r.snapshot.Started++
		r.snapshot.Active++
		r.snapshot.PeakActive = max(r.snapshot.PeakActive, r.snapshot.Active)
		r.signal()
		r.mu.Unlock()
		wg.Add(1)
		go func(i int) { defer wg.Done(); r.session(ctx, i, transport, gate, ticks.C) }(i)
	}
	wg.Wait()
	transport.CloseIdleConnections()
	r.mu.Lock()
	defer r.mu.Unlock()
	for i := range r.sessions {
		if r.sessions[i].State == "pending" {
			r.sessions[i].State = "cancelled"
		}
	}
	r.ended = time.Now()
	if ctx.Err() != nil {
		r.snapshot.State = "cancelled"
	} else {
		r.snapshot.State = "completed"
	}
	r.signal()
	close(r.done)
}

// boundedJar caps both cookie count and cumulative input bytes; jars are never shared.
type boundedJar struct {
	http.CookieJar
	count, bytes int
	exceeded     bool
}

func (j *boundedJar) SetCookies(u *url.URL, cs []*http.Cookie) {
	for _, c := range cs {
		n := len(c.String())
		if j.count >= 64 || j.bytes+n > 16384 {
			j.exceeded = true
			return
		}
		j.count++
		j.bytes += n
		j.CookieJar.SetCookies(u, []*http.Cookie{c})
	}
}

func (r *Run) session(parent context.Context, index int, tr *http.Transport, gate chan struct{}, ticks <-chan time.Time) {
	ctx, cancel := context.WithTimeout(parent, time.Duration(r.config.DurationSeconds)*time.Second)
	defer cancel()
	jar, _ := cookiejar.New(nil)
	bounded := &boundedJar{CookieJar: jar}
	client := &http.Client{Transport: tr, Jar: bounded, Timeout: time.Duration(r.config.TimeoutMs) * time.Millisecond, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	current, _ := Normalize(r.config.Target, nil)
	start := current
	random := mathrand.New(mathrand.NewSource(int64(index + 1)))
	failed := false
	defer func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		state := "completed"
		if parent.Err() != nil {
			state = "cancelled"
		} else if failed {
			state = "failed"
		}
		r.sessions[index].State = state
		r.snapshot.Active--
		r.signal()
	}()
	for nav := 0; nav < r.config.MaxNavigations && ctx.Err() == nil; nav++ {
		if nav > 0 && !wait(ctx, time.Duration(r.config.PaceMinMs+random.Intn(r.config.PaceMaxMs-r.config.PaceMinMs+1))*time.Millisecond) {
			return
		}
		var body []byte
		var contentType string
		for hop := 0; hop < 6; hop++ {
			if !r.scope.Allows(current) {
				r.sessionError(index, "scope denied")
				failed = true
				return
			}
			select {
			case gate <- struct{}{}:
			case <-ctx.Done():
				return
			}
			if !r.rateReady(ctx, ticks) {
				<-gate
				return
			}
			if ctx.Err() != nil {
				<-gate
				return
			}
			req, _ := http.NewRequestWithContext(ctx, http.MethodGet, current.String(), nil)
			req.Header.Set("User-Agent", "MirrorLoad/0.2 (authorized HTTP session)")
			// Only the owned fixture receives diagnostic session IDs.
			if r.fixture {
				req.Header.Set("X-MirrorLoad-Session", r.sessions[index].ID)
			}
			r.mu.Lock()
			r.snapshot.Metrics.Total++
			r.snapshot.Metrics.InFlight++
			r.snapshot.Metrics.PeakInFlight = max(r.snapshot.Metrics.PeakInFlight, r.snapshot.Metrics.InFlight)
			r.sessions[index].Requests++
			r.sessions[index].Path = current.Path
			r.mu.Unlock()
			began := time.Now()
			resp, e := client.Do(req)
			status := 0
			body = nil
			if resp != nil {
				status = resp.StatusCode
				body, e = io.ReadAll(io.LimitReader(resp.Body, BodyLimit+1))
				resp.Body.Close()
				contentType = resp.Header.Get("Content-Type")
				if len(body) > BodyLimit {
					e = errors.New("body limit")
				}
			}
			elapsed := time.Since(began).Seconds() * 1000
			r.mu.Lock()
			m := &r.snapshot.Metrics
			m.InFlight--
			if status > 0 {
				m.Status[status]++
			}
			if ctx.Err() != nil {
				m.Cancelled++
			} else if e != nil || status >= 400 {
				m.Failed++
				reason := "network request failed"
				if errors.Is(e, context.DeadlineExceeded) {
					m.Timeouts++
					reason = "request timed out"
				} else if len(body) > BodyLimit {
					m.BodyFailures++
					reason = "response exceeds 256 KiB limit"
				} else if e != nil {
					m.NetworkFailures++
				} else if status >= 400 {
					m.HTTPErrors++
					reason = fmt.Sprintf("HTTP %d response", status)
				}
				r.sessions[index].Error = reason
			} else {
				m.Success++
			}
			if e == nil && ctx.Err() == nil {
				m.Samples++
				r.sum += elapsed
				bucket := min(len(r.histogram)-1, max(0, int(math.Ceil(math.Log2(max(1, elapsed))))))
				r.histogram[bucket]++
			}
			r.signal()
			r.mu.Unlock()
			<-gate
			if ctx.Err() != nil {
				return
			}
			if e != nil || status >= 400 {
				failed = true
				return
			}
			if bounded.exceeded {
				r.sessionError(index, "cookie storage input limit exceeded")
				failed = true
				return
			}
			if status >= 300 && status <= 399 && resp.Header.Get("Location") != "" {
				next, e := Normalize(resp.Header.Get("Location"), current)
				if e != nil || !r.scope.Allows(next) || hop == 5 {
					r.sessionError(index, "redirect denied or limit exceeded")
					failed = true
					return
				}
				current = next
				continue
			}
			break
		}
		if r.config.Navigation == "discover" {
			links := Links(body, contentType, current, r.scope)
			if len(links) > 0 {
				current = links[random.Intn(len(links))]
			} else {
				current = start
			}
		} else {
			current = start
		}
	}
}
func (r *Run) sessionError(i int, message string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.sessions[i].Error = message
	r.signal()
}
func Links(body []byte, contentType string, base *url.URL, scope Scope) []*url.URL {
	result := []*url.URL{}
	kind, _, e := mime.ParseMediaType(contentType)
	if e != nil || kind != "text/html" {
		return result
	}
	z := html.NewTokenizer(bytes.NewReader(body))
	seen := map[string]bool{}
	for len(result) < 128 {
		tt := z.Next()
		if tt == html.ErrorToken {
			break
		}
		if tt != html.StartTagToken && tt != html.SelfClosingTagToken {
			continue
		}
		// Inspect the tokenizer's borrowed name before materializing attributes
		// and strings for elements that cannot contribute navigation links.
		name, more := z.TagName()
		if !bytes.Equal(name, []byte("a")) {
			continue
		}
		for more {
			var key, value []byte
			key, value, more = z.TagAttr()
			if !bytes.Equal(key, []byte("href")) {
				continue
			}
			u, e := Normalize(string(value), base)
			if e == nil && scope.Allows(u) && !seen[u.String()] {
				seen[u.String()] = true
				result = append(result, u)
			}
			break
		}
	}
	return result
}
