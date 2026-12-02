package main

import (
	"crypto/subtle"
	"encoding/json"
	"net/http"
)

type Health struct {
	Protocol       int    `json:"protocol"`
	Status         string `json:"status"`
	Service        string `json:"service"`
	LoadGeneration bool   `json:"loadGeneration"`
}

func handler(token, host string, apis ...*API) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		fail := func(status int, code string) {
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]string{"code": code})
		}
		if r.Host != host || len(r.Header.Values("Origin")) != 0 {
			fail(http.StatusForbidden, "forbidden_origin")
			return
		}
		if len(r.Header.Values("Authorization")) != 1 || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			fail(http.StatusUnauthorized, "unauthorized")
			return
		}
		if len(apis) > 0 && r.URL.Path != "/v1/health" {
			apis[0].ServeHTTP(w, r)
			return
		}
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", "GET")
			fail(http.StatusMethodNotAllowed, "method_not_allowed")
			return
		}
		if r.URL.Path != "/v1/health" || r.URL.RawQuery != "" {
			fail(http.StatusNotFound, "not_found")
			return
		}
		_ = json.NewEncoder(w).Encode(Health{Protocol: 1, Status: "ready", Service: "mirrorload-coordinator", LoadGeneration: len(apis) > 0})
	})
}
