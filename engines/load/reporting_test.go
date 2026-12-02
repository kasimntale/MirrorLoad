package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestReportingInitializationIsAsynchronousAndGatesExecution(t *testing.T) {
	directory := t.TempDir()
	// Explicit storage-protocol double: keep initialization pending until released,
	// so this verifies control responsiveness without timing-based success claims.
	script := `import {createInterface} from 'node:readline';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
for await(const line of createInterface({input:process.stdin})) {
 const q=JSON.parse(line);
 if(q.operation==='init') await new Promise(resolve=>{const t=setInterval(()=>{if(existsSync(join(q.directory,'release'))){clearInterval(t);resolve();}},20);});
 process.stdout.write(JSON.stringify({result:{recovered:0,invalid:[]}})+'\n');
}`
	if err := os.WriteFile(filepath.Join(directory, "report-worker.ts"), []byte(script), 0600); err != nil {
		t.Fatal(err)
	}
	api := newAPI(context.Background())
	api.browserScript = filepath.Join(directory, "worker.ts")
	body, _ := json.Marshal(map[string]any{"operation": "init", "directory": directory})
	w := httptest.NewRecorder()
	api.ServeHTTP(w, httptest.NewRequest("POST", "/v1/reports", strings.NewReader(string(body))))
	if api.reporter != nil {
		defer api.reporter.close()
	}
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"ready":false`) {
		t.Fatalf("initialization must return pending: %d %s", w.Code, w.Body.String())
	}
	if api.reportingReady() == nil {
		t.Fatal("execution must wait for recovery")
	}
	stop := httptest.NewRecorder()
	api.ServeHTTP(stop, httptest.NewRequest("POST", "/v1/stop", strings.NewReader(`{}`)))
	if !strings.Contains(stop.Body.String(), "no test created") {
		t.Fatal("Stop must remain independent of pending recovery")
	}
	if err := os.WriteFile(filepath.Join(directory, "release"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case <-api.reporter.initialized:
	case <-time.After(10 * time.Second):
		t.Fatal("storage protocol double did not finish")
	}
	if err := api.reportingReady(); err != nil {
		t.Fatal(err)
	}
}

func TestReportingShutdownDuringInitialization(t *testing.T) {
	directory := t.TempDir()
	if err := os.WriteFile(filepath.Join(directory, "report-worker.ts"), []byte(`import {writeFileSync} from 'node:fs';import {join} from 'node:path';process.stdin.once('data',b=>writeFileSync(join(JSON.parse(b).directory,'entered'),'yes'));setInterval(()=>{},1000);`), 0600); err != nil {
		t.Fatal(err)
	}
	api := newAPI(context.Background())
	api.browserScript = filepath.Join(directory, "worker.ts")
	body, _ := json.Marshal(map[string]any{"operation": "init", "directory": directory})
	w := httptest.NewRecorder()
	api.ServeHTTP(w, httptest.NewRequest("POST", "/v1/reports", strings.NewReader(string(body))))
	if w.Code != 200 || api.reporter == nil {
		t.Fatal(w.Body.String())
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		if _, err := os.Stat(filepath.Join(directory, "entered")); err == nil {
			break
		}
		if time.Now().After(deadline) {
			api.reporter.close()
			t.Fatal("worker did not receive initialization")
		}
		time.Sleep(10 * time.Millisecond)
	}
	closed := make(chan struct{})
	go func() { api.reporter.close(); close(closed) }()
	select {
	case <-closed:
	case <-time.After(3 * time.Second):
		_ = api.reporter.command.Process.Kill()
		<-closed
		t.Fatal("reporter shutdown exceeded host cleanup budget during initialization")
	}
	if api.reporter.command != nil {
		t.Fatal("reporter not reaped")
	}
}
