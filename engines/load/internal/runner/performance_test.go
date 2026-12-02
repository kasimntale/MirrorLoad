package runner

import (
	"fmt"
	"net/url"
	"strings"
	"testing"
)

// No target traffic: isolates snapshot cost from scheduling and network timing.
func BenchmarkSnapshot(b *testing.B) {
	for _, users := range []int{10, 100, 1000} {
		b.Run(fmt.Sprint(users), func(b *testing.B) {
			r := &Run{sessions: make([]Session, users), snapshot: Snapshot{Metrics: Metrics{Status: map[int]int{200: 100}}}}
			for i := range r.sessions {
				r.sessions[i].State = "running"
			}
			b.ReportAllocs()
			b.ResetTimer()
			for b.Loop() {
				r.Snapshot(0)
			}
		})
	}
}

func BenchmarkSignal(b *testing.B) {
	r := &Run{changed: make(chan struct{})}
	b.ReportAllocs()
	for b.Loop() {
		r.signal()
	}
}

func BenchmarkLinks(b *testing.B) {
	base, _ := url.Parse("https://example.test/a")
	_, scope := configuration("https://example.test", 1)
	body := []byte(strings.Repeat(`<div>fixture content</div>`, 4096) + `<a href="/b">B</a>`)
	b.ReportAllocs()
	b.SetBytes(int64(len(body)))
	for b.Loop() {
		Links(body, "text/html", base, scope)
	}
}
