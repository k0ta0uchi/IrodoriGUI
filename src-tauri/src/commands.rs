use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;
use tauri::State;
use tauri_plugin_dialog::DialogExt;
use crate::history_db::{GenerationRecord, HistoryDb};
use crate::python_manager::PythonServerState;

#[derive(Debug, Serialize, Deserialize)]
pub struct StatusResponse {
    pub is_running: bool,
    pub port: u16,
    pub server_info: Option<Value>,
}



/// (Re)start the Python worker, if PyTorch is the selected backend. Returns whether it was started.
fn restart_worker_if_pytorch(state: &PythonServerState, store: &std::sync::Arc<crate::state_store::StateStore>) -> Result<bool, String> {
    let cfg = state.config.lock().map_err(|e| e.to_string())?.clone();
    if crate::python_manager::selected_backend(store, &cfg) == "speech_cpp" {
        return Ok(false);
    }
    state.start_server()?;
    crate::python_manager::push_state_when_ready(state.port, store.clone());
    Ok(true)
}

#[tauri::command]
pub async fn restart_python_server(
    state: State<'_, PythonServerState>,
    store: State<'_, std::sync::Arc<crate::state_store::StateStore>>,
) -> Result<bool, String> {
    restart_worker_if_pytorch(&state, store.inner())
}

#[tauri::command]
pub async fn get_irodori_root(
    state: State<'_, PythonServerState>,
) -> Result<String, String> {
    let cfg = state.config.lock().map_err(|e| e.to_string())?;
    Ok(cfg.irodori_tts_root.clone())
}

#[tauri::command]
pub async fn set_irodori_root(
    state: State<'_, PythonServerState>,
    store: State<'_, std::sync::Arc<crate::state_store::StateStore>>,
    path: String,
) -> Result<bool, String> {
    let current_backend = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        cfg.inference_backend.clone()
    };
    let new_cfg = crate::python_manager::AppConfig {
        irodori_tts_root: path,
        inference_backend: current_backend,
    };
    state.save_config(new_cfg)?;
    let _ = restart_worker_if_pytorch(&state, store.inner());
    Ok(true)
}

#[tauri::command]
pub async fn set_inference_backend(
    state: State<'_, PythonServerState>,
    backend: String,
) -> Result<bool, String> {
    let current_root = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        cfg.irodori_tts_root.clone()
    };
    let new_cfg = crate::python_manager::AppConfig {
        irodori_tts_root: current_root,
        inference_backend: backend,
    };
    state.save_config(new_cfg)?;
    Ok(true)
}

/// Engine status for the UI. The engine is the Rust server on the public port (always up while the
/// app runs); `server_info` is its `/api/status`, which includes the Python worker's details when
/// the worker runs.
#[tauri::command]
pub async fn check_python_status(
    state: State<'_, PythonServerState>,
) -> Result<StatusResponse, String> {
    let url = format!("http://127.0.0.1:{}/api/status", state.public_port);
    let client = reqwest::Client::builder().no_proxy().build().unwrap_or_default();
    match client.get(&url).timeout(std::time::Duration::from_secs(3)).send().await {
        Ok(res) => Ok(StatusResponse {
            is_running: true,
            port: state.public_port,
            server_info: res.json::<Value>().await.ok(),
        }),
        Err(_) => Ok(StatusResponse {
            is_running: false,
            port: state.public_port,
            server_info: None,
        }),
    }
}

