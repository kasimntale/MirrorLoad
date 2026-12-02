package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestAuthenticatedHealthAndRejections(t *testing.T) {
	cases := []struct {
		name, method, path, host, token, origin string
		status                                  int
	}{
		{"ready", "GET", "/v1/health", "127.0.0.1:4567", "secret", "", 200},
		{"missing auth", "GET", "/v1/health", "127.0.0.1:4567", "", "", 401},
		{"wrong auth", "GET", "/v1/health", "127.0.0.1:4567", "other", "", 401},
		{"host attack", "GET", "/v1/health", "attacker.test", "secret", "", 403},
		{"web origin", "GET", "/v1/health", "127.0.0.1:4567", "secret", "https://attacker.test", 403},
		{"mutation denied", "POST", "/v1/health", "127.0.0.1:4567", "secret", "", 405},
		{"no load route", "GET", "/v1/start", "127.0.0.1:4567", "secret", "", 404},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			req := httptest.NewRequest(c.method, c.path, nil)
			req.Host = c.host
			if c.token != "" {
				req.Header.Set("Authorization", "Bearer "+c.token)
			}
			if c.origin != "" {
				req.Header.Set("Origin", c.origin)
			}
			response := httptest.NewRecorder()
			handler("secret", "127.0.0.1:4567").ServeHTTP(response, req)
			if response.Code != c.status {
				t.Fatalf("got %d want %d", response.Code, c.status)
			}
			if c.status == 200 {
				var h Health
				if err := json.Unmarshal(response.Body.Bytes(), &h); err != nil || h.Protocol != 1 || h.LoadGeneration || h.Status != "ready" {
					t.Fatal("invalid capabilities", h, err)
				}
			}
		})
	}
}

func TestConfigValidation(t *testing.T) {
	for _, body := range []string{`{"port":-1}`, `{"port":65536}`, `{"shutdownSeconds":0}`, `{"shutdownSeconds":11}`, `{"target":"https://example.test"}`, `{} {}`, `null`, `garbage`} {
		t.Run(body, func(t *testing.T) {
			file := filepath.Join(t.TempDir(), "config.json")
			if err := os.WriteFile(file, []byte(body), 0600); err != nil {
				t.Fatal(err)
			}
			if _, err := loadConfig(file); err == nil {
				t.Fatal("accepted invalid config")
			}
		})
	}
	c, err := loadConfig("")
	if err != nil || c.Port != 0 || c.ShutdownSeconds != 5 {
		t.Fatal(c, err)
	}
	file := filepath.Join(t.TempDir(), "config.json")
	_ = os.WriteFile(file, []byte(`{"port":1234,"shutdownSeconds":2}`), 0600)
	c, err = loadConfig(file)
	if err != nil || c.Port != 1234 || c.ShutdownSeconds != 2 {
		t.Fatal(c, err)
	}
	if _, err = loadConfig(filepath.Join(t.TempDir(), "missing")); err == nil {
		t.Fatal("missing config silently accepted")
	}
}
