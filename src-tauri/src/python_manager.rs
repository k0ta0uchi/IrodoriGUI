use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

static GLOBAL_PYTHON_PID: AtomicU32 = AtomicU32::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackendLogEntry {
    pub id: String,
    pub timestamp: String,
    pub level: String, // "info" | "warn" | "error" | "debug"
    pub message: String,
}

static LOG_COUNTER: AtomicU64 = AtomicU64::new(1);
static LOG_BUFFER: parking_lot::Mutex<Vec<BackendLogEntry>> = parking_lot::Mutex::new(Vec::new());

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
    }
}

pub fn get_buffered_logs() -> Vec<BackendLogEntry> {
    LOG_BUFFER.lock().clone()
}

fn default_inference_backend() -> String {
    "pytorch".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub irodori_tts_root: String,
    #[serde(default = "default_inference_backend")]
    pub inference_backend: String,
}

impl AppConfig {
    pub fn detect_default_irodori_root() -> String {
        // 1. Environment variable
        if let Ok(env_path) = std::env::var("IRODORI_TTS_ROOT") {
            if !env_path.trim().is_empty() && Path::new(&env_path).exists() {
                return env_path;
            }
        }

        // 2. Relative to current exe or cwd
        let cands = [
            PathBuf::from("Irodori-TTS"),
            PathBuf::from("../Irodori-TTS"),
            PathBuf::from("../../Irodori-TTS"),
            PathBuf::from("python_backend/Irodori-TTS"),
        ];
        for cand in &cands {
            if cand.exists() {
                if let Ok(canon) = cand.canonicalize() {
                    return canon.to_string_lossy().to_string();
                }
            }
        }

        // 3. Fallback to developer default if exists
        let dev_fallback = Path::new(r"J:\Irodori-TTS");
        if dev_fallback.exists() {
            return dev_fallback.to_string_lossy().to_string();
        }

        "".to_string()
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            irodori_tts_root: Self::detect_default_irodori_root(),
            inference_backend: default_inference_backend(),
        }
    }
}

pub fn kill_pid(pid: u32) {
    if pid > 0 {
        println!("[Rust ProcessManager] Force killing PID {}", pid);
        #[cfg(target_os = "windows")]
        {
            let _ = Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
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
        // TCP: proto local foreign state pid / UDP: proto local foreign pid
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
        let output = Command::new("netstat").arg("-ano").output();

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

pub fn kill_zombie_bridge_servers() {
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*irodori_bridge_server.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
            ])
            .output();
    }
}

pub const PUBLIC_PORT: u16 = 50021;
pub const PYTHON_PORT: u16 = 50030;

pub fn cleanup_all_python_backends(port: u16) {
    let pid = GLOBAL_PYTHON_PID.swap(0, Ordering::SeqCst);
    if pid > 0 {
        kill_pid(pid);
    }
    kill_processes_on_port(port);
    kill_zombie_bridge_servers();
}

pub struct PythonServerState {
    child: Arc<Mutex<Option<Child>>>,
    pub port: u16,
    pub public_port: u16,
    pub config: Arc<Mutex<AppConfig>>,
    config_path: PathBuf,
    pub app_handle: Arc<Mutex<Option<AppHandle>>>,
}

impl PythonServerState {
    pub fn new(port: u16, public_port: u16) -> Self {
        let app_dir = std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("irodori-gui");
        let _ = fs::create_dir_all(&app_dir);
        let config_path = app_dir.join("config.json");

        let config = if config_path.exists() {
            if let Ok(content) = fs::read_to_string(&config_path) {
                serde_json::from_str(&content).unwrap_or_default()
            } else {
                AppConfig::default()
            }
        } else {
            AppConfig::default()
        };

        Self {
            child: Arc::new(Mutex::new(None)),
            port,
            public_port,
            config: Arc::new(Mutex::new(config)),
            config_path,
            app_handle: Arc::new(Mutex::new(None)),
        }
    }

    pub fn set_app_handle(&self, handle: AppHandle) {
        if let Ok(mut h) = self.app_handle.lock() {
            *h = Some(handle);
        }
    }

    pub fn save_config(&self, new_config: AppConfig) -> Result<(), String> {
        let content = serde_json::to_string_pretty(&new_config)
            .map_err(|e| e.to_string())?;
        fs::write(&self.config_path, content)
            .map_err(|e| e.to_string())?;
        if let Ok(mut cfg) = self.config.lock() {
            *cfg = new_config;
        }
        Ok(())
    }

    pub fn find_python_executable(&self, root_path: &str) -> PathBuf {
        let root = Path::new(root_path);
        
        // 1. Check venv inside selected irodori_tts_root
        let venv_python = root.join(".venv").join("Scripts").join("python.exe");
        if venv_python.exists() {
            return venv_python;
        }

        let venv_python_unix = root.join(".venv").join("bin").join("python");
        if venv_python_unix.exists() {
            return venv_python_unix;
        }

        // 2. Check current working directory or relative .venv
        let local_venv = Path::new(".venv").join("Scripts").join("python.exe");
        if local_venv.exists() {
            return local_venv;
        }

        // 3. Embedded python directory (portable bundle)
        let embedded_python = Path::new("python").join("python.exe");
        if embedded_python.exists() {
            return embedded_python;
        }

        // 4. Check J:\Irodori-TTS default venv (developer fallback)
        let default_venv = Path::new(r"J:\Irodori-TTS\.venv\Scripts\python.exe");
        if default_venv.exists() {
            return default_venv.to_path_buf();
        }

        // 5. System python fallback
        PathBuf::from("python")
    }

