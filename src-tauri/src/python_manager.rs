use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use serde::{Deserialize, Serialize};

static GLOBAL_PYTHON_PID: AtomicU32 = AtomicU32::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub irodori_tts_root: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            irodori_tts_root: r"J:\Irodori-TTS".to_string(),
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

pub fn kill_processes_on_port(port: u16) {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("cmd")
            .args(["/C", &format!("netstat -ano | findstr :{}", port)])
            .output();

        if let Ok(out) = output {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if let Some(pid_str) = parts.last() {
                    if let Ok(pid) = pid_str.parse::<u32>() {
                        if pid > 0 && pid != std::process::id() {
                            println!("[Rust ProcessManager] Found lingering process PID {} on port {}, terminating...", pid, port);
                            kill_pid(pid);
                        }
                    }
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
    pub config: Arc<Mutex<AppConfig>>,
    config_path: PathBuf,
}

impl PythonServerState {
    pub fn new(port: u16) -> Self {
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
            config: Arc::new(Mutex::new(config)),
            config_path,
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

        // 2. Check J:\Irodori-TTS default venv
        let default_venv = Path::new(r"J:\Irodori-TTS\.venv\Scripts\python.exe");
        if default_venv.exists() {
            return default_venv.to_path_buf();
        }

        // 3. System python fallback
        PathBuf::from("python")
    }

    pub fn start_server(&self) -> Result<(), String> {
        // Always strictly kill any existing lingering/zombie processes first on startup
        println!("[Rust PythonManager] Checking and terminating previous Python backends...");
        cleanup_all_python_backends(self.port);

        let current_config = self.config.lock().unwrap().clone();
        let python_exe = self.find_python_executable(&current_config.irodori_tts_root);

        let app_root = PathBuf::from(r"C:\Workspace\IrodoriGUI");
        let script_to_use = app_root.join("python_backend").join("irodori_bridge_server.py");

        let port_str = self.port.to_string();

        println!(
            "[Rust PythonManager] Starting Python server using '{}' with root '{}' (cwd='{}')",
            python_exe.display(),
            current_config.irodori_tts_root,
            app_root.display()
        );

        let mut cmd = Command::new(&python_exe);
        cmd.current_dir(&app_root)
            .arg(&script_to_use)
            .arg("--port")
            .arg(&port_str)
            .arg("--preload")
            .arg("--device")
            .arg("auto")
            .arg("--precision")
            .arg("bf16")
            .arg("--codec-device")
            .arg("auto")
            .arg("--codec-precision")
            .arg("bf16")
            .env("IRODORI_TTS_ROOT", &current_config.irodori_tts_root)
            .env("PYTHONIOENCODING", "utf-8")
            .env("PYTHONPATH", format!("{};{}", app_root.join("python_backend").display(), current_config.irodori_tts_root));

        let child_proc = cmd.spawn().map_err(|e| {
            format!(
                "Failed to spawn Python process ({}) with script {}: {}",
                python_exe.display(),
                script_to_use.display(),
                e
            )
        })?;

        let pid = child_proc.id();
        GLOBAL_PYTHON_PID.store(pid, Ordering::SeqCst);

        let mut lock = self.child.lock().unwrap();
        *lock = Some(child_proc);
        println!("[Rust] Python bridge server process (PID {}) spawned successfully.", pid);
        Ok(())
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

impl Drop for PythonServerState {
    fn drop(&mut self) {
        self.stop_server();
    }
}
