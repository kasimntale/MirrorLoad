package main

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWorkflowStorageBusyDoesNotBlockEmergencyStop(t *testing.T) {
	api := newAPI(context.Background())
	api.storageMu.Lock()
	defer api.storageMu.Unlock()
	stop := httptest.NewRecorder()
	api.ServeHTTP(stop, httptest.NewRequest("POST", "/v1/browser-stop", strings.NewReader(`{"attempt":1}`)))
	if stop.Code != 200 || !strings.Contains(stop.Body.String(), "cancelledAttempt") {
		t.Fatalf("stop failed: %d %s", stop.Code, stop.Body.String())
	}
}
func TestWorkflowStorageRejectsMalformedCommands(t *testing.T) {
	api := newAPI(context.Background())
	for _, body := range []string{`{}`, `{"directory":"relative","operation":"list"}`, `{"directory":"relative","operation":"script","code":"forbidden"}`} {
		response := httptest.NewRecorder()
		api.ServeHTTP(response, httptest.NewRequest("POST", "/v1/workflow-storage", strings.NewReader(body)))
		if response.Code != 400 {
			t.Fatalf("accepted malformed storage command: %s", body)
		}
	}
}
func TestWorkflowOutputIsBounded(t *testing.T) {
	var output limitedStorageOutput
	if _, err := output.Write(make([]byte, 262144)); err != nil {
		t.Fatal(err)
	}
	if _, err := output.Write([]byte("x")); err == nil {
		t.Fatal("accepted oversized output")
	}
}
