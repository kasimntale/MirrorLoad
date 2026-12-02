use serde::Serialize;
use std::collections::{HashMap, HashSet};
use sysinfo::{Pid, System};

// A surviving process can retain a parent PID that has since been reused. It
// belongs to this tree only if it was created no earlier than its live parent.
fn owned_processes(system: &System, root: Pid) -> HashSet<Pid> {
    process_tree(system.processes(), root, |p| (p.parent(), p.start_time()))
}

fn process_tree<T>(
    processes: &HashMap<Pid, T>,
    root: Pid,
    metadata: impl Fn(&T) -> (Option<Pid>, u64),
) -> HashSet<Pid> {
    let mut owned = HashSet::from([root]);
    loop {
        let before = owned.len();
        for (pid, process) in processes {
            let (parent, started) = metadata(process);
            if let Some(parent) = parent
                && owned.contains(&parent)
                && processes
                    .get(&parent)
                    .is_some_and(|p| started >= metadata(p).1)
            {
                owned.insert(*pid);
            }
        }
        if before == owned.len() {
            return owned;
        }
    }
}

/// One bounded native sampler per started HTTP run; independent of UI polling.
/// The coordinator expires the lease if this adapter stops responding.
pub fn watch_http(endpoint: crate::coordinator::Endpoint, id: String) {
    let mut system = System::new();
    let root = Pid::from_u32(std::process::id());
    // CPU is a delta, so establish a first sample before reporting a value.
    system.refresh_processes_specifics(
        sysinfo::ProcessesToUpdate::All,
        true,
        sysinfo::ProcessRefreshKind::nothing()
            .with_cpu()
            .with_memory(),
    );
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    loop {
        system.refresh_memory();
        system.refresh_processes_specifics(
            sysinfo::ProcessesToUpdate::All,
            true,
            sysinfo::ProcessRefreshKind::nothing()
                .with_cpu()
                .with_memory(),
        );
        let owned = owned_processes(&system, root);
        let cpus = std::thread::available_parallelism().map_or(1, usize::from);
        let memory: u64 = owned
            .iter()
            .filter_map(|pid| system.process(*pid))
            .map(|p| p.memory())
            .sum();
        let cpu: f32 = owned
            .iter()
            .filter_map(|pid| system.process(*pid))
            .map(|p| p.cpu_usage())
            .sum::<f32>()
            / cpus as f32;
        let sample = serde_json::json!({"id":id,"sample":{"availableMiB":system.available_memory()/1048576,"applicationMiB":memory/1048576,"cpuPercent":cpu.clamp(0.0,100.0)}});
        match endpoint.request("resource-update", &sample) {
            Ok(value) if value["active"].as_bool() == Some(true) => (),
            _ => break,
        }
        std::thread::sleep(std::time::Duration::from_secs(2));
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hardware {
    os: String,
    arch: String,
    logical_processors: usize,
    total_memory: Option<u64>,
    available_memory: Option<u64>,
    application_memory: Option<u64>,
    sampled_at: u64,
}

pub fn snapshot() -> Result<Hardware, String> {
    if !sysinfo::IS_SUPPORTED_SYSTEM {
        return Err("Hardware telemetry is unsupported on this platform.".into());
    }
    let sys = System::new_all();
    if sys.cpus().is_empty() {
        return Err("Logical processor count is unavailable.".into());
    }
    let root = Pid::from_u32(std::process::id());
    let owned = owned_processes(&sys, root);
    let application_memory = sys.process(root).map(|_| {
        owned
            .iter()
            .filter_map(|pid| sys.process(*pid))
            .map(|p| p.memory())
            .sum()
    });
    Ok(Hardware {
        os: format!(
            "{} {}",
            System::name().unwrap_or_else(|| std::env::consts::OS.into()),
            System::os_version().unwrap_or_default()
        ),
        arch: std::env::consts::ARCH.into(),
        logical_processors: sys.cpus().len(),
        total_memory: (sys.total_memory() > 0).then_some(sys.total_memory()),
        available_memory: (sys.total_memory() > 0).then_some(sys.available_memory()),
        application_memory,
        sampled_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| "System clock is invalid.")?
            .as_millis() as u64,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserResources {
    memory_bytes: u64,
    cpu_percent: f32,
    processes: usize,
}

/// Measure only the coordinator-owned worker subtree, never a caller-supplied PID.
pub fn browser_snapshot(pid: u32) -> Result<BrowserResources, String> {
    let mut sys = System::new_all();
    let root = Pid::from_u32(pid);
    let host = Pid::from_u32(std::process::id());
    let root_started = sys
        .process(root)
        .ok_or("Browser process has exited")?
        .start_time();
    let mut ancestor = root;
    let mut belongs = false;
    for _ in 0..32 {
        if ancestor == host {
            belongs = true;
            break;
        }
        let child = sys.process(ancestor).ok_or("Browser process has exited")?;
        let parent_id = child.parent().ok_or("Browser parent unavailable")?;
        let parent = sys.process(parent_id).ok_or("Browser parent has exited")?;
        if child.start_time() < parent.start_time() {
            return Err("Browser ancestry contains a reused process ID".into());
        }
        ancestor = parent_id;
    }
    if !belongs {
        return Err("Browser process is not owned by this application".into());
    }
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    if sys
        .process(root)
        .is_none_or(|p| p.start_time() != root_started)
    {
        return Err("Browser process exited during measurement".into());
    }
    let owned = owned_processes(&sys, root);
    let processes: Vec<_> = owned.iter().filter_map(|pid| sys.process(*pid)).collect();
    Ok(BrowserResources {
        memory_bytes: processes.iter().map(|p| p.memory()).sum(),
        cpu_percent: processes.iter().map(|p| p.cpu_usage()).sum::<f32>()
            / sys.cpus().len().max(1) as f32,
        processes: processes.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reused_parent_id_does_not_admit_an_unrelated_subtree() {
        let pid = Pid::from_u32;
        let processes = HashMap::from([
            (pid(1), (None, 100)),
            (pid(2), (Some(pid(1)), 101)),
            (pid(3), (Some(pid(2)), 102)),
            // Process 4 retained an old parent PID, now reused by process 2.
            (pid(4), (Some(pid(2)), 50)),
            (pid(5), (Some(pid(4)), 105)),
            (pid(6), (Some(pid(99)), 110)),
        ]);
        assert_eq!(
            process_tree(&processes, pid(1), |p| *p),
            HashSet::from([pid(1), pid(2), pid(3)])
        );
    }
    #[test]
    fn native_snapshot_has_plausible_measured_values() {
        let h = snapshot().unwrap();
        assert!(!h.os.is_empty());
        assert_eq!(h.arch, std::env::consts::ARCH);
        assert!(h.logical_processors > 0);
        assert!(h.total_memory.unwrap() > 0);
        assert!(h.available_memory.unwrap() <= h.total_memory.unwrap());
        assert!(h.application_memory.unwrap() > 0);
        assert!(h.sampled_at > 0);
    }
}
