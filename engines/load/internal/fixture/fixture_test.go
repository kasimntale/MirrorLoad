package fixture

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestResponseLedgerAndSnapshotIsolation(t *testing.T) {
	f := New()
	for _, path := range []string{"/a", "/error", "/redirect"} {
		f.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", path, nil))
	}
	s := f.Snapshot()
	if s.Requests != 3 || s.Statuses[200] != 1 || s.Statuses[503] != 1 || s.Statuses[302] != 1 {
		t.Fatal("incorrect fixture ledger", s)
	}
	s.Statuses[200] = 999
	if f.Snapshot().Statuses[200] != 1 {
		t.Fatal("snapshot exposed mutable status counters")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	f.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/slow", nil).WithContext(ctx))
	if f.Snapshot().AbortedResponses != 1 {
		t.Fatal("cancelled fixture response not distinguished")
	}
	f.ServeHTTP(failedWriter{header: http.Header{}}, httptest.NewRequest("GET", "/a", nil))
	if f.Snapshot().WriteFailures != 1 {
		t.Fatal("socket write failure not distinguished")
	}
}

type failedWriter struct{ header http.Header }

func (w failedWriter) Header() http.Header       { return w.header }
func (w failedWriter) WriteHeader(int)           {}
func (w failedWriter) Write([]byte) (int, error) { return 0, errors.New("injected write failure") }
