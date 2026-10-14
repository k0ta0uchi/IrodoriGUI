//! App-level status and support routes answered by Rust, so they keep working when the Python
//! worker is not running (speech.cpp selected): `/api/status`, `/api/backend_status`,
//! `/api/system_stats`, `/api/set_debug_logs`. PyTorch-only operations (`/api/purge_vram`,
//! `/api/preload_model`) are forwarded to Python when PyTorch is selected and refused otherwise.

use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Json, Response},
};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use crate::speech_cpp::is_speech_cpp_backend;
use crate::voicevox::{forward_to_python, AppState};

/// Python's debug logging switch, kept here so it survives Python not running (or restarting).
static DEBUG_LOGS_ENABLED: AtomicBool = AtomicBool::new(false);

pub fn debug_logs_enabled() -> bool {
    DEBUG_LOGS_ENABLED.load(Ordering::Relaxed)
}

/// GET a JSON route of the Python worker, if it is running.
async fn python_json(state: &AppState, path: &str) -> Option<Value> {
    let url = format!("http://127.0.0.1:{}{}", state.proxy_config.target_port, path);
    let resp = state.proxy_config.client.get(&url).timeout(Duration::from_secs(2)).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json::<Value>().await.ok()
}

fn backend_name(settings: &Value) -> String {
    settings.get("inference_backend").and_then(|v| v.as_str()).unwrap_or("pytorch").to_string()
}

/// `/api/status`: Python's report (devices, precisions, preload state) when it runs, with the
/// fields Rust owns (backend, characters) taken from Rust.
pub async fn status_handler(State(state): State<Arc<AppState>>) -> Response {
    let settings = state.store.get_settings();
    let python = python_json(&state, "/api/status").await;
    let python_running = python.is_some();
    let mut body = python.filter(Value::is_object).unwrap_or_else(|| {
        json!({
            "status": "ok",
            "devices": [],
            "default_precisions": [],
            "is_model_preloaded": false,
            "last_api_wav_path": null,
        })
    });
    let obj = body.as_object_mut().expect("object");
    obj.insert("inference_backend".into(), json!(backend_name(&settings)));
    obj.insert("characters_count".into(), json!(state.store.get_characters().len()));
    obj.insert("debug_logs_enabled".into(), json!(debug_logs_enabled()));
    obj.insert("python_running".into(), json!(python_running));
    Json(body).into_response()
}

/// `/api/backend_status`: the active backend and whether the resident speech serve runs.
pub async fn backend_status_handler(State(state): State<Arc<AppState>>) -> Response {
    let settings = state.store.get_settings();
    let mut body = python_json(&state, "/api/backend_status").await.filter(Value::is_object).unwrap_or_else(|| json!({"status": "ok"}));
    let obj = body.as_object_mut().expect("object");
    let get = |k: &str, d: Value| settings.get(k).cloned().unwrap_or(d);
    obj.insert("current_backend".into(), json!(backend_name(&settings)));
    obj.insert("speech_cpp_running".into(), json!(state.speech_cpp.is_running()));
    obj.insert(
        "settings".into(),
        json!({
            "speech_cpp_binary": get("speech_cpp_binary", json!("speech")),
            "speech_cpp_model": get("speech_cpp_model", json!("irodori-tts-mf")),
            "speech_cpp_device": get("speech_cpp_device", json!("vulkan")),
            "speech_cpp_port": get("speech_cpp_port", json!(50022)),
        }),
    );
    Json(body).into_response()
}

/// `/api/system_stats`: RAM / VRAM measured natively (independent of the inference backend).
pub async fn system_stats_handler() -> Response {
    match tokio::task::spawn_blocking(crate::commands::native_system_stats).await {
        Ok(Ok(stats)) => Json(stats).into_response(),
        Ok(Err(e)) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e}))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))).into_response(),
    }
}

/// `/api/set_debug_logs`: remembered in Rust and passed on to Python when it runs.
pub async fn set_debug_logs_handler(State(state): State<Arc<AppState>>, raw: axum::body::Bytes) -> Response {
    let Some(enabled) = serde_json::from_slice::<Value>(&raw).ok().and_then(|v| v.get("enabled").map(|e| e.as_bool().unwrap_or(false)))
    else {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "Invalid payload: enabled is required"}))).into_response();
    };
    DEBUG_LOGS_ENABLED.store(enabled, Ordering::Relaxed);
    let url = format!("http://127.0.0.1:{}/api/set_debug_logs", state.proxy_config.target_port);
    let _ = state.proxy_config.client.post(&url).json(&json!({"enabled": enabled})).timeout(Duration::from_secs(2)).send().await;
    Json(json!({"status": "ok", "debug_logs_enabled": enabled})).into_response()
}

/// Forward a PyTorch-only operation to Python, or refuse it clearly when speech.cpp is selected.
async fn pytorch_only(state: &AppState, req: axum::extract::Request, what: &str) -> Response {
    if is_speech_cpp_backend(&state.store.get_settings()) {
        return (
            StatusCode::CONFLICT,
            Json(json!({
                "status": "error",
                "error": format!("{}は PyTorch バックエンド選択時のみ利用できます（現在は speech.cpp を選択中）", what),
                "backend": "speech_cpp",
            })),
        )
            .into_response();
    }
    let path_and_query = req.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_default();
    let (parts, body) = req.into_parts();
    let bytes = match http_body_util::BodyExt::collect(body).await {
        Ok(c) => c.to_bytes(),
        Err(e) => return (StatusCode::BAD_REQUEST, format!("Failed to read request body: {}", e)).into_response(),
    };
    forward_to_python(state, &path_and_query, parts.method, parts.headers, bytes).await
}

pub async fn purge_vram_handler(State(state): State<Arc<AppState>>, req: axum::extract::Request) -> Response {
    pytorch_only(&state, req, "VRAM の解放").await
}

pub async fn preload_model_handler(State(state): State<Arc<AppState>>, req: axum::extract::Request) -> Response {
    pytorch_only(&state, req, "モデルの事前読み込み").await
}
