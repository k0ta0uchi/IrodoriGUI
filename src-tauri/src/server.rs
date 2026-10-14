use axum::{
    body::Body,
    extract::Request,
    http::{HeaderName, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Router,
};
use http_body_util::BodyExt;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::oneshot;
use tower_http::cors::{Any, CorsLayer};


use crate::state_store::StateStore;
use crate::voicevox::{add_voicevox_routes, AppState};

#[derive(Clone)]
pub struct ProxyConfig {
    pub target_port: u16,
    pub client: reqwest::Client,
}

pub struct ProxyServerState {
    shutdown_tx: std::sync::Mutex<Option<oneshot::Sender<()>>>,
}

impl ProxyServerState {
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

// Hop-by-hop headers to exclude when forwarding requests and responses
fn is_hop_header(name: &str) -> bool {
    matches!(
        name.to_lowercase().as_str(),
        "connection"
            | "keep-alive"
            | "proxy-authenticate"
            | "proxy-authorization"
            | "te"
            | "trailers"
            | "transfer-encoding"
            | "upgrade"
            | "host"
    )
}

/// Request headers not forwarded to Python: hop-by-hop ones, and the caller's `Origin` / `Referer`.
/// Rust has already applied its access rules (`local_api`); Python refuses any request that still
/// carries an `Origin`, so a web page cannot reach it directly on its internal port.
pub fn is_unforwarded_request_header(name: &str) -> bool {
    is_hop_header(name) || matches!(name.to_lowercase().as_str(), "origin" | "referer")
}

/// Fallback handler that forwards all unhandled HTTP requests to the target port (Python backend).
async fn proxy_handler(
    axum::extract::State(state): axum::extract::State<Arc<AppState>>,
    req: Request,
) -> Response {
    let config = &state.proxy_config;
    let method = req.method().clone();
    let uri = req.uri().clone();
    let path_and_query = uri.path_and_query().map(|pq| pq.as_str()).unwrap_or("/");
    let target_url = format!("http://127.0.0.1:{}{}", config.target_port, path_and_query);

    // Build reqwest request
    let mut forward_req = config.client.request(method, &target_url);

    // Forward request headers
    for (name, value) in req.headers() {
        if !is_unforwarded_request_header(name.as_str()) {
            if let Ok(reqwest_name) = reqwest::header::HeaderName::from_bytes(name.as_str().as_bytes()) {
                if let Ok(reqwest_val) = reqwest::header::HeaderValue::from_bytes(value.as_bytes()) {
                    forward_req = forward_req.header(reqwest_name, reqwest_val);
                }
            }
        }
    }

    // Read full request body
    let body_bytes = match req.into_body().collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(e) => {
            eprintln!("[Axum Proxy] Failed to read request body: {}", e);
            return (
                StatusCode::BAD_REQUEST,
                format!("Failed to read request body: {}", e),
            )
                .into_response();
        }
    };

    forward_req = forward_req.body(body_bytes);

    // Send request to Python backend
    match forward_req.send().await {
        Ok(resp) => {
            let status = StatusCode::from_u16(resp.status().as_u16())
                .unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
            let mut response_builder = Response::builder().status(status);

            // Copy response headers
            if let Some(headers_mut) = response_builder.headers_mut() {
                for (name, value) in resp.headers() {
                    if !is_hop_header(name.as_str()) {
                        if let Ok(hname) = HeaderName::from_bytes(name.as_str().as_bytes()) {
                            if let Ok(hval) = HeaderValue::from_bytes(value.as_bytes()) {
                                headers_mut.insert(hname, hval);
                            }
                        }
                    }
                }
            }

            // Stream response body back to client
            let stream = resp.bytes_stream();
            let body = Body::from_stream(stream);
            response_builder
                .body(body)
                .unwrap_or_else(|_| {
                    (StatusCode::INTERNAL_SERVER_ERROR, "Failed to build response body")
                        .into_response()
                })
        }
        Err(err) => {
            eprintln!(
                "[Axum Proxy] Forward to Python (port {}) failed: {}",
                config.target_port, err
            );
            python_unavailable(config.target_port, &err)
        }
    }
}

/// Answer for a request that needs the Python (PyTorch) worker while it is not running: it only
/// runs while PyTorch is selected, and takes a while to start after switching.
pub fn python_unavailable(port: u16, err: &dyn std::fmt::Display) -> Response {
    eprintln!("[Axum Proxy] Python worker on port {} unavailable: {}", port, err);
    (
        StatusCode::SERVICE_UNAVAILABLE,
        axum::Json(serde_json::json!({
            "status": "error",
            "error": "PyTorch バックエンド（Python ワーカー）が起動していません。PyTorch を選択中の場合は、起動が完了するまでしばらく待ってから再試行してください。",
            "backend": "pytorch",
        })),
    )
        .into_response()
}

/// Create the Axum router configured with VOICEVOX routes and proxy fallback with CORS support.
pub fn create_router(
    target_port: u16,
    store: Arc<StateStore>,
    speech_cpp: Arc<crate::speech_cpp::SpeechCppSupervisor>,
) -> Router {
    let client = reqwest::Client::builder()
        .no_proxy()
        .pool_idle_timeout(std::time::Duration::from_secs(90))
        .build()
        .unwrap_or_default();

    let proxy_config = Arc::new(ProxyConfig {
        target_port,
        client,
    });

    let app_state = Arc::new(AppState {
        proxy_config,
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
        .route("/api/purge_vram", axum::routing::post(crate::support_api::purge_vram_handler))
        .route("/api/clean_memory", axum::routing::post(crate::support_api::purge_vram_handler))
        .route("/api/preload_model", axum::routing::post(crate::support_api::preload_model_handler))
        .route("/api/speech_cpp/check_update", axum::routing::get(crate::speech_cpp_updater::check_update_handler))
        .route("/api/speech_cpp/download_update", axum::routing::post(crate::speech_cpp_updater::download_update_handler))
        .route("/api/merge_wavs", axum::routing::post(crate::wav_tools::merge_handler))
        .route("/api/trim_wav", axum::routing::post(crate::wav_tools::trim_handler))
        .route("/api/normalize_wav", axum::routing::post(crate::wav_tools::normalize_handler))
        .route("/api/save_text_file", axum::routing::any(crate::local_api::removed_handler))
        .route("/api/batch_export_audio", axum::routing::any(crate::local_api::removed_handler))
        .fallback(proxy_handler);

    add_voicevox_routes(router)
        .layer(axum::middleware::from_fn(crate::local_api::guard_app_api))
        .layer(cors)
        .with_state(app_state)
}

/// Start the Axum reverse proxy server and block until shutdown signal is received.
pub async fn start_proxy_server(
    listen_port: u16,
    target_port: u16,
    store: Arc<StateStore>,
    speech_cpp: Arc<crate::speech_cpp::SpeechCppSupervisor>,
    shutdown_rx: oneshot::Receiver<()>,
) -> Result<(), String> {
    let app = create_router(target_port, store, speech_cpp);
    let addr = SocketAddr::from(([127, 0, 0, 1], listen_port));

    println!(
        "[Axum Proxy] Binding to {} (forwarding unhandled routes to Python on :{})...",
        addr, target_port
    );

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind Axum proxy to {}: {}", addr, e))?;

    println!(
        "[Axum Proxy] Successfully listening on http://127.0.0.1:{}",
        listen_port
    );

    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            let _ = shutdown_rx.await;
            println!("[Axum Proxy] Shutdown signal received, closing server...");
        })
        .await
        .map_err(|e| format!("Axum proxy server error: {}", e))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// With speech.cpp selected and no Python worker listening, the routes the UI and MCP rely on
    /// answer from Rust (none returns 502), and PyTorch-only ones refuse with a clear message.
    #[tokio::test]
    async fn app_routes_work_without_python() {
        let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let python_port = closed.local_addr().unwrap().port();
        drop(closed);

        let store_dir = tempfile::tempdir().unwrap();
        let store = StateStore::with_dir(store_dir.path().to_path_buf());
        store.save_settings(serde_json::json!({"inference_backend": "speech_cpp"}), None).unwrap();
        let app = create_router(python_port, store, crate::speech_cpp::SpeechCppSupervisor::new());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let url = |p: &str| format!("http://127.0.0.1:{}{}", port, p);

        let status: serde_json::Value = client.get(url("/api/status")).send().await.unwrap().json().await.unwrap();
        assert_eq!(status["status"], "ok");
        assert_eq!(status["python_running"], false);
        assert_eq!(status["inference_backend"], "speech_cpp");

        for path in ["/api/backend_status", "/api/system_stats", "/version", "/speakers"] {
            let res = client.get(url(path)).send().await.unwrap();
            assert_eq!(res.status(), reqwest::StatusCode::OK, "{}", path);
        }
        // A partial settings update (MCP `update_settings`) merges: the backend stays speech.cpp
        let partial = client.post(url("/api/sync_settings")).body(r#"{"num_steps": 30}"#).header("Content-Type", "application/json").send().await.unwrap();
        assert_eq!(partial.status(), reqwest::StatusCode::OK);
        let merged: serde_json::Value = client.get(url("/api/status")).send().await.unwrap().json().await.unwrap();
        assert_eq!(merged["inference_backend"], "speech_cpp", "a partial update must not reset the backend");

                let debug = client.post(url("/api/set_debug_logs")).body(r#"{"enabled": true}"#).send().await.unwrap();
        assert_eq!(debug.status(), reqwest::StatusCode::OK);

        // Python-only routes: a clear 503, never a 502
        for path in ["/api/devices", "/api/precisions"] {
            let res = client.get(url(path)).send().await.unwrap();
            assert_eq!(res.status(), reqwest::StatusCode::SERVICE_UNAVAILABLE, "{}", path);
            let body: serde_json::Value = res.json().await.unwrap();
            assert_eq!(body["backend"], "pytorch");
        }

        for path in ["/api/purge_vram", "/api/clean_memory", "/api/preload_model"] {
            let res = client.post(url(path)).body("{}").send().await.unwrap();
            assert_eq!(res.status(), reqwest::StatusCode::CONFLICT, "{}", path);
            let body: serde_json::Value = res.json().await.unwrap();
            assert!(body["error"].as_str().unwrap().contains("PyTorch"), "{}", path);
        }
    }

    #[tokio::test]
    async fn test_proxy_forwards_get_and_post_requests() {
        // 1. Start a mock target HTTP server on an OS-assigned ephemeral port
        let mock_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let target_port = mock_listener.local_addr().unwrap().port();

        let mock_app = Router::new()
            .route(
                "/api/test",
                axum::routing::get(|| async {
                    (StatusCode::OK, "GET mock target response")
                }),
            )
            .route(
                "/api/echo",
                axum::routing::post(|headers: axum::http::HeaderMap, body: String| async move {
                    // Python must never see the caller's Origin (it rejects such requests)
                    assert!(headers.get("origin").is_none());
                    (StatusCode::OK, format!("Echo: {}", body))
                }),
            )
            .route(
                "/api/generate",
                axum::routing::post(|| async {
                    (StatusCode::OK, axum::Json(serde_json::json!({
                        "status": "success",
                        "route": "pytorch_worker"
                    })))
                }),
            )
            .route(
                "/synthesis",
                axum::routing::post(|| async {
                    (StatusCode::OK, "mock_wav_bytes")
                }),
            )
            .route(
                "/api/backend_status",
                axum::routing::get(|| async {
                    axum::Json(serde_json::json!({
                        "status": "ok",
                        "current_backend": "speech_cpp",
                        "speech_cpp_running": true
                    }))
                }),
            );

        tokio::spawn(async move {
            let _ = axum::serve(mock_listener, mock_app).await;
        });

        // 2. Start proxy server on an OS-assigned ephemeral port
        let proxy_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let proxy_port = proxy_listener.local_addr().unwrap().port();

        let (shutdown_tx, shutdown_rx) = oneshot::channel();
        // Isolated store: the real %APPDATA% settings could route /synthesis to speech.cpp
        let store_dir = tempfile::tempdir().unwrap();
        let store = StateStore::with_dir(store_dir.path().to_path_buf());
        let speech_cpp = crate::speech_cpp::SpeechCppSupervisor::new();
        let store_for_test = store.clone();
        let proxy_app = create_router(target_port, store, speech_cpp);

        tokio::spawn(async move {
            let _ = axum::serve(proxy_listener, proxy_app)
                .with_graceful_shutdown(async move {
                    let _ = shutdown_rx.await;
                })
                .await;
        });

        let client = reqwest::Client::new();

        // 3. Test GET request forwarding
        let res = client
            .get(format!("http://127.0.0.1:{}/api/test?query=abc", proxy_port))
            .send()
            .await
            .unwrap();

        assert_eq!(res.status(), reqwest::StatusCode::OK);
        assert!(res.headers().contains_key("access-control-allow-origin"));
        let body = res.text().await.unwrap();
        assert_eq!(body, "GET mock target response");

        // 4. Test POST request with body forwarding
        let res = client
            .post(format!("http://127.0.0.1:{}/api/echo", proxy_port))
            .header("Content-Type", "application/json")
            .body(r#"{"text":"hello world"}"#)
            .send()
            .await
            .unwrap();

        assert_eq!(res.status(), reqwest::StatusCode::OK);
        let body = res.text().await.unwrap();
        assert_eq!(body, r#"Echo: {"text":"hello world"}"#);

        // 5. Test direct Rust VOICEVOX metadata routes without Python forwarding
        let version_res = client
            .get(format!("http://127.0.0.1:{}/version", proxy_port))
            .send()
            .await
            .unwrap();
        assert_eq!(version_res.status(), reqwest::StatusCode::OK);
        let version_str: String = version_res.json().await.unwrap();
        assert_eq!(version_str, "0.14.0");

        let audio_query_res = client
            .post(format!("http://127.0.0.1:{}/audio_query?text=test&speaker=0", proxy_port))
            .send()
            .await
            .unwrap();
        assert_eq!(audio_query_res.status(), reqwest::StatusCode::OK);
        let query_json: serde_json::Value = audio_query_res.json().await.unwrap();
        assert_eq!(query_json["outputSamplingRate"], 24000);
        assert_eq!(query_json["kana"], "test");

        // 6. Test PyTorch backend forwarding for /api/generate and /synthesis
        let gen_res = client
            .post(format!("http://127.0.0.1:{}/api/generate", proxy_port))
            .header("Content-Type", "application/json")
            .body(r#"{"text":"test","inference_backend":"pytorch"}"#)
            .send()
            .await
            .unwrap();
        assert_eq!(gen_res.status(), reqwest::StatusCode::OK);
        let gen_json: serde_json::Value = gen_res.json().await.unwrap();
        assert_eq!(gen_json["route"], "pytorch_worker");

        // No characters: VOICEVOX synthesis is an error and never reaches Python (D5)
        let empty_res = client
            .post(format!("http://127.0.0.1:{}/synthesis?speaker=0", proxy_port))
            .header("Content-Type", "application/json")
            .body(r#"{"text":"test"}"#)
            .send()
            .await
            .unwrap();
        assert_eq!(empty_res.status(), reqwest::StatusCode::BAD_REQUEST);
        let empty_json: serde_json::Value = empty_res.json().await.unwrap();
        assert_eq!(empty_json["status"], "error");
        assert_eq!(empty_json["backend"], "pytorch");

        let chars: Vec<crate::state_store::Character> =
            serde_json::from_value(serde_json::json!([{
                "id": "c0", "speaker_id": 0, "name": "テスト",
                "ref_wavs": [concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml")]
            }]))
            .unwrap();
        store_for_test.save_characters(chars, None).unwrap();

        let synth_res = client
            .post(format!("http://127.0.0.1:{}/synthesis?speaker=0", proxy_port))
            .header("Content-Type", "application/json")
            .body(r#"{"text":"test"}"#)
            .send()
            .await
            .unwrap();
        assert_eq!(synth_res.status(), reqwest::StatusCode::OK);
        let synth_text = synth_res.text().await.unwrap();
        assert_eq!(synth_text, "mock_wav_bytes");

        // 7. backend_status: Python's report, with speech_cpp_running answered by Rust (not running here)
        let status_res = client
            .get(format!("http://127.0.0.1:{}/api/backend_status", proxy_port))
            .send()
            .await
            .unwrap();
        assert_eq!(status_res.status(), reqwest::StatusCode::OK);
        let status_json: serde_json::Value = status_res.json().await.unwrap();
        assert_eq!(status_json["current_backend"], "pytorch", "the backend comes from the Rust store");
        assert_eq!(status_json["speech_cpp_running"], false);

        // 8. D4 guard: a web page cannot use the app's file APIs; VOICEVOX routes stay open to it
        let evil = client
            .post(format!("http://127.0.0.1:{}/api/merge_wavs", proxy_port))
            .header("Origin", "https://evil.example")
            .header("Content-Type", "text/plain")
            .body(r#"{"paths":[]}"#)
            .send()
            .await
            .unwrap();
        assert_eq!(evil.status(), reqwest::StatusCode::FORBIDDEN);
        let rebound = client
            .get(format!("http://127.0.0.1:{}/api/test", proxy_port))
            .header("Host", "evil.example")
            .send()
            .await
            .unwrap();
        assert_eq!(rebound.status(), reqwest::StatusCode::FORBIDDEN);
        let app = client
            .post(format!("http://127.0.0.1:{}/api/echo", proxy_port))
            .header("Origin", "http://tauri.localhost")
            .body("ok")
            .send()
            .await
            .unwrap();
        assert_eq!(app.text().await.unwrap(), "Echo: ok", "the app's own webview passes the guard");
        let public = client
            .get(format!("http://127.0.0.1:{}/api/version", proxy_port))
            .header("Origin", "https://onecomme.example")
            .send()
            .await
            .unwrap();
        assert_eq!(public.status(), reqwest::StatusCode::OK, "VOICEVOX aliases stay public");
        for removed in ["/api/save_text_file", "/api/batch_export_audio"] {
            let res = client.post(format!("http://127.0.0.1:{}{}", proxy_port, removed)).body("{}").send().await.unwrap();
            assert_eq!(res.status(), reqwest::StatusCode::GONE, "{} must not reach Python", removed);
        }
        let outside = client
            .get(format!("http://127.0.0.1:{}/api/file", proxy_port))
            .query(&[("path", concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml"))])
            .send()
            .await
            .unwrap();
        assert_eq!(outside.status(), reqwest::StatusCode::FORBIDDEN, "/api/file serves the output folder only");

        // speaker_info URL resources: only registered reference audio, by character and index
        let uuid = crate::state_store::get_or_create_speaker_uuid(&store_for_test.get_characters()[0]);
        let sample = |index: usize, uuid: String| {
            let client = client.clone();
            async move {
                client
                    .get(format!("http://127.0.0.1:{}/speaker_voice_sample", proxy_port))
                    .query(&[("speaker_uuid", uuid), ("index", index.to_string())])
                    .send()
                    .await
                    .unwrap()
            }
        };
        let ok = sample(0, uuid.clone()).await;
        assert_eq!(ok.status(), reqwest::StatusCode::OK);
        assert!(ok.text().await.unwrap().contains("[package]"));
        assert_eq!(sample(1, uuid.clone()).await.status(), reqwest::StatusCode::NOT_FOUND);
        assert_eq!(sample(0, "unknown".into()).await.status(), reqwest::StatusCode::NOT_FOUND);
        let info: serde_json::Value = client
            .get(format!("http://127.0.0.1:{}/speaker_info?speaker_uuid={}&resource_format=url", proxy_port, uuid))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let url = info["style_infos"][0]["voice_samples"][0].as_str().unwrap();
        assert!(url.contains("/speaker_voice_sample?") && !url.contains("/api/file"), "{}", url);

        // 9. Cleanup
        let _ = shutdown_tx.send(());
    }
}
