package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"mirrorload.local/coordinator/internal/runner"
)

// The storage adapter has its own lock. It never holds a run or Stop lock while
// waiting for disk. One bounded snapshot replaces any intermediate observations.
type reporting struct {
	closeOnce     sync.Once
	mu            sync.Mutex
	command       *exec.Cmd
	input         io.WriteCloser
	output        *bufio.Scanner
	outputPipe    io.ReadCloser
	unavailable   error               // protected by mu; a failed transport must never be reused
	pending       chan reportResponse // at most one exchange, even after a caller deadline
	pendingSave   bool
	directory     string
	statusMu      sync.Mutex
	failure       string
	initialized   chan struct{}
	initialResult json.RawMessage
	initialError  error
}

type reportResponse struct {
	data json.RawMessage
	err  error
}

var errReportTimeout = errors.New("REPORT_TIMEOUT: Report storage timed out; persistence is unconfirmed")

func (p *reporting) receive(result reportResponse) {
	if result.err != nil && (strings.HasPrefix(result.err.Error(), "REPORT_PIPE_") || strings.HasPrefix(result.err.Error(), "REPORT_PROTOCOL:") || strings.HasPrefix(result.err.Error(), "REPORT_ADAPTER_EXIT:")) {
		p.unavailable = result.err
	}
	if p.pendingSave || p.unavailable != nil {
		p.remember(result.err)
	}
	p.pending = nil
}

