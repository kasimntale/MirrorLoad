// Windows host containment starts before WebView2 or the coordinator is created.
#[cfg(windows)]
pub fn establish() -> std::io::Result<()> {
    use std::ffi::c_void;
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    #[repr(C)]
    #[derive(Default)]
    struct Basic {
        process_time: i64,
        job_time: i64,
        flags: u32,
        minimum_working_set: usize,
        maximum_working_set: usize,
        active_process_limit: u32,
        affinity: usize,
        priority: u32,
        scheduling: u32,
    }
    #[repr(C)]
    #[derive(Default)]
    struct Limits {
        basic: Basic,
        io: [u64; 6],
        memory: [usize; 4],
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateJobObjectW(attributes: *const c_void, name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            job: *mut c_void,
            class: u32,
            data: *const c_void,
            size: u32,
        ) -> i32;
        fn AssignProcessToJobObject(job: *mut c_void, process: *mut c_void) -> i32;
        fn GetCurrentProcess() -> *mut c_void;
    }
    // SAFETY: unnamed job, non-inheritable handle, correctly sized repr(C) data.
    // No pointers escape these synchronous kernel calls. Assignment occurs once,
    // before any child creation. Failure leaves an empty job safely droppable.
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if raw.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        let owned = OwnedHandle::from_raw_handle(raw);
        let mut limits = Limits::default();
        limits.basic.flags = 0x2000; // KILL_ON_JOB_CLOSE, no breakaway.
        if SetInformationJobObject(
            raw,
            9,
            (&limits as *const Limits).cast(),
            std::mem::size_of::<Limits>() as u32,
        ) == 0
        {
            return Err(std::io::Error::last_os_error());
        }
        if AssignProcessToJobObject(raw, GetCurrentProcess()) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        // OS teardown releases the sole handle. Dropping it earlier kills self.
        std::mem::forget(owned);
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn establish() -> std::io::Result<()> {
    Ok(())
}
