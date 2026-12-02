package main

import "testing"

func TestUnconfirmedCleanupBlocksReplacement(t *testing.T) {
	for _, state := range []string{"stopped", "failed"} {
		b := &browserRun{snapshot: BrowserSnapshot{State: state, Cleanup: "pending"}}
		if !b.active() {
			t.Fatal("unconfirmed process ownership permitted replacement")
		}
		b.snapshot.Cleanup = "complete"
		if b.active() {
			t.Fatal("confirmed terminal run remained active")
		}
	}
}
