//! speech.cpp updater (`/api/speech_cpp/check_update`, `/api/speech_cpp/download_update`), ported
//! from the Python `speech_cpp_updater.py` with the same response shapes. Installs into the app's
//! `bin/speech_cpp`, stopping the resident server first so Windows does not keep the exe locked.

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Json, Response},
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::python_manager::{add_backend_log, PythonServerState};
use crate::speech_cpp::{resolve_binary, unique_stamp};
use crate::voicevox::AppState;

const GITHUB_API_URL: &str = "https://api.github.com/repos/nyosegawa/speech.cpp/releases/latest";
/// Downloads are only accepted from this project's GitHub releases: the archive's exe is run later.
const DOWNLOAD_URL_PREFIX: &str = "https://github.com/nyosegawa/speech.cpp/releases/download/";
const USER_AGENT: &str = "IrodoriGUI-Updater/1.0";

pub fn install_dir() -> PathBuf {
    PythonServerState::detect_app_root().join("bin").join("speech_cpp")
}

/// `v1.2.3` from `speech --version` style output.
pub fn parse_version(output: &str) -> Option<String> {
    output.split(|c: char| !(c.is_ascii_digit() || c == '.' || c == 'v' || c == 'V')).find_map(|token| {
        let t = token.trim_start_matches(['v', 'V']);
        let parts: Vec<&str> = t.split('.').collect();
        (parts.len() >= 3 && parts[..3].iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())))
            .then(|| format!("v{}.{}.{}", parts[0], parts[1], parts[2]))
    })
}

/// Numeric components of a version tag, for ordering (`v0.10.1` > `v0.9.9`).
pub fn version_key(v: &str) -> Vec<u64> {
    let key: Vec<u64> = v
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty())
        .filter_map(|s| s.parse().ok())
        .collect();
    if key.is_empty() {
        vec![0]
    } else {
        key
    }
}

/// Run `exe --version` (no console window, 5 s limit) and extract the version.
fn probe_version(exe: &Path) -> String {
    let mut cmd = Command::new(exe);
    cmd.arg("--version").stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let Ok(mut child) = cmd.spawn() else {
        return "installed".to_string();
    };
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < Duration::from_secs(5) => std::thread::sleep(Duration::from_millis(50)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return "installed".to_string();
            }
        }
    }
    let mut text = String::new();
    if let Some(mut out) = child.stdout.take() {
        let _ = out.read_to_string(&mut text);
    }
    if let Some(mut err) = child.stderr.take() {
        text.push(' ');
        let _ = err.read_to_string(&mut text);
    }
    parse_version(&text).unwrap_or_else(|| "installed (unknown version)".to_string())
}

