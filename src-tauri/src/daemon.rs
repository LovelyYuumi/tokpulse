//! Persistent warm Python collector worker (`collector/daemon.py`) + raw fallback.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const TIMEOUT: Duration = Duration::from_secs(180);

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
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

pub struct DaemonState {
    worker: Mutex<Option<WorkerProc>>,
    stats: Mutex<DaemonStats>,
    next_id: AtomicU64,
}

impl Default for DaemonState {
    fn default() -> Self {
        Self {
            worker: Mutex::new(None),
            stats: Mutex::new(DaemonStats::default()),
            next_id: AtomicU64::new(1),
        }
    }
}

impl DaemonState {
    pub fn stats(&self) -> DaemonStats {
        self.stats.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.worker.lock() {
            if let Some(mut proc) = guard.take() {
                let req = serde_json::json!({ "id": 0, "op": "shutdown" });
                let _ = writeln!(proc.stdin, "{req}");
                let _ = proc.stdin.flush();
                std::thread::sleep(Duration::from_millis(80));
                if matches!(proc.child.try_wait(), Ok(None)) {
                    let _ = proc.child.kill();
                }
                let _ = proc.child.wait();
            }
        }
        if let Ok(mut s) = self.stats.lock() {
            s.warm = false;
            s.pid = None;
        }
    }
}

#[derive(Deserialize)]
struct RpcResponse {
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
        keys.iter()
            .find_map(|key| std::env::var_os(key).map(PathBuf::from).filter(|p| p.exists()))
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
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    apply_platform_tls_env(&mut command);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|err| format!("Failed to start Python worker ({}): {err}", runtime.python.display()))?;
    let stdin = child.stdin.take().ok_or("Worker stdin missing")?;
    let stdout = child.stdout.take().ok_or("Worker stdout missing")?;
    Ok(WorkerProc {
        child,
        stdin,
        stdout: BufReader::new(stdout),
    })
}

fn send_rpc(
    proc: &mut WorkerProc,
    id: u64,
    args: &[String],
    env: &[(String, String)],
) -> Result<RpcResponse, String> {
    let env_map: serde_json::Map<String, serde_json::Value> = env
        .iter()
        .map(|(k, v)| (k.clone(), serde_json::Value::String(v.clone())))
        .collect();
    let req = serde_json::json!({
        "id": id,
        "op": "run",
        "args": args,
        "env": env_map,
    });
    let line = serde_json::to_string(&req).map_err(|e| e.to_string())?;
    writeln!(proc.stdin, "{line}").map_err(|e| format!("Worker write failed: {e}"))?;
    proc.stdin
        .flush()
        .map_err(|e| format!("Worker flush failed: {e}"))?;

    let mut response_line = String::new();
    let read = proc
        .stdout
        .read_line(&mut response_line)
        .map_err(|e| format!("Worker read failed: {e}"))?;
    if read == 0 {
        return Err("Worker closed stdout unexpectedly".into());
    }
    serde_json::from_str::<RpcResponse>(response_line.trim())
        .map_err(|e| format!("Invalid worker JSON response: {e}"))
}

pub fn run(
    app: &AppHandle,
    state: &DaemonState,
    args: &[String],
    env: &[(String, String)],
) -> Result<String, String> {
    let runtime = resolve(app)?;
    if !runtime.daemon_script.is_file() {
        return run_cold(app, args, env);
    }

    let id = state.next_id.fetch_add(1, Ordering::Relaxed);
    let mut guard = state.worker.lock().unwrap_or_else(|e| e.into_inner());

    for attempt in 0..2 {
        if guard.is_none() {
            *guard = Some(spawn_worker(app, &runtime)?);
        }
        let Some(proc) = guard.as_mut() else {
            return Err("Worker unavailable".into());
        };
        match send_rpc(proc, id, args, env) {
            Ok(resp) => {
                if let Ok(mut stats) = state.stats.lock() {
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
            Err(_err) if attempt == 0 => {
                if let Some(mut dead) = guard.take() {
                    let _ = dead.child.kill();
                    let _ = dead.child.wait();
                }
                if let Ok(mut stats) = state.stats.lock() {
                    stats.restarts += 1;
                    stats.warm = false;
                }
            }
            Err(err) => {
                if let Some(mut dead) = guard.take() {
                    let _ = dead.child.kill();
                    let _ = dead.child.wait();
                }
                return Err(err);
            }
        }
    }
    Err("Collector worker failed after restart".into())
}

pub fn run_cold(app: &AppHandle, args: &[String], env: &[(String, String)]) -> Result<String, String> {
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

    let mut child = command
        .spawn()
        .map_err(|err| format!("Failed to launch Python ({}): {err}", runtime.python.display()))?;
    let mut stdout = child.stdout.take().expect("piped stdout");
    let mut stderr = child.stderr.take().expect("piped stderr");
    let out_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf);
        buf
    });
    let err_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stderr.read_to_end(&mut buf);
        buf
    });

    let started = Instant::now();
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                timed_out = true;
                break None;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(40)),
            Err(err) => return Err(format!("Failed waiting for collector: {err}")),
        }
    };
    let elapsed = started.elapsed().as_secs_f64();
    let stdout = out_reader.join().unwrap_or_default();
    let stderr = err_reader.join().unwrap_or_default();
    let stdout = String::from_utf8(stdout).map_err(|err| format!("Collector stdout not UTF-8: {err}"))?;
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

pub fn bridge_command(app: &AppHandle) -> Result<Command, String> {
    let runtime = resolve(app)?;
    let bundled = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("collector/windows_native.py"));
    let script = bundled
        .filter(|path| path.is_file())
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../collector/windows_native.py"));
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

    #[test]
    fn parses_valid_rpc_response() {
        let json = r#"{"id":1,"ok":true,"exit_code":0,"stdout":"{}","stderr":"","elapsed_ms":42.5,"pid":999}"#;
        let parsed: RpcResponse = serde_json::from_str(json).unwrap();
        assert!(parsed.ok);
        assert_eq!(parsed.pid, Some(999));
        assert_eq!(parsed.stdout.as_deref(), Some("{}"));
    }
}
