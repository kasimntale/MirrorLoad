package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"time"

	"mirrorload.local/coordinator/internal/fixture"
	"mirrorload.local/coordinator/internal/runner"
)

type Proof struct {
	Challenge string       `json:"challenge"`
	Scope     runner.Scope `json:"scope"`
}
type API struct {
	reportMu                sync.Mutex
	reporter                *reporting
	reportWG                sync.WaitGroup
	storageMu               sync.Mutex
	mu                      sync.Mutex
	ctx                     context.Context
	run                     *runner.Run
	proof                   *Proof
	authorized              bool
	fixture                 *fixture.Fixture
	closed                  bool
	browser                 *browserRun
	browserScript           string
	cancelledBrowserAttempt uint64
}

func newAPI(ctx context.Context) *API { return &API{ctx: ctx} }
func (a *API) Close() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.closed = true
	if a.browser != nil {
		a.browser.Stop()
	}
	if a.run != nil {
		a.run.Stop()
	}
	if a.fixture != nil {
		a.fixture.Close()
	}
}
func decode(w http.ResponseWriter, r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 32768)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if e := d.Decode(v); e != nil {
		return errors.New("invalid JSON command")
	}
	var extra any
	if d.Decode(&extra) != io.EOF {
		return errors.New("expected one JSON object")
	}
	return nil
}
func reply(w http.ResponseWriter, v any) {
	b, e := json.Marshal(v)
	if e != nil {
		http.Error(w, "encoding error", 500)
		return
	}
	w.Header().Set("Content-Length", strconv.Itoa(len(b)))
	_, _ = w.Write(b)
}
func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	fail := func(e error) { w.WriteHeader(400); reply(w, map[string]string{"error": e.Error()}) }
	if r.URL.RawQuery != "" {
		http.Error(w, "queries not supported", 400)
		return
	}
	if r.URL.Path == "/v1/reports" {
		a.reports(w, r)
		return
	}
	if r.URL.Path == "/v1/browser-discovery" {
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		result, err := discoverBrowsers(a.browserScript)
		if err != nil {
			fail(err)
			return
		}
		reply(w, result)
		return
	}
	if r.URL.Path == "/v1/workflow-storage" {
		a.workflowStorage(w, r)
		return
	}
	if r.URL.Path == "/v1/resource-update" {
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var q struct {
			ID     string                `json:"id"`
			Sample runner.ResourceSample `json:"sample"`
		}
		if err := decode(w, r, &q); err != nil {
			fail(err)
			return
		}
		a.mu.Lock()
		run := a.run
		a.mu.Unlock()
		if run == nil || run.Snapshot(0).ID != q.ID {
			reply(w, map[string]bool{"active": false})
			return
		}
		if err := run.Observe(q.Sample); err != nil {
			fail(err)
			return
		}
		s := run.Snapshot(0)
		reply(w, map[string]bool{"active": s.State == "running" || s.State == "stopping"})
		return
	}
	if strings.HasPrefix(r.URL.Path, "/v1/browser-") && r.URL.Path != "/v1/browser-start" {
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var stopAttempt uint64
		if r.URL.Path == "/v1/browser-stop" {
			var q struct {
				Attempt uint64 `json:"attempt"`
			}
			if e := decode(w, r, &q); e != nil {
				fail(e)
				return
			}
			stopAttempt = q.Attempt
		}
		a.mu.Lock()
		if r.URL.Path == "/v1/browser-stop" {
			a.cancelledBrowserAttempt = max(a.cancelledBrowserAttempt, stopAttempt)
		}
		b := a.browser
		a.mu.Unlock()
		if b == nil {
			if r.URL.Path == "/v1/browser-stop" && stopAttempt > 0 {
				reply(w, map[string]uint64{"cancelledAttempt": stopAttempt})
				return
			}
			fail(errors.New("no browser run exists"))
			return
		}
		switch r.URL.Path {
		case "/v1/browser-events":
			var q struct {
				Sequence uint64 `json:"sequence"`
			}
			if e := decode(w, r, &q); e != nil {
				fail(e)
				return
			}
			reply(w, b.Next(r.Context(), q.Sequence))
		case "/v1/browser-stop":
			if stopAttempt == 0 || b.config.Attempt == stopAttempt {
				b.Stop()
			}
			reply(w, b.Snapshot())
		case "/v1/browser-status":
			var q struct{}
			if e := decode(w, r, &q); e != nil {
				fail(e)
				return
			}
			reply(w, b.Snapshot())
		case "/v1/browser-command":
			var q struct {
				Action string `json:"action"`
				URL    string `json:"url"`
			}
			if e := decode(w, r, &q); e != nil {
				fail(e)
				return
			}
			if e := b.Command(q.Action, q.URL); e != nil {
				fail(e)
				return
			}
			reply(w, b.Snapshot())
		default:
			w.WriteHeader(404)
		}
		return
	}
	// Consume and validate empty command bodies as well. This keeps HTTP framing
	// deterministic for native clients and avoids close/reset races on Windows.
	for _, p := range []string{"/v1/fixture", "/v1/fixture-stats", "/v1/authorize", "/v1/start", "/v1/stop"} {
		if r.URL.Path == p && r.Method == "POST" {
			var empty struct{}
			if e := decode(w, r, &empty); e != nil {
				fail(e)
				return
			}
			break
		}
	}
	if r.URL.Path == "/v1/events" {
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var q struct {
			Sequence uint64 `json:"sequence"`
		}
		if e := decode(w, r, &q); e != nil {
			fail(e)
			return
		}
		a.mu.Lock()
		run := a.run
		a.mu.Unlock()
		if run == nil {
			fail(errors.New("no test created"))
			return
		}
		reply(w, run.Next(r.Context(), q.Sequence))
		return
	}
	// Stop avoids authorization/network-validation locks and cancels workers immediately.
	if r.URL.Path == "/v1/stop" {
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		a.mu.Lock()
		run := a.run
		a.mu.Unlock()
		if run == nil {
			fail(errors.New("no test created"))
			return
		}
		run.Stop()
		reply(w, run.Snapshot(0))
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.closed {
		fail(errors.New("coordinator shutting down"))
		return
	}
	if r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	active := a.run != nil && (a.run.Snapshot(0).State == "running" || a.run.Snapshot(0).State == "stopping")
	active = active || (a.browser != nil && a.browser.active())
	switch r.URL.Path {
	case "/v1/browser-start":
		if e := a.reportingReady(); e != nil {
			fail(e)
			return
		}
		if active {
			fail(errors.New("stop the current execution before changing modes"))
			return
		}
		if !a.authorized || a.proof == nil {
			fail(errors.New("authorize a target first"))
			return
		}
		var c BrowserConfig
		if e := decode(w, r, &c); e != nil {
			fail(e)
			return
		}
		if c.Attempt > 0 && c.Attempt <= a.cancelledBrowserAttempt {
			fail(errors.New("browser launch was cancelled before execution"))
			return
		}
		b, e := newBrowser(a.ctx, c, a.proof.Scope, a.fixture != nil && a.proof.Scope.Origin == a.fixture.URL, a.browserScript, func(b *browserRun) { a.reportBrowser(b, c) })
		if e != nil {
			fail(e)
			return
		}
		a.browser = b
		reply(w, b.Snapshot())
	case "/v1/fixture":
		if active {
			fail(errors.New("stop the current test first"))
			return
		}
		if a.fixture == nil {
			f, e := fixture.Start()
			if e != nil {
				fail(errors.New("cannot start fixture"))
				return
			}
			a.fixture = f
		}
		a.proof = &Proof{Challenge: runner.ID(), Scope: runner.Scope{Origin: a.fixture.URL, Environment: "local-fixture", Paths: append([]string{}, fixture.Paths...), MaxUsers: 1000, MaxRPS: 100, Expires: time.Now().Add(time.Hour).Unix()}}
		a.authorized = true
		reply(w, a.proof)
	case "/v1/fixture-stats":
		if a.fixture == nil {
			fail(errors.New("fixture is not started"))
			return
		}
		reply(w, a.fixture.Snapshot())
	case "/v1/challenge":
		if active {
			fail(errors.New("stop the current test first"))
			return
		}
		var s runner.Scope
		if e := decode(w, r, &s); e != nil {
			fail(e)
			return
		}
		if e := s.Validate(); e != nil {
			fail(e)
			return
		}
		u, _ := url.Parse(s.Origin)
		if u.Scheme != "https" || s.Environment == "local-fixture" {
			fail(errors.New("external authorization requires HTTPS and development or staging environment"))
			return
		}
		a.proof = &Proof{Challenge: runner.ID(), Scope: s}
		a.authorized = false
		reply(w, a.proof)
	case "/v1/authorize":
		if active {
			fail(errors.New("stop the current test first"))
			return
		}
		if a.proof == nil || a.proof.Scope.Environment == "local-fixture" {
			fail(errors.New("create an external challenge first"))
			return
		}
		tr := runner.Transport(a.proof.Scope.Origin, false, 1)
		defer tr.CloseIdleConnections()
		client := &http.Client{Transport: tr, Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		req, _ := http.NewRequestWithContext(a.ctx, "GET", a.proof.Scope.Origin+"/.well-known/mirrorload.json", nil)
		resp, e := client.Do(req)
		if e != nil {
			fail(errors.New("authorization document unavailable or destination denied"))
			return
		}
		defer resp.Body.Close()
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, 32769))
		if resp.StatusCode != 200 || readErr != nil || !matchesProof(body, *a.proof) {
			fail(errors.New("authorization document must exactly match the current challenge and scope"))
			return
		}
		a.authorized = true
		reply(w, a.proof)
	case "/v1/validate", "/v1/create":
		if r.URL.Path == "/v1/create" {
			if e := a.reportingReady(); e != nil {
				fail(e)
				return
			}
		}
		if !a.authorized || a.proof == nil {
			fail(errors.New("authorize a target before creating a test"))
			return
		}
		var c runner.Config
		if e := decode(w, r, &c); e != nil {
			fail(e)
			return
		}
		admission, e := c.Validate(a.proof.Scope)
		if e != nil {
			fail(e)
			return
		}
		if r.URL.Path == "/v1/validate" {
			reply(w, admission)
			return
		}
		if active {
			fail(errors.New("only one test may run at a time"))
			return
		}
		run, e := runner.New(c, a.proof.Scope, a.fixture != nil && a.proof.Scope.Origin == a.fixture.URL)
		if e != nil {
			fail(e)
			return
		}
		// A replaced, never-started draft must not leave a reporting collector alive.
		if a.run != nil {
			a.run.Stop()
		}
		a.run = run
		a.reportHTTP(run, c)
		reply(w, run.Snapshot(0))
	case "/v1/start":
		if a.browser != nil && a.browser.active() {
			fail(errors.New("stop browser mode first"))
			return
		}
		if a.run == nil {
			fail(errors.New("create a test first"))
			return
		}
		if e := a.run.Start(a.ctx); e != nil {
			fail(e)
			return
		}
		reply(w, a.run.Snapshot(0))
	case "/v1/status", "/v1/results":
		if a.run == nil {
			fail(errors.New("no test created"))
			return
		}
		var q struct {
			Offset int `json:"offset"`
		}
		if e := decode(w, r, &q); e != nil {
			fail(e)
			return
		}
		reply(w, a.run.Snapshot(q.Offset))
	default:
		w.WriteHeader(404)
	}
}

func matchesProof(body []byte, expected Proof) bool {
	if len(body) > 32768 {
		return false
	}
	var proof Proof
	d := json.NewDecoder(bytes.NewReader(body))
	d.DisallowUnknownFields()
	if d.Decode(&proof) != nil {
		return false
	}
	var extra any
	return d.Decode(&extra) == io.EOF && reflect.DeepEqual(proof, expected) && proof.Scope.Validate() == nil
}
