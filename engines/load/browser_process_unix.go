//go:build !windows

package main

import (
	"os/exec"
	"syscall"
)

func configureBrowserProcess(c *exec.Cmd)          { c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} }
func browserWorkerCommand(script string) *exec.Cmd { return exec.Command(nodeRuntime(), script) }
func killBrowserProcess(c *exec.Cmd) {
	// os.Process serializes Kill against Wait. Never signal a numeric group ID
	// after its leader may have been reaped and its PID reused.
	_ = c.Process.Kill()
}
