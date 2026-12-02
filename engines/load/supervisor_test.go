package main

import (
	"os"
	"testing"
)

func TestMain(m *testing.M) {
	if (len(os.Args) == 3 || len(os.Args) == 4) && os.Args[1] == "--supervise-browser-worker" {
		main()
		os.Exit(0)
	}
	os.Exit(m.Run())
}
