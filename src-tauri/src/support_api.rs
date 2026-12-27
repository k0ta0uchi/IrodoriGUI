//! App-level status and support routes answered directly by Rust (`speech.cpp` dedicated backend):
//! `/api/status`, `/api/backend_status`, `/api/system_stats`, `/api/set_debug_logs`,
//! `/api/logs`, `/api/models`.

use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Json, Response},
};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use crate::backend_log::get_buffered_logs;
use crate::speech_cpp::speech_model_dir;
use crate::voicevox::AppState;

static DEBUG_LOGS_ENABLED: AtomicBool = AtomicBool::new(false);

pub fn debug_logs_enabled() -> bool {
    DEBUG_LOGS_ENABLED.load(Ordering::Relaxed)
}

/// `/api/status`: Rust-native server status for UI and MCP clients.
pub async fn status_handler(State(state): State<Arc<AppState>>) -> Response {
    let settings = state.store.get_settings();
    let model = settings
        .get("speech_cpp_model")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("irodori-tts-mf");
    let body = json!({
        "status": "ok",
        "inference_backend": "speech_cpp",
        "speech_cpp_running": state.speech_cpp.is_running(),
        "speech_cpp_model": model,
        "characters_count": state.store.get_characters().len(),
        "debug_logs_enabled": debug_logs_enabled(),
        "is_model_preloaded": state.speech_cpp.is_running(),
    });
    Json(body).into_response()
}

/// `/api/backend_status`: active speech.cpp backend status and settings.
pub async fn backend_status_handler(State(state): State<Arc<AppState>>) -> Response {
    let settings = state.store.get_settings();
    let get = |k: &str, d: Value| settings.get(k).cloned().unwrap_or(d);
    let body = json!({
        "status": "ok",
        "current_backend": "speech_cpp",
        "speech_cpp_running": state.speech_cpp.is_running(),
        "settings": {
            "speech_cpp_binary": get("speech_cpp_binary", json!("speech")),
            "speech_cpp_model": get("speech_cpp_model", json!("irodori-tts-mf")),
            "speech_cpp_device": get("speech_cpp_device", json!("vulkan")),
            "speech_cpp_port": get("speech_cpp_port", json!(50022)),
            "speech_cpp_max_ref_seconds": get("speech_cpp_max_ref_seconds", json!(8.0)),
            "speech_cpp_eager_start": get("speech_cpp_eager_start", json!(true)),
        }
    });
    Json(body).into_response()
}

/// `/api/system_stats`: RAM / VRAM measured natively.
pub async fn system_stats_handler() -> Response {
    match tokio::task::spawn_blocking(crate::commands::native_system_stats).await {
        Ok(Ok(stats)) => Json(stats).into_response(),
        Ok(Err(e)) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e}))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))).into_response(),
    }
}

/// `/api/set_debug_logs`: updates Rust's debug logging switch.
pub async fn set_debug_logs_handler(raw: axum::body::Bytes) -> Response {
    let Some(enabled) = serde_json::from_slice::<Value>(&raw)
        .ok()
        .and_then(|v| v.get("enabled").map(|e| e.as_bool().unwrap_or(false)))
    else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "Invalid payload: enabled is required"})),
        )
            .into_response();
    };
    DEBUG_LOGS_ENABLED.store(enabled, Ordering::Relaxed);
    Json(json!({"status": "ok", "debug_logs_enabled": enabled})).into_response()
}

/// `/api/logs`: returns buffered backend logs for MCP and external tools.
pub async fn logs_handler() -> Response {
    let logs = get_buffered_logs();
    Json(json!({
        "status": "ok",
        "logs": logs,
    }))
    .into_response()
}

/// `/api/models`: returns built-in speech.cpp catalog models and local `.gguf` files in `models/speech_cpp/`.
pub async fn models_handler(State(state): State<Arc<AppState>>) -> Response {
    let settings = state.store.get_settings();
    let current_model = settings
        .get("speech_cpp_model")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("irodori-tts-mf");

    let catalog = vec![
        json!({"id": "irodori-tts-mf", "name": "Irodori-TTS MF (v4.1 Fast, 4 steps)", "source": "catalog"}),
        json!({"id": "irodori-tts", "name": "Irodori-TTS (v4.1 Small)", "source": "catalog"}),
        json!({"id": "irodori-tts-large", "name": "Irodori-TTS Large (v4)", "source": "catalog"}),
        json!({"id": "irodori-tts-v5", "name": "Irodori-TTS v5 Small (Aratako/Irodori-TTS-v5-Small)", "source": "catalog"}),
        json!({"id": "irodori-tts-v5-mf", "name": "Irodori-TTS v5 Small MF (Q8_0, 4 steps)", "source": "catalog"}),
        json!({"id": "irodori-tts-v5-mf:q6_k", "name": "Irodori-TTS v5 Small MF (Q6_K, 1.39GB)", "source": "catalog"}),
        json!({"id": "irodori-tts-v5-mf:q5_k", "name": "Irodori-TTS v5 Small MF (Q5_K, 1.24GB)", "source": "catalog"}),
        json!({"id": "irodori-tts-v5-mf:q4_k", "name": "Irodori-TTS v5 Small MF (Q4_K, 1.11GB)", "source": "catalog"}),
    ];

    let mut local_gguf = Vec::new();
    let dir = speech_model_dir();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() && path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("gguf")).unwrap_or(false) {
                local_gguf.push(json!({
                    "id": path.file_name().unwrap_or_default().to_string_lossy(),
                    "path": path.to_string_lossy(),
                    "source": "local",
                }));
            }
        }
    }

    Json(json!({
        "status": "ok",
        "current_model": current_model,
        "models_dir": dir.to_string_lossy(),
        "catalog": catalog,
        "local_files": local_gguf,
    }))
    .into_response()
}
