package main

import (
	"bufio"
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"mirrorload.local/coordinator/internal/runner"
)

type BrowserConfig struct {
	WorkflowDirectory string           `json:"workflowDirectory,omitempty"`
	Guided            json.RawMessage  `json:"guided,omitempty"`
	Attempt           uint64           `json:"attempt,omitempty"`
	Target            string           `json:"target"`
	Workers           int              `json:"workers"`
	TimeoutMs         int              `json:"timeoutMs"`
	MaxRPS            int              `json:"maxRps"`
	Policy            string           `json:"policy"`
	Profile           string           `json:"profile"`
	Channel           string           `json:"channel"`
	Resources         runner.Resources `json:"resources"`
}
type BrowserWorker struct {
	ID           string `json:"id"`
	State        string `json:"state"`
	URL          string `json:"url"`
	Completed    int    `json:"completed"`
	Failed       int    `json:"failed"`
	LastSequence int    `json:"lastSequence"`
	Error        string `json:"error"`
}
type BrowserAction struct {
	ID           string  `json:"id"`
	Sequence     int     `json:"sequence"`
	Type         string  `json:"type"`
	Page         string  `json:"page"`
	Timestamp    string  `json:"timestamp"`
	TimeoutMs    int     `json:"timeoutMs"`
	State        string  `json:"state"`
	Completed    int     `json:"completed"`
	Failed       int     `json:"failed"`
	DispatchMs   float64 `json:"dispatchMs"`
	CompletionMs float64 `json:"completionMs"`
	Error        string  `json:"error"`
}
type BrowserSnapshot struct {
	StartedAt       string          `json:"startedAt,omitempty"`
	EndedAt         string          `json:"endedAt,omitempty"`
	Guided          json.RawMessage `json:"guided,omitempty"`
	Protocol        int             `json:"protocol"`
	ID              string          `json:"id"`
	Sequence        uint64          `json:"sequence"`
	State           string          `json:"state"`
	URL             string          `json:"url"`
	Loading         bool            `json:"loading"`
	Configured      int             `json:"configured"`
	Contexts        int             `json:"contexts"`
	Observed        int             `json:"observed"`
	Completed       int             `json:"completed"`
	Failed          int             `json:"failed"`
	Timeouts        int             `json:"timeouts"`
	Ignored         int             `json:"ignored"`
	StartupMs       float64         `json:"startupMs"`
	BrowserVersion  string          `json:"browserVersion"`
	Error           string          `json:"error"`
	Cleanup         string          `json:"cleanup"`
	Workers         []BrowserWorker `json:"workers"`
	Actions         []BrowserAction `json:"actions"`
	PID             int             `json:"pid"`
	Requests        int             `json:"requests"`
	BlockedRequests int             `json:"blockedRequests"`
}

func browserAdmission(c BrowserConfig, s runner.Scope) (int, error) {
	if e := s.Validate(); e != nil {
		return 0, e
	}
	u, e := runner.Normalize(c.Target, nil)
	if e != nil || !s.Allows(u) || strings.Contains(c.Target, "#") {
		return 0, errors.New("browser target is outside authorized scope")
	}
	r := c.Resources
	if r.TotalMiB > int(^uint(0)>>1)/100 {
		return 0, errors.New("invalid native memory measurement")
	}
	if c.Workers < 1 || c.Workers+1 > s.MaxUsers || c.TimeoutMs < 500 || c.TimeoutMs > 15000 || c.MaxRPS < 1 || c.MaxRPS > s.MaxRPS || (c.Policy != "barrier" && c.Policy != "independent") || (c.Channel != "msedge" && c.Channel != "chrome" && c.Channel != "chromium") {
		return 0, errors.New("invalid browser workers, timing, channel or synchronization policy")
	}
	if c.Profile != "eco" && c.Profile != "balanced" && c.Profile != "performance" && c.Profile != "custom" {
		return 0, errors.New("invalid resource profile")
	}
	if r.CPUs < 1 || r.CPUs > 4096 || r.TotalMiB < 1 || r.AvailableMiB < 1 || r.AvailableMiB > r.TotalMiB || r.CPUPercent < 10 || r.CPUPercent > 90 || r.MemoryPercent < 10 || r.MemoryPercent > 70 || r.ReserveMiB < 256 || r.ReserveMiB > 65536 {
		return 0, errors.New("browser admission needs valid native resource measurements")
	}
	// Separate browser policy: two processes/master reserve plus 256 MiB per worker.
	memory := min(r.TotalMiB*r.MemoryPercent/100, r.AvailableMiB-r.ReserveMiB)
	capacity := min((memory-512)/256, max(1, r.CPUs*r.CPUPercent/100))
	if c.Workers > capacity {
		return capacity, errors.New("insufficient browser resource budget; reduce workers, close applications or adjust Settings")
	}
	return capacity, nil
}

