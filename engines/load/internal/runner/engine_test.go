package runner

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"mirrorload.local/coordinator/internal/fixture"
)

func configuration(origin string, users int) (Config, Scope) {
	s := Scope{Origin: origin, Environment: "local-fixture", Paths: append([]string{}, fixture.Paths...), MaxUsers: 100, MaxRPS: 100, Expires: time.Now().Add(time.Hour).Unix()}
	c := Config{Target: origin + "/", Mode: "independent", Users: users, DurationSeconds: 15, PaceMinMs: 10, PaceMaxMs: 20, TimeoutMs: 1000, MaxRPS: 100, Navigation: "discover", MaxNavigations: 8, Profile: "balanced", Resources: Resources{CPUs: 4, TotalMiB: 8192, AvailableMiB: 4096, CPUPercent: 55, MemoryPercent: 30, ReserveMiB: 256}}
	return c, s
}
func launch(t *testing.T, c Config, s Scope) *Run {
	t.Helper()
	r, e := New(c, s, true)
	if e != nil {
		t.Fatal(e)
	}
	if e = r.Start(context.Background()); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(r.Stop)
	return r
}
func TestRealIndependentSessions(t *testing.T) {
	for _, users := range []int{10, 50} {
		t.Run(fmt.Sprint(users), func(t *testing.T) {
			f, e := fixture.Start()
			if e != nil {
				t.Fatal(e)
			}
			defer f.Close()
			c, s := configuration(f.URL, users)
			r := launch(t, c, s)
			r.Wait()
			got := r.Snapshot(0)
			observed := f.Snapshot()
			if got.Started != users || got.Completed != users || got.Active != 0 || len(observed.Sessions) != users || observed.IsolationErrors != 0 {
				t.Fatalf("session reconciliation: %+v / %+v", got, observed)
			}
			if got.Metrics.Total != observed.Requests || got.Metrics.Success != observed.Requests || got.Metrics.Failed != 0 || got.Metrics.Cancelled != 0 {
				t.Fatalf("metrics mismatch: %+v / %d", got.Metrics, observed.Requests)
			}
			cookies := map[string]string{}
			traces := map[string]string{}
			choices := map[string]bool{}
			for _, entry := range observed.Log {
				if entry.Cookie != "" {
					if entry.Cookie != entry.Session {
						t.Fatal("cookie leak")
					}
					cookies[entry.Session] = entry.Cookie
				}
				choices[entry.Path] = true
				traces[entry.Session] += entry.Path + ","
			}
			unique := map[string]bool{}
			for _, trace := range traces {
				unique[trace] = true
			}
			if len(unique) < 2 {
				t.Fatal("sessions followed identical paths")
			}
			if len(cookies) != users || len(choices) < 4 {
				t.Fatalf("missing cookie or navigation evidence: cookies %d paths %d", len(cookies), len(choices))
			}
			if got.Metrics.PeakInFlight > r.admission.InFlight || got.Metrics.Samples != observed.Requests || got.Metrics.AverageMs <= 0 {
				t.Fatal("invalid measured aggregation")
			}
			t.Logf("REAL TRAFFIC users=%d requests=%d isolated-cookie-sessions=%d paths=%d elapsed_ms=%d rps=%.2f mean_ms=%.3f peak_inflight=%d", users, observed.Requests, len(cookies), len(choices), got.ElapsedMs, got.Metrics.RPS, got.Metrics.AverageMs, got.Metrics.PeakInFlight)
		})
	}
}
func TestCancellationAndCleanup(t *testing.T) {
	f, _ := fixture.Start()
	defer f.Close()
	c, s := configuration(f.URL, 10)
	c.Target = f.URL + "/slow"
	c.TimeoutMs = 5000
	c.MaxNavigations = 100
	c.DurationSeconds = 30
	r := launch(t, c, s)
	deadline := time.Now().Add(2 * time.Second)
	for f.Snapshot().Requests < 2 && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	began := time.Now()
	r.Stop()
	if time.Since(began) > time.Second {
		t.Fatal("stop did not quiesce promptly")
	}
	before := f.Snapshot().Requests
	time.Sleep(150 * time.Millisecond)
	after := f.Snapshot().Requests
	got := r.Snapshot(0)
	if before != after || got.Active != 0 || got.Metrics.InFlight != 0 || got.State != "cancelled" || got.CancelledUsers != 10 {
		t.Fatalf("stop failure %+v", got)
	}
	if got.Metrics.Total != got.Metrics.Success+got.Metrics.Failed+got.Metrics.Cancelled {
		t.Fatal("attempt counters do not reconcile")
	}
	r.Stop()
	t.Logf("stop_ms=%d observed_requests=%d no activity after stop", time.Since(began).Milliseconds()-150, after)
}
func TestRatePacingAndConcurrency(t *testing.T) {
	var active, peak atomic.Int32
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		a := active.Add(1)
		defer active.Add(-1)
		for p := peak.Load(); a > p && !peak.CompareAndSwap(p, a); p = peak.Load() {
		}
		select {
		case <-time.After(100 * time.Millisecond):
		case <-r.Context().Done():
		}
		fmt.Fprint(w, "ok")
	}))
	defer target.Close()
	c, s := configuration(target.URL, 10)
	c.MaxRPS = 10
	c.MaxNavigations = 2
	c.Navigation = "start"
	r := launch(t, c, s)
	r.Wait()
	got := r.Snapshot(0)
	if got.Metrics.Total != 20 || got.ElapsedMs < 1900 || peak.Load() > int32(r.admission.InFlight) {
		t.Fatalf("rate/concurrency failed %+v peak=%d", got, peak.Load())
	}
	c.Users = 1
	c.MaxRPS = 100
	c.PaceMinMs = 200
	c.PaceMaxMs = 200
	c.MaxNavigations = 3
	r = launch(t, c, s)
	r.Wait()
	if r.Snapshot(0).ElapsedMs < 700 {
		t.Fatal("think time ignored")
	}
}
func TestTimeoutErrorsAndBodyLimit(t *testing.T) {
	for _, kind := range []string{"timeout", "error", "body", "network"} {
		t.Run(kind, func(t *testing.T) {
			target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch kind {
				case "network":
					if conn, _, err := w.(http.Hijacker).Hijack(); err == nil {
						_ = conn.Close()
					}
				case "timeout":
					<-r.Context().Done()
				case "error":
					w.WriteHeader(503)
				case "body":
					fmt.Fprint(w, strings.Repeat("x", BodyLimit+1))
				}
			}))
			defer target.Close()
			c, s := configuration(target.URL, 1)
			c.TimeoutMs = 50
			r := launch(t, c, s)
			r.Wait()
			got := r.Snapshot(0)
			if got.FailedUsers != 1 || got.Metrics.Failed != 1 || got.Metrics.Total != 1 {
				t.Fatalf("failure not tracked: %+v", got)
			}
			if kind == "error" && got.Metrics.Status[503] != 1 {
				t.Fatal("missing HTTP error count")
			}
			if kind == "network" && got.Metrics.NetworkFailures != 1 {
				t.Fatal("network failure not distinguished", got.Metrics)
			}
			if (kind == "error" && got.Metrics.HTTPErrors != 1) || (kind == "timeout" && got.Metrics.Timeouts != 1) || (kind == "body" && got.Metrics.BodyFailures != 1) {
				t.Fatal("failure category mismatch", got.Metrics)
			}
		})
	}
}
func TestRedirectContainment(t *testing.T) {
	var hits atomic.Int32
	trap := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hits.Add(1) }))
	defer trap.Close()
	for _, destination := range []string{trap.URL + "/", "/delete", "/unknown", "file:///tmp/a", "/redirect"} {
		t.Run(destination, func(t *testing.T) {
			target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, destination, 302) }))
			defer target.Close()
			c, s := configuration(target.URL, 1)
			r := launch(t, c, s)
			r.Wait()
			if r.Snapshot(0).FailedUsers != 1 || hits.Load() != 0 {
				t.Fatal("redirect containment failed")
			}
		})
	}
}
func TestNormalizationAndDiscovery(t *testing.T) {
	base, _ := url.Parse("https://example.test/a")
	_, s := configuration("https://example.test", 1)
	for _, raw := range []string{"javascript:alert(1)", "https://evil.test/a", "/delete", "/a?q=1", "/%61", "/a/../b", "//other.test/a"} {
		u, e := Normalize(raw, nil)
		if e == nil && s.Allows(u) {
			t.Fatalf("accepted %s", raw)
		}
	}
	u, e := Normalize("b#section", base)
	if e != nil || u.String() != "https://example.test/b" {
		t.Fatal(u, e)
	}
	links := Links([]byte(`<script>"<a href='/c'>"</script><!-- <a href='/c'> --><a href="/b#one">B</a><a href="/b">B again</a><a href='javascript:x'>bad</a><a href='/delete'>bad</a><a href='/a'>A`), "text/html; charset=utf-8", base, s)
	if len(links) != 2 || links[0].Path != "/b" || links[1].Path != "/a" {
		t.Fatal(links)
	}
	if len(Links([]byte(`<a href='/b'>`), "application/json", base, s)) != 0 {
		t.Fatal("parsed non-HTML")
	}
}
func TestInvalidConfigurationAndAdmission(t *testing.T) {
	c, s := configuration("http://127.0.0.1:12345", 10)
	for _, change := range []func(*Config){func(c *Config) { c.Users = 0 }, func(c *Config) { c.MaxRPS = 0 }, func(c *Config) { c.Mode = "browser" }, func(c *Config) { c.PaceMaxMs = 1 }, func(c *Config) { c.Target += "delete" }, func(c *Config) { c.Resources.AvailableMiB = 100 }, func(c *Config) { c.TimeoutMs = 0 }, func(c *Config) { c.Profile = "unknown" }} {
		bad := c
		change(&bad)
		if _, e := New(bad, s, true); e == nil {
			t.Fatal("invalid config accepted")
		}
	}
	s.Expires = time.Now().Add(-time.Second).Unix()
	if _, e := New(c, s, true); e == nil {
		t.Fatal("expired scope accepted")
	}
}
func TestPrivateDialDenied(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "::1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.100.100.200", "0.0.0.0", "fc00::1"} {
		if publicIP(net.ParseIP(ip)) {
			t.Fatal("private address accepted", ip)
		}
	}
	tr := Transport("https://127.0.0.1:1", false, 1)
	defer tr.CloseIdleConnections()
	if _, e := tr.DialContext(context.Background(), "tcp", "127.0.0.1:1"); e == nil {
		t.Fatal("loopback dial accepted")
	}
}
func TestStopBeforeStartAndSubscriber(t *testing.T) {
	c, s := configuration("http://127.0.0.1:12345", 1)
	r, e := New(c, s, true)
	if e != nil {
		t.Fatal(e)
	}
	r.Stop()
	r.Stop()
	if r.Start(context.Background()) == nil {
		t.Fatal("restarted cancelled draft")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if r.Next(ctx, 999).State != "cancelled" {
		t.Fatal("subscription lost terminal state")
	}
}

func TestConnectionReuseAndClosure(t *testing.T) {
	var opened, closed atomic.Int32
	target := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "ok") }))
	target.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			opened.Add(1)
		}
		if state == http.StateClosed {
			closed.Add(1)
		}
	}
	target.Start()
	defer target.Close()
	c, s := configuration(target.URL, 1)
	c.Navigation = "start"
	c.MaxNavigations = 5
	r := launch(t, c, s)
	r.Wait()
	if r.Snapshot(0).Metrics.Success != 5 || opened.Load() != 1 {
		t.Fatal("requests did not reuse a connection", opened.Load())
	}
	deadline := time.Now().Add(time.Second)
	for closed.Load() != 1 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if closed.Load() != 1 {
		t.Fatal("run retained idle connections")
	}
}

func TestCookieLimitIsExplicit(t *testing.T) {
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for i := 0; i < 65; i++ {
			http.SetCookie(w, &http.Cookie{Name: fmt.Sprintf("c%d", i), Value: "v", Path: "/"})
		}
		fmt.Fprint(w, "ok")
	}))
	defer target.Close()
	c, s := configuration(target.URL, 1)
	r := launch(t, c, s)
	r.Wait()
	got := r.Snapshot(0)
	if got.FailedUsers != 1 || got.Sessions[0].Error != "cookie storage input limit exceeded" || got.Metrics.Success != 1 {
		t.Fatal("cookie cap was not reported", got)
	}
}

func TestAuthorizationExpiryCancelsInFlight(t *testing.T) {
	f, _ := fixture.Start()
	defer f.Close()
	c, s := configuration(f.URL, 2)
	c.Target = f.URL + "/slow"
	c.TimeoutMs = 5000
	s.Expires = time.Now().Add(2 * time.Second).Unix()
	r := launch(t, c, s)
	r.Wait()
	got := r.Snapshot(0)
	if got.State != "cancelled" || got.Active != 0 || got.Metrics.InFlight != 0 {
		t.Fatal("authorization expiry did not cancel run", got)
	}
}
