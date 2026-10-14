//! Protection for the app's own HTTP API on 127.0.0.1:50021 (D4).
//!
//! The VOICEVOX-compatible routes stay open to any origin (OneComme, YMM4 and browser tools rely
//! on that). Everything else under `/api/` reads or writes local files, so it only answers callers
//! that are not a web page: no `Origin` (MCP, scripts, the Rust backend itself) or the app's own
//! webview. The `Host` check stops DNS rebinding, where a page reaches us under its own origin.

use axum::{
    extract::{Query, Request},
    http::{header, StatusCode},
    middleware::Next,
    response::{IntoResponse, Json, Response},
};
use serde::Deserialize;
use serde_json::json;
use std::path::Path;

use crate::speech_cpp::output_dir;

/// `/api/<name>` aliases of VOICEVOX routes; these stay public like their unprefixed versions.
const VOICEVOX_API_ALIASES: [&str; 10] = [
    "version",
    "core_versions",
    "is_initialized_speaker",
    "engine_manifest",
    "speakers",
    "singers",
    "presets",
    "speaker_info",
    "audio_query",
    "synthesis",
];

/// Origins of the app's own webview (production on Windows/macOS/Linux, and `tauri dev`).
const APP_ORIGINS: [&str; 5] = [
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "http://localhost:1420",
    "http://127.0.0.1:1420",
];

/// Whether `path` is one of the app's own (non-VOICEVOX) `/api/` routes.
pub fn is_app_api(path: &str) -> bool {
    match path.strip_prefix("/api/") {
        Some(rest) => !VOICEVOX_API_ALIASES.contains(&rest.trim_end_matches('/')),
        None => false,
    }
}

/// `Host` names this server is reached by; anything else is a rebinding attempt.
pub fn is_local_host(host: &str) -> bool {
    let name = if let Some(rest) = host.strip_prefix('[') {
        rest.split(']').next().map(|h| format!("[{}]", h)).unwrap_or_default()
    } else {
        host.rsplit_once(':').map(|(h, _)| h.to_string()).unwrap_or_else(|| host.to_string())
    };
    matches!(name.to_ascii_lowercase().as_str(), "127.0.0.1" | "localhost" | "[::1]")
}

pub fn is_app_origin(origin: &str) -> bool {
    APP_ORIGINS.contains(&origin.trim_end_matches('/'))
}

/// Axum middleware applying the rules above to the app's own `/api/` routes. `/api/file` only
/// serves generated audio, so it skips the origin check (but not the host check).
pub async fn guard_app_api(req: Request, next: Next) -> Response {
    let path = req.uri().path().to_string();
    if !is_app_api(&path) || req.method() == axum::http::Method::OPTIONS {
        return next.run(req).await;
    }
    let host = req.headers().get(header::HOST).and_then(|v| v.to_str().ok()).unwrap_or("");
    if !is_local_host(host) {
        eprintln!("[Axum Guard] Rejected {} with Host {:?}", path, host);
        return forbidden("このホスト名からのアクセスは許可されていません");
    }
    if path != "/api/file" {
        if let Some(origin) = req.headers().get(header::ORIGIN) {
            let origin = origin.to_str().unwrap_or("");
            if !is_app_origin(origin) {
                eprintln!("[Axum Guard] Rejected {} from Origin {:?}", path, origin);
                return forbidden("Web ページからこの API を呼び出すことはできません");
            }
        }
    }
    next.run(req).await
}

fn forbidden(message: &str) -> Response {
    (StatusCode::FORBIDDEN, Json(json!({"status": "error", "error": message}))).into_response()
}

#[derive(Debug, Deserialize)]
pub struct FileQuery {
    pub path: Option<String>,
}

/// `path` if it is a file inside `root` after resolving `..` and links, else `None`.
pub fn resolve_inside(root: &Path, path: &str) -> Option<std::path::PathBuf> {
    let root = std::fs::canonicalize(root).ok()?;
    let target = std::fs::canonicalize(path).ok()?;
    (target.starts_with(&root) && target.is_file()).then_some(target)
}