/// (installed, version, resolved path) for the configured binary or the default locations.
fn installed(binary: Option<&str>) -> (bool, Option<String>, Option<String>) {
    match resolve_binary(binary.unwrap_or("speech")) {
        Ok(path) => {
            let version = probe_version(&path);
            let shown = fs::canonicalize(&path).unwrap_or(path).to_string_lossy().replace(r"\\?\", "");
            (true, Some(version), Some(shown))
        }
        Err(_) => (false, None, None),
    }
}

/// The Windows release asset: the Vulkan zip, else any Windows zip.
pub fn pick_windows_asset(assets: &[Value]) -> Option<&Value> {
    let name = |a: &Value| a.get("name").and_then(|n| n.as_str()).unwrap_or("").to_lowercase();
    assets
        .iter()
        .find(|a| {
            let n = name(a);
            n.contains("windows") && n.contains("vulkan") && n.ends_with(".zip")
        })
        .or_else(|| assets.iter().find(|a| name(a).contains("windows") && name(a).ends_with(".zip")))
}

fn http_client(timeout: Duration) -> reqwest::Client {
    reqwest::Client::builder().user_agent(USER_AGENT).timeout(timeout).build().unwrap_or_default()
}

pub async fn check_update(binary: Option<String>) -> Value {
    let (is_installed, installed_version, installed_binary) =
        tokio::task::spawn_blocking(move || installed(binary.as_deref())).await.unwrap_or((false, None, None));

    let release: Result<Value, String> = async {
        let resp = http_client(Duration::from_secs(10))
            .get(GITHUB_API_URL)
            .header("Accept", "application/vnd.github.v3+json")
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status()));
        }
        resp.json::<Value>().await.map_err(|e| e.to_string())
    }
    .await;

    let data = match release {
        Ok(d) => d,
        Err(e) => {
            return json!({
                "status": "error",
                "error": format!("GitHub Releases の取得に失敗しました: {}", e),
                "is_installed": is_installed,
                "installed_version": installed_version,
                "installed_binary": installed_binary,
                "has_update": false,
            })
        }
    };

    let tag = data.get("tag_name").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let empty = Vec::new();
    let asset = pick_windows_asset(data.get("assets").and_then(|a| a.as_array()).unwrap_or(&empty));
    let size = asset.and_then(|a| a.get("size")).and_then(|s| s.as_f64()).unwrap_or(0.0);
    let has_update = match (&installed_version, is_installed) {
        (_, false) => true,
        (Some(v), true) if !tag.is_empty() => version_key(&tag) > version_key(v),
        _ => true,
    };
    let notes: String = data.get("body").and_then(|v| v.as_str()).unwrap_or("").chars().take(500).collect();

    json!({
        "status": "ok",
        "is_installed": is_installed,
        "installed_version": installed_version,
        "installed_binary": installed_binary,
        "latest_version": tag,
        "has_update": has_update,
        "published_at": data.get("published_at").cloned().unwrap_or(json!("")),
        "asset_name": asset.and_then(|a| a.get("name")).cloned(),
        "asset_size_mb": (size > 0.0).then(|| (size / (1024.0 * 1024.0) * 100.0).round() / 100.0),
        "download_url": asset.and_then(|a| a.get("browser_download_url")).cloned(),
        "release_notes": notes,
    })
}

/// Extract `archive` into `dest`, refusing entries that would escape it.
fn extract_zip(archive: &Path, dest: &Path) -> Result<(), String> {
    let file = fs::File::open(archive).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("ZIP を開けません: {}", e))?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = entry.enclosed_name() else {
            return Err(format!("不正なパスを含む ZIP です: {}", entry.name()));
        };
        let out = dest.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut f = fs::File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut f).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn find_files(dir: &Path, pred: &dyn Fn(&Path) -> bool, found: &mut Vec<PathBuf>) {
    if let Ok(entries) = fs::read_dir(dir) {
        for e in entries.flatten() {
            let p = e.path();
            if p.is_dir() {
                find_files(&p, pred, found);
            } else if pred(&p) {
                found.push(p);
            }
        }
    }
}

/// Copy `src` over `dest`; if Windows keeps `dest` locked, move it aside first.
fn replace_file(src: &Path, dest: &Path) -> Result<(), String> {
    if fs::copy(src, dest).is_ok() {
        return Ok(());
    }
    let backup = dest.with_file_name(format!(
        "{}.old_{}",
        dest.file_name().unwrap_or_default().to_string_lossy(),
        unique_stamp()
    ));
    fs::rename(dest, &backup)
        .and_then(|_| fs::copy(src, dest).map(|_| ()))
        .map_err(|e| format!("{} の更新に失敗しました。他のプロセスで使用中の可能性があります: {}", dest.display(), e))?;
    let _ = fs::remove_file(&backup);
    Ok(())
}

