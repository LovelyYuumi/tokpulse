//! Persistent warm Python collector worker (`collector/daemon.py`) + raw fallback.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard, TryLockError};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

// Share the cold budget: normal calls can scan local logs and multiple providers.
const TIMEOUT: Duration = Duration::from_secs(180);
const POLL_INTERVAL: Duration = Duration::from_millis(25);
const CHILD_EXIT_GRACE: Duration = Duration::from_millis(80);
const SHUTTING_DOWN: &str = "Collector worker is shutting down";
const RPC_TIMEOUT: &str = "Collector worker timed out";

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct Runtime {
    pub python: PathBuf,
    pub script: PathBuf,
    pub daemon_script: PathBuf,
}

#[derive(Clone, Default, Serialize)]
pub struct DaemonStats {
    pub warm: bool,
    pub pid: Option<u32>,
    pub calls: u64,
    pub last_elapsed_ms: Option<f64>,
    pub restarts: u64,
}

struct WorkerProc {
    child: Child,
    // The state mutex allows exactly one in-flight request per worker.
    requests: mpsc::Sender<(u64, String)>,
    replies: mpsc::Receiver<Result<RpcResponse, String>>,
}

impl WorkerProc {
    fn spawn(mut command: Command) -> io::Result<Self> {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        let mut stdin = child.stdin.take().expect("piped worker stdin");
        let mut stdout = BufReader::new(child.stdout.take().expect("piped worker stdout"));
        let (requests, jobs) = mpsc::channel::<(u64, String)>();
        let (send, replies) = mpsc::channel();
        // Both writing and reading can block on anonymous pipes, including on Windows.
        if let Err(err) = thread::Builder::new()
            .name("collector-rpc".into())
            .spawn(move || {
                while let Ok((id, line)) = jobs.recv() {
                    if send
                        .send(exchange_rpc(&mut stdin, &mut stdout, id, &line))
                        .is_err()
                    {
                        break;
                    }
                }
            })
        {
            stop_child(child, false);
            return Err(err);
        }
        Ok(Self {
            child,
            requests,
            replies,
        })
    }

    fn stop(self, graceful: bool) {
        // Closing the request channel closes stdin when the pipe thread is idle.
        // Never join that thread: another process could still hold a pipe handle.
        drop(self.requests);
        stop_child(self.child, graceful);
    }
}

fn wait_for_exit(child: &mut Child, deadline: Instant) -> io::Result<Option<ExitStatus>> {
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(Some(status));
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Ok(None);
        }
        thread::sleep(remaining.min(POLL_INTERVAL));
    }
}

fn stop_child(mut child: Child, graceful: bool) {
    let grace = if graceful {
        CHILD_EXIT_GRACE
    } else {
        Duration::ZERO
    };
    if matches!(
        wait_for_exit(&mut child, Instant::now() + grace),
        Ok(Some(_))
    ) {
        return;
    }
    let _ = child.kill();
    if !matches!(
        wait_for_exit(&mut child, Instant::now() + CHILD_EXIT_GRACE),
        Ok(Some(_))
    ) {
        // Reap off the caller's path if the OS has not reported exit yet.
        let _ = thread::Builder::new()
            .name("collector-reap".into())
            .spawn(move || {
                let _ = child.wait();
            });
    }
}

pub struct DaemonState {
    worker: Mutex<Option<WorkerProc>>,
    stats: Mutex<DaemonStats>,
    next_id: AtomicU64,
    stopping: AtomicBool,
}

impl Default for DaemonState {
    fn default() -> Self {
        Self {
            worker: Mutex::new(None),
            stats: Mutex::new(DaemonStats::default()),
            next_id: AtomicU64::new(1),
            stopping: AtomicBool::new(false),
        }
    }
}

impl DaemonState {
    pub fn stats(&self) -> DaemonStats {
        self.stats.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn shutdown(&self) {
        // Signal before taking the serialization lock so an in-flight RPC releases it.
        self.stopping.store(true, Ordering::Release);
        let mut guard = self.worker.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(proc) = guard.take() {
            proc.stop(true);
        }
        self.mark_worker_stopped(false);
    }

    fn mark_worker_stopped(&self, retry: bool) {
        let mut stats = self.stats.lock().unwrap_or_else(|e| e.into_inner());
        stats.warm = false;
        stats.pid = None;
        if retry {
            stats.restarts += 1;
        }
    }

    fn lock_worker(
        &self,
        deadline: Instant,
    ) -> Result<MutexGuard<'_, Option<WorkerProc>>, RpcError> {
        loop {
            let remaining = rpc_time_left(deadline, &self.stopping)?;
            match self.worker.try_lock() {
                Ok(guard) => return Ok(guard),
                Err(TryLockError::Poisoned(err)) => return Ok(err.into_inner()),
                Err(TryLockError::WouldBlock) => thread::sleep(remaining.min(POLL_INTERVAL)),
            }
        }
    }

