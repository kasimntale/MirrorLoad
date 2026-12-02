use serde::{Deserialize, Serialize};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::mpsc,
    time::{Duration, Instant},
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Bootstrap {
    protocol: u32,
    address: String,
    token: String,
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Health {
    protocol: u32,
    status: String,
    service: String,
    load_generation: bool,
}

pub struct Connection {
    child: Child,
    address: SocketAddr,
    token: String,
}

pub fn binary_path() -> Result<PathBuf, String> {
    let suffix = if cfg!(windows) { ".exe" } else { "" };
    if cfg!(debug_assertions) {
        return Ok(Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(format!("mirrorload-coordinator-dev{suffix}")));
    }
    Ok(std::env::current_exe()
        .map_err(|_| "Cannot locate application executable.")?
        .parent()
        .ok_or("Cannot locate application directory.")?
        .join(format!("mirrorload-coordinator{suffix}")))
}

impl Connection {
    pub fn start(path: &Path, resources: Option<&Path>) -> Result<Self, String> {
        let mut command = Command::new(path);
        let browser_script = if cfg!(debug_assertions) {
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../engines/browser/worker.ts")
        } else {
            let root = resources.ok_or("Application resources unavailable")?;
            let workers = root.join("resources/workers");
            for name in [
                "worker.js",
                "report-worker.js",
                "workflow-storage-cli.js",
                "runtime-manifest.json",
            ] {
                if !workers.join(name).is_file() {
                    return Err("Packaged workers incomplete. Reinstall MirrorLoad.".into());
                }
            }
            if !path
                .parent()
                .ok_or("Application directory unavailable")?
                .join(if cfg!(windows) {
                    "mirrorload-node.exe"
                } else {
                    "mirrorload-node"
                })
                .is_file()
            {
                return Err("Bundled Node runtime missing. Reinstall MirrorLoad.".into());
            }
            workers.join("worker.js")
        };
        command.arg("--browser-script").arg(browser_script);
        #[cfg(not(debug_assertions))]
        command
            .env_remove("MIRRORLOAD_BROWSER_ACCEPTANCE")
            .env_remove("MIRRORLOAD_GUIDED_ACCEPTANCE");
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW for our background child only.
        }
        #[cfg(windows)]
        crate::startup_stage("coordinator_spawn_begin");
        let mut child = command
            .spawn()
            .map_err(|_| "Cannot start the local coordinator. Rebuild or reinstall MirrorLoad.")?;
        #[cfg(windows)]
        crate::startup_stage("coordinator_spawned");
        let stdout = child
            .stdout
            .take()
            .ok_or("Coordinator bootstrap pipe is unavailable.")?;
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut line = String::new();
            let result = BufReader::new(stdout)
                .take(4097)
                .read_line(&mut line)
                .map_err(|_| "Cannot read coordinator bootstrap.")
                .and_then(|size| {
                    if size > 4096 || !line.ends_with('\n') {
                        Err("Invalid coordinator bootstrap length.")
                    } else {
                        Ok(line)
                    }
                });
            let _ = tx.send(result);
        });
        let bootstrap = rx
            .recv_timeout(Duration::from_secs(15))
            .map_err(|_| "Coordinator startup timed out.")
            .and_then(|r| r)
            .and_then(|line| {
                serde_json::from_str::<Bootstrap>(&line)
                    .map_err(|_| "Invalid coordinator bootstrap.")
            });
        let parsed = bootstrap.and_then(|b| {
            let address: SocketAddr = b
                .address
                .parse()
                .map_err(|_| "Invalid coordinator address.")?;
            if b.protocol != 1
                || address.ip() != std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)
                || address.port() == 0
                || b.token.len() != 64
                || !b.token.bytes().all(|c| c.is_ascii_hexdigit())
            {
                return Err("Coordinator protocol or credentials are invalid.");
            }
            Ok((address, b.token))
        });
        match parsed {
            Ok((address, token)) => {
                #[cfg(windows)]
                crate::startup_stage("bootstrap_validated");
                Ok(Self { child, address, token })
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                Err(error.into())
            }
        }
    }

    pub fn health(&mut self) -> Result<Health, String> {
        if self
            .child
            .try_wait()
            .map_err(|_| "Cannot inspect coordinator process.")?
            .is_some()
        {
            return Err("The coordinator has stopped. Restart MirrorLoad.".into());
        }
        let mut stream = TcpStream::connect_timeout(&self.address, Duration::from_secs(2))
            .map_err(|_| "Cannot connect to coordinator.")?;
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .map_err(|_| "Cannot configure connection timeout.")?;
        stream
            .set_write_timeout(Some(Duration::from_secs(2)))
            .map_err(|_| "Cannot configure connection timeout.")?;
        // Fixed endpoint, no proxy, redirects or target-provided URLs. Bounded HTTP/1 close response.
        write!(stream,"GET /v1/health HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\nConnection: close\r\n\r\n",self.address,self.token).map_err(|_|"Cannot request coordinator health.")?;
        let mut response = String::new();
        stream
            .take(16385)
            .read_to_string(&mut response)
            .map_err(|_| "Coordinator response timed out or was invalid.")?;
        if response.len() > 16384 {
            return Err("Coordinator response exceeds size limit.".into());
        }
        let (headers, body) = response
            .split_once("\r\n\r\n")
            .ok_or("Malformed coordinator response.")?;
        if !headers.starts_with("HTTP/1.1 200 ") {
            return Err("Coordinator rejected the authenticated health request.".into());
        }
        let health: Health =
            serde_json::from_str(body).map_err(|_| "Invalid coordinator health response.")?;
        if health.protocol != 1
            || health.status != "ready"
            || health.service != "mirrorload-coordinator"
            || !health.load_generation
        {
            return Err("Coordinator capabilities do not match this application.".into());
        }
        Ok(health)
    }

    fn stop(&mut self) {
        drop(self.child.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(6);
        while Instant::now() < deadline {
            match self.child.try_wait() {
                Ok(Some(_)) => return,
                Err(_) => break,
                _ => std::thread::sleep(Duration::from_millis(25)),
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Drop for Connection {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Default)]
pub struct Supervisor {
    pub resources: Option<PathBuf>,
    pub connection: Option<Connection>,
    pub stopping: bool,
}
impl Supervisor {
    pub fn endpoint(&mut self) -> Result<Endpoint, String> {
        if self.stopping {
            return Err("Application is shutting down.".into());
        }
        if self.connection.is_none() {
            self.health()?;
        }
        let c = self.connection.as_mut().ok_or("Coordinator unavailable")?;
        if c.child
            .try_wait()
            .map_err(|_| "Cannot inspect coordinator")?
            .is_some()
        {
            return Err("The coordinator has stopped. Restart MirrorLoad.".into());
        }
        Ok(Endpoint {
            address: c.address,
            token: c.token.clone(),
        })
    }
    pub fn health(&mut self) -> Result<Health, String> {
        if self.stopping {
            return Err("Application is shutting down.".into());
        }
        if self.connection.is_none() {
            self.connection = Some(Connection::start(
                &binary_path()?,
                self.resources.as_deref(),
            )?);
        }
        self.connection
            .as_mut()
            .ok_or("Coordinator unavailable.")?
            .health()
    }
    pub fn shutdown(&mut self) {
        self.stopping = true;
        self.connection.take();
    }
}

pub struct Endpoint {
    address: SocketAddr,
    token: String,
}
impl Endpoint {
    pub fn request(
        &self,
        operation: &str,
        payload: &serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        if ![
            "fixture",
            "fixture-stats",
            "challenge",
            "authorize",
            "validate",
            "create",
            "start",
            "stop",
            "status",
            "results",
            "events",
            "browser-start",
            "browser-discovery",
            "browser-stop",
            "browser-status",
            "browser-events",
            "browser-command",
            "workflow-storage",
            "reports",
            "resource-update",
        ]
        .contains(&operation)
        {
            return Err("Unknown test operation".into());
        }
        let body = serde_json::to_string(payload).map_err(|_| "Invalid command")?;
        if body.len() > 32768 {
            return Err("Command exceeds size limit".into());
        }
        let mut stream = TcpStream::connect_timeout(&self.address, Duration::from_secs(2))
            .map_err(|_| "Coordinator unavailable")?;
        stream
            .set_read_timeout(Some(Duration::from_secs(9)))
            .map_err(|_| "Cannot set timeout")?;
        stream
            .set_write_timeout(Some(Duration::from_secs(2)))
            .map_err(|_| "Cannot set timeout")?;
        stream
            .set_nodelay(true)
            .map_err(|_| "Cannot configure coordinator connection")?;
        let request = format!(
            "POST /v1/{operation} HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            self.address,
            self.token,
            body.len(),
            body
        );
        stream
            .write_all(request.as_bytes())
            .map_err(|_| "Cannot send test command")?;
        // Read the explicit frame length, not EOF: Windows may reset a closed socket
        // after a complete response when the peer has not consumed the request body.
        let mut reader = BufReader::new(stream);
        let mut header_bytes = Vec::new();
        loop {
            let mut line = Vec::new();
            let count = (&mut reader)
                .take(16385)
                .read_until(b'\n', &mut line)
                .map_err(|_| "Cannot read coordinator response headers")?;
            if count == 0 || header_bytes.len() + count > 16384 {
                return Err("Invalid coordinator response headers".into());
            }
            let end = line == b"\r\n";
            header_bytes.extend(line);
            if end {
                break;
            }
        }
        let headers = String::from_utf8(header_bytes).map_err(|_| "Invalid response headers")?;
        let mut lengths = headers
            .lines()
            .filter_map(|line| line.split_once(':'))
            .filter(|(name, _)| name.eq_ignore_ascii_case("content-length"))
            .map(|(_, value)| value.trim());
        let length: usize = lengths
            .next()
            .ok_or("Missing response length")?
            .parse()
            .map_err(|_| "Invalid response length")?;
        if lengths.next().is_some()
            || length > 262144
            || headers
                .lines()
                .any(|line| line.to_ascii_lowercase().starts_with("transfer-encoding:"))
        {
            return Err("Unsupported response framing or size".into());
        }
        let mut body = vec![0; length];
        reader
            .read_exact(&mut body)
            .map_err(|_| "Incomplete coordinator response body")?;
        let value: serde_json::Value =
            serde_json::from_slice(&body).map_err(|_| "Invalid test response")?;
        if !headers.starts_with("HTTP/1.1 200 ") {
            return Err(value["error"]
                .as_str()
                .unwrap_or("Coordinator rejected command")
                .into());
        }
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn absent_binary_has_actionable_error() {
        assert!(Connection::start(Path::new("missing-coordinator-binary"), None).is_err());
    }
    #[test]
    fn child_exit_before_bootstrap_is_bounded() {
        // The Rust test runner rejects the coordinator's arguments and exits.
        // Exercise actual spawn/EOF/reap without adding a product fault hook.
        let began = Instant::now();
        let result = Connection::start(&std::env::current_exe().unwrap(), None);
        assert!(result.is_err());
        assert!(began.elapsed() < Duration::from_secs(5));
    }
    #[test]
    fn owned_coordinator_health_and_shutdown() {
        let path = binary_path().unwrap();
        assert!(path.exists(), "Build the coordinator before native tests");
        let mut connection = Connection::start(&path, None).unwrap();
        assert_eq!(connection.health().unwrap().status, "ready");
        let address = connection.address;
        connection.stop();
        assert!(connection.child.try_wait().unwrap().is_some());
        assert!(TcpStream::connect_timeout(&address, Duration::from_millis(200)).is_err());
    }
    #[test]
    fn native_http_commands_read_complete_frames() {
        let mut connection = Connection::start(&binary_path().unwrap(), None).unwrap();
        let endpoint = Endpoint {
            address: connection.address,
            token: connection.token.clone(),
        };
        let proof = endpoint.request("fixture", &serde_json::json!({})).unwrap();
        let origin = proof["scope"]["origin"].as_str().unwrap();
        let config = serde_json::json!({"target":format!("{origin}/"),"mode":"independent","users":10,"durationSeconds":10,"paceMinMs":10,"paceMaxMs":20,"timeoutMs":1000,"maxRps":50,"navigation":"discover","maxNavigations":5,"profile":"balanced","resources":{"cpus":4,"totalMiB":8192,"availableMiB":4096,"cpuPercent":55,"memoryPercent":30,"reserveMiB":512}});
        endpoint.request("validate", &config).unwrap();
        endpoint.request("create", &config).unwrap();
        let mut snapshot = endpoint.request("start", &serde_json::json!({})).unwrap();
        while snapshot["state"] == "running" {
            snapshot = endpoint
                .request(
                    "events",
                    &serde_json::json!({"sequence":snapshot["sequence"]}),
                )
                .unwrap();
        }
        assert_eq!(snapshot["completed"], 10);
        let stats = endpoint
            .request("fixture-stats", &serde_json::json!({}))
            .unwrap();
        assert_eq!(snapshot["metrics"]["total"], stats["requests"]);
        assert_eq!(stats["isolationErrors"], 0);
        endpoint.request("stop", &serde_json::json!({})).unwrap();
        connection.stop();
    }
    #[test]
    fn report_floats_preserve_json_roundtrip() {
        let source = "9.495252373813093";
        let value: serde_json::Value = serde_json::from_str(source).unwrap();
        assert_eq!(
            value.as_f64().unwrap().to_bits(),
            source.parse::<f64>().unwrap().to_bits()
        );
        assert_eq!(serde_json::to_string(&value).unwrap(), source);
    }
}