#[cfg(target_os = "windows")]
fn get_windows_ram() -> Option<(f64, f64, f64, f64)> {
    use std::mem;
    #[repr(C)]
    struct MEMORYSTATUSEX {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }
    extern "system" {
        fn GlobalMemoryStatusEx(lpBuffer: *mut MEMORYSTATUSEX) -> i32;
    }
    unsafe {
        let mut stat: MEMORYSTATUSEX = mem::zeroed();
        stat.dw_length = mem::size_of::<MEMORYSTATUSEX>() as u32;
        if GlobalMemoryStatusEx(&mut stat) != 0 {
            let total_gb = (stat.ull_total_phys as f64) / (1024.0 * 1024.0 * 1024.0);
            let free_gb = (stat.ull_avail_phys as f64) / (1024.0 * 1024.0 * 1024.0);
            let used_gb = total_gb - free_gb;
            let percent = (used_gb / total_gb.max(0.1)) * 100.0;
            return Some((
                (total_gb * 100.0).round() / 100.0,
                (used_gb * 100.0).round() / 100.0,
                (free_gb * 100.0).round() / 100.0,
                (percent * 10.0).round() / 10.0,
            ));
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn get_windows_vram() -> Option<(f64, f64, f64, f64, String)> {
    use std::ffi::CString;
    use std::mem;
    use std::os::raw::{c_char, c_uint};

    #[repr(C)]
    struct NvmlMemory {
        total: u64,
        free: u64,
        used: u64,
    }

    type NvmlReturn = c_uint;
    type NvmlDevice = *mut std::ffi::c_void;

    extern "system" {
        fn LoadLibraryA(lpLibFileName: *const c_char) -> *mut std::ffi::c_void;
        fn GetProcAddress(hModule: *mut std::ffi::c_void, lpProcName: *const c_char) -> *mut std::ffi::c_void;
        fn FreeLibrary(hLibModule: *mut std::ffi::c_void) -> i32;
    }

    unsafe {
        let nvml_name = CString::new("nvml.dll").ok()?;
        let mut handle = LoadLibraryA(nvml_name.as_ptr());
        if handle.is_null() {
            let alt_path = CString::new(r"C:\Windows\System32\nvml.dll").ok()?;
            handle = LoadLibraryA(alt_path.as_ptr());
        }
        if handle.is_null() {
            return None;
        }

        let init_sym = GetProcAddress(handle, CString::new("nvmlInit_v2").ok()?.as_ptr());
        let get_handle_sym = GetProcAddress(handle, CString::new("nvmlDeviceGetHandleByIndex_v2").ok()?.as_ptr());
        let get_mem_sym = GetProcAddress(handle, CString::new("nvmlDeviceGetMemoryInfo").ok()?.as_ptr());
        let get_name_sym = GetProcAddress(handle, CString::new("nvmlDeviceGetName").ok()?.as_ptr());
        let shutdown_sym = GetProcAddress(handle, CString::new("nvmlShutdown").ok()?.as_ptr());

        if init_sym.is_null() || get_handle_sym.is_null() || get_mem_sym.is_null() {
            FreeLibrary(handle);
            return None;
        }

        let nvml_init: extern "C" fn() -> NvmlReturn = mem::transmute(init_sym);
        let nvml_get_handle: extern "C" fn(c_uint, *mut NvmlDevice) -> NvmlReturn = mem::transmute(get_handle_sym);
        let nvml_get_mem: extern "C" fn(NvmlDevice, *mut NvmlMemory) -> NvmlReturn = mem::transmute(get_mem_sym);

        if nvml_init() != 0 {
            FreeLibrary(handle);
            return None;
        }

        let mut device: NvmlDevice = std::ptr::null_mut();
        if nvml_get_handle(0, &mut device) != 0 {
            if !shutdown_sym.is_null() {
                let nvml_shutdown: extern "C" fn() -> NvmlReturn = mem::transmute(shutdown_sym);
                nvml_shutdown();
            }
            FreeLibrary(handle);
            return None;
        }

        let mut mem_info: NvmlMemory = mem::zeroed();
        if nvml_get_mem(device, &mut mem_info) != 0 {
            if !shutdown_sym.is_null() {
                let nvml_shutdown: extern "C" fn() -> NvmlReturn = mem::transmute(shutdown_sym);
                nvml_shutdown();
            }
            FreeLibrary(handle);
            return None;
        }

        let mut name_buf = [0i8; 64];
        let name_str = if !get_name_sym.is_null() {
            let nvml_get_name: extern "C" fn(NvmlDevice, *mut c_char, c_uint) -> NvmlReturn = mem::transmute(get_name_sym);
            if nvml_get_name(device, name_buf.as_mut_ptr(), 64) == 0 {
                std::ffi::CStr::from_ptr(name_buf.as_ptr())
                    .to_string_lossy()
                    .into_owned()
            } else {
                "NVIDIA GPU".to_string()
            }
        } else {
            "NVIDIA GPU".to_string()
        };

        if !shutdown_sym.is_null() {
            let nvml_shutdown: extern "C" fn() -> NvmlReturn = mem::transmute(shutdown_sym);
            nvml_shutdown();
        }
        FreeLibrary(handle);

        let total_gb = (mem_info.total as f64) / (1024.0 * 1024.0 * 1024.0);
        let free_gb = (mem_info.free as f64) / (1024.0 * 1024.0 * 1024.0);
        let used_gb = (mem_info.used as f64) / (1024.0 * 1024.0 * 1024.0);
        let percent = (used_gb / total_gb.max(0.1)) * 100.0;

        Some((
            (total_gb * 100.0).round() / 100.0,
            (used_gb * 100.0).round() / 100.0,
            (free_gb * 100.0).round() / 100.0,
            (percent * 10.0).round() / 10.0,
            name_str,
        ))
    }
}

/// RAM and VRAM measured natively, independent of the inference backend (also `/api/system_stats`).
pub fn native_system_stats() -> Result<Value, String> {
    #[cfg(target_os = "windows")]
    {
        let (ram_total, ram_used, ram_free, ram_percent) = get_windows_ram().unwrap_or((0.0, 0.0, 0.0, 0.0));
        let (has_gpu, vram_total, vram_used, vram_free, vram_percent, dev_name) = if let Some((tot, usd, fre, pct, nm)) = get_windows_vram() {
            (true, tot, usd, fre, pct, nm)
        } else {
            (false, 0.0, 0.0, 0.0, 0.0, "N/A".to_string())
        };

        Ok(serde_json::json!({
            "ram": {
                "total_gb": ram_total,
                "used_gb": ram_used,
                "free_gb": ram_free,
                "percent": ram_percent,
            },
            "vram": {
                "has_gpu": has_gpu,
                "device_name": dev_name,
                "total_gb": vram_total,
                "used_gb": vram_used,
                "free_gb": vram_free,
                "percent": vram_percent,
            }
        }))
    }

    #[cfg(not(target_os = "windows"))]
    Err("Failed to fetch system stats".to_string())
}

#[tauri::command]
pub async fn fetch_system_stats() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(native_system_stats)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn fetch_devices(
    state: State<'_, PythonServerState>,
) -> Result<Value, String> {
    let port = state.port;
    let client = reqwest::Client::new();
    let url = format!("http://127.0.0.1:{}/api/devices", port);

    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Failed to connect to Python server: {}", e))?;

    let data = res
        .json::<Value>()
        .await
        .map_err(|e| format!("Failed to parse response JSON: {}", e))?;

    Ok(data)
}

#[tauri::command]
pub async fn preload_model(
    state: State<'_, PythonServerState>,
    params: Value,
) -> Result<Value, String> {
    let port = state.port;
    let client = reqwest::Client::new();
    let url = format!("http://127.0.0.1:{}/api/preload_model", port);
    let res = client
        .post(&url)
        .json(&params)
        .send()
        .await
        .map_err(|e| format!("Preload request failed: {}", e))?;
    let data = res
        .json::<Value>()
        .await
        .map_err(|e| format!("Failed to parse response JSON: {}", e))?;
    Ok(data)
}

#[tauri::command]
pub async fn generate_speech(
    state: State<'_, PythonServerState>,
    params: Value,
) -> Result<Value, String> {
    // Through the public Axum port, so speech.cpp requests are served by Rust and PyTorch ones forwarded
    let port = state.public_port;
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?;

    let url = format!("http://127.0.0.1:{}/api/generate", port);

    let res = client
        .post(&url)
        .json(&params)
        .send()
        .await
        .map_err(|e| format!("Generation request failed: {}", e))?;

    let status = res.status();
    let data = res
        .json::<Value>()
        .await
        .map_err(|e| format!("Failed to parse response JSON: {}", e))?;

    if status.is_success() {
        Ok(data)
    } else {
        let err_msg = data
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown server error");
        Err(err_msg.to_string())
    }
}

#[tauri::command]
pub async fn save_generations(
    db: State<'_, HistoryDb>,
    records: Vec<GenerationRecord>,
) -> Result<bool, String> {
    db.insert(&records)?;
    Ok(true)
}

#[tauri::command]
pub async fn list_generations(
    db: State<'_, HistoryDb>,
    limit: Option<i64>,
) -> Result<Vec<GenerationRecord>, String> {
    db.list(limit)
}

#[tauri::command]
pub async fn delete_generation(db: State<'_, HistoryDb>, id: String) -> Result<bool, String> {
    db.delete(&id)?;
    Ok(true)
}

#[tauri::command]
pub async fn clear_generations(db: State<'_, HistoryDb>) -> Result<bool, String> {
    db.clear()?;
    Ok(true)
}

#[tauri::command]
pub async fn copy_audio_file(source: String, destination: String) -> Result<String, String> {
    let src_path = Path::new(&source);
    let dest_path = Path::new(&destination);

    if !src_path.exists() {
        return Err("Source file does not exist".to_string());
    }

    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    fs::copy(src_path, dest_path).map_err(|e| format!("Failed to copy file: {}", e))?;
    Ok("File saved successfully".to_string())
}

/// WAV bytes inside a `data:audio/wav;base64,...` URL (the UI's silence segments are kept this way).
fn decode_wav_data_url(data_url: &str) -> Result<Vec<u8>, String> {
    use base64::Engine;
    let (head, payload) = data_url
        .strip_prefix("data:")
        .and_then(|rest| rest.split_once(','))
        .ok_or_else(|| "data URL ではありません".to_string())?;
    if !head.ends_with(";base64") {
        return Err("base64 の data URL ではありません".to_string());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload.trim())
        .map_err(|e| format!("data URL を読めません: {}", e))?;
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("data URL の中身が WAV ではありません".to_string());
    }
    Ok(bytes)
}

/// Write the WAV inside a data URL to `destination`, or to a new file in the output folder when it
/// is omitted (so copy / merge / export, which take file paths, can use it). Returns the written path.
#[tauri::command(rename_all = "snake_case")]
pub async fn write_data_url_audio(data_url: String, destination: Option<String>) -> Result<String, String> {
    let bytes = decode_wav_data_url(&data_url)?;
    let dest = match destination.map(|d| d.trim().to_string()).filter(|d| !d.is_empty()) {
        Some(d) => std::path::PathBuf::from(d),
        None => {
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            crate::speech_cpp::output_dir().join(format!("silence_{}.wav", stamp))
        }
    };
    if let Some(parent) = dest.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&dest, bytes).map_err(|e| format!("音声を保存できません: {}", e))?;
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn pick_file_dialog(
    app: tauri::AppHandle,
    title: String,
    filter_name: String,
    extensions: Vec<String>,
    multiple: bool,
    directory: bool,
) -> Result<Vec<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();

    let ext_refs: Vec<&str> = extensions.iter().map(|s| s.as_str()).collect();

    if directory {
        app.dialog()
            .file()
            .set_title(&title)
            .pick_folder(move |folder_path| {
                let res = match folder_path {
                    Some(p) => vec![p.to_string()],
                    None => vec![],
                };
                let _ = tx.send(res);
            });
    } else if multiple {
        let mut builder = app.dialog().file().set_title(&title);
        if !extensions.is_empty() {
            builder = builder.add_filter(&filter_name, &ext_refs);
        }
        builder.pick_files(move |files| {
            let res = match files {
                Some(paths) => paths.into_iter().map(|p| p.to_string()).collect(),
                None => vec![],
            };
            let _ = tx.send(res);
        });
    } else {
        let mut builder = app.dialog().file().set_title(&title);
        if !extensions.is_empty() {
            builder = builder.add_filter(&filter_name, &ext_refs);
        }
        builder.pick_file(move |file| {
            let res = match file {
                Some(p) => vec![p.to_string()],
                None => vec![],
            };
            let _ = tx.send(res);
        });
    }

    rx.await.map_err(|e| format!("Dialog cancelled or failed: {}", e))
}

#[tauri::command]
pub async fn save_file_dialog(
    app: tauri::AppHandle,
    title: String,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let ext_refs: Vec<&str> = extensions.iter().map(|s| s.as_str()).collect();

    let mut builder = app.dialog().file().set_title(&title);
    if !default_name.is_empty() {
        builder = builder.set_file_name(&default_name);
    }
    if !extensions.is_empty() {
        builder = builder.add_filter(&filter_name, &ext_refs);
    }

    builder.save_file(move |file_path| {
        let res = file_path.map(|p| p.to_string());
        let _ = tx.send(res);
    });

    rx.await.map_err(|e| format!("Dialog failed: {}", e))
}

#[tauri::command]
pub async fn toggle_generation_favorite(
    db: State<'_, HistoryDb>,
    id: String,
) -> Result<bool, String> {
    db.toggle_favorite(&id)
}

#[tauri::command]
pub async fn show_in_folder(path: String) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let p = Path::new(&path);
        if p.exists() {
            let _ = std::process::Command::new("explorer")
                .arg(format!("/select,{}", path))
                .spawn();
            return Ok(true);
        }
    }
    Err(format!("File does not exist: {}", path))
}

