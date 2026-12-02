//go:build !windows

package main

import (
	"errors"
	"os/exec"
)

func prepareBrowserOwner(cmd *exec.Cmd) (func() (bool, bool), error) {
	if productionBuild == "true" {
		return nil, errors.New("Browser modes unavailable on Unix: native descendant containment is not yet qualified; HTTP mode remains available")
	}
	// Playwright creates detached browser groups on Unix. Worker-group exit alone
	// cannot establish descendant cleanup. Keep replacement blocked and reporting
	// truthful until a native-qualified owner can confirm those separate groups.
	return func() (bool, bool) { return cmd.Process == nil, false }, nil
}
