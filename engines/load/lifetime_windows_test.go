package main

import (
	"bufio"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"syscall"
	"testing"
	"time"
)

func TestLifetimeOwnsDescendantAfterCoordinatorCrash(t *testing.T) {
	if os.Getenv("MIRRORLOAD_JOB_HELPER") == "1" {
		if err := establishLifetime(); err != nil {
			panic(err)
		}
		child := exec.Command("node", "-e", "setInterval(()=>{},1000)")
		if err := child.Start(); err != nil {
			panic(err)
		}
		fmt.Println(child.Process.Pid)
		for {
			time.Sleep(time.Second)
		}
	}
	cmd := exec.Command(os.Args[0], "-test.run=^TestLifetimeOwnsDescendantAfterCoordinatorCrash$")
	cmd.Env = append(os.Environ(), "MIRRORLOAD_JOB_HELPER=1")
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }()
	scanner := bufio.NewScanner(pipe)
	if !scanner.Scan() {
		t.Fatal("helper failed before child identity")
	}
	pid, err := strconv.Atoi(scanner.Text())
	if err != nil {
		t.Fatal(err)
	}
	// A retained kernel handle identifies this exact process even after PID reuse.
	handle, err := syscall.OpenProcess(0x100000|0x1000, false, uint32(pid))
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.CloseHandle(handle)
	var created, exited, kernel, user syscall.Filetime
	if err = syscall.GetProcessTimes(handle, &created, &exited, &kernel, &user); err != nil {
		t.Fatal(err)
	}
	t.Logf("observed pid=%d creation=%d", pid, created.Nanoseconds())
	if err = cmd.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	status, err := syscall.WaitForSingleObject(handle, 5000)
	if err != nil || status != 0 {
		t.Fatalf("owned descendant did not terminate: status=%d error=%v", status, err)
	}
}