/// GET `/api/file?path=…`: generated audio for external tools. Only files inside the output folder
/// are served (D4); the app itself reads files through the Tauri asset protocol.
pub async fn file_handler(Query(q): Query<FileQuery>) -> Response {
    let Some(path) = q.path.filter(|p| !p.trim().is_empty()) else {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "Missing path parameter"}))).into_response();
    };
    // Same answer whether or not the file exists, so a web page cannot probe for files
    let Some(target) = resolve_inside(&output_dir(), &path) else {
        return forbidden("出力フォルダ内に該当するファイルがありません");
    };
    match tokio::fs::read(&target).await {
        Ok(data) => {
            let content_type = match target.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()) {
                Some(e) if e == "wav" => "audio/wav",
                Some(e) if e == "txt" || e == "srt" => "text/plain; charset=utf-8",
                Some(e) if e == "json" => "application/json",
                _ => "application/octet-stream",
            };
            (
                [
                    (header::CONTENT_TYPE, content_type),
                    (header::CONTENT_DISPOSITION, "inline"),
                    (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
                ],
                data,
            )
                .into_response()
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))).into_response(),
    }
}

/// Former HTTP routes that wrote arbitrary files; now Tauri commands only. Answered here so they
/// are never forwarded to Python.
pub async fn removed_handler() -> Response {
    (
        StatusCode::GONE,
        Json(json!({"status": "error", "error": "この API は廃止されました（アプリ内の Tauri コマンドに移行）"})),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_non_voicevox_api_routes_are_guarded() {
        for p in ["/api/merge_wavs", "/api/file", "/api/generate", "/api/sync_settings", "/api/save_text_file"] {
            assert!(is_app_api(p), "{}", p);
        }
        for p in ["/api/synthesis", "/api/speakers", "/api/audio_query", "/synthesis", "/speakers", "/version"] {
            assert!(!is_app_api(p), "{}", p);
        }
    }

    #[test]
    fn host_must_be_loopback() {
        for h in ["127.0.0.1:50021", "localhost:50021", "LOCALHOST", "[::1]:50021", "127.0.0.1"] {
            assert!(is_local_host(h), "{}", h);
        }
        for h in ["evil.example:50021", "127.0.0.1.evil.example", "", "192.168.1.5:50021"] {
            assert!(!is_local_host(h), "{}", h);
        }
    }

    #[test]
    fn only_the_app_webview_origin_is_trusted() {
        assert!(is_app_origin("http://tauri.localhost"));
        assert!(is_app_origin("http://localhost:1420/"));
        assert!(!is_app_origin("https://evil.example"));
        assert!(!is_app_origin("null"));
        assert!(!is_app_origin("http://localhost:8080"));
    }

    #[tokio::test]
    async fn file_route_does_not_reveal_whether_outside_files_exist() {
        let existing = concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml").to_string();
        let missing = concat!(env!("CARGO_MANIFEST_DIR"), "/no_such_file.txt").to_string();
        let a = file_handler(Query(FileQuery { path: Some(existing) })).await;
        let b = file_handler(Query(FileQuery { path: Some(missing) })).await;
        assert_eq!(a.status(), StatusCode::FORBIDDEN);
        assert_eq!(b.status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn files_outside_the_root_are_not_resolved() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("out");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("a.wav"), b"RIFF").unwrap();
        std::fs::write(dir.path().join("secret.txt"), b"x").unwrap();

        assert!(resolve_inside(&root, root.join("a.wav").to_str().unwrap()).is_some());
        let escape = root.join("..").join("secret.txt");
        assert!(resolve_inside(&root, escape.to_str().unwrap()).is_none());
        assert!(resolve_inside(&root, dir.path().join("secret.txt").to_str().unwrap()).is_none());
        assert!(resolve_inside(&root, root.to_str().unwrap()).is_none(), "directories are not files");
    }
}
