//go:build !windows

package main

// Existing worker process groups remain the Unix implementation. Windows job
// guarantees must not be advertised for these platforms without native tests.
func establishLifetime() error { return nil }