    fn run_warm(
        &self,
        args: &[String],
        env: &[(String, String)],
        timeout: Duration,
        mut spawn: impl FnMut() -> Result<WorkerProc, String>,
    ) -> Result<String, String> {
        let deadline = Instant::now() + timeout;
        let mut guard = self.lock_worker(deadline).map_err(RpcError::message)?;
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let mut can_retry = true;
        loop {
            rpc_time_left(deadline, &self.stopping).map_err(RpcError::message)?;
            if guard.is_none() {
                *guard = Some(spawn()?);
            }
            let proc = guard.as_ref().expect("worker was started");
            let failure = match send_rpc(proc, id, args, env, deadline, &self.stopping) {
                Ok(resp) => {
                    if let Ok(mut stats) = self.stats.lock() {
                        stats.warm = true;
                        stats.pid = resp.pid;
                        stats.calls += 1;
                        stats.last_elapsed_ms = resp.elapsed_ms;
                    }
                    if resp.ok {
                        return Ok(resp.stdout.unwrap_or_default());
                    }
                    let detail = resp
                        .error
                        .or(resp.stderr)
                        .unwrap_or_else(|| format!("exit {:?}", resp.exit_code));
                    return Err(format!("Collector error: {detail}"));
                }
                Err(RpcError::Stopping) => return Err(SHUTTING_DOWN.into()),
                Err(failure) => failure,
            };
            if let Some(dead) = guard.take() {
                dead.stop(false);
            }
            let retry = can_retry
                && match failure {
                    RpcError::NotSent(_) => true,
                    RpcError::Transport(_) => can_replay(args),
                    _ => false,
                }
                && rpc_time_left(deadline, &self.stopping).is_ok();
            self.mark_worker_stopped(retry);
            if !retry {
                return Err(failure.message());
            }
            can_retry = false;
        }
    }
}

#[derive(Debug, Deserialize)]
struct RpcResponse {
    id: u64,
    ok: bool,
    exit_code: Option<i32>,
    stdout: Option<String>,
    stderr: Option<String>,
    error: Option<String>,
    elapsed_ms: Option<f64>,
    pid: Option<u32>,
}

fn authorization_marker(app: &AppHandle) -> Result<PathBuf, String> {
    #[cfg(debug_assertions)]
    if std::env::var_os("TOKPULSE_TEST_STATE_DIR")
        .or_else(|| std::env::var_os("TOKEI_TEST_STATE_DIR"))
        .is_some()
    {
        return Ok(crate::store::tokei_dir()?.join("Grants/grok-bot.json"));
    }
    app.path()
        .app_local_data_dir()
        .map(|path| path.join("Grants/grok-bot.json"))
        .map_err(|_| "Authorization directory unavailable".into())
}

