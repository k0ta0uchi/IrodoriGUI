use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

pub const PUBLIC_PORT: u16 = 50021;

/// アプリケーションのルートディレクトリ（`bin/speech_cpp`, `models`, `generated_outputs` 等がある場所）を検出する。
pub fn detect_app_root() -> PathBuf {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.clone());
        if let Some(p) = cwd.parent() {
            candidates.push(p.to_path_buf());
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.to_path_buf());
            if let Some(p1) = dir.parent() {
                candidates.push(p1.to_path_buf());
                if let Some(p2) = p1.parent() {
                    candidates.push(p2.to_path_buf());
                }
            }
        }
    }
    for cand in &candidates {
        if cand.join("bin").join("speech_cpp").exists()
            || cand.join("models").exists()
            || cand.join("src-tauri").exists()
        {
            return cand.clone();
        }
    }
    candidates.into_iter().next().unwrap_or_else(|| PathBuf::from("."))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackendLogEntry {
    pub id: String,
    pub timestamp: String,
    pub level: String, // "info" | "warn" | "error" | "debug"
    pub message: String,
}

static LOG_COUNTER: AtomicU64 = AtomicU64::new(1);
static LOG_BUFFER: parking_lot::Mutex<Vec<BackendLogEntry>> = parking_lot::Mutex::new(Vec::new());
static LOG_APP_HANDLE: parking_lot::Mutex<Option<AppHandle>> = parking_lot::Mutex::new(None);

pub fn set_log_app_handle(handle: AppHandle) {
    *LOG_APP_HANDLE.lock() = Some(handle);
}

fn current_time_str() -> String {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let jst = now + 9 * 3600;
    let secs = jst % 60;
    let mins = (jst / 60) % 60;
    let hours = (jst / 3600) % 24;
    format!("{:02}:{:02}:{:02}", hours, mins, secs)
}

pub fn classify_log_level(line: &str) -> &'static str {
    let lower = line.to_lowercase();
    if lower.contains("error") || lower.contains("exception") || lower.contains("traceback") || lower.contains("fatal") || lower.contains("failed") {
        "error"
    } else if lower.contains("warn") || lower.contains("warning") {
        "warn"
    } else if lower.contains("debug") || lower.contains("[debug") {
        "debug"
    } else {
        "info"
    }
}

pub fn add_backend_log(level: &str, message: &str, app_handle: Option<&AppHandle>) {
    let seq = LOG_COUNTER.fetch_add(1, Ordering::SeqCst);
    let entry = BackendLogEntry {
        id: format!("log_{}_{}", seq, SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis()),
        timestamp: current_time_str(),
        level: level.to_string(),
        message: message.to_string(),
    };

    {
        let mut buf = LOG_BUFFER.lock();
        if buf.len() >= 2000 {
            buf.remove(0);
        }
        buf.push(entry.clone());
    }

    if let Some(app) = app_handle {
        let _ = app.emit("backend-log", entry);
    } else if let Some(app) = LOG_APP_HANDLE.lock().as_ref() {
        let _ = app.emit("backend-log", entry);
    }
}

pub fn get_buffered_logs() -> Vec<BackendLogEntry> {
    LOG_BUFFER.lock().clone()
}

pub fn kill_pid(pid: u32) {
    if pid > 0 {
        println!("[Rust ProcessManager] Force killing PID {}", pid);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let _ = Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = Command::new("kill")
                .args(["-9", &pid.to_string()])
                .output();
        }
    }
}

/// PIDs listening on `port` in `netstat -ano` output. Only listening sockets count (local address
/// on `port`, foreign address unbound): clients connected to the port, such as YMM4 or OneComme
/// talking to 50021, also show up in netstat with that port and must never be killed.
pub fn listening_pids(netstat_output: &str, port: u16) -> Vec<u32> {
    let suffix = format!(":{}", port);
    let mut pids = Vec::new();
    for line in netstat_output.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 4 || !parts[0].eq_ignore_ascii_case("tcp") {
            continue;
        }
        let (local, foreign) = (parts[1], parts[2]);
        let unbound = matches!(foreign, "0.0.0.0:0" | "[::]:0" | "*:*");
        if !local.ends_with(&suffix) || !unbound {
            continue;
        }
        if let Some(pid) = parts.last().and_then(|p| p.parse::<u32>().ok()) {
            if pid > 0 && !pids.contains(&pid) {
                pids.push(pid);
            }
        }
    }
    pids
}

/// Kill whatever process (other than this one) is listening on `port`.
pub fn kill_processes_on_port(port: u16) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let output = Command::new("netstat")
            .arg("-ano")
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        if let Ok(out) = output {
            let text = String::from_utf8_lossy(&out.stdout);
            for pid in listening_pids(&text, port) {
                if pid != std::process::id() {
                    println!("[Rust ProcessManager] Found lingering process PID {} listening on port {}, terminating...", pid, port);
                    kill_pid(pid);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NETSTAT: &str = "
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1200
  TCP    127.0.0.1:50021        0.0.0.0:0              LISTENING       4000
  TCP    127.0.0.1:50030        0.0.0.0:0              LISTENING       5000
  TCP    127.0.0.1:50021        127.0.0.1:61234        ESTABLISHED     4000
  TCP    127.0.0.1:61234        127.0.0.1:50021        ESTABLISHED     7777
  TCP    127.0.0.1:61300        127.0.0.1:50021        TIME_WAIT       0
  TCP    127.0.0.1:500210       0.0.0.0:0              LISTENING       9999
  TCP    [::]:50021             [::]:0                 LISTENING       4001
  UDP    0.0.0.0:50021          *:*                                    8888
";

    #[test]
    fn only_listeners_on_the_port_are_targeted() {
        assert_eq!(listening_pids(NETSTAT, 50021), vec![4000, 4001]);
        assert_eq!(listening_pids(NETSTAT, 50030), vec![5000]);
        assert!(listening_pids(NETSTAT, 61234).is_empty());
    }
}