    pub fn detect_app_root() -> PathBuf {
        // Check current directory first
        if let Ok(cwd) = std::env::current_dir() {
            if cwd.join("python_backend").join("irodori_bridge_server.py").exists() {
                return cwd;
            }
        }

        // Check relative to executable
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(parent) = exe_path.parent() {
                if parent.join("python_backend").join("irodori_bridge_server.py").exists() {
                    return parent.to_path_buf();
                }
                // When running via cargo dev
                if let Some(grandparent) = parent.parent() {
                    if grandparent.join("python_backend").join("irodori_bridge_server.py").exists() {
                        return grandparent.to_path_buf();
                    }
                }
            }
        }

        // Fallback to dev workspace if exists
        let dev_ws = Path::new(r"C:\Workspace\IrodoriGUI");
        if dev_ws.exists() {
            return dev_ws.to_path_buf();
        }

        PathBuf::from(".")
    }

    pub fn start_server(&self) -> Result<(), String> {
        // Always strictly kill any existing lingering/zombie processes first on startup
        println!("[Rust PythonManager] Checking and terminating previous Python backends...");
        cleanup_all_python_backends(self.port);

        let current_config = self.config.lock().unwrap().clone();
        let python_exe = self.find_python_executable(&current_config.irodori_tts_root);

        let app_root = Self::detect_app_root();
        let script_to_use = app_root.join("python_backend").join("irodori_bridge_server.py");

        let port_str = self.port.to_string();

        println!(
            "[Rust PythonManager] Starting Python server using '{}' with root '{}' (cwd='{}')",
            python_exe.display(),
            current_config.irodori_tts_root,
            app_root.display()
        );

        let app_handle_for_init = self.app_handle.lock().ok().and_then(|h| h.clone());
        add_backend_log(
            "info",
            &format!("Python サーバーを起動中: {} (root: {})", python_exe.display(), current_config.irodori_tts_root),
            app_handle_for_init.as_ref()
        );

        let mut cmd = Command::new(&python_exe);
        cmd.current_dir(&app_root)
            .arg("-u") // Unbuffered stdout/stderr
            .arg(&script_to_use)
            .arg("--port")
            .arg(&port_str);

        // Preload PyTorch model only when PyTorch backend is selected (skips VRAM allocation for speech.cpp)
        if current_config.inference_backend != "speech_cpp" {
            cmd.arg("--preload")
                .arg("--device")
                .arg("auto")
                .arg("--precision")
                .arg("bf16")
                .arg("--codec-device")
                .arg("auto")
                .arg("--codec-precision")
                .arg("bf16");
        }

        cmd.stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("IRODORI_TTS_ROOT", &current_config.irodori_tts_root)
            .env("PYTHONIOENCODING", "utf-8")
            .env("PYTHONUNBUFFERED", "1")
            // The Rust SpeechCppSupervisor owns speech.cpp voices and the resident server
            .env("IRODORI_RUST_MANAGES_SPEECH_CPP", "1")
            .env("IRODORI_INTERNAL_WORKER", "1")
            .env("PYTHONPATH", format!("{};{}", app_root.join("python_backend").display(), current_config.irodori_tts_root));

        let mut child_proc = cmd.spawn().map_err(|e| {
            let msg = format!(
                "Failed to spawn Python process ({}) with script {}: {}",
                python_exe.display(),
                script_to_use.display(),
                e
            );
            add_backend_log("error", &msg, None);
            msg
        })?;

        let pid = child_proc.id();
        GLOBAL_PYTHON_PID.store(pid, Ordering::SeqCst);
        // Killed by the OS with the app, even after a crash that skips the exit handlers
        if let Err(e) = crate::process_guard::tie_to_app_lifetime(&child_proc) {
            add_backend_log("warn", &format!("Python をアプリ終了時に自動停止させる設定に失敗しました: {}", e), None);
        }

        // Capture stdout
        if let Some(stdout) = child_proc.stdout.take() {
            let app_handle_lock = self.app_handle.clone();
            std::thread::spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines() {
                    if let Ok(l) = line {
                        if !l.trim().is_empty() {
                            let level = classify_log_level(&l);
                            let app_opt = app_handle_lock.lock().ok().and_then(|h| h.clone());
                            add_backend_log(level, &l, app_opt.as_ref());
                        }
                    }
                }
            });
        }

        // Capture stderr
        if let Some(stderr) = child_proc.stderr.take() {
            let app_handle_lock = self.app_handle.clone();
            std::thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines() {
                    if let Ok(l) = line {
                        if !l.trim().is_empty() {
                            let level = classify_log_level(&l);
                            let app_opt = app_handle_lock.lock().ok().and_then(|h| h.clone());
                            add_backend_log(level, &l, app_opt.as_ref());
                        }
                    }
                }
            });
        }

        let mut lock = self.child.lock().unwrap();
        *lock = Some(child_proc);
        let msg = format!("[Rust] Python bridge server process (PID {}) spawned successfully.", pid);
        println!("{}", msg);
        add_backend_log("info", &msg, self.app_handle.lock().ok().and_then(|h| h.clone()).as_ref());
        Ok(())
    }

    /// Whether the Python worker process is alive.
    pub fn is_running(&self) -> bool {
        match self.child.lock() {
            Ok(mut guard) => guard.as_mut().map(|c| matches!(c.try_wait(), Ok(None))).unwrap_or(false),
            Err(_) => false,
        }
    }

    /// Run the Python worker only while PyTorch is the selected backend: start it (and hand it the
    /// current characters and settings once it answers) or stop it. No-op if already matching.
    pub fn ensure_for_backend(&self, backend: &str, store: &Arc<crate::state_store::StateStore>) {
        // Several settings paths report the same switch at once; only one may start / stop
        static LIFECYCLE: Mutex<()> = Mutex::new(());
        let _serialized = LIFECYCLE.lock().unwrap_or_else(|e| e.into_inner());
        let wanted = backend != "speech_cpp";
        if wanted == self.is_running() {
            return;
        }
        if wanted {
            add_backend_log("info", "PyTorch バックエンドが選択されたため Python ワーカーを起動します", None);
            if self.start_server().is_ok() {
                push_state_when_ready(self.port, store.clone());
            }
        } else {
            add_backend_log("info", "speech.cpp バックエンドが選択されたため Python ワーカーを停止します", None);
            self.stop_server();
        }
    }

    pub fn stop_server(&self) {
        println!("[Rust] Terminating Python bridge server process...");
        let mut lock = self.child.lock().unwrap();
        if let Some(mut child) = lock.take() {
            let id = child.id();
            let _ = child.kill();
            let _ = child.wait();
            kill_pid(id);
        }
        cleanup_all_python_backends(self.port);
    }
}

