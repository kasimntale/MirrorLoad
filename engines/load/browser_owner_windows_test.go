package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
)

func TestBrowserOwnerReapsChildAfterWorkerExit(t *testing.T) {
	// This sibling is outside the per-run Job and must survive its termination.
	canary := exec.Command("node", "-e", "setInterval(()=>{},1000)")
	if err := canary.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = canary.Process.Kill(); _ = canary.Wait() }()
	canaryHandle, err := syscall.OpenProcess(0x100000, false, uint32(canary.Process.Pid))
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.CloseHandle(canaryHandle)
	directory := t.TempDir()
	script := filepath.Join(directory, "worker.cjs")
	identity := filepath.Join(directory, "pid")
	source := `const c=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',detached:true});c.unref();require('node:fs').writeFileSync(require('node:path').join(__dirname,'pid'),String(c.pid));`
	if err := os.WriteFile(script, []byte(source), 0600); err != nil {
		t.Fatal(err)
	}
	cmd := browserWorkerCommand(script)
	configureBrowserProcess(cmd)
	finish, err := prepareBrowserOwner(cmd)
	if err != nil {
		t.Fatal(err)
	}
	defer finish()
	if err = cmd.Run(); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(identity)
	if err != nil {
		t.Fatal(err)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	handle, err := syscall.OpenProcess(0x100000|0x1000, false, uint32(pid))
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.CloseHandle(handle)
	var created, exit, kernel, user syscall.Filetime
	if err = syscall.GetProcessTimes(handle, &created, &exit, &kernel, &user); err != nil {
		t.Fatal(err)
	}
	t.Logf("retained identity pid=%d created=%d", pid, created.Nanoseconds())
	confirmed, forced := finish()
	if !confirmed || !forced {
		t.Fatalf("confirmation=%v forced=%v", confirmed, forced)
	}
	status, err := syscall.WaitForSingleObject(handle, 1000)
	if err != nil || status != 0 {
		t.Fatalf("descendant survived: %d %v", status, err)
	}
	again, againForced := finish()
	if again != confirmed || againForced != forced {
		t.Fatal("cleanup is not idempotent")
	}
	if state, err := syscall.WaitForSingleObject(canaryHandle, 0); err != nil || state != 258 {
		t.Fatalf("unrelated sibling did not survive: %d %v", state, err)
	}
}