type browserRun struct {
	forcedShutdown    atomic.Bool
	started           time.Time
	ended             time.Time
	stopOnce          sync.Once
	id                string
	mu                sync.Mutex
	writeMu           sync.Mutex
	snapshot          BrowserSnapshot
	config            BrowserConfig
	scope             runner.Scope
	fixture           bool
	ctx               context.Context
	cancel            context.CancelFunc
	process           *exec.Cmd
	finishOwner       func() (bool, bool)
	input             io.WriteCloser
	done              chan struct{}
	changed           chan struct{}
	gate              *http.Server
	gateAddress       string
	gateToken         string
	transport         *http.Transport
	ticks             *time.Ticker
	slots             chan struct{}
	requests, blocked int
}

func (b *browserRun) active() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.snapshot.Cleanup == "pending" || b.snapshot.State == "starting" || b.snapshot.State == "running" || b.snapshot.State == "stopping"
}
func (b *browserRun) signal() {
	b.snapshot.Sequence++
	close(b.changed)
	b.changed = make(chan struct{})
}
func (b *browserRun) Snapshot() BrowserSnapshot {
	b.mu.Lock()
	defer b.mu.Unlock()
	s := b.snapshot
	if !b.started.IsZero() {
		s.StartedAt = b.started.UTC().Format(time.RFC3339Nano)
	}
	if !b.ended.IsZero() {
		s.EndedAt = b.ended.UTC().Format(time.RFC3339Nano)
	}
	s.Workers = append([]BrowserWorker{}, s.Workers...)
	s.Actions = append([]BrowserAction{}, s.Actions...)
	s.Requests = b.requests
	s.BlockedRequests = b.blocked
	return s
}
func (b *browserRun) Next(ctx context.Context, seq uint64) BrowserSnapshot {
	b.mu.Lock()
	ch := b.changed
	current := b.snapshot.Sequence
	b.mu.Unlock()
	if current <= seq {
		select {
		case <-ch:
		case <-ctx.Done():
		case <-time.After(time.Second):
		}
	}
	select {
	case <-time.After(250 * time.Millisecond):
	case <-ctx.Done():
	}
	return b.Snapshot()
}
func newBrowser(parent context.Context, c BrowserConfig, s runner.Scope, fixture bool, script string, prepared ...func(*browserRun)) (*browserRun, error) {
	if _, e := browserAdmission(c, s); e != nil {
		return nil, e
	}
	if !filepath.IsAbs(script) {
		return nil, errors.New("browser worker path is unavailable; use the documented desktop build")
	}
	if _, e := os.Stat(script); e != nil {
		return nil, errors.New("browser worker is missing; install repository dependencies and rebuild")
	}
	ctx, cancel := context.WithDeadline(parent, time.Unix(s.Expires, 0))
	b := &browserRun{config: c, scope: s, fixture: fixture, ctx: ctx, cancel: cancel, done: make(chan struct{}), changed: make(chan struct{}), gateToken: runner.ID(), slots: make(chan struct{}, c.Workers+1), ticks: time.NewTicker(time.Second / time.Duration(c.MaxRPS))}
	b.snapshot = BrowserSnapshot{Protocol: 1, ID: runner.ID(), State: "starting", Configured: c.Workers, Cleanup: "pending", Workers: []BrowserWorker{}, Actions: []BrowserAction{}}
	b.id = b.snapshot.ID
	b.started = time.Now()
	b.transport = runner.Transport(s.Origin, fixture, c.Workers+1)
	l, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		cancel()
		b.ticks.Stop()
		return nil, e
	}
	b.gateAddress = l.Addr().String()
	b.gate = &http.Server{Handler: http.HandlerFunc(b.fetch), ReadHeaderTimeout: 2 * time.Second, ReadTimeout: 3 * time.Second, WriteTimeout: time.Duration(c.TimeoutMs+2000) * time.Millisecond, MaxHeaderBytes: 32768}
	go func() { _ = b.gate.Serve(l) }()
	cmd := browserWorkerCommand(script)
	configureBrowserProcess(cmd)
	stdout, e := cmd.StdoutPipe()
	if e != nil {
		b.release()
		return nil, e
	}
	input, e := cmd.StdinPipe()
	if e != nil {
		_ = stdout.Close()
		b.release()
		return nil, e
	}
	cmd.Stderr = io.Discard
	b.process = cmd
	b.input = input
	b.finishOwner, e = prepareBrowserOwner(cmd)
	if e != nil {
		_ = input.Close()
		_ = stdout.Close()
		b.release()
		return nil, e
	}
	if e = cmd.Start(); e != nil {
		b.finishOwner()
		b.release()
		return nil, errors.New("cannot launch browser worker; Node 24 and installed dependencies are required")
	}
	b.snapshot.PID = cmd.Process.Pid
	go b.read(stdout)
	go func() { <-ctx.Done(); b.Stop() }()
	go func() {
		select {
		case <-time.After(45 * time.Second):
			b.mu.Lock()
			if b.snapshot.State == "starting" {
				b.snapshot.State = "failed"
				b.snapshot.Error = "Browser startup deadline exceeded"
				b.signal()
				b.cancel()
			}
			b.mu.Unlock()
		case <-ctx.Done():
		}
	}()
	for _, prepare := range prepared {
		prepare(b)
	}
	if e = b.send(map[string]any{"type": "start", "id": b.id, "config": c, "scope": s, "gate": "http://" + b.gateAddress, "token": b.gateToken}); e != nil {
		b.Stop()
		return nil, e
	}
	return b, nil
}
func (b *browserRun) release() {
	b.cancel()
	b.ticks.Stop()
	b.transport.CloseIdleConnections()
	if b.gate != nil {
		_ = b.gate.Close()
	}
}
func (b *browserRun) read(stdout io.Reader) {
	scanner := bufio.NewScanner(stdout)
	scanner.Buffer(make([]byte, 8192), 262144)
	for scanner.Scan() {
		var s BrowserSnapshot
		d := json.NewDecoder(strings.NewReader(scanner.Text()))
		d.DisallowUnknownFields()
		if d.Decode(&s) != nil || s.Protocol != 1 || s.ID != b.id || len(s.Workers) > b.config.Workers || len(s.Actions) > 100 || len(s.Error) > 256 || s.Contexts < 0 || s.Contexts > b.config.Workers+1 {
			b.cancel()
			break
		}
		if s.State != "starting" && s.State != "running" && s.State != "stopping" && s.State != "stopped" && s.State != "failed" {
			b.cancel()
			break
		}
		b.mu.Lock()
		seq := b.snapshot.Sequence
		s.PID = b.process.Process.Pid
		b.snapshot = s
		// A worker acknowledgment is not proof that the owned job is empty.
		if b.snapshot.Cleanup == "complete" {
			b.snapshot.Cleanup = "pending"
		}
		if s.Cleanup == "complete" && (s.State == "stopped" || s.State == "failed") && b.ended.IsZero() {
			b.ended = time.Now()
		}
		b.snapshot.Sequence = seq
		b.signal()
		b.mu.Unlock()
		if s.State == "stopping" || s.State == "failed" || s.State == "stopped" {
			b.cancel()
		}
	}
	e := b.process.Wait()
	confirmed, forced := b.finishOwner()
	b.release()
	b.mu.Lock()
	if e != nil || (b.snapshot.State != "stopped" && b.snapshot.State != "failed") {
		if b.snapshot.State != "failed" || b.snapshot.Error == "" {
			b.snapshot.Error = "browser worker exited unexpectedly"
			if b.process.ProcessState != nil {
				b.snapshot.Error = fmt.Sprintf("browser worker exited unexpectedly (exit code %d)", b.process.ProcessState.ExitCode())
			}
		}
		b.snapshot.State = "failed"
	}
	if b.forcedShutdown.Load() {
		b.snapshot.State = "failed"
		b.snapshot.Error = "browser worker exceeded shutdown deadline; forced termination. See Reports for the recorded outcome."
	}
	b.snapshot.Contexts = 0
	if b.ended.IsZero() {
		b.ended = time.Now()
	}
	b.snapshot.Cleanup = "complete"
	if forced {
		b.snapshot.State = "failed"
		if b.snapshot.Error == "" {
			b.snapshot.Error = "browser descendants required forced termination"
		} else if !strings.Contains(b.snapshot.Error, "forced termination") {
			b.snapshot.Error += "; owned descendants required forced termination"
		}
	}
	if !confirmed {
		b.snapshot.State = "failed"
		b.snapshot.Cleanup = "pending"
		if b.snapshot.Error != "" {
			b.snapshot.Error += "; "
		}
		b.snapshot.Error += "owned process termination could not be confirmed"
	}
	b.signal()
	b.mu.Unlock()
	close(b.done)
}
func (b *browserRun) send(value any) error {
	b.writeMu.Lock()
	defer b.writeMu.Unlock()
	return json.NewEncoder(b.input).Encode(value)
}
func (b *browserRun) Stop() {
	b.stopOnce.Do(b.stop)
}
func (b *browserRun) stop() {
	b.mu.Lock()
	if b.snapshot.State == "starting" || b.snapshot.State == "running" {
		b.snapshot.State = "stopping"
		b.signal()
	}
	b.mu.Unlock()
	b.cancel() // first revoke all target networking, independent of a slow browser queue.
	// StdinPipe is an os.File: concurrent Close interrupts a blocked Write.
	// Do not wait for send's mutex before beginning bounded shutdown.
	_ = b.input.Close()
	select {
	case <-b.done:
		return
	case <-time.After(4 * time.Second):
		select {
		case <-b.done:
			return
		default:
		}
		b.forcedShutdown.Store(true)
		b.finishOwner()
		killBrowserProcess(b.process)
	}
	select {
	case <-b.done:
	case <-time.After(time.Second):
	}
}
func (b *browserRun) Command(action string, target string) error {
	if !b.active() || b.ctx.Err() != nil {
		return errors.New("browser run is not active")
	}
	if action == "navigate" {
		if strings.Contains(target, "#") {
			return errors.New("fragment-bearing navigation is not supported")
		}
		u, e := runner.Normalize(target, nil)
		if e != nil || !b.scope.Allows(u) {
			return errors.New("navigation is outside authorized scope")
		}
		target = u.String()
	}
	if action != "navigate" && action != "back" && action != "forward" && action != "reload" && action != "record" && action != "pause-recording" && action != "resume-recording" && action != "stop-recording" && action != "discard-recording" {
		return errors.New("unsupported master command")
	}
	return b.send(map[string]any{"type": "command", "action": action, "url": target})
}
func (b *browserRun) fetch(w http.ResponseWriter, r *http.Request) {
	// This same listener is the browser's deny-all proxy: only authenticated adapter
	// POSTs to /fetch may reach the target. CONNECT and direct browser requests fail.
	deny := func() { b.mu.Lock(); b.blocked++; b.mu.Unlock(); http.Error(w, "scope denied", 403) }
	if r.Host != b.gateAddress || r.Method != "POST" || r.URL.Path != "/fetch" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+b.gateToken)) != 1 || len(r.Header.Values("Origin")) != 0 || b.ctx.Err() != nil {
		deny()
		return
	}
	var q struct {
		URL     string `json:"url"`
		Method  string `json:"method"`
		Session string `json:"session"`
		Cookie  string `json:"cookie"`
		Accept  string `json:"accept"`
	}
	if decode(w, r, &q) != nil || q.Method != "GET" || len(q.Session) > 64 || len(q.Cookie) > 16384 || len(q.Accept) > 512 {
		deny()
		return
	}
	u, e := runner.Normalize(q.URL, nil)
	if e != nil || !b.scope.Allows(u) {
		deny()
		return
	}
	select {
	case b.slots <- struct{}{}:
	case <-r.Context().Done():
		return
	case <-b.ctx.Done():
		deny()
		return
	}
	defer func() { <-b.slots }()
	select {
	case <-b.ticks.C:
	case <-r.Context().Done():
		return
	case <-b.ctx.Done():
		deny()
		return
	}
	ctx, cancel := context.WithTimeout(b.ctx, time.Duration(b.config.TimeoutMs)*time.Millisecond)
	defer cancel()
	stopCancel := context.AfterFunc(r.Context(), cancel)
	defer stopCancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", u.String(), nil)
	req.Header.Set("User-Agent", "MirrorLoad/0.3 (authorized browser)")
	req.Header.Set("Cookie", q.Cookie)
	req.Header.Set("Accept", q.Accept)
	if b.fixture {
		req.Header.Set("X-MirrorLoad-Session", q.Session)
	}
	client := &http.Client{Transport: b.transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, e := client.Do(req)
	if e != nil {
		http.Error(w, "target request failed", 502)
		return
	}
	defer resp.Body.Close()
	b.mu.Lock()
	b.requests++
	b.mu.Unlock()
	body, e := io.ReadAll(io.LimitReader(resp.Body, 1024*1024+1))
	if e != nil || len(body) > 1024*1024 {
		http.Error(w, "response limit or timeout", 502)
		return
	}
	if location := resp.Header.Get("Location"); location != "" {
		next, e := runner.Normalize(location, u)
		if e != nil || !b.scope.Allows(next) {
			deny()
			return
		}
		resp.Header.Set("Location", next.String())
	}
	headers := map[string]string{}
	for _, key := range []string{"Content-Type", "Location", "Cache-Control", "Set-Cookie", "Content-Security-Policy"} {
		if v := resp.Header.Values(key); len(v) > 0 {
			headers[strings.ToLower(key)] = strings.Join(v, "\n")
		}
	}
	// A separate policy intersects with the target's policy; appending duplicate
	// directives to one policy would let the original permissive directive win.
	if headers["content-security-policy"] != "" {
		headers["content-security-policy"] += ", "
	}
	headers["content-security-policy"] += "frame-src 'none'; form-action 'none'; object-src 'none'; worker-src 'none'; base-uri 'none'"
	w.Header().Set("Content-Type", "application/json")
	reply(w, map[string]any{"status": resp.StatusCode, "headers": headers, "body": base64.StdEncoding.EncodeToString(body)})
}
