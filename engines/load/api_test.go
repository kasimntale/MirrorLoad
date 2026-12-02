package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"mirrorload.local/coordinator/internal/runner"
)

func TestAuthenticatedExecutionLifecycle(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	api := newAPI(ctx)
	defer api.Close()
	h := handler("test-secret", "127.0.0.1:4567", api)
	request := func(op string, body any, authorized bool) *httptest.ResponseRecorder {
		b, _ := json.Marshal(body)
		r := httptest.NewRequest("POST", "/v1/"+op, bytes.NewReader(b))
		r.Host = "127.0.0.1:4567"
		if authorized {
			r.Header.Set("Authorization", "Bearer test-secret")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	for _, op := range []string{"resource-update", "fixture", "challenge", "authorize", "create", "validate", "start", "stop", "status", "events", "results", "fixture-stats", "browser-start", "browser-status", "browser-events", "browser-command", "browser-stop"} {
		if request(op, map[string]any{}, false).Code != 401 {
			t.Fatal("unauthenticated operation", op)
		}
	}
	if request("create", map[string]any{}, true).Code != 400 {
		t.Fatal("unscoped create accepted")
	}
	w := request("fixture", map[string]any{}, true)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var proof Proof
	_ = json.Unmarshal(w.Body.Bytes(), &proof)
	c := runner.Config{Target: proof.Scope.Origin + "/", Mode: "independent", Users: 10, DurationSeconds: 10, PaceMinMs: 10, PaceMaxMs: 20, TimeoutMs: 1000, MaxRPS: 50, Navigation: "discover", MaxNavigations: 5, Profile: "balanced", Resources: runner.Resources{CPUs: 4, TotalMiB: 8192, AvailableMiB: 4096, CPUPercent: 55, MemoryPercent: 30, ReserveMiB: 256}}
	for _, op := range []string{"validate", "create"} {
		if w = request(op, c, true); w.Code != 200 {
			t.Fatal(op, w.Body.String())
		}
	}
	if w = request("start", map[string]any{}, true); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if request("create", c, true).Code != 400 || request("start", map[string]any{}, true).Code != 400 {
		t.Fatal("overlapping run accepted")
	}
	wrong := request("resource-update", map[string]any{"id": "previous-run", "sample": runner.ResourceSample{AvailableMiB: 0}}, true)
	if wrong.Code != 200 || api.run.Snapshot(0).ResourceWarning != "" {
		t.Fatal("stale resource sampler affected current run")
	}
	api.run.Wait()
	var result runner.Snapshot
	w = request("results", map[string]int{"offset": 0}, true)
	_ = json.Unmarshal(w.Body.Bytes(), &result)
	stats := api.fixture.Snapshot()
	if result.Started != 10 || result.Completed != 10 || result.Metrics.Total != stats.Requests || stats.IsolationErrors != 0 || len(stats.Sessions) != 10 {
		t.Fatalf("API real traffic failed %+v", result)
	}
	if request("stop", map[string]any{}, true).Code != 200 {
		t.Fatal("terminal stop not idempotent")
	}
	t.Logf("API real traffic: 10 isolated sessions, %d actual requests", stats.Requests)
	// Application parent loss cancels the running engine, not merely its HTTP listener.
	c.Target = proof.Scope.Origin + "/slow"
	c.TimeoutMs = 5000
	c.MaxNavigations = 100
	if request("create", c, true).Code != 200 || request("start", map[string]any{}, true).Code != 200 {
		t.Fatal("second run failed")
	}
	cancel()
	done := make(chan struct{})
	go func() { api.Close(); close(done) }()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("parent shutdown did not release engine")
	}
	if api.run.Snapshot(0).Active != 0 {
		t.Fatal("sessions survived shutdown")
	}
}
func TestMalformedCommandsAndExternalScope(t *testing.T) {
	api := newAPI(context.Background())
	defer api.Close()
	for _, body := range []string{"null", "{} {}", "{\"unknown\":true}", "[]"} {
		r := httptest.NewRequest("POST", "/v1/challenge", bytes.NewBufferString(body))
		w := httptest.NewRecorder()
		api.ServeHTTP(w, r)
		if w.Code != 400 {
			t.Fatal("invalid command accepted", body)
		}
	}
	s := runner.Scope{Origin: "http://127.0.0.1:9", Environment: "staging", Paths: []string{"/"}, MaxUsers: 10, MaxRPS: 10, Expires: time.Now().Add(time.Minute).Unix()}
	b, _ := json.Marshal(s)
	w := httptest.NewRecorder()
	api.ServeHTTP(w, httptest.NewRequest("POST", "/v1/challenge", bytes.NewReader(b)))
	if w.Code != 400 {
		t.Fatal("external HTTP accepted")
	}
	s.Origin = "https://127.0.0.1:9"
	b, _ = json.Marshal(s)
	w = httptest.NewRecorder()
	api.ServeHTTP(w, httptest.NewRequest("POST", "/v1/challenge", bytes.NewReader(b)))
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	w = httptest.NewRecorder()
	api.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/v1/authorize", bytes.NewBufferString("{}")))
	if w.Code != 400 || api.authorized {
		t.Fatal("private target authorized")
	}
}

func TestAuthorizationEvidenceBinding(t *testing.T) {
	expected := Proof{Challenge: runner.ID(), Scope: runner.Scope{Origin: "https://example.test", Environment: "staging", Paths: []string{"/"}, MaxUsers: 10, MaxRPS: 10, Expires: time.Now().Add(time.Minute).Unix()}}
	body, _ := json.Marshal(expected)
	if !matchesProof(body, expected) {
		t.Fatal("valid exact proof denied")
	}
	for _, bad := range [][]byte{append(append([]byte{}, body...), []byte(" {}")...), []byte("null"), bytes.Repeat([]byte(" "), 32769)} {
		if matchesProof(bad, expected) {
			t.Fatal("malformed proof accepted")
		}
	}
	for _, change := range []func(*Proof){func(p *Proof) { p.Challenge = "other" }, func(p *Proof) { p.Scope.MaxUsers = 100 }, func(p *Proof) { p.Scope.Environment = "development" }, func(p *Proof) { p.Scope.Paths = []string{"/a"} }, func(p *Proof) { p.Scope.Expires = time.Now().Add(-time.Second).Unix() }} {
		bad := expected
		change(&bad)
		encoded, _ := json.Marshal(bad)
		if matchesProof(encoded, expected) {
			t.Fatal("mismatched authorization evidence accepted")
		}
	}
}
