use parking_lot::Mutex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Debug, Deserialize)]
pub struct SynthesisQuery {
    pub speaker: Option<i32>,
    #[allow(dead_code)]
    pub enable_interrogative_upspeak: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimingBreakdown {
    pub route: String,
    pub voice_prep_sec: f64,
    pub backend_exec_sec: f64,
    pub python_overhead_sec: f64,
    pub total_sec: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageTiming {
    pub stage: String,
    pub duration_sec: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerateResponse {
    pub status: String,
    pub output_paths: Vec<String>,
    pub num_candidates: usize,
    pub total_to_decode_sec: f64,
    pub used_seed: u64,
    pub route: String,
    pub timing_breakdown: TimingBreakdown,
    pub stage_timings: Vec<StageTiming>,
    pub backend: String,
}

pub struct SpeechCppSupervisor {
    process: Mutex<Option<Child>>,
    active_port: Mutex<u16>,
    active_model: Mutex<String>,
    active_device: Mutex<String>,
    registered_voices: Mutex<HashMap<String, String>>,
    client: Client,
}

impl SpeechCppSupervisor {
    pub fn new() -> Arc<Self> {
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(120))
            .build()
            .unwrap_or_default();

        Arc::new(Self {
            process: Mutex::new(None),
            active_port: Mutex::new(0),
            active_model: Mutex::new(String::new()),
            active_device: Mutex::new(String::new()),
            registered_voices: Mutex::new(HashMap::new()),
            client,
        })
    }

    /// Resolve speech.exe binary path
    pub fn resolve_binary(&self, override_path: Option<&str>) -> Result<PathBuf, String> {
        if let Some(p) = override_path {
            let path = PathBuf::from(p);
            if path.exists() && path.is_file() {
                return Ok(path);
            }
        }

        let candidates = vec![
            PathBuf::from("speech.exe"),
            PathBuf::from("speech"),
            PathBuf::from("bin/speech_cpp/speech.exe"),
            PathBuf::from("bin/speech.exe"),
            PathBuf::from(r"C:\speech.cpp\speech.exe"),
        ];

        for c in candidates {
            if c.exists() && c.is_file() {
                return Ok(c);
            }
        }

        // Search PATH
        if let Ok(path_var) = std::env::var("PATH") {
            for dir in std::env::split_paths(&path_var) {
                let cand1 = dir.join("speech.exe");
                let cand2 = dir.join("speech");
                if cand1.exists() && cand1.is_file() {
                    return Ok(cand1);
                }
                if cand2.exists() && cand2.is_file() {
                    return Ok(cand2);
                }
            }
        }

        Err("speech.cpp バイナリが見つかりません。設定画面で speech.exe のパスを指定してください。".to_string())
    }

    /// Check health of running server
    pub async fn check_health(&self, port: u16) -> bool {
        let url = format!("http://127.0.0.1:{}/health", port);
        if let Ok(resp) = self.client.get(&url).timeout(Duration::from_millis(500)).send().await {
            if resp.status().is_success() {
                return true;
            }
        }
        let url_models = format!("http://127.0.0.1:{}/v1/models", port);
        if let Ok(resp) = self.client.get(&url_models).timeout(Duration::from_millis(500)).send().await {
            if resp.status().is_success() {
                return true;
            }
        }
        false
    }

    /// Stop running resident server
    pub fn stop_server(&self) {
        let mut proc_lock = self.process.lock();
        if let Some(mut child) = proc_lock.take() {
            println!("[SpeechCppSupervisor] Stopping resident speech serve process...");
            let _ = child.kill();
            let _ = child.wait();
        }
        *self.active_port.lock() = 0;
    }

    /// Start or restart resident server with given model, device, and voice profiles
    pub async fn ensure_server_running(
        &self,
        binary_path: Option<&str>,
        model: &str,
        device: &str,
        port: u16,
        voices: &HashMap<String, String>,
    ) -> Result<(), String> {
        let is_running = self.check_health(port).await;
        let cur_model = self.active_model.lock().clone();
        let cur_device = self.active_device.lock().clone();
        let cur_voices = self.registered_voices.lock().clone();

        if is_running && cur_model == model && cur_device == device && cur_voices == *voices {
            return Ok(());
        }

        self.stop_server();

        let binary = self.resolve_binary(binary_path)?;
        println!(
            "[SpeechCppSupervisor] Starting speech serve on :{} (model={}, dev={}, {} voices)...",
            port,
            model,
            device,
            voices.len()
        );

        let mut cmd = Command::new(&binary);
        cmd.arg("serve")
            .arg(model)
            .arg("--port")
            .arg(port.to_string());

        if device == "cpu" {
            cmd.arg("--device").arg("cpu");
        }

        for (v_name, v_path) in voices {
            if Path::new(v_path).exists() {
                cmd.arg("--add-voice").arg(format!("{}={}", v_name, v_path));
            }
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        cmd.stdout(Stdio::null());
        cmd.stderr(Stdio::null());

        let child = cmd
            .spawn()
            .map_err(|e| format!("speech.exe の起動に失敗しました: {}", e))?;

        *self.process.lock() = Some(child);
        *self.active_port.lock() = port;
        *self.active_model.lock() = model.to_string();
        *self.active_device.lock() = device.to_string();
        *self.registered_voices.lock() = voices.clone();

        // Wait for server to become responsive (timeout: 45s)
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(45) {
            tokio::time::sleep(Duration::from_millis(300)).await;
            if self.check_health(port).await {
                println!(
                    "[SpeechCppSupervisor] speech serve is ready on :{} in {:.2}s!",
                    port,
                    start.elapsed().as_secs_f64()
                );
                return Ok(());
            }
        }

        self.stop_server();
        Err("speech.cpp 常駐サーバーの起動待機がタイムアウトしました。".to_string())
    }

    /// Synthesize speech via speech serve HTTP endpoint
    pub async fn synthesize(
        &self,
        port: u16,
        text: &str,
        voice_name: Option<&str>,
        speed: f64,
    ) -> Result<(Vec<u8>, f64), String> {
        let url = format!("http://127.0.0.1:{}/v1/audio/speech", port);
        let mut body = json!({
            "input": text,
            "response_format": "wav",
            "temperature": 1.0,
            "speed": speed,
        });

        if let Some(v) = voice_name {
            body["voice"] = json!(v);
        }

        let start = Instant::now();
        let resp = self
            .client
            .post(&url)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("speech.cpp サーバーへのリクエスト失敗: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_text = resp.text().await.unwrap_or_default();
            return Err(format!("speech.cpp 合成エラー ({}): {}", status, err_text));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("WAV データの受信に失敗しました: {}", e))?;

        let elapsed = start.elapsed().as_secs_f64();
        Ok((bytes.to_vec(), elapsed))
    }

    /// Compile or retrieve cached voice GGUF file from reference WAVs
    pub fn get_or_create_voice_file(
        &self,
        binary_path: Option<&str>,
        model: &str,
        ref_wavs: &[String],
    ) -> Option<String> {
        if ref_wavs.is_empty() {
            return None;
        }

        let valid_refs: Vec<String> = ref_wavs
            .iter()
            .filter(|w| Path::new(w).exists() && Path::new(w).is_file())
            .cloned()
            .collect();

        if valid_refs.is_empty() {
            return None;
        }

        if valid_refs.len() == 1 && valid_refs[0].to_lowercase().ends_with(".gguf") {
            return Some(valid_refs[0].clone());
        }

        // Compute deterministic hash
        let mut hasher = Sha256::new();
        hasher.update(model.as_bytes());
        for r in &valid_refs {
            hasher.update(r.as_bytes());
            if let Ok(meta) = fs::metadata(r) {
                if let Ok(mtime) = meta.modified() {
                    let duration = mtime
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default();
                    hasher.update(format!("{}_{}", duration.as_secs(), meta.len()).as_bytes());
                }
            }
        }
        let hash_bytes = hasher.finalize();
        let voice_hash: String = hash_bytes.iter().map(|b| format!("{:02x}", b)).collect();
        let short_hash = &voice_hash[..20];

        let app_dir = std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("irodori-gui");
        let cache_dir = app_dir.join("cache").join("speech_cpp_voices");
        let _ = fs::create_dir_all(&cache_dir);
        let cached_path = cache_dir.join(format!("voice_{}.gguf", short_hash));

        if cached_path.exists() && fs::metadata(&cached_path).map(|m| m.len() > 0).unwrap_or(false) {
            return Some(cached_path.to_string_lossy().to_string());
        }

        // Compile via speech voice CLI
        if let Ok(bin) = self.resolve_binary(binary_path) {
            println!(
                "[SpeechCppSupervisor] Compiling voice profile for {} ref(s) -> {:?}...",
                valid_refs.len(),
                cached_path
            );
            let mut cmd = Command::new(&bin);
            cmd.arg("voice").arg(model);
            for r in &valid_refs {
                cmd.arg("-r").arg(r);
            }
            cmd.arg("-o").arg(&cached_path);

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
            }

            if let Ok(output) = cmd.output() {
                if output.status.success() && cached_path.exists() {
                    println!("[SpeechCppSupervisor] Successfully compiled voice GGUF!");
                    return Some(cached_path.to_string_lossy().to_string());
                } else {
                    eprintln!(
                        "[SpeechCppSupervisor] speech voice compilation failed: {}",
                        String::from_utf8_lossy(&output.stderr)
                    );
                }
            }
        }

        None
    }
}
