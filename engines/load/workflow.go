package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os/exec"
	"path/filepath"
	"time"
)

// Storage is a short-lived local adapter using the same pinned Node runtime.
// It never receives browser credentials or starts a browser.
func (a *API) workflowStorage(w http.ResponseWriter, r *http.Request) {
	fail := func(message string) { w.WriteHeader(400); reply(w, map[string]string{"error": message}) }
	if r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	var q struct {
		Directory string          `json:"directory"`
		Operation string          `json:"operation"`
		ID        string          `json:"id,omitempty"`
		Workflow  json.RawMessage `json:"workflow,omitempty"`
	}
	if decode(w, r, &q) != nil || !filepath.IsAbs(q.Directory) {
		fail("Invalid storage command")
		return
	}
	if q.Operation != "list" && q.Operation != "save" && q.Operation != "delete" && q.Operation != "duplicate" {
		fail("Unsupported storage operation")
		return
	}
	if !a.storageMu.TryLock() {
		fail("Workflow storage is busy; retry after the current operation")
		return
	}
	defer a.storageMu.Unlock()
	a.mu.Lock()
	closed := a.closed
	browser := a.browser
	script := a.browserScript
	a.mu.Unlock()
	if closed {
		fail("Coordinator shutting down")
		return
	}
	if q.Operation != "list" && browser != nil && browser.active() {
		fail("Stop browser execution before editing saved workflows")
		return
	}
	if !filepath.IsAbs(script) {
		fail("Workflow storage runtime unavailable")
		return
	}
	ctx, cancel := context.WithTimeout(a.ctx, 6*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, nodeRuntime(), workerModule(script, "workflow-storage-cli"))
	configureBrowserProcess(command)
	body, _ := json.Marshal(q)
	command.Stdin = bytes.NewReader(body)
	var output limitedStorageOutput
	command.Stdout = &output
	err := command.Run()
	var result any
	if json.Unmarshal(output.Bytes(), &result) != nil {
		fail("Workflow storage failed; check database permissions and runtime")
		return
	}
	if err != nil {
		w.WriteHeader(400)
	}
	reply(w, result)
}

type limitedStorageOutput struct{ bytes.Buffer }

func (b *limitedStorageOutput) Write(p []byte) (int, error) {
	if b.Len()+len(p) > 262144 {
		return 0, errors.New("workflow list exceeds response limit")
	}
	return b.Buffer.Write(p)
}