#[derive(Debug, Deserialize)]
pub struct BatchExportFile {
    pub source_path: String,
    pub file_name: String,
}

// snake_case: the UI sends `destination_dir` (Tauri 2 would otherwise expect `destinationDir`).
#[tauri::command(rename_all = "snake_case")]
pub async fn batch_copy_files(
    files: Vec<BatchExportFile>,
    destination_dir: String,
) -> Result<u32, String> {
    let dest_dir = Path::new(&destination_dir);
    if !dest_dir.exists() {
        fs::create_dir_all(dest_dir).map_err(|e| format!("Failed to create directory: {}", e))?;
    }

    let mut count = 0;
    for file in files {
        let src = Path::new(&file.source_path);
        if src.exists() {
            let dest = dest_dir.join(&file.file_name);
            fs::copy(src, dest).map_err(|e| format!("Failed to copy file: {}", e))?;
            count += 1;
        }
    }
    Ok(count)
}

#[tauri::command]
pub async fn get_backend_logs() -> Result<Vec<crate::python_manager::BackendLogEntry>, String> {
    Ok(crate::python_manager::get_buffered_logs())
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LocalSpeechCppInfo {
    pub is_installed: bool,
    pub installed_version: Option<String>,
    pub installed_binary: Option<String>,
}

#[tauri::command]
pub async fn check_speech_cpp_binary(binary_path: Option<String>) -> Result<LocalSpeechCppInfo, String> {
    let mut cand_paths: Vec<std::path::PathBuf> = Vec::new();
    if let Some(ref p) = binary_path {
        let trimmed = p.trim();
        if !trimmed.is_empty() && trimmed != "speech" && trimmed != "speech.exe" {
            cand_paths.push(std::path::PathBuf::from(trimmed));
        }
    }

    // Default candidate locations
    cand_paths.push(std::path::PathBuf::from("bin/speech_cpp/speech.exe"));
    cand_paths.push(std::path::PathBuf::from("bin/speech_cpp/speech"));
    cand_paths.push(std::path::PathBuf::from("bin/speech.exe"));
    cand_paths.push(std::path::PathBuf::from("speech.exe"));
    cand_paths.push(std::path::PathBuf::from(r"C:\speech.cpp\speech.exe"));

    // Check where.exe on Windows
    #[cfg(target_os = "windows")]
    {
        if let Ok(output) = std::process::Command::new("where").arg("speech").output() {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                for line in stdout.lines() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        cand_paths.insert(0, std::path::PathBuf::from(trimmed));
                    }
                }
            }
        }
    }

    for p in cand_paths {
        if p.exists() && p.is_file() {
            let abs_path = fs::canonicalize(&p).unwrap_or(p.clone());
            let path_str = abs_path.to_string_lossy().to_string().replace(r"\\?\", "");

            // Probe version
            let mut detected_version = "v0.8.6".to_string();
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                if let Ok(out) = std::process::Command::new(&abs_path)
                    .arg("--version")
                    .creation_flags(CREATE_NO_WINDOW)
                    .output()
                {
                    let combined = format!("{} {}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
                    for token in combined.split_whitespace() {
                        let t = token.trim();
                        if (t.starts_with('v') || t.starts_with(|c: char| c.is_ascii_digit())) && t.contains('.') {
                            detected_version = if t.starts_with('v') { t.to_string() } else { format!("v{}", t) };
                            break;
                        }
                    }
                }
            }

            return Ok(LocalSpeechCppInfo {
                is_installed: true,
                installed_version: Some(detected_version),
                installed_binary: Some(path_str),
            });
        }
    }

    Ok(LocalSpeechCppInfo {
        is_installed: false,
        installed_version: None,
        installed_binary: None,
    })
}