/// Install the archive's `speech.exe` (and DLLs) into `dest_dir`. Blocking.
pub fn install_from_zip(archive: &Path, dest_dir: &Path) -> Result<PathBuf, String> {
    let staging = tempfile::Builder::new().prefix("speech_cpp_extract_").tempdir().map_err(|e| e.to_string())?;
    extract_zip(archive, staging.path())?;

    let mut exes = Vec::new();
    find_files(staging.path(), &|p| p.file_name().map(|n| n.eq_ignore_ascii_case("speech.exe")).unwrap_or(false), &mut exes);
    if exes.is_empty() {
        find_files(staging.path(), &|p| p.file_name().map(|n| n == "speech").unwrap_or(false), &mut exes);
    }
    let exe = exes.first().ok_or("展開された ZIP アーカイブ内に speech.exe が見つかりませんでした。")?;

    fs::create_dir_all(dest_dir).map_err(|e| format!("インストール先を作成できません: {}", e))?;
    if let Ok(entries) = fs::read_dir(dest_dir) {
        for e in entries.flatten() {
            if e.file_name().to_string_lossy().contains(".old") {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    let target = dest_dir.join("speech.exe");
    replace_file(exe, &target)?;

    let mut dlls = Vec::new();
    find_files(staging.path(), &|p| p.extension().map(|x| x.eq_ignore_ascii_case("dll")).unwrap_or(false), &mut dlls);
    for dll in dlls {
        if let Some(name) = dll.file_name() {
            replace_file(&dll, &dest_dir.join(name))?;
        }
    }
    Ok(target)
}

pub async fn download_and_install(state: &AppState, download_url: Option<String>) -> Result<Value, String> {
    let url = match download_url.filter(|u| !u.trim().is_empty()) {
        Some(u) => u,
        None => {
            let check = check_update(None).await;
            check
                .get("download_url")
                .and_then(|v| v.as_str())
                .map(str::to_string)
                .ok_or_else(|| format!("最新版のダウンロード URL が取得できませんでした: {}", check.get("error").and_then(|e| e.as_str()).unwrap_or("")))?
        }
    };
    if !url.starts_with(DOWNLOAD_URL_PREFIX) {
        return Err(format!("speech.cpp の公式リリース以外からはダウンロードできません: {}", url));
    }

    // Stop our resident server, and any other speech.exe holding the files open
    state.speech_cpp.stop_server();
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/f", "/im", "speech.exe"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x08000000)
            .status();
        tokio::time::sleep(Duration::from_millis(300)).await;
    }

    add_backend_log("info", &format!("[speech.cpp] ダウンロード中: {}", url), None);
    let resp = http_client(Duration::from_secs(600))
        .get(&url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("ダウンロードに失敗しました: {}", e))?;
    let bytes = resp.bytes().await.map_err(|e| format!("ダウンロードに失敗しました: {}", e))?;

    let dest = install_dir();
    let exe = tokio::task::spawn_blocking(move || -> Result<PathBuf, String> {
        let mut archive = tempfile::Builder::new().prefix("speech_cpp_download_").suffix(".zip").tempfile().map_err(|e| e.to_string())?;
        std::io::Write::write_all(&mut archive, &bytes).map_err(|e| e.to_string())?;
        install_from_zip(archive.path(), &dest)
    })
    .await
    .map_err(|e| e.to_string())??;

    let version = tokio::task::spawn_blocking({
        let exe = exe.clone();
        move || probe_version(&exe)
    })
    .await
    .unwrap_or_else(|_| "latest".to_string());
    let binary_path = fs::canonicalize(&exe).unwrap_or(exe).to_string_lossy().replace(r"\\?\", "");
    add_backend_log("info", &format!("[speech.cpp] インストール完了: {} ({})", binary_path, version), None);
    Ok(json!({
        "status": "ok",
        "binary_path": binary_path,
        "version": version,
        "message": format!("speech.cpp ({}) のダウンロード・セットアップが完了しました。", version),
    }))
}

#[derive(Debug, Deserialize)]
pub struct CheckQuery {
    pub binary_path: Option<String>,
}

pub async fn check_update_handler(Query(q): Query<CheckQuery>) -> Response {
    let res = check_update(q.binary_path.filter(|b| !b.trim().is_empty())).await;
    let status = if res["status"] == "ok" { StatusCode::OK } else { StatusCode::INTERNAL_SERVER_ERROR };
    (status, Json(res)).into_response()
}

pub async fn download_update_handler(State(state): State<Arc<AppState>>, raw: axum::body::Bytes) -> Response {
    let url = serde_json::from_slice::<Value>(&raw)
        .ok()
        .and_then(|v| v.get("download_url").and_then(|u| u.as_str()).map(str::to_string));
    match download_and_install(&state, url).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"status": "error", "error": format!("speech.cpp のダウンロード・更新に失敗しました: {}", e)})),
        )
            .into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_parsed_and_ordered_numerically() {
        assert_eq!(parse_version("speech 0.9.2 (vulkan)"), Some("v0.9.2".into()));
        assert_eq!(parse_version("speech.cpp v0.10.1"), Some("v0.10.1".into()));
        assert_eq!(parse_version("no version here 1.2"), None);
        assert!(version_key("v0.10.1") > version_key("v0.9.9"));
        assert!(version_key("v0.9.2") == version_key("0.9.2"));
    }

    #[test]
    fn windows_vulkan_asset_is_preferred() {
        let assets = vec![
            json!({"name": "speech-linux-x64.zip"}),
            json!({"name": "speech-windows-x64-cpu.zip"}),
            json!({"name": "speech-windows-x64-vulkan.zip"}),
        ];
        assert_eq!(pick_windows_asset(&assets).unwrap()["name"], "speech-windows-x64-vulkan.zip");
        assert_eq!(pick_windows_asset(&assets[..2]).unwrap()["name"], "speech-windows-x64-cpu.zip");
        assert!(pick_windows_asset(&assets[..1]).is_none());
    }

    fn make_zip(path: &Path, entries: &[(&str, &[u8])]) {
        let mut w = zip::ZipWriter::new(fs::File::create(path).unwrap());
        for (name, data) in entries {
            w.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            std::io::Write::write_all(&mut w, data).unwrap();
        }
        w.finish().unwrap();
    }

    #[test]
    fn install_replaces_exe_and_dlls_from_nested_folder() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("r.zip");
        make_zip(&archive, &[("speech-win/speech.exe", b"new-exe"), ("speech-win/speech.dll", b"new-dll"), ("speech-win/README.md", b"x")]);
        let dest = dir.path().join("bin");
        fs::create_dir_all(&dest).unwrap();
        fs::write(dest.join("speech.exe"), b"old").unwrap();
        fs::write(dest.join("speech.exe.old_1"), b"stale").unwrap();

        let exe = install_from_zip(&archive, &dest).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"new-exe");
        assert_eq!(fs::read(dest.join("speech.dll")).unwrap(), b"new-dll");
        assert!(!dest.join("speech.exe.old_1").exists());
        assert!(!dest.join("README.md").exists());
    }

    #[test]
    fn zip_entries_cannot_escape_the_staging_folder() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("evil.zip");
        make_zip(&archive, &[("../../escaped.exe", b"x"), ("speech.exe", b"y")]);
        assert!(install_from_zip(&archive, &dir.path().join("bin")).is_err());
    }

    /// Live GitHub check: `cargo test check_update_live -- --ignored --nocapture`
    #[tokio::test]
    #[ignore]
    async fn check_update_live() {
        let res = check_update(None).await;
        println!("{}", serde_json::to_string_pretty(&res).unwrap());
        assert_eq!(res["status"], "ok");
        assert!(res["download_url"].as_str().unwrap().starts_with(DOWNLOAD_URL_PREFIX));
    }

    #[test]
    fn archive_without_speech_exe_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("empty.zip");
        make_zip(&archive, &[("readme.txt", b"x")]);
        assert!(install_from_zip(&archive, &dir.path().join("bin")).is_err());
    }
}