func (p *reporting) call(q any) (json.RawMessage, error) {
	return p.callWithDeadline(q, 4*time.Second)
}
func (p *reporting) callWithDeadline(q any, deadline time.Duration) (dataResult json.RawMessage, callError error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	command, _ := q.(map[string]any)
	defer func() {
		if command["operation"] == "observe" || command["operation"] == "init" || p.unavailable != nil {
			p.remember(callError)
		}
	}()
	if p.unavailable != nil {
		return nil, p.unavailable
	}
	if p.command == nil {
		return nil, errors.New("Reporting is unavailable")
	}
	timer := time.NewTimer(deadline)
	defer timer.Stop()
	// A timed-out request may still commit. Drain its own reply before sending
	// anything else; never mistake it for the next request's acknowledgment.
	if p.pending != nil {
		select {
		case result := <-p.pending:
			p.receive(result)
			if p.unavailable != nil {
				return nil, p.unavailable
			}
		case <-timer.C:
			return nil, errReportTimeout
		}
	}
	data, err := json.Marshal(q)
	if err != nil || len(data) > 262144 {
		return nil, errors.New("Report command exceeds bounds")
	}
	done := make(chan reportResponse, 1)
	p.pending = done
	p.pendingSave = command["operation"] == "observe" || command["operation"] == "init"
	go func() {
		if _, e := p.input.Write(append(data, '\n')); e != nil {
			done <- reportResponse{nil, errors.New("REPORT_PIPE_WRITE: adapter input unavailable")}
			return
		}
		if !p.output.Scan() {
			message := "REPORT_ADAPTER_EXIT: adapter ended before acknowledgment"
			if p.output.Err() != nil {
				message = "REPORT_PIPE_READ: adapter output unavailable or oversized"
			}
			done <- reportResponse{nil, errors.New(message)}
			return
		}
		var result struct {
			Result json.RawMessage `json:"result"`
			Error  string          `json:"error"`
			Code   string          `json:"code"`
		}
		e := json.Unmarshal(p.output.Bytes(), &result)
		if e != nil {
			e = errors.New("REPORT_PROTOCOL: invalid adapter reply")
		} else if result.Error != "" {
			code := result.Code
			switch code {
			case "SQLITE_BUSY", "SQLITE_LOCKED", "SQLITE_READONLY", "SQLITE_IOERR", "SQLITE_CORRUPT", "SQLITE_FULL", "SQLITE_CANTOPEN", "SQLITE_CONSTRAINT", "SQLITE_ERROR", "REPORT_INVALID_INPUT", "REPORT_OWNER_BUSY", "REPORT_STORAGE_BUDGET", "REPORT_RESPONSE_LIMIT":
			default:
				code = "REPORT_OPERATION_FAILED"
			}
			e = fmt.Errorf("%s: report operation was not saved", code)
		} else if len(result.Result) == 0 {
			e = errors.New("REPORT_PROTOCOL: missing adapter result")
		}
		done <- reportResponse{result.Result, e}
	}()
	select {
	case result := <-done:
		p.receive(result)
		return result.data, result.err
	case <-timer.C:
		return nil, errReportTimeout
	}
}
func (p *reporting) readiness() (bool, error) {
	select {
	case <-p.initialized:
		return true, p.initialError
	default:
		return false, nil
	}
}
func (a *API) reportingReady() error {
	a.reportMu.Lock()
	p := a.reporter
	a.reportMu.Unlock()
	if p == nil {
		return nil
	}
	ready, err := p.readiness()
	if err != nil {
		return errors.New("Report storage initialization failed; restart the application after resolving storage or runtime availability")
	}
	if !ready {
		return errors.New("Report storage is initializing; wait for recovery before starting execution")
	}
	return nil
}
func (p *reporting) observe(q any) error {
	_, err := p.call(map[string]any{"operation": "observe", "input": q})
	return err
}
func (p *reporting) remember(err error) {
	if err == nil {
		return
	}
	p.statusMu.Lock()
	defer p.statusMu.Unlock()
	if p.failure == "" {
		p.failure = "Reporting failure; some observations may be missing. First error: " + err.Error()
	}
}
func (p *reporting) status() string { p.statusMu.Lock(); defer p.statusMu.Unlock(); return p.failure }
func (p *reporting) close() {
	p.closeOnce.Do(func() {
		// Interrupt pipe I/O before waiting for the call mutex. Initialization may
		// hold it for 30 seconds; shutdown must fit the native host's deadline.
		command := p.command
		if command == nil {
			return
		}
		_ = p.input.Close()
		done := make(chan struct{})
		go func() {
			p.mu.Lock()
			defer p.mu.Unlock()
			_ = command.Wait()
			p.command = nil
			close(done)
		}()
		select {
		case <-done:
		case <-time.After(time.Second):
			_ = command.Process.Kill()
			if p.outputPipe != nil {
				_ = p.outputPipe.Close()
			}
			<-done
		}
	})
}
func (a *API) reports(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	var q struct {
		Operation string          `json:"operation"`
		Directory string          `json:"directory"`
		Input     json.RawMessage `json:"input,omitempty"`
		ID        string          `json:"id,omitempty"`
		Format    string          `json:"format,omitempty"`
		Confirmed bool            `json:"confirmed,omitempty"`
	}
	fail := func(e error) { w.WriteHeader(400); reply(w, map[string]string{"error": e.Error()}) }
	if decode(w, r, &q) != nil {
		fail(errors.New("Invalid report command"))
		return
	}
	a.reportMu.Lock()
	p := a.reporter
	if q.Operation == "init" && p == nil {
		if !filepath.IsAbs(q.Directory) || !filepath.IsAbs(a.browserScript) {
			a.reportMu.Unlock()
			fail(errors.New("Native reporting directory or runtime unavailable"))
			return
		}
		cmd := exec.Command(nodeRuntime(), workerModule(a.browserScript, "report-worker"))
		configureBrowserProcess(cmd)
		input, e := cmd.StdinPipe()
		if e != nil {
			a.reportMu.Unlock()
			fail(e)
			return
		}
		output, e := cmd.StdoutPipe()
		if e != nil {
			_ = input.Close()
			a.reportMu.Unlock()
			fail(e)
			return
		}
		if e = cmd.Start(); e != nil {
			_ = input.Close()
			a.reportMu.Unlock()
			fail(errors.New("Reporting runtime failed to start"))
			return
		}
		scanner := bufio.NewScanner(output)
		scanner.Buffer(make([]byte, 4096), 262144)
		p = &reporting{command: cmd, input: input, output: scanner, outputPipe: output, directory: q.Directory, initialized: make(chan struct{})}
		a.reporter = p
		go func() {
			p.initialResult, p.initialError = p.callWithDeadline(map[string]any{"operation": "init", "directory": p.directory}, 30*time.Second)
			close(p.initialized)
		}()
	}
	a.reportMu.Unlock()
	if p == nil {
		fail(errors.New("Initialize reporting first"))
		return
	}
	ready, initialError := p.readiness()
	if initialError != nil {
		fail(errors.New("Report storage initialization failed; restart the application after resolving storage or runtime availability"))
		return
	}
	if q.Operation == "init" {
		result := map[string]any{"ready": ready}
		if ready {
			_ = json.Unmarshal(p.initialResult, &result)
			result["ready"] = true
		}
		reply(w, result)
		return
	}
	if !ready {
		fail(errors.New("Report storage is initializing; wait for recovery before starting execution"))
		return
	}
	if q.Operation == "status" {
		reply(w, map[string]string{"error": p.status()})
		return
	}
	if q.Operation != "init" && q.Operation != "list" && q.Operation != "get" && q.Operation != "delete" && q.Operation != "clear" && q.Operation != "policy" && q.Operation != "export" {
		fail(errors.New("Unsupported report operation"))
		return
	}
	command := map[string]any{"operation": q.Operation}
	if q.Operation == "init" {
		command["directory"] = p.directory
	}
	if len(q.Input) > 0 {
		command["input"] = q.Input
	}
	if q.ID != "" {
		command["id"] = q.ID
	}
	if q.Format != "" {
		command["format"] = q.Format
	}
	if q.Confirmed {
		command["confirmed"] = true
	}
	result, err := p.call(command)
	if err != nil {
		fail(err)
		return
	}
	reply(w, result)
}
func (a *API) reportHTTP(run *runner.Run, c runner.Config) {
	a.reportWG.Add(1)
	a.reportMu.Lock()
	p := a.reporter
	a.reportMu.Unlock()
	if p == nil {
		a.reportWG.Done()
		return
	}
	started := time.Now().UTC().Format(time.RFC3339Nano)
	initial := run.Snapshot(0)
	go func() {
		defer a.reportWG.Done()
		p.observe(map[string]any{"mode": "independent", "snapshot": initial, "configuration": c, "startedAt": started, "environment": map[string]any{"os": runtime.GOOS, "arch": runtime.GOARCH, "runtime": runtime.Version(), "cpus": c.Resources.CPUs, "totalMiB": c.Resources.TotalMiB}})
		for {
			s := run.Snapshot(0)
			observation := map[string]any{"mode": "independent", "snapshot": s, "configuration": c, "startedAt": started, "environment": map[string]any{"os": runtime.GOOS, "arch": runtime.GOARCH, "runtime": runtime.Version(), "cpus": c.Resources.CPUs, "totalMiB": c.Resources.TotalMiB}}
			err := p.observe(observation)
			if s.State == "completed" || s.State == "cancelled" {
				if errors.Is(err, errReportTimeout) {
					_ = p.observe(observation)
				}
				return
			}
			select {
			case <-a.ctx.Done():
				run.Stop()
			case <-time.After(2 * time.Second):
			}
		}
	}()
}
func (a *API) reportBrowser(b *browserRun, c BrowserConfig) {
	a.reportWG.Add(1)
	a.reportMu.Lock()
	p := a.reporter
	a.reportMu.Unlock()
	if p == nil {
		a.reportWG.Done()
		return
	}
	started := time.Now()
	mode := "mirror"
	if len(c.Guided) > 0 {
		mode = "guided"
	}
	initial := b.Snapshot()
	if initial.Cleanup != "complete" && (initial.State == "stopped" || initial.State == "failed") {
		initial.State = "stopping"
	}
	go func() {
		defer a.reportWG.Done()
		p.observe(map[string]any{"mode": mode, "snapshot": initial, "configuration": c, "startedAt": started.UTC().Format(time.RFC3339Nano), "elapsedMs": 0, "environment": map[string]any{"os": runtime.GOOS, "arch": runtime.GOARCH, "runtime": runtime.Version(), "cpus": c.Resources.CPUs, "totalMiB": c.Resources.TotalMiB}})
		abandon := false
		for {
			s := b.Snapshot()
			b.mu.Lock()
			end := b.ended
			if end.IsZero() {
				end = time.Now()
			}
			elapsed := end.Sub(b.started).Milliseconds()
			b.mu.Unlock()
			finished := s.Cleanup == "complete" && (s.State == "stopped" || s.State == "failed")
			if abandon && !finished {
				s.State = "interrupted"
				finished = true
			}
			select {
			case <-b.done:
				if !finished {
					s.State = "interrupted"
					finished = true
				}
			default:
			}
			if !finished && (s.State == "failed" || s.State == "stopped") {
				s.State = "stopping"
			}
			observation := map[string]any{"mode": mode, "snapshot": s, "configuration": c, "startedAt": started.UTC().Format(time.RFC3339Nano), "elapsedMs": elapsed, "environment": map[string]any{"os": runtime.GOOS, "arch": runtime.GOARCH, "runtime": runtime.Version(), "cpus": c.Resources.CPUs, "totalMiB": c.Resources.TotalMiB}}
			err := p.observe(observation)
			if finished {
				// One bounded reconciliation attempt drains a late reply and saves
				// this exact terminal snapshot. Never create an unbounded retry queue.
				if errors.Is(err, errReportTimeout) {
					_ = p.observe(observation)
				}
				return
			}
			select {
			case <-b.done:
			case <-a.ctx.Done():
				b.Stop()
				abandon = true
			case <-time.After(2 * time.Second):
			}
		}
	}()
}