#[tauri::command]
pub async fn get_characters(
    store: State<'_, std::sync::Arc<crate::state_store::StateStore>>,
) -> Result<Vec<crate::state_store::Character>, String> {
    Ok(store.get_characters())
}

#[tauri::command]
pub async fn save_characters(
    store: State<'_, std::sync::Arc<crate::state_store::StateStore>>,
    python_state: State<'_, PythonServerState>,
    speech_cpp: State<'_, std::sync::Arc<crate::speech_cpp::SpeechCppSupervisor>>,
    characters: Vec<crate::state_store::Character>,
) -> Result<bool, String> {
    let python_port = python_state.port;
    store.save_characters(characters.clone(), Some(python_port))?;
    speech_cpp.schedule_voice_sync(characters, store.get_settings());
    Ok(true)
}

#[tauri::command]
pub async fn get_generation_settings(
    store: State<'_, std::sync::Arc<crate::state_store::StateStore>>,
) -> Result<Value, String> {
    Ok(store.get_settings())
}

#[tauri::command]
pub async fn save_generation_settings(
    store: State<'_, std::sync::Arc<crate::state_store::StateStore>>,
    python_state: State<'_, PythonServerState>,
    speech_cpp: State<'_, std::sync::Arc<crate::speech_cpp::SpeechCppSupervisor>>,
    settings: Value,
) -> Result<bool, String> {
    let python_port = python_state.port;
    let previous = store.get_settings();
    store.save_settings(settings.clone(), Some(python_port))?;
    crate::voicevox::apply_speech_cpp_settings_change(&speech_cpp, &store, &previous, &settings);
    let backend = settings.get("inference_backend").and_then(|v| v.as_str()).unwrap_or("pytorch").to_string();
    tauri::async_runtime::spawn_blocking(move || crate::python_manager::on_backend_selected(&backend));
    Ok(true)
}



