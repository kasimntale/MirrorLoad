package main

import (
	"crypto/rand"
	"fmt"
	"os/exec"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

// Coordinator owns this handle, so it can query membership after worker exit.
// The worker joins before creating Node and closes its temporary assignment handle.
func prepareBrowserOwner(cmd *exec.Cmd) (func() (bool, bool), error) {
	kernel := syscall.NewLazyDLL("kernel32.dll")
	name := "Local\\MirrorLoad-" + rand.Text()
	wide, _ := syscall.UTF16PtrFromString(name)
	h, _, err := kernel.NewProc("CreateJobObjectW").Call(0, uintptr(unsafe.Pointer(wide)))
	if h == 0 {
		return nil, fmt.Errorf("worker job create: %w", err)
	}
	if err == syscall.ERROR_ALREADY_EXISTS {
		syscall.CloseHandle(syscall.Handle(h))
		return nil, fmt.Errorf("worker job identity collision")
	}
	limits := jobExtendedLimits{}
	limits.Basic.Flags = 0x2000
	ok, _, err := kernel.NewProc("SetInformationJobObject").Call(h, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits))
	if ok == 0 {
		syscall.CloseHandle(syscall.Handle(h))
		return nil, fmt.Errorf("worker job limits: %w", err)
	}
	cmd.Args = append(cmd.Args, name)
	var once sync.Once
	var confirmed, forced bool
	finish := func() (bool, bool) {
		once.Do(func() {
			defer syscall.CloseHandle(syscall.Handle(h))
			// JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, including ActiveProcesses.
			type accounting struct {
				Times                             [4]int64
				Faults, Total, Active, Terminated uint32
			}
			query := func() (uint32, bool) {
				var a accounting
				ok, _, _ := kernel.NewProc("QueryInformationJobObject").Call(h, 1, uintptr(unsafe.Pointer(&a)), unsafe.Sizeof(a), 0)
				return a.Active, ok != 0
			}
			active, valid := query()
			if valid && active == 0 {
				confirmed = true
				return
			}
			forced = true
			ok, _, _ := kernel.NewProc("TerminateJobObject").Call(h, 1)
			if ok == 0 {
				return
			}
			deadline := time.Now().Add(time.Second)
			for time.Now().Before(deadline) {
				active, valid = query()
				if valid && active == 0 {
					confirmed = true
					return
				}
				time.Sleep(10 * time.Millisecond)
			}
		})
		return confirmed, forced
	}
	return finish, nil
}
