package main

import (
	"bytes"
	"context"
	"encoding/json"
	"mirrorload.local/coordinator/internal/fixture"
	"mirrorload.local/coordinator/internal/runner"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestBrowserEarlyExitDiagnostic(t *testing.T) {
	f, err := fixture.Start()
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	script := filepath.Join(t.TempDir(), "worker.mjs")
	if err := os.WriteFile(script, []byte("process.stdin.once('data',()=>process.exit(23));"), 0600); err != nil {
		t.Fatal(err)
	}
	scope := runner.Scope{Origin: f.URL, Environment: "local-fixture", Paths: fixture.Paths, MaxUsers: 3, MaxRPS: 10, Expires: time.Now().Add(time.Minute).Unix()}
	b, err := newBrowser(context.Background(), BrowserConfig{Target: f.URL + "/", Workers: 1, MaxRPS: 10, TimeoutMs: 1000, Policy: "barrier", Profile: "custom", Channel: "msedge", Resources: runner.Resources{CPUs: 4, TotalMiB: 8192, AvailableMiB: 4096, CPUPercent: 60, MemoryPercent: 30, ReserveMiB: 512}}, scope, true, script)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Stop()
	select {
	case <-b.done:
	case <-time.After(5 * time.Second):
		t.Fatal("early exit not observed")
	}
	s := b.Snapshot()
	if s.State != "failed" || !strings.Contains(s.Error, "exit code 23") || s.Contexts != 0 {
		t.Fatalf("incorrect failure: %+v", s)
	}
	if f.Snapshot().Requests != 0 {
		t.Fatal("early-exit worker generated target traffic")
	}
}

func TestStopInvalidatesBrowserLaunchBeforeCreation(t *testing.T) {
	a := newAPI(context.Background())
	defer a.Close()
	call := func(op string, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		a.ServeHTTP(w, httptest.NewRequest("POST", "/v1/"+op, strings.NewReader(body)))
		return w
	}
	if w := call("fixture", "{}"); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if w := call("browser-stop", `{"attempt":7}`); w.Code != 200 || !strings.Contains(w.Body.String(), "cancelledAttempt") {
		t.Fatal(w.Body.String())
	}
	// Cancellation is checked before admission or any worker process creation.
	if w := call("browser-start", `{"attempt":7}`); w.Code != 400 || !strings.Contains(w.Body.String(), "cancelled before execution") {
		t.Fatal(w.Body.String())
	}
	if a.browser != nil {
		t.Fatal("cancelled launch created a browser worker")
	}
	if w := call("browser-start", `{"attempt":8}`); strings.Contains(w.Body.String(), "cancelled before execution") {
		t.Fatal("new launch attempt was incorrectly cancelled")
	}
}

func TestBrowserAdmissionSeparateBudget(t *testing.T) {
	s := runner.Scope{Origin: "http://127.0.0.1:8080", Environment: "local-fixture", Paths: []string{"/"}, MaxUsers: 100, MaxRPS: 20, Expires: time.Now().Add(time.Minute).Unix()}
	c := BrowserConfig{Target: s.Origin + "/", Workers: 2, TimeoutMs: 1000, MaxRPS: 10, Policy: "barrier", Profile: "custom", Channel: "msedge", Resources: runner.Resources{CPUs: 4, TotalMiB: 8192, AvailableMiB: 4096, CPUPercent: 60, MemoryPercent: 30, ReserveMiB: 512}}
	if capacity, e := browserAdmission(c, s); e != nil || capacity != 2 {
		t.Fatal(capacity, e)
	}
	cases := []BrowserConfig{c, c, c, c, c, c}
	cases[0].Workers = 3
	cases[1].MaxRPS = 21
	cases[2].Target = s.Origin + "/unapproved"
	cases[3].Resources.AvailableMiB = 700
	cases[4].Policy = "unbounded"
	cases[5].Workers = 0
	for _, bad := range cases {
		if _, e := browserAdmission(bad, s); e == nil {
			t.Fatalf("invalid admission accepted: %+v", bad)
		}
	}
}

func TestBrowserGateScopeCookiesRateAndCancellation(t *testing.T) {
	f, e := fixture.Start()
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	s := runner.Scope{Origin: f.URL, Environment: "local-fixture", Paths: fixture.Paths, MaxUsers: 3, MaxRPS: 10, Expires: time.Now().Add(time.Minute).Unix()}
	b := &browserRun{scope: s, fixture: true, ctx: ctx, cancel: cancel, gateAddress: "127.0.0.1:12345", gateToken: "test-capability", config: BrowserConfig{TimeoutMs: 3000}, slots: make(chan struct{}, 1), ticks: time.NewTicker(100 * time.Millisecond), transport: runner.Transport(f.URL, true, 1)}
	defer b.ticks.Stop()
	defer b.transport.CloseIdleConnections()
	call := func(target, method, token, cookie string) *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]string{"url": target, "method": method, "session": "one", "cookie": cookie, "accept": "text/html"})
		r := httptest.NewRequest("POST", "/fetch", bytes.NewReader(body))
		r.Host = b.gateAddress
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		b.fetch(w, r)
		return w
	}
	for _, q := range [][3]string{{f.URL + "/", "GET", "wrong"}, {f.URL + "/delete", "GET", b.gateToken}, {f.URL + "/", "POST", b.gateToken}, {"http://127.0.0.1:1/", "GET", b.gateToken}, {f.URL + "/?secret=x", "GET", b.gateToken}} {
		if call(q[0], q[1], q[2], "").Code != 403 {
			t.Fatal("unsafe request accepted", q)
		}
	}
	if f.Snapshot().Requests != 0 {
		t.Fatal("denied traffic reached fixture")
	}
	began := time.Now()
	for _, p := range []string{"/cookie", "/echo", "/redirect"} {
		if w := call(f.URL+p, "GET", b.gateToken, "fixture-session=one"); w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	if time.Since(began) < 250*time.Millisecond {
		t.Fatal("rate gate burst")
	}
	if stats := f.Snapshot(); stats.Requests != 3 || stats.IsolationErrors != 0 {
		t.Fatal(stats)
	}
	done := make(chan struct{})
	go func() { call(f.URL+"/slow", "GET", b.gateToken, ""); close(done) }()
	time.Sleep(150 * time.Millisecond)
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("network cancellation did not terminate request")
	}
	before := f.Snapshot().Requests
	if call(f.URL+"/", "GET", b.gateToken, "").Code != 403 || f.Snapshot().Requests != before {
		t.Fatal("traffic after stop")
	}
	// The same listener is a deny-all browser proxy, not an unrestricted CONNECT tunnel.
	r := httptest.NewRequest(http.MethodConnect, "http://example.invalid/", nil)
	w := httptest.NewRecorder()
	b.fetch(w, r)
	if w.Code != 403 {
		t.Fatal("proxy tunnel accepted")
	}
}