type WorkerHook = Box<dyn Fn(&str) + Send + Sync>;
static WORKER_HOOK: std::sync::OnceLock<WorkerHook> = std::sync::OnceLock::new();

/// Registered at app setup: starts / stops the Python worker for a backend (see `ensure_for_backend`).
/// Lets the HTTP settings route, which has no access to the Tauri state, follow backend switches.
pub fn register_worker_hook(hook: impl Fn(&str) + Send + Sync + 'static) {
    let _ = WORKER_HOOK.set(Box::new(hook));
}

/// Start or stop the Python worker to match `backend` (blocking; no-op before app setup).
pub fn on_backend_selected(backend: &str) {
    if let Some(hook) = WORKER_HOOK.get() {
        hook(backend);
    }
}

/// The backend selected in the Rust store (the source of truth), else the persisted `AppConfig`.
pub fn selected_backend(store: &crate::state_store::StateStore, config: &AppConfig) -> String {
    store
        .get_settings()
        .get("inference_backend")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .unwrap_or_else(|| config.inference_backend.clone())
}

/// A freshly started worker knows nothing: once it answers, send it the characters, settings and
/// debug switch from Rust (otherwise PyTorch synthesis would run without the characters' voices).
pub fn push_state_when_ready(port: u16, store: Arc<crate::state_store::StateStore>) {
    tauri::async_runtime::spawn(async move {
        let client = reqwest::Client::builder().no_proxy().build().unwrap_or_default();
        let base = format!("http://127.0.0.1:{}", port);
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(300);
        while std::time::Instant::now() < deadline {
            let up = client
                .get(format!("{}/api/status", base))
                .timeout(std::time::Duration::from_secs(2))
                .send()
                .await
                .map(|r| r.status().is_success())
                .unwrap_or(false);
            if up {
                let _ = client.post(format!("{}/api/sync_characters", base)).json(&store.get_characters()).send().await;
                let _ = client.post(format!("{}/api/sync_settings", base)).json(&store.get_settings()).send().await;
                let debug = crate::support_api::debug_logs_enabled();
                let _ = client.post(format!("{}/api/set_debug_logs", base)).json(&serde_json::json!({"enabled": debug})).send().await;
                add_backend_log("info", "Python ワーカーにキャラクターと設定を送信しました", None);
                return;
            }
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        }
        add_backend_log("warn", "Python ワーカーの起動を確認できなかったため、キャラクターと設定を送信できませんでした", None);
    });
}

impl Drop for PythonServerState {
    fn drop(&mut self) {
        self.stop_server();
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
        // 7777 is a client (YMM4) connected to 50021 and must not be killed
        assert_eq!(listening_pids(NETSTAT, 50021), vec![4000, 4001]);
        assert_eq!(listening_pids(NETSTAT, 50030), vec![5000]);
        assert!(listening_pids(NETSTAT, 61234).is_empty());
    }
}