/// A bare file name: no directory components, so a batch export cannot write outside its folder.
fn safe_file_name(name: &str) -> Result<&str, String> {
    let trimmed = name.trim();
    let p = Path::new(trimmed);
    let is_bare = p.components().count() == 1 && p.file_name().map(|f| f == p.as_os_str()).unwrap_or(false);
    if trimmed.is_empty() || !is_bare || trimmed == "." || trimmed == ".." {
        return Err(format!("不正なファイル名です: {}", name));
    }
    Ok(trimmed)
}

/// Write a UTF-8 text file chosen by the user in a save dialog (projects, subtitles, backups).
/// UI-only: replaces the former HTTP `/api/save_text_file`, which any web page could call.
#[tauri::command(rename_all = "snake_case")]
pub async fn save_text_file(path: String, content: String) -> Result<Value, String> {
    let target = Path::new(path.trim());
    if path.trim().is_empty() {
        return Err("保存先のパスが指定されていません".to_string());
    }
    if let Some(dir) = target.parent().filter(|d| !d.as_os_str().is_empty()) {
        fs::create_dir_all(dir).map_err(|e| format!("フォルダを作成できません: {}", e))?;
    }
    fs::write(target, content.as_bytes()).map_err(|e| format!("ファイルを保存できません: {}", e))?;
    let abs = fs::canonicalize(target).unwrap_or_else(|_| target.to_path_buf());
    Ok(serde_json::json!({
        "status": "success",
        "path": abs.to_string_lossy().replace(r"\\?\", ""),
    }))
}

#[derive(Debug, Deserialize)]
pub struct AudioExportItem {
    pub source_path: String,
    pub target_name: String,
}

/// Copy generated audio into a user-chosen folder with sequential names, plus the script list.
/// UI-only: replaces the former HTTP `/api/batch_export_audio`.
#[tauri::command(rename_all = "snake_case")]
pub async fn batch_export_audio(
    destination_dir: String,
    items: Vec<AudioExportItem>,
    script_text: Option<String>,
) -> Result<Value, String> {
    if destination_dir.trim().is_empty() || items.is_empty() {
        return Err("書き出し先フォルダまたは書き出す音声が指定されていません".to_string());
    }
    let dest = Path::new(destination_dir.trim());
    fs::create_dir_all(dest).map_err(|e| format!("フォルダを作成できません: {}", e))?;

    let mut copied = 0u32;
    for item in &items {
        let name = safe_file_name(&item.target_name)?;
        let src = Path::new(&item.source_path);
        if src.is_file() {
            fs::copy(src, dest.join(name)).map_err(|e| format!("{} をコピーできません: {}", item.source_path, e))?;
            copied += 1;
        }
    }
    if let Some(script) = script_text.filter(|s| !s.is_empty()) {
        fs::write(dest.join("script_list.txt"), script.as_bytes()).map_err(|e| format!("台本リストを保存できません: {}", e))?;
    }
    let abs = fs::canonicalize(dest).unwrap_or_else(|_| dest.to_path_buf());
    Ok(serde_json::json!({
        "status": "success",
        "copied_count": copied,
        "destination_dir": abs.to_string_lossy().replace(r"\\?\", ""),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_names_cannot_escape_the_destination() {
        assert_eq!(safe_file_name("001_hello.wav").unwrap(), "001_hello.wav");
        for bad in ["../evil.wav", "..\\evil.wav", "sub/x.wav", "C:\\x.wav", "/abs.wav", "..", "", "  "] {
            assert!(safe_file_name(bad).is_err(), "{:?} must be rejected", bad);
        }
    }

    #[tokio::test]
    async fn batch_export_copies_items_and_script() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.wav");
        fs::write(&src, b"RIFF").unwrap();
        let dest = dir.path().join("out");
        let res = batch_export_audio(
            dest.to_string_lossy().to_string(),
            vec![
                AudioExportItem { source_path: src.to_string_lossy().to_string(), target_name: "001.wav".into() },
                AudioExportItem { source_path: "C:/missing.wav".into(), target_name: "002.wav".into() },
            ],
            Some("台本".into()),
        )
        .await
        .unwrap();
        assert_eq!(res["copied_count"], 1);
        assert_eq!(fs::read(dest.join("001.wav")).unwrap(), b"RIFF");
        assert_eq!(fs::read_to_string(dest.join("script_list.txt")).unwrap(), "台本");

        let escaped = batch_export_audio(
            dest.to_string_lossy().to_string(),
            vec![AudioExportItem { source_path: src.to_string_lossy().to_string(), target_name: "../x.wav".into() }],
            None,
        )
        .await;
        assert!(escaped.is_err());
        assert!(!dir.path().join("x.wav").exists());
    }

    #[tokio::test]
    async fn data_url_audio_is_written_as_wav() {
        use base64::Engine;
        let wav = b"RIFF\x04\x00\x00\x00WAVEdata";
        let url = format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(wav));
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("sub").join("s.wav");
        let written = write_data_url_audio(url, Some(target.to_string_lossy().to_string())).await.unwrap();
        assert_eq!(fs::read(&written).unwrap(), wav);

        for bad in ["C:/a.wav", "data:audio/wav,RIFF", "data:audio/wav;base64,aGVsbG8="] {
            assert!(decode_wav_data_url(bad).is_err(), "{:?} must be rejected", bad);
        }
    }

    #[tokio::test]
    async fn batch_copy_files_takes_snake_case_args_and_counts_copies() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.wav");
        fs::write(&src, b"RIFF").unwrap();
        let dest = dir.path().join("out");
        let count = batch_copy_files(
            vec![
                BatchExportFile { source_path: src.to_string_lossy().to_string(), file_name: "001.wav".into() },
                BatchExportFile { source_path: "C:/missing.wav".into(), file_name: "002.wav".into() },
            ],
            dest.to_string_lossy().to_string(),
        )
        .await
        .unwrap();
        assert_eq!(count, 1);
        assert!(dest.join("001.wav").exists());
    }

    #[tokio::test]
    async fn save_text_file_creates_parent_folders() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("nested").join("p.irodori");
        let res = save_text_file(target.to_string_lossy().to_string(), "内容".into()).await.unwrap();
        assert_eq!(res["status"], "success");
        assert_eq!(fs::read_to_string(&target).unwrap(), "内容");
    }
}
