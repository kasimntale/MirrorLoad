package main

import (
	"fmt"
	"os"
	"syscall"
	"unsafe"
)

// The coordinator joins before it creates any children. The sole, non-inherited
// handle intentionally lives until OS process teardown. Closing it in a defer
// would terminate the coordinator itself before normal exit reporting finishes.
var lifetimeJob syscall.Handle

type jobBasicLimits struct {
	ProcessTime, JobTime                 int64
	Flags                                uint32
	MinimumWorkingSet, MaximumWorkingSet uintptr
	ActiveProcessLimit                   uint32
	Affinity                             uintptr
	PriorityClass, SchedulingClass       uint32
}
type jobExtendedLimits struct {
	Basic                                                      jobBasicLimits
	IO                                                         [6]uint64
	ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory uintptr
}

func establishLifetime() error {
	kernel := syscall.NewLazyDLL("kernel32.dll")
	if len(os.Args) == 4 && os.Args[1] == "--supervise-browser-worker" {
		name, err := syscall.UTF16PtrFromString(os.Args[3])
		if err != nil {
			return err
		}
		h, _, err := kernel.NewProc("OpenJobObjectW").Call(1, 0, uintptr(unsafe.Pointer(name)))
		if h == 0 {
			return fmt.Errorf("worker containment open: %w", err)
		}
		defer syscall.CloseHandle(syscall.Handle(h))
		current, e := syscall.GetCurrentProcess()
		if e != nil {
			return e
		}
		ok, _, err := kernel.NewProc("AssignProcessToJobObject").Call(h, uintptr(current))
		if ok == 0 {
			return fmt.Errorf("worker containment assign: %w", err)
		}
		return nil
	}
	h, _, err := kernel.NewProc("CreateJobObjectW").Call(0, 0)
	if h == 0 {
		return fmt.Errorf("process containment create: %w", err)
	}
	job := syscall.Handle(h)
	limits := jobExtendedLimits{}
	limits.Basic.Flags = 0x2000 // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE; no breakaway.
	ok, _, err := kernel.NewProc("SetInformationJobObject").Call(h, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits))
	if ok == 0 {
		syscall.CloseHandle(job)
		return fmt.Errorf("process containment limits: %w", err)
	}
	current, err := syscall.GetCurrentProcess()
	if err != nil {
		syscall.CloseHandle(job)
		return err
	}
	ok, _, err = kernel.NewProc("AssignProcessToJobObject").Call(h, uintptr(current))
	if ok == 0 {
		syscall.CloseHandle(job)
		return fmt.Errorf("process containment assignment: %w", err)
	}
	lifetimeJob = job
	return nil
}
