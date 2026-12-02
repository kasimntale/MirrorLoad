// Package fixture provides the owned, loopback-only target used by the desktop and tests.
package fixture

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"sync"
	"time"
)

var Paths = []string{"/", "/a", "/b", "/c", "/cookie", "/echo", "/redirect", "/slow", "/error", "/mirror", "/mirror/next", "/mirror/spa", "/mirror/observe", "/mirror/categories"}

type Entry struct {
	Session string `json:"session"`
	Path    string `json:"path"`
	Cookie  string `json:"cookie"`
}
type Stats struct {
	Statuses         map[int]int    `json:"statuses"`
	AbortedResponses int            `json:"abortedResponses"`
	WriteFailures    int            `json:"writeFailures"`
	Requests         int            `json:"requests"`
	IsolationErrors  int            `json:"isolationErrors"`
	Sessions         map[string]int `json:"sessions"`
	Paths            map[string]int `json:"paths"`
	Log              []Entry        `json:"log"`
}
type Fixture struct {
	mu     sync.Mutex
	stats  Stats
	server *http.Server
	URL    string
}

func New() *Fixture {
	return &Fixture{stats: Stats{Statuses: map[int]int{}, Sessions: map[string]int{}, Paths: map[string]int{}, Log: []Entry{}}}
}
func Start() (*Fixture, error) {
	f := New()
	l, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return nil, e
	}
	f.URL = "http://" + l.Addr().String()
	f.server = &http.Server{Handler: f, ReadHeaderTimeout: 2 * time.Second, ReadTimeout: 3 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 10 * time.Second, MaxHeaderBytes: 8192}
	go func() { _ = f.server.Serve(l) }()
	return f, nil
}
func (f *Fixture) Close() {
	if f.server != nil {
		_ = f.server.Close()
	}
}
func (f *Fixture) Snapshot() Stats {
	f.mu.Lock()
	defer f.mu.Unlock()
	s := f.stats
	s.Statuses = map[int]int{}
	for status, count := range f.stats.Statuses {
		s.Statuses[status] = count
	}
	s.Sessions = map[string]int{}
	for k, v := range f.stats.Sessions {
		s.Sessions[k] = v
	}
	s.Paths = map[string]int{}
	for k, v := range f.stats.Paths {
		s.Paths[k] = v
	}
	s.Log = append([]Entry{}, f.stats.Log...)
	return s
}
func (f *Fixture) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" {
		w.WriteHeader(405)
		return
	}
	response := &observedResponse{ResponseWriter: w}
	w = response
	defer func() {
		f.mu.Lock()
		defer f.mu.Unlock()
		if response.status == 0 && r.Context().Err() != nil {
			f.stats.AbortedResponses++
		} else {
			status := response.status
			if status == 0 {
				status = 200
			}
			f.stats.Statuses[status]++
		}
		if response.failed {
			f.stats.WriteFailures++
		}
	}()
	id := r.Header.Get("X-MirrorLoad-Session")
	if len(id) > 64 {
		id = "invalid"
	}
	cookie := ""
	if c, e := r.Cookie("fixture-session"); e == nil {
		cookie = c.Value
	}
	if len(cookie) > 64 {
		cookie = "invalid"
	}
	loggedPath := "/(unsupported)"
	for _, p := range Paths {
		if p == r.URL.Path {
			loggedPath = p
			break
		}
	}
	f.mu.Lock()
	f.stats.Requests++
	f.stats.Paths[loggedPath]++
	if len(f.stats.Sessions) < 1000 || f.stats.Sessions[id] > 0 {
		f.stats.Sessions[id]++
	}
	if cookie != "" && cookie != id {
		f.stats.IsolationErrors++
	}
	if len(f.stats.Log) < 512 {
		f.stats.Log = append(f.stats.Log, Entry{id, loggedPath, cookie})
	}
	f.mu.Unlock()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	switch r.URL.Path {
	case "/mirror", "/mirror/next", "/mirror/spa", "/mirror/categories":
		http.SetCookie(w, &http.Cookie{Name: "fixture-session", Value: id, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		fmt.Fprint(w, mirrorPage)
		return
	case "/mirror/observe":
		fmt.Fprint(w, "observed")
		return
	case "/", "/cookie":
		http.SetCookie(w, &http.Cookie{Name: "fixture-session", Value: id, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
	case "/echo":
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"cookie": cookie})
		return
	case "/redirect":
		http.Redirect(w, r, "/a", 302)
		return
	case "/slow":
		select {
		case <-time.After(2 * time.Second):
		case <-r.Context().Done():
			return
		}
	case "/error":
		w.WriteHeader(503)
		fmt.Fprint(w, "controlled failure")
		return
	case "/a", "/b", "/c":
	default:
		w.WriteHeader(404)
		return
	}
	fmt.Fprint(w, `<!doctype html><title>MirrorLoad local fixture</title><h1>Local HTTP fixture</h1><a href="/a">A</a><a href="/b">B</a><a href="/c">C</a><a href="/echo">Echo</a><a href="/redirect">Redirect</a><a href="/cookie">Cookie</a><a href="/delete">Forbidden</a><a href="http://127.0.0.1:1/">Outside scope</a>`)
}

// Status means the response attempted by the fixture, not proof the client
// received its body. Aborted handlers and failed socket writes are separate.
type observedResponse struct {
	http.ResponseWriter
	status int
	failed bool
}

func (w *observedResponse) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}
func (w *observedResponse) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	n, err := w.ResponseWriter.Write(body)
	if err != nil {
		w.failed = true
	}
	return n, err
}
