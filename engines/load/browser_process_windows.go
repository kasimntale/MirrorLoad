package main

import (
	"os"
	"os/exec"
	"syscall"
)

func browserWorkerCommand(script string) *exec.Cmd {
	self, err := os.Executable()
	if err != nil {
		return exec.Command("", "")
	}
	return exec.Command(self, "--supervise-browser-worker", script)
}

func configureBrowserProcess(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x08000000}
}
func killBrowserProcess(c *exec.Cmd) {
	// Fallback for the supervisor after owner Job termination. The retained
	// process handle cannot target a recycled PID; no tree enumeration is used.
	_ = c.Process.Kill()
}
