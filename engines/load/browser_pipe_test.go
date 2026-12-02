package main

import (
	"os"
	"strings"
	"testing"
	"time"
)

type observedPipe struct {
	*os.File
	entered chan struct{}
}

func (p *observedPipe) Write(data []byte) (int, error) { close(p.entered); return p.File.Write(data) }

func TestBrowserStopInterruptsBlockedCommandWrite(t *testing.T) {
	read, write, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer read.Close()
	defer write.Close()
	pipe := &observedPipe{write, make(chan struct{})}
	b := &browserRun{input: pipe, cancel: func() {}, done: make(chan struct{}), changed: make(chan struct{})}
	close(b.done)
	sent := make(chan struct{})
	go func() { _ = b.send(strings.Repeat("x", 1<<20)); close(sent) }()
	select {
	case <-pipe.entered:
	case <-time.After(time.Second):
		t.Fatal("writer never entered")
	}
	stopped := make(chan struct{})
	go func() { b.Stop(); close(stopped) }()
	select {
	case <-stopped:
	case <-time.After(time.Second):
		write.Close()
		t.Fatal("Stop waited for command write mutex")
	}
	select {
	case <-sent:
	case <-time.After(time.Second):
		t.Fatal("pipe write remained blocked")
	}
}
