use axum::{
    http::StatusCode,
    response::{IntoResponse, Json, Response},
    Router,
};
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::oneshot;
use tower_http::cors::{Any, CorsLayer};

use crate::state_store::StateStore;
use crate::voicevox::{add_voicevox_routes, AppState};

pub struct ApiServerState {
    shutdown_tx: std::sync::Mutex<Option<oneshot::Sender<()>>>,
}

impl ApiServerState {
    pub fn new(tx: oneshot::Sender<()>) -> Self {
        Self {
            shutdown_tx: std::sync::Mutex::new(Some(tx)),
        }
    }

    pub fn stop(&self) {
        if let Ok(mut lock) = self.shutdown_tx.lock() {
            if let Some(tx) = lock.take() {
                let _ = tx.send(());
            }
        }
    }
}

async fn not_found_handler() -> Response {
    (
        StatusCode::NOT_FOUND,
        Json(serde_json::json!({
            "status": "error",
            "error": "指定された API エンドポイントは存在しません",
        })),
    )
        .into_response()
}

/// Create the Axum router configured with VOICEVOX routes and Rust-native support endpoints.
pub fn create_router(
    store: Arc<StateStore>,
    speech_cpp: Arc<crate::speech_cpp::SpeechCppSupervisor>,
) -> Router {
    let app_state = Arc::new(AppState {
        store,
        speech_cpp,
    });

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let router = Router::new()
        .route("/api/file", axum::routing::get(crate::local_api::file_handler))
        .route("/api/status", axum::routing::get(crate::support_api::status_handler))
        .route("/api/backend_status", axum::routing::get(crate::support_api::backend_status_handler))
        .route("/api/system_stats", axum::routing::get(crate::support_api::system_stats_handler))
        .route("/api/set_debug_logs", axum::routing::post(crate::support_api::set_debug_logs_handler))
        .route("/api/logs", axum::routing::get(crate::support_api::logs_handler))
        .route("/api/models", axum::routing::get(crate::support_api::models_handler))
        .route("/api/speech_cpp/check_update", axum::routing::get(crate::speech_cpp_updater::check_update_handler))
        .route("/api/speech_cpp/download_update", axum::routing::post(crate::speech_cpp_updater::download_update_handler))
        .route("/api/merge_wavs", axum::routing::post(crate::wav_tools::merge_handler))
        .route("/api/trim_wav", axum::routing::post(crate::wav_tools::trim_handler))
        .route("/api/normalize_wav", axum::routing::post(crate::wav_tools::normalize_handler))
        .route("/api/save_text_file", axum::routing::any(crate::local_api::removed_handler))
        .route("/api/batch_export_audio", axum::routing::any(crate::local_api::removed_handler))
        .fallback(not_found_handler);

    add_voicevox_routes(router)
        .layer(axum::middleware::from_fn(crate::local_api::guard_app_api))
        .layer(cors)
        .with_state(app_state)
}

/// Start the Axum HTTP API server and block until shutdown signal is received.
pub async fn start_server(
    listen_port: u16,
    store: Arc<StateStore>,
    speech_cpp: Arc<crate::speech_cpp::SpeechCppSupervisor>,
    shutdown_rx: oneshot::Receiver<()>,
) -> Result<(), String> {
    let app = create_router(store, speech_cpp);
    let addr = SocketAddr::from(([127, 0, 0, 1], listen_port));

    println!("[Axum Server] Binding to {}...", addr);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind Axum server to {}: {}", addr, e))?;

    println!(
        "[Axum Server] Successfully listening on http://127.0.0.1:{}",
        listen_port
    );

    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            let _ = shutdown_rx.await;
            println!("[Axum Server] Shutdown signal received, closing server...");
        })
        .await
        .map_err(|e| format!("Axum server error: {}", e))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn app_routes_work_without_python() {
        let store_dir = tempfile::tempdir().unwrap();
        let store = StateStore::with_dir(store_dir.path().to_path_buf());
        let app = create_router(store, crate::speech_cpp::SpeechCppSupervisor::new());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let url = |p: &str| format!("http://127.0.0.1:{}{}", port, p);

        let status: serde_json::Value = client.get(url("/api/status")).send().await.unwrap().json().await.unwrap();
        assert_eq!(status["status"], "ok");
        assert_eq!(status["inference_backend"], "speech_cpp");

        for path in [
            "/api/backend_status",
            "/api/system_stats",
            "/api/logs",
            "/api/models",
            "/version",
            "/speakers",
        ] {
            let res = client.get(url(path)).send().await.unwrap();
            assert_eq!(res.status(), reqwest::StatusCode::OK, "{}", path);
        }

        let partial = client
            .post(url("/api/sync_settings"))
            .body(r#"{"num_steps": 30}"#)
            .header("Content-Type", "application/json")
            .send()
            .await
            .unwrap();
        assert_eq!(partial.status(), reqwest::StatusCode::OK);

        let debug = client
            .post(url("/api/set_debug_logs"))
            .body(r#"{"enabled": true}"#)
            .send()
            .await
            .unwrap();
        assert_eq!(debug.status(), reqwest::StatusCode::OK);

        let missing = client.get(url("/api/nonexistent")).send().await.unwrap();
        assert_eq!(missing.status(), reqwest::StatusCode::NOT_FOUND);
    }
}