pub fn resolve(app: &AppHandle) -> Result<Runtime, String> {
    let env_path = |keys: &[&str]| {
        keys.iter().find_map(|key| {
            std::env::var_os(key)
                .map(PathBuf::from)
                .filter(|p| p.exists())
        })
    };

    let mut script = env_path(&["TOKPULSE_SCRIPT", "TOKEI_SCRIPT"]);
    let mut daemon_script = env_path(&["TOKPULSE_DAEMON_SCRIPT"]);
    let mut python = env_path(&["TOKPULSE_PYTHON", "TOKEI_PYTHON"]);

    if let Ok(resources) = app.path().resource_dir() {
        if script.is_none() {
            let bundled = resources.join("collector").join("usage.30s.py");
            if bundled.exists() {
                script = Some(bundled);
            }
        }
        if daemon_script.is_none() {
            let bundled = resources.join("collector").join("daemon.py");
            if bundled.exists() {
                daemon_script = Some(bundled);
            }
        }
        if python.is_none() {
            let bundled = if cfg!(windows) {
                resources.join("python").join("python.exe")
            } else {
                resources.join("python").join("bin").join("python3")
            };
            if bundled.exists() {
                python = Some(bundled);
            }
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if script.is_none() {
        let dev = manifest_dir.join("../collector/usage.30s.py");
        if dev.exists() {
            script = Some(dev);
        }
    }
    if daemon_script.is_none() {
        let dev = manifest_dir.join("../collector/daemon.py");
        if dev.exists() {
            daemon_script = Some(dev);
        }
    }

    let script = script.ok_or_else(|| "Unable to locate collector/usage.30s.py".to_string())?;
    let daemon_script = daemon_script.unwrap_or_else(|| script.with_file_name("daemon.py"));
    let python = python.unwrap_or_else(|| {
        PathBuf::from(if cfg!(windows) {
            "python"
        } else if cfg!(target_os = "linux") {
            "/usr/bin/python3"
        } else {
            "python3"
        })
    });
    Ok(Runtime {
        python,
        script,
        daemon_script,
    })
}

#[cfg(target_os = "macos")]
fn apply_platform_tls_env(command: &mut Command) {
    let has_valid_ca = std::env::var_os("SSL_CERT_FILE")
        .map(PathBuf::from)
        .is_some_and(|p| p.is_file());
    if !has_valid_ca {
        let system_ca = PathBuf::from("/etc/ssl/cert.pem");
        if system_ca.is_file() {
            command.env("SSL_CERT_FILE", system_ca);
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn apply_platform_tls_env(_command: &mut Command) {}

fn spawn_worker(app: &AppHandle, runtime: &Runtime) -> Result<WorkerProc, String> {
    let mut command = Command::new(&runtime.python);
    command
        .arg("-B")
        .arg("-u")
        .arg(&runtime.daemon_script)
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("TOKEI_HOST", "tauri")
        .env("TOKEI_WINDOWS_STATE_DIR", crate::store::tokei_dir()?)
        .env("TOKEI_GROK_BOT_AUTH_MARKER", authorization_marker(app)?)
        .stderr(Stdio::null());
    apply_platform_tls_env(&mut command);
    WorkerProc::spawn(command).map_err(|err| {
        format!(
            "Failed to start Python worker ({}): {err}",
            runtime.python.display()
        )
    })
}

fn exchange_rpc(
    stdin: &mut impl Write,
    stdout: &mut impl BufRead,
    id: u64,
    line: &str,
) -> Result<RpcResponse, String> {
    writeln!(stdin, "{line}").map_err(|e| format!("Worker write failed: {e}"))?;
    stdin
        .flush()
        .map_err(|e| format!("Worker flush failed: {e}"))?;

    let mut response_line = String::new();
    let read = stdout
        .read_line(&mut response_line)
        .map_err(|e| format!("Worker read failed: {e}"))?;
    if read == 0 {
        return Err("Worker closed stdout unexpectedly".into());
    }
    if !response_line.ends_with('\n') {
        return Err("Worker closed stdout mid-response".into());
    }
    let response: RpcResponse = serde_json::from_str(response_line.trim())
        .map_err(|e| format!("Invalid worker JSON response: {e}"))?;
    if response.id != id {
        return Err("Unexpected worker response ID".into());
    }
    Ok(response)
}

enum RpcError {
    Stopping,
    Timeout,
    NotSent(String),
    Transport(String),
}

impl RpcError {
    fn message(self) -> String {
        match self {
            Self::Stopping => SHUTTING_DOWN.into(),
            Self::Timeout => RPC_TIMEOUT.into(),
            Self::NotSent(err) | Self::Transport(err) => err,
        }
    }
}

fn can_replay(args: &[String]) -> bool {
    // Python checks flags anywhere in argv. Treat mixed requests with a
    // mutation flag conservatively.
    let has = |flag| args.iter().any(|arg| arg == flag);
    if [
        "--auto-update-prices",
        "--update-prices",
        "--update-unknown",
        "--write-sync",
        "--clear-antigravity-history",
        "--remove-antigravity-account",
        "--import-grok-bot-usage",
    ]
    .into_iter()
    .any(has)
    {
        return false;
    }
    // The panel's JSON refresh disables sync publishing. Collection can still
    // refresh caches and schedule throttled pricing checks; these tolerate retry.
    [
        "--dashboard",
        "--quota-detail",
        "--daily-costs",
        "--projects",
        "--date-range",
        "--antigravity-only",
    ]
    .into_iter()
    .any(has)
        || (has("--json") && has("--no-sync-snapshot"))
}

fn send_rpc(
    proc: &WorkerProc,
    id: u64,
    args: &[String],
    env: &[(String, String)],
    deadline: Instant,
    stopping: &AtomicBool,
) -> Result<RpcResponse, RpcError> {
    let env_map: serde_json::Map<String, serde_json::Value> = env
        .iter()
        .map(|(k, v)| (k.clone(), serde_json::Value::String(v.clone())))
        .collect();
    let line = serde_json::json!({
        "id": id,
        "op": "run",
        "args": args,
        "env": env_map,
    })
    .to_string();
    rpc_time_left(deadline, stopping)?;
    proc.requests
        .send((id, line))
        .map_err(|_| RpcError::NotSent("Worker RPC thread stopped".into()))?;

    // Once enqueued, even a write error may mean Python received the request.
    loop {
        let remaining = rpc_time_left(deadline, stopping)?;
        match proc.replies.recv_timeout(remaining.min(POLL_INTERVAL)) {
            Ok(result) => {
                rpc_time_left(deadline, stopping)?;
                return result.map_err(RpcError::Transport);
            }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err(RpcError::Transport(
                    "Worker RPC reply channel closed".into(),
                ));
            }
        }
    }
}

fn rpc_time_left(deadline: Instant, stopping: &AtomicBool) -> Result<Duration, RpcError> {
    if stopping.load(Ordering::Acquire) {
        return Err(RpcError::Stopping);
    }
    let remaining = deadline.saturating_duration_since(Instant::now());
    if remaining.is_zero() {
        return Err(RpcError::Timeout);
    }
    Ok(remaining)
}

pub fn run(
    app: &AppHandle,
    state: &DaemonState,
    args: &[String],
    env: &[(String, String)],
) -> Result<String, String> {
    if state.stopping.load(Ordering::Acquire) {
        return Err(SHUTTING_DOWN.into());
    }
    let runtime = resolve(app)?;
    if !runtime.daemon_script.is_file() {
        if state.stopping.load(Ordering::Acquire) {
            return Err(SHUTTING_DOWN.into());
        }
        return run_cold(app, args, env);
    }
    state.run_warm(args, env, TIMEOUT, || spawn_worker(app, &runtime))
}

pub fn run_cold(
    app: &AppHandle,
    args: &[String],
    env: &[(String, String)],
) -> Result<String, String> {
    let raw = run_raw(app, args, env, TIMEOUT)?;
    if raw.timed_out {
        return Err("Collector timed out".to_string());
    }
    if raw.exit_code != Some(0) {
        let tail: String = raw
            .stderr
            .chars()
            .rev()
            .take(1500)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        return Err(format!("Collector exit {:?}\n{tail}", raw.exit_code));
    }
    Ok(raw.stdout)
}

#[derive(Serialize)]
pub struct RawOutput {
    pub python: String,
    pub script: String,
    pub script_exists: bool,
    pub script_size: u64,
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub elapsed: f64,
    pub stdout: String,
    pub stderr: String,
}

pub fn run_raw(
    app: &AppHandle,
    args: &[String],
    credentials: &[(String, String)],
    timeout: Duration,
) -> Result<RawOutput, String> {
    let runtime = resolve(app)?;
    let mut command = Command::new(&runtime.python);
    command
        .arg("-B")
        .arg(&runtime.script)
        .args(args)
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("TOKEI_HOST", "tauri")
        .env("TOKEI_WINDOWS_STATE_DIR", crate::store::tokei_dir()?)
        .env("TOKEI_GROK_BOT_AUTH_MARKER", authorization_marker(app)?)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for (key, value) in credentials {
        command.env(key, value);
    }
    apply_platform_tls_env(&mut command);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let started = Instant::now();
    let child = command.spawn().map_err(|err| {
        format!(
            "Failed to launch Python ({}): {err}",
            runtime.python.display()
        )
    })?;
    let CapturedOutput {
        status,
        timed_out,
        stdout,
        stderr,
    } = capture_output(child, started + timeout)?;
    let elapsed = started.elapsed().as_secs_f64();
    let stdout = if timed_out {
        // A timeout can leave a partial UTF-8 sequence at the end of stdout.
        String::from_utf8_lossy(&stdout).into_owned()
    } else {
        String::from_utf8(stdout).map_err(|err| format!("Collector stdout not UTF-8: {err}"))?
    };
    let metadata = std::fs::metadata(&runtime.script).ok();
    Ok(RawOutput {
        python: runtime.python.display().to_string(),
        script: runtime.script.display().to_string(),
        script_exists: metadata.is_some(),
        script_size: metadata.map(|m| m.len()).unwrap_or(0),
        exit_code: status.and_then(|status| status.code()),
        timed_out,
        elapsed,
        stdout,
        stderr: String::from_utf8_lossy(&stderr).into_owned(),
    })
}

struct CapturedOutput {
    status: Option<ExitStatus>,
    timed_out: bool,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
}

struct PipeCapture {
    buffer: Arc<Mutex<Vec<u8>>>,
    done: mpsc::Receiver<io::Result<()>>,
}

impl PipeCapture {
    fn start(mut pipe: impl Read + Send + 'static) -> io::Result<Self> {
        let buffer = Arc::new(Mutex::new(Vec::new()));
        let target = Arc::downgrade(&buffer);
        let (send, done) = mpsc::channel();
        thread::Builder::new()
            .name("collector-output".into())
            .spawn(move || {
                let mut chunk = [0; 8192];
                let result = loop {
                    match pipe.read(&mut chunk) {
                        Ok(0) => break Ok(()),
                        Ok(n) => {
                            let Some(buffer) = target.upgrade() else {
                                return;
                            };
                            buffer
                                .lock()
                                .unwrap_or_else(|err| err.into_inner())
                                .extend_from_slice(&chunk[..n]);
                        }
                        Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
                        Err(err) => break Err(err),
                    }
                };
                let _ = send.send(result);
            })?;
        Ok(Self { buffer, done })
    }

    fn finish(self, deadline: Instant) -> io::Result<(Vec<u8>, bool)> {
        // A descendant can keep the pipe open after the direct child exits.
        // Don't join the blocked reader or leave it owning the captured output.
        let timed_out = match self
            .done
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
        {
            Ok(result) => {
                result?;
                false
            }
            Err(mpsc::RecvTimeoutError::Timeout) => true,
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err(io::Error::other("Collector output reader stopped"));
            }
        };
        let bytes = std::mem::take(&mut *self.buffer.lock().unwrap_or_else(|err| err.into_inner()));
        Ok((bytes, timed_out))
    }
}

fn capture_output(mut child: Child, deadline: Instant) -> Result<CapturedOutput, String> {
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let (stdout, stderr) = match PipeCapture::start(stdout)
        .and_then(|stdout| PipeCapture::start(stderr).map(|stderr| (stdout, stderr)))
    {
        Ok(readers) => readers,
        Err(err) => {
            stop_child(child, false);
            return Err(format!("Failed starting collector output reader: {err}"));
        }
    };
    let status = match wait_for_exit(&mut child, deadline) {
        Ok(Some(status)) => Some(status),
        Ok(None) => {
            stop_child(child, false);
            None
        }
        Err(err) => {
            stop_child(child, false);
            return Err(format!("Failed waiting for collector: {err}"));
        }
    };
    let (stdout, out_timeout) = stdout
        .finish(deadline)
        .map_err(|err| format!("Failed reading collector stdout: {err}"))?;
    let (stderr, err_timeout) = stderr
        .finish(deadline)
        .map_err(|err| format!("Failed reading collector stderr: {err}"))?;
    Ok(CapturedOutput {
        status,
        timed_out: status.is_none() || out_timeout || err_timeout,
        stdout,
        stderr,
    })
}

pub fn bridge_command(app: &AppHandle) -> Result<Command, String> {
    let runtime = resolve(app)?;
    let bundled = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("collector/windows_native.py"));
    let script = bundled.filter(|path| path.is_file()).unwrap_or_else(|| {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../collector/windows_native.py")
    });
    if !script.is_file() {
        return Err("Windows integration helper is missing".into());
    }
    let mut command = Command::new(&runtime.python);
    command
        .arg(&script)
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("TOKEI_WINDOWS_STATE_DIR", crate::store::tokei_dir()?)
        .env("TOKEI_GROK_BOT_AUTH_MARKER", authorization_marker(app)?)
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    Ok(command)
}

#[cfg(not(target_os = "linux"))]
pub fn run_bridge(app: &AppHandle, mode: &str) -> Result<String, String> {
    let mut command = bridge_command(app)?;
    command
        .arg(mode)
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = command
        .spawn()
        .map_err(|_| "Windows integration helper failed to start".to_string())?;
    let mut stdout = child.stdout.take().ok_or("Windows helper has no output")?;
    let reader = std::thread::spawn(move || {
        let mut output = Vec::new();
        let _ = stdout.by_ref().take(4097).read_to_end(&mut output);
        output
    });
    let started = Instant::now();
    let ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if started.elapsed() < Duration::from_secs(8) => {
                std::thread::sleep(Duration::from_millis(25))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break false;
            }
        }
    };
    let output = reader.join().unwrap_or_default();
    if !ok || output.len() > 4096 {
        return Err("Windows integration helper unavailable".into());
    }
    String::from_utf8(output).map_err(|_| "Invalid Windows helper response".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    const STALLED_BUDGET: Duration = Duration::from_secs(1);
    const TEST_LIMIT: Duration = Duration::from_secs(4);
    const FAKE_WORKER: &str = r#"
import json, os, sys, time
for line in sys.stdin:
    req = json.loads(line)
    mode = req['args'][0]
    response = json.dumps({'id': req['id'], 'ok': True, 'stdout': mode, 'pid': os.getpid()})
    if mode == 'partial':
        sys.stdout.write(response[:8])
        sys.stdout.flush()
    if mode in ('silent', 'partial'):
        print('stalled', file=sys.stderr, flush=True)
        time.sleep(15)
        break
    print(response, flush=True)
"#;

    const BROKEN_REPLY: &str = r#"
import sys
if sys.stdin.readline():
    print('received', file=sys.stderr, flush=True)
    sys.stdout.write('{')
"#;

    fn python_command(script: &str) -> Command {
        let mut command = Command::new(if cfg!(windows) { "python" } else { "python3" });
        command.args(["-I", "-u", "-c", script]);
        command
    }

    fn fake_worker(script: &str) -> (WorkerProc, mpsc::Receiver<String>) {
        let mut command = python_command(script);
        command.stderr(Stdio::piped());
        let mut worker = WorkerProc::spawn(command).unwrap();
        let stderr = worker.child.stderr.take().unwrap();
        let (send, receive) = mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(stderr).lines() {
                if send.send(line.unwrap()).is_err() {
                    break;
                }
            }
        });
        (worker, receive)
    }

    fn assert_exited(stderr: &mpsc::Receiver<String>) {
        // The fixture keeps stderr open while sleeping; EOF verifies it was stopped.
        assert_eq!(
            stderr.recv_timeout(TEST_LIMIT),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );
    }

    #[test]
    fn rejects_mismatched_response_id() {
        let mut line = b"{\"id\":2,\"ok\":true}\n".as_slice();
        assert_eq!(
            exchange_rpc(&mut io::sink(), &mut line, 1, "request").unwrap_err(),
            "Unexpected worker response ID"
        );
    }

    #[test]
    fn silent_and_partial_replies_time_out_and_next_refresh_recovers() {
        for mode in ["silent", "partial"] {
            let state = DaemonState::default();
            let (worker, stderr) = fake_worker(FAKE_WORKER);
            let mut worker = Some(worker);
            assert_eq!(
                state.run_warm(&["first".into()], &[], TEST_LIMIT, || Ok(worker
                    .take()
                    .unwrap())),
                Ok("first".into())
            );
            assert!(state.stats().pid.is_some());

            let started = Instant::now();
            assert_eq!(
                state.run_warm(&[mode.into()], &[], STALLED_BUDGET, || panic!(
                    "unexpected replay"
                )),
                Err(RPC_TIMEOUT.into())
            );
            assert!(started.elapsed() < TEST_LIMIT);
            assert_eq!(stderr.recv_timeout(TEST_LIMIT).unwrap(), "stalled");
            assert_exited(&stderr);
            let stats = state.stats();
            assert!(!stats.warm);
            assert_eq!(stats.pid, None);
            assert_eq!(stats.restarts, 0);

            let (replacement, stderr) = fake_worker(FAKE_WORKER);
            let mut replacement = Some(replacement);
            assert_eq!(
                state.run_warm(&["next".into()], &[], TEST_LIMIT, || Ok(replacement
                    .take()
                    .unwrap())),
                Ok("next".into())
            );
            assert_eq!(state.stats().calls, 2);
            state.shutdown();
            assert_exited(&stderr);
        }
    }

    #[test]
    fn blocked_request_write_times_out() {
        let (worker, stderr) = fake_worker("import time; time.sleep(15)");
        let mut worker = Some(worker);
        let state = DaemonState::default();
        assert_eq!(
            state.run_warm(&["x".repeat(1024 * 1024)], &[], STALLED_BUDGET, || Ok(
                worker.take().unwrap()
            )),
            Err(RPC_TIMEOUT.into())
        );
        assert_exited(&stderr);
    }

    #[test]
    fn incomplete_line_at_eof_retries_read_collection_once() {
        let state = DaemonState::default();
        let (broken, broken_stderr) = fake_worker(BROKEN_REPLY);
        let (replacement, replacement_stderr) = fake_worker(FAKE_WORKER);
        let mut workers = [broken, replacement].into_iter();
        assert_eq!(
            state.run_warm(
                &["--json".into(), "--no-sync-snapshot".into()],
                &[],
                TEST_LIMIT,
                || Ok(workers.next().unwrap()),
            ),
            Ok("--json".into())
        );
        assert_eq!(state.stats().restarts, 1);
        assert_eq!(state.stats().calls, 1);
        assert_eq!(broken_stderr.recv_timeout(TEST_LIMIT).unwrap(), "received");
        assert_exited(&broken_stderr);
        state.shutdown();
        assert_exited(&replacement_stderr);
    }

    #[test]
    fn mutation_is_not_replayed_after_losing_its_reply() {
        let state = DaemonState::default();
        let (worker, stderr) = fake_worker(BROKEN_REPLY);
        let mut worker = Some(worker);
        let mut spawns = 0;
        let result = state.run_warm(&["--update-prices".into()], &[], TEST_LIMIT, || {
            spawns += 1;
            worker.take().ok_or_else(|| "unexpected replay".into())
        });
        assert_eq!(stderr.recv_timeout(TEST_LIMIT).unwrap(), "received");
        assert_exited(&stderr);
        assert_eq!(spawns, 1);
        assert_eq!(result, Err("Worker closed stdout mid-response".into()));
        assert_eq!(state.stats().restarts, 0);
    }

    #[test]
    fn mutation_can_retry_if_request_never_entered_the_pipe_thread() {
        let state = DaemonState::default();
        let (mut broken, broken_stderr) = fake_worker(FAKE_WORKER);
        let (requests, jobs) = mpsc::channel();
        drop(jobs);
        broken.requests = requests;
        let (replacement, replacement_stderr) = fake_worker(FAKE_WORKER);
        let mut workers = [broken, replacement].into_iter();
        assert_eq!(
            state.run_warm(&["--update-unknown".into()], &[], TEST_LIMIT, || Ok(
                workers.next().unwrap()
            )),
            Ok("--update-unknown".into())
        );
        assert_eq!(state.stats().restarts, 1);
        assert_exited(&broken_stderr);
        state.shutdown();
        assert_exited(&replacement_stderr);
    }

    #[test]
    fn replay_policy_covers_registered_collector_args() {
        let replay =
            |args: &[&str]| can_replay(&args.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert!(replay(&["--json", "--no-sync-snapshot", "--local-only"]));
        assert!(replay(&["--json", "--no-sync-snapshot", "--fresh-quotas"]));
        assert!(replay(&["--dashboard", "--period", "2026", "--separate-cursor"]));
        assert!(replay(&["--projects", "--prefer-cache"]));
        assert!(replay(&["--quota-detail"]));
        assert!(replay(&["--daily-costs"]));
        assert!(replay(&["--date-range", "2026-01-01", "2026-01-31"]));
        assert!(replay(&["--antigravity-only"]));
        assert!(!replay(&["--json"]));
        assert!(!replay(&["--unknown-mode"]));
        for flag in [
            "--auto-update-prices",
            "--update-prices",
            "--update-unknown",
            "--write-sync",
            "--clear-antigravity-history",
            "--remove-antigravity-account",
            "--import-grok-bot-usage",
        ] {
            assert!(!replay(&[flag]));
            assert!(!replay(&["--json", "--no-sync-snapshot", flag]));
        }
    }

    #[test]
    fn queue_wait_respects_deadline_and_shutdown_without_acquiring_worker() {
        const QUEUE_BUDGET: Duration = Duration::from_millis(80);
        let state = Arc::new(DaemonState::default());
        let guard = state.worker.lock().unwrap();
        let start_call = |timeout| {
            let state = Arc::clone(&state);
            let (send, recv) = mpsc::channel();
            let call = thread::spawn(move || {
                let result = state.run_warm(&[], &[], timeout, || Err("unexpected spawn".into()));
                let _ = send.send(result);
            });
            (call, recv)
        };

        let (queued, result) = start_call(QUEUE_BUDGET);
        let expired = result.recv_timeout(TEST_LIMIT);
        let (waiting, result) = start_call(TIMEOUT);
        let before_shutdown = result.recv_timeout(QUEUE_BUDGET);
        state.stopping.store(true, Ordering::Release);
        let cancelled = result.recv_timeout(TEST_LIMIT);
        let (new_call, result) = start_call(TIMEOUT);
        let rejected = result.recv_timeout(TEST_LIMIT);
        drop(guard);
        for call in [queued, waiting, new_call] {
            call.join().unwrap();
        }
        assert_eq!(expired, Ok(Err(RPC_TIMEOUT.into())));
        assert_eq!(before_shutdown, Err(mpsc::RecvTimeoutError::Timeout));
        assert_eq!(cancelled, Ok(Err(SHUTTING_DOWN.into())));
        assert_eq!(rejected, Ok(Err(SHUTTING_DOWN.into())));
    }

    #[test]
    fn cold_timeout_terminates_direct_child_and_keeps_captured_output() {
        let mut child = python_command("import time; print('started', flush=True); time.sleep(15)")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take().unwrap();
        let output = capture_output(child, Instant::now() + STALLED_BUDGET).unwrap();
        assert!(output.timed_out);
        assert!(output.status.is_none());
        assert_eq!(String::from_utf8(output.stdout).unwrap().trim(), "started");

        // The fixture holds its stdin open while it sleeps, but never reads it.
        let started = Instant::now();
        while stdin.write_all(b"x").is_ok() {
            assert!(
                started.elapsed() < TEST_LIMIT,
                "direct child still holds stdin"
            );
            thread::sleep(POLL_INTERVAL);
        }
    }

    #[test]
    fn cold_output_times_out_if_descendant_inherits_pipes() {
        let child = python_command(
            "import subprocess, sys\n\
             subprocess.Popen([sys.executable, '-I', '-c', 'import time; time.sleep(4)'],\
             stdin=subprocess.DEVNULL, stdout=sys.stdout, stderr=sys.stderr)\n\
             print('stdout', flush=True)\n\
             print('stderr', file=sys.stderr, flush=True)",
        )
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
        let started = Instant::now();
        let output = capture_output(child, started + STALLED_BUDGET).unwrap();
        assert!(output.timed_out);
        assert!(started.elapsed() < Duration::from_secs(3));
        assert_eq!(output.status.and_then(|status| status.code()), Some(0));
        assert_eq!(String::from_utf8(output.stdout).unwrap().trim(), "stdout");
        assert_eq!(String::from_utf8(output.stderr).unwrap().trim(), "stderr");
    }

    #[test]
    fn shutdown_interrupts_active_rpc_and_prevents_respawn() {
        let (worker, stderr) = fake_worker(FAKE_WORKER);
        let state = Arc::new(DaemonState::default());
        let active = Arc::clone(&state);
        let call = thread::spawn(move || {
            let mut worker = Some(worker);
            active.run_warm(&["partial".into()], &[], TIMEOUT, || {
                Ok(worker.take().unwrap())
            })
        });
        assert_eq!(stderr.recv_timeout(TEST_LIMIT).unwrap(), "stalled");
        let queued = Arc::clone(&state);
        let next = thread::spawn(move || {
            queued.run_warm(&["next".into()], &[], TIMEOUT, || {
                panic!("spawned during shutdown")
            })
        });

        let started = Instant::now();
        state.shutdown();
        assert!(started.elapsed() < TEST_LIMIT);
        assert_eq!(call.join().unwrap(), Err(SHUTTING_DOWN.into()));
        assert_eq!(next.join().unwrap(), Err(SHUTTING_DOWN.into()));
        assert!(state.worker.lock().unwrap().is_none());
        assert_exited(&stderr);
    }
}
