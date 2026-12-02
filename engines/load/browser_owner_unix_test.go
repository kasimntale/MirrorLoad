//go:build !windows

package main

import (
	"os/exec"
	"testing"
)

func TestUnixReleaseBrowserFailsBeforeUncontainedSpawn(t *testing.T) {
	productionBuild = "true"
	t.Cleanup(func() { productionBuild = "false" })
	cmd := exec.Command("not-launched")
	if _, err := prepareBrowserOwner(cmd); err == nil || cmd.Process != nil {
		t.Fatal("unqualified release browser was allowed")
	}
}
