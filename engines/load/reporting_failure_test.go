package main

import (
	"bufio"
	"context"
	"encoding/json"
	"mirrorload.local/coordinator/internal/runner"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Explicit protocol double: reproduces timeout -> terminated adapter -> later
// pipe errors without relying on machine load or changing production deadlines.
func TestReportingFirstFailureSurvivesAdapterLoss(t *testing.T) {
	cmd := exec.Command("node", "-e", `process.stdin.on('data',()=>{});setInterval(()=>{},1000)`)
	configureBrowserProcess(cmd)
	input, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	p := &reporting{command: cmd, input: input, output: bufio.NewScanner(output)}
	defer p.close()
	_, first := p.callWithDeadline(map[string]any{"operation": "observe"}, 100*time.Millisecond)
	if first == nil || !strings.Contains(first.Error(), "timed out") {
		t.Fatalf("expected original deadline: %v", first)
	}
	_ = cmd.Process.Kill() // actual loss after the timeout, not automatic deadline teardown
	p.observe(map[string]any{})
	p.observe(map[string]any{})
	if !strings.Contains(p.status(), "timed out") {
		t.Fatalf("original cause overwritten: %s", p.status())
	}
}

func TestReportingLateSQLiteAcknowledgmentDoesNotDestroyTerminalPersistence(t *testing.T) {
	worker, err := filepath.Abs("../browser/report-worker.ts")
	if err != nil {
		t.Fatal(err)
	}
	module := "file:///" + filepath.ToSlash(worker)
	script := `const write=process.stdout.write.bind(process.stdout);let delayed=false;process.stdout.write=function(data,...args){if(!delayed&&String(data).includes('"saved":true')){delayed=true;setTimeout(()=>write(data,...args),250);return true;}return write(data,...args);};await import(` + strconv.Quote(module) + `);`
	cmd := exec.Command("node", "--input-type=module", "-e", script)
	configureBrowserProcess(cmd)
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	p := &reporting{command: cmd, input: in, output: bufio.NewScanner(out), outputPipe: out}
	defer p.close()
	if _, err = p.callWithDeadline(map[string]any{"operation": "init", "directory": t.TempDir()}, 10*time.Second); err != nil {
		t.Fatal(err)
	}
	snapshot := map[string]any{"id": strings.Repeat("c", 32), "state": "running", "configured": 1, "contexts": 2, "completed": 3, "failed": 0, "workers": []any{}}
	observation := map[string]any{"mode": "mirror", "snapshot": snapshot, "elapsedMs": 1000, "configuration": map[string]any{"target": "http://127.0.0.1/", "profile": "custom"}, "environment": map[string]any{"os": "windows", "arch": "amd64", "runtime": "test", "cpus": 4, "totalMiB": 8192}}
	if _, err = p.callWithDeadline(map[string]any{"operation": "observe", "input": observation}, 50*time.Millisecond); err != errReportTimeout {
		t.Fatalf("expected unconfirmed deadline: %v", err)
	}
	// This must drain the late save acknowledgment, not misread it as a get reply.
	raw, err := p.call(map[string]any{"operation": "get", "id": snapshot["id"]})
	if err != nil || !strings.Contains(string(raw), `"state":"running"`) {
		t.Fatalf("late ack corrupted framing or killed adapter: %s %v", raw, err)
	}
	snapshot["state"] = "failed"
	snapshot["contexts"] = 0
	snapshot["completed"] = 7
	observation["elapsedMs"] = 2000
	if err = p.observe(observation); err != nil {
		t.Fatal(err)
	}
	raw, err = p.call(map[string]any{"operation": "get", "id": snapshot["id"]})
	if err != nil || !strings.Contains(string(raw), `"state":"failed"`) {
		t.Fatalf("terminal persistence unavailable: %s %v", raw, err)
	}
	if !strings.Contains(p.status(), "REPORT_TIMEOUT") {
		t.Fatal("original timeout was hidden after recovery")
	}
}

func realReporter(t *testing.T, dir string) *API {
	t.Helper()
	api := newAPI(context.Background())
	script, err := filepath.Abs("../browser/worker.ts")
	if err != nil {
		t.Fatal(err)
	}
	api.browserScript = script
	body, _ := json.Marshal(map[string]any{"operation": "init", "directory": dir})
	w := httptest.NewRecorder()
	api.ServeHTTP(w, httptest.NewRequest("POST", "/v1/reports", strings.NewReader(string(body))))
	if w.Code != 200 || api.reporter == nil {
		t.Fatal(w.Body.String())
	}
	t.Cleanup(api.reporter.close)
	select {
	case <-api.reporter.initialized:
	case <-time.After(10 * time.Second):
		t.Fatal("reporter readiness")
	}
	if err := api.reportingReady(); err != nil {
		t.Fatal(err)
	}
	return api
}

func TestReportingTerminalWaitsForOwnedCleanup(t *testing.T) {
	dir := t.TempDir()
	api := realReporter(t, dir)
	c := BrowserConfig{Target: "http://127.0.0.1/", Profile: "custom", Resources: runner.Resources{CPUs: 4, TotalMiB: 8192}}
	b := &browserRun{started: time.Now(), done: make(chan struct{}), snapshot: BrowserSnapshot{ID: strings.Repeat("a", 32), State: "stopped", Cleanup: "pending", Configured: 1, Completed: 7, Failed: 1}}
	api.reportBrowser(b, c)
	var report struct {
		State   string
		Metrics struct{ Completed int }
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		raw, err := api.reporter.call(map[string]any{"operation": "get", "id": b.snapshot.ID})
		if err == nil {
			if err = json.Unmarshal(raw, &report); err != nil {
				t.Fatal(err)
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("initial observation absent")
		}
		time.Sleep(20 * time.Millisecond)
	}
	if report.State != "stopping" {
		t.Fatalf("premature terminal state: %s", report.State)
	}
	b.mu.Lock()
	b.snapshot.State = "failed"
	b.snapshot.Error = "owned descendants required forced termination"
	b.snapshot.Cleanup = "complete"
	b.ended = time.Now()
	b.mu.Unlock()
	close(b.done)
	done := make(chan struct{})
	go func() { api.reportWG.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("terminal report not drained")
	}
	raw, err := api.reporter.call(map[string]any{"operation": "get", "id": b.snapshot.ID})
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &report); err != nil {
		t.Fatal(err)
	}
	if report.State != "failed" || report.Metrics.Completed != 7 {
		t.Fatalf("incorrect terminal report: %s", raw)
	}
	for _, format := range []string{"json", "csv", "html"} {
		out, err := api.reporter.call(map[string]any{"operation": "export", "id": b.snapshot.ID, "format": format})
		if err != nil || !strings.Contains(string(out), "failed") {
			t.Fatalf("export %s: %s %v", format, out, err)
		}
	}
	api.reporter.close()
	again := realReporter(t, dir)
	out, err := again.reporter.call(map[string]any{"operation": "get", "id": b.snapshot.ID})
	if err != nil || !strings.Contains(string(out), `"state":"failed"`) {
		t.Fatalf("restart lost terminal report: %s %v", out, err)
	}
}

func TestReportingInitialWriteCannotBlockStop(t *testing.T) {
	p := &reporting{}
	p.mu.Lock()
	api := newAPI(context.Background())
	api.reporter = p
	read, write, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer read.Close()
	defer write.Close()
	b := &browserRun{started: time.Now(), done: make(chan struct{}), changed: make(chan struct{}), input: write, cancel: func() {}, snapshot: BrowserSnapshot{State: "stopped", Cleanup: "complete"}}
	close(b.done)
	returned := make(chan struct{})
	go func() { api.reportBrowser(b, BrowserConfig{}); b.Stop(); close(returned) }()
	select {
	case <-returned:
	case <-time.After(time.Second):
		p.mu.Unlock()
		api.reportWG.Wait()
		t.Fatal("storage blocked emergency Stop")
	}
	p.mu.Unlock()
	api.reportWG.Wait()
}

func TestReportingSQLiteErrorPrecedesLaterTimeout(t *testing.T) {
	cmd := exec.Command("node", "-e", `let n=0;process.stdin.on('data',()=>{if(n++===0)process.stdout.write(JSON.stringify({code:'SQLITE_FULL',error:'PRIVATE_PATH_CANARY'})+'\n')});setInterval(()=>{},1000)`)
	configureBrowserProcess(cmd)
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	p := &reporting{command: cmd, input: in, output: bufio.NewScanner(out), outputPipe: out}
	defer p.close()
	_, err = p.call(map[string]any{"operation": "observe"})
	if err == nil || !strings.Contains(err.Error(), "SQLITE_FULL") {
		t.Fatalf("lost SQLite code: %v", err)
	}
	_, _ = p.callWithDeadline(map[string]any{"operation": "observe"}, 100*time.Millisecond)
	_ = cmd.Process.Kill()
	p.observe(map[string]any{})
	if !strings.Contains(p.status(), "SQLITE_FULL") || strings.Contains(p.status(), "PRIVATE_PATH_CANARY") || strings.Contains(p.status(), "timed out") {
		t.Fatal(p.status())
	}
}
