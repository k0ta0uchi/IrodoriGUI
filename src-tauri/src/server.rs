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
        if !is_hop_header(name.as_str()) {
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
            (
                StatusCode::BAD_GATEWAY,
                format!(
                    "Python backend is not ready or unreachable on port {}: {}",
                    config.target_port, err
                ),
            )
                .into_response()
        }
    }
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
        .fallback(proxy_handler);

    add_voicevox_routes(router)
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
                axum::routing::post(|body: String| async move {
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
            serde_json::from_value(serde_json::json!([{"id": "c0", "speaker_id": 0, "name": "テスト"}])).unwrap();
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
        assert_eq!(status_json["current_backend"], "speech_cpp");
        assert_eq!(status_json["speech_cpp_running"], false);

        // 8. Cleanup
        let _ = shutdown_tx.send(());
    }
}
