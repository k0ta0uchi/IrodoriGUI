use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Json},
    routing::{get, post},
    Router,
};
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::server::ProxyConfig;
use crate::speech_cpp::{GenerateResponse, SpeechCppSupervisor, StageTiming, SynthesisQuery, TimingBreakdown};
use crate::state_store::{get_or_create_speaker_uuid, Character, StateStore};
use http_body_util::BodyExt;

pub const DUMMY_PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

#[derive(Clone)]
pub struct AppState {
    pub proxy_config: Arc<ProxyConfig>,
    pub store: Arc<StateStore>,
    pub speech_cpp: Arc<SpeechCppSupervisor>,
}

#[derive(Debug, Deserialize)]
pub struct SpeakerInfoQuery {
    pub speaker_uuid: Option<String>,
    pub resource_format: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AudioQueryQuery {
    pub text: Option<String>,
    pub kana: Option<String>,
    pub speaker: Option<String>,
}

// Handler: /version and /api/version
async fn version_handler() -> impl IntoResponse {
    Json("0.14.0")
}

// Handler: /core_versions and /api/core_versions
async fn core_versions_handler() -> impl IntoResponse {
    Json(vec!["0.14.0"])
}

// Handler: /is_initialized_speaker and /api/is_initialized_speaker
async fn is_initialized_speaker_handler() -> impl IntoResponse {
    Json(true)
}

// Handler: /engine_manifest and /api/engine_manifest
async fn engine_manifest_handler() -> impl IntoResponse {
    Json(json!({
        "manifest_version": "0.1.0",
        "name": "Irodori-TTS",
        "brand_name": "Irodori-TTS",
        "version": "0.14.0",
        "uuid": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
        "url": "https://github.com/",
        "icon": DUMMY_PNG_BASE64,
        "default_sampling_rate": 24000,
        "terms_of_service": "",
        "update_infos": [],
        "dependency_licenses": []
    }))
}

// Handler: /speakers and /api/speakers, /singers and /api/singers
async fn speakers_handler(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let characters = state.store.get_characters();
    let mut result = Vec::new();

    for c in &characters {
        let spk_uuid = get_or_create_speaker_uuid(c);
        result.push(json!({
            "name": c.name,
            "speaker_uuid": spk_uuid,
            "styles": [
                {
                    "name": "ノーマル",
                    "id": c.speaker_id,
                    "type": "talk"
                }
            ],
            "version": "0.14.0",
            "supported_features": {
                "permitted_synthesis_morphing": "ALL"
            }
        }));
    }

    Json(result)
}

// Handler: /presets and /api/presets
async fn presets_handler(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let characters = state.store.get_characters();
    let mut result = Vec::new();

    for c in &characters {
        let spk_uuid = get_or_create_speaker_uuid(c);
        result.push(json!({
            "id": c.speaker_id,
            "name": c.name,
            "speaker_uuid": spk_uuid,
            "style_id": c.speaker_id,
            "speedScale": 1.0,
            "pitchScale": 0.0,
            "intonationScale": 1.0,
            "volumeScale": 1.0,
            "prePhonemeLength": 0.1,
            "postPhonemeLength": 0.1
        }));
    }

    Json(result)
}

// Handler: /speaker_info and /api/speaker_info
async fn speaker_info_handler(
    State(state): State<Arc<AppState>>,
    Query(query): Query<SpeakerInfoQuery>,
) -> impl IntoResponse {
    let characters = state.store.get_characters();
    let target_uuid = query.speaker_uuid.unwrap_or_default().to_lowercase();
    let resource_format = query.resource_format.unwrap_or_else(|| "base64".to_string());

    let mut target_char = None;
    for c in &characters {
        let c_uuid = get_or_create_speaker_uuid(c).to_lowercase();
        if c_uuid == target_uuid {
            target_char = Some(c.clone());
            break;
        }
    }

    // Fallback to first character if not matched
    if target_char.is_none() && !characters.is_empty() {
        target_char = Some(characters[0].clone());
    }

    let spk_id = target_char.as_ref().map(|c| c.speaker_id).unwrap_or(0);
    let mut voice_samples = Vec::new();

    if let Some(ref c) = target_char {
        for wav_path in &c.ref_wavs {
            let p = Path::new(wav_path);
            if p.exists() && p.is_file() {
                if resource_format == "url" {
                    let encoded = urlencoding::encode(wav_path);
                    voice_samples.push(format!("http://127.0.0.1:50021/api/file?path={}", encoded));
                } else if let Ok(data) = std::fs::read(p) {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
                    voice_samples.push(b64);
                }
            }
        }
    }

    let (portrait_res, icon_res) = if resource_format == "url" {
        (
            "http://127.0.0.1:50021/api/file?path=dummy_portrait.png".to_string(),
            "http://127.0.0.1:50021/api/file?path=dummy_icon.png".to_string(),
        )
    } else {
        (DUMMY_PNG_BASE64.to_string(), DUMMY_PNG_BASE64.to_string())
    };

    Json(json!({
        "policy": "Irodori-TTS Open License. Free to use for personal & commercial voice synthesis.",
        "portrait": portrait_res,
        "style_infos": [
            {
                "id": spk_id,
                "icon": icon_res,
                "portrait": portrait_res,
                "voice_samples": voice_samples
            }
        ]
    }))
}

// Handler: /audio_query and /api/audio_query
async fn audio_query_handler(Query(query): Query<AudioQueryQuery>) -> impl IntoResponse {
    let text = query.text.or(query.kana).unwrap_or_else(|| "こんにちは".to_string());
    let speaker_id = query
        .speaker
        .and_then(|s| s.parse::<i32>().ok())
        .unwrap_or(0);

    Json(json!({
        "accent_phrases": [],
        "speedScale": 1.0,
        "pitchScale": 0.0,
        "intonationScale": 1.0,
        "volumeScale": 1.0,
        "prePhonemeLength": 0.1,
        "postPhonemeLength": 0.1,
        "outputSamplingRate": 24000,
        "outputStereo": false,
        "kana": text,
        "text": text,
        "speaker": speaker_id
    }))
}

// Handler: /api/sync_characters
async fn sync_characters_handler(
    State(state): State<Arc<AppState>>,
    Json(characters): Json<Vec<Character>>,
) -> impl IntoResponse {
    let target_port = state.proxy_config.target_port;
    match state.store.save_characters(characters.clone(), Some(target_port)) {
        Ok(_) => (StatusCode::OK, Json(json!({ "status": "ok", "count": characters.len() }))),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
    }
}

// Handler: /api/sync_settings
async fn sync_settings_handler(
    State(state): State<Arc<AppState>>,
    Json(settings): Json<Value>,
) -> impl IntoResponse {
    let target_port = state.proxy_config.target_port;
    match state.store.save_settings(settings.clone(), Some(target_port)) {
        Ok(_) => (StatusCode::OK, Json(json!({ "status": "ok", "settings": settings }))),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
    }
}

// Forward request directly to Python backend
async fn forward_to_python(
    state: &AppState,
    path_and_query: &str,
    method: axum::http::Method,
    headers: axum::http::HeaderMap,
    body: axum::body::Bytes,
) -> axum::response::Response {
    let target_url = format!("http://127.0.0.1:{}{}", state.proxy_config.target_port, path_and_query);
    let mut req = state.proxy_config.client.request(method, &target_url);

    for (name, val) in headers {
        if let Some(hname) = name {
            if let Ok(req_hname) = reqwest::header::HeaderName::from_bytes(hname.as_str().as_bytes()) {
                if let Ok(req_hval) = reqwest::header::HeaderValue::from_bytes(val.as_bytes()) {
                    req = req.header(req_hname, req_hval);
                }
            }
        }
    }

    req = req.body(body);

    match req.send().await {
        Ok(resp) => {
            let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
            let mut response_builder = axum::response::Response::builder().status(status);
            if let Some(headers_mut) = response_builder.headers_mut() {
                for (name, value) in resp.headers() {
                    if let Ok(hname) = axum::http::HeaderName::from_bytes(name.as_str().as_bytes()) {
                        if let Ok(hval) = axum::http::HeaderValue::from_bytes(value.as_bytes()) {
                            headers_mut.insert(hname, hval);
                        }
                    }
                }
            }
            let stream = resp.bytes_stream();
            response_builder.body(axum::body::Body::from_stream(stream)).unwrap_or_else(|_| {
                (StatusCode::INTERNAL_SERVER_ERROR, "Failed to build stream body").into_response()
            })
        }
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            format!("Python backend is unreachable on port {}: {}", state.proxy_config.target_port, e),
        )
            .into_response(),
    }
}

// Handler: /synthesis and /api/synthesis
async fn synthesis_handler(
    State(state): State<Arc<AppState>>,
    Query(query): Query<SynthesisQuery>,
    req: axum::extract::Request,
) -> axum::response::Response {
    let uri = req.uri().clone();
    let path_and_query = uri.path_and_query().map(|pq| pq.as_str()).unwrap_or("/synthesis").to_string();
    let method = req.method().clone();
    let headers = req.headers().clone();

    let body_bytes = match req.into_body().collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(e) => return (StatusCode::BAD_REQUEST, format!("Failed to read request body: {}", e)).into_response(),
    };

    let settings = state.store.get_settings();
    let backend = settings
        .get("inference_backend")
        .and_then(|v| v.as_str())
        .unwrap_or("pytorch");

    if backend != "speech_cpp" {
        return forward_to_python(&state, &path_and_query, method, headers, body_bytes).await;
    }

    // Speech.cpp synthesis route: entirely handled in Rust
    let query_json: Value = serde_json::from_slice(&body_bytes).unwrap_or_else(|_| json!({}));
    let speaker_id = query.speaker.unwrap_or(0);
    let text = query_json
        .get("text")
        .or_else(|| query_json.get("kana"))
        .and_then(|v| v.as_str())
        .unwrap_or("こんにちは");

    let speed_scale = query_json
        .get("speedScale")
        .and_then(|v| v.as_f64())
        .unwrap_or(1.0);

    let characters = state.store.get_characters();
    let mut target_char = None;
    for c in &characters {
        if c.speaker_id == speaker_id {
            target_char = Some(c.clone());
            break;
        }
    }
    if target_char.is_none() && !characters.is_empty() {
        target_char = Some(characters[0].clone());
    }

    let speech_port = settings
        .get("speech_cpp_port")
        .and_then(|v| v.as_u64())
        .unwrap_or(50022) as u16;
    let model = settings
        .get("speech_cpp_model")
        .and_then(|v| v.as_str())
        .unwrap_or("irodori-tts-mf");
    let device = settings
        .get("speech_cpp_device")
        .and_then(|v| v.as_str())
        .unwrap_or("vulkan");
    let binary = settings
        .get("speech_cpp_binary")
        .and_then(|v| v.as_str())
        .unwrap_or("speech");

    // Build voice map for registered characters
    let mut voices = HashMap::new();
    for c in &characters {
        if let Some(voice_file) = state.speech_cpp.get_or_create_voice_file(Some(binary), model, &c.ref_wavs) {
            voices.insert(format!("spk_{}", c.speaker_id), voice_file);
        }
    }

    if let Err(e) = state.speech_cpp.ensure_server_running(Some(binary), model, device, speech_port, &voices).await {
        return (StatusCode::INTERNAL_SERVER_ERROR, format!("speech.cpp サーバーの準備に失敗しました: {}", e)).into_response();
    }

    let voice_opt = if let Some(ref tc) = target_char {
        let v_name = format!("spk_{}", tc.speaker_id);
        if voices.contains_key(&v_name) {
            Some(v_name)
        } else {
            None
        }
    } else {
        None
    };

    match state.speech_cpp.synthesize(speech_port, text, voice_opt.as_deref(), speed_scale).await {
        Ok((wav_bytes, _elapsed)) => {
            // Save output WAV
            let out_dir = Path::new("generated_outputs");
            let _ = std::fs::create_dir_all(out_dir);
            let ts = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs();
            let out_file = out_dir.join(format!("voicevox_synth_speechcpp_{}.wav", ts));
            let _ = std::fs::write(&out_file, &wav_bytes);

            // Copy to Desktop if available
            if let Ok(userprofile) = std::env::var("USERPROFILE") {
                let desk_copy = PathBuf::from(userprofile).join("Desktop").join("irodori_voicevox_latest.wav");
                let _ = std::fs::copy(&out_file, desk_copy);
            }

            let resp = axum::response::Response::builder()
                .status(StatusCode::OK)
                .header("Content-Type", "audio/wav")
                .header("Content-Disposition", "inline; filename=\"synthesis.wav\"")
                .header("Access-Control-Allow-Origin", "*")
                .header("Access-Control-Allow-Headers", "*")
                .header("Access-Control-Allow-Methods", "*")
                .header("Content-Length", wav_bytes.len().to_string())
                .body(axum::body::Body::from(wav_bytes))
                .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Failed to build audio response").into_response());
            resp
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, format!("speech.cpp 音声合成エラー: {}", e)).into_response(),
    }
}

// Handler: /api/generate
async fn generate_handler(
    State(state): State<Arc<AppState>>,
    req: axum::extract::Request,
) -> axum::response::Response {
    let uri = req.uri().clone();
    let path_and_query = uri.path_and_query().map(|pq| pq.as_str()).unwrap_or("/api/generate").to_string();
    let method = req.method().clone();
    let headers = req.headers().clone();

    let body_bytes = match req.into_body().collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(e) => return (StatusCode::BAD_REQUEST, format!("Failed to read request body: {}", e)).into_response(),
    };

    let params: Value = serde_json::from_slice(&body_bytes).unwrap_or_else(|_| json!({}));
    let settings = state.store.get_settings();
    let backend = params
        .get("inference_backend")
        .and_then(|v| v.as_str())
        .or_else(|| settings.get("inference_backend").and_then(|v| v.as_str()))
        .unwrap_or("pytorch");

    if backend != "speech_cpp" {
        return forward_to_python(&state, &path_and_query, method, headers, body_bytes).await;
    }

    // Speech.cpp UI generation route: entirely handled in Rust
    let text = params
        .get("text")
        .and_then(|v| v.as_str())
        .filter(|t| !t.trim().is_empty())
        .unwrap_or("こんにちは！音声合成のテストです。");

    let speed = params
        .get("speed")
        .or_else(|| params.get("duration_scale"))
        .and_then(|v| v.as_f64())
        .unwrap_or(1.0);

    let seed = params.get("seed").and_then(|v| v.as_u64()).unwrap_or(0);

    // Resolve speaker
    let characters = state.store.get_characters();
    let char_id = params.get("character_id").and_then(|v| v.as_str());
    let spk_id = params.get("speaker_id").and_then(|v| v.as_i64()).map(|v| v as i32);

    let mut target_char = None;
    if let Some(cid) = char_id {
        target_char = characters.iter().find(|c| c.id == cid).cloned();
    }
    if target_char.is_none() {
        if let Some(sid) = spk_id {
            target_char = characters.iter().find(|c| c.speaker_id == sid).cloned();
        }
    }

    let speech_port = params
        .get("speech_cpp_port")
        .or_else(|| settings.get("speech_cpp_port"))
        .and_then(|v| v.as_u64())
        .unwrap_or(50022) as u16;
    let model = params
        .get("speech_cpp_model")
        .or_else(|| settings.get("speech_cpp_model"))
        .and_then(|v| v.as_str())
        .unwrap_or("irodori-tts-mf");
    let device = params
        .get("speech_cpp_device")
        .or_else(|| settings.get("speech_cpp_device"))
        .and_then(|v| v.as_str())
        .unwrap_or("vulkan");
    let binary = params
        .get("speech_cpp_binary")
        .or_else(|| settings.get("speech_cpp_binary"))
        .and_then(|v| v.as_str())
        .unwrap_or("speech");

    // Collect references
    let mut ref_wavs = Vec::new();
    if let Some(refs_val) = params.get("ref_wavs").and_then(|v| v.as_array()) {
        for r in refs_val {
            if let Some(s) = r.as_str() {
                if !s.trim().is_empty() {
                    ref_wavs.push(s.to_string());
                }
            }
        }
    } else if let Some(ref_single) = params.get("ref_wav").and_then(|v| v.as_str()) {
        if !ref_single.trim().is_empty() {
            ref_wavs.push(ref_single.to_string());
        }
    }

    if ref_wavs.is_empty() {
        if let Some(ref tc) = target_char {
            ref_wavs = tc.ref_wavs.clone();
        }
    }

    let mut voices = HashMap::new();
    for c in &characters {
        if let Some(voice_file) = state.speech_cpp.get_or_create_voice_file(Some(binary), model, &c.ref_wavs) {
            voices.insert(format!("spk_{}", c.speaker_id), voice_file);
        }
    }

    let mut voice_opt = None;
    if !ref_wavs.is_empty() {
        if let Some(voice_file) = state.speech_cpp.get_or_create_voice_file(Some(binary), model, &ref_wavs) {
            let custom_name = "custom_voice".to_string();
            voices.insert(custom_name.clone(), voice_file);
            voice_opt = Some(custom_name);
        }
    } else if let Some(ref tc) = target_char {
        let v_name = format!("spk_{}", tc.speaker_id);
        if voices.contains_key(&v_name) {
            voice_opt = Some(v_name);
        }
    }

    if let Err(e) = state.speech_cpp.ensure_server_running(Some(binary), model, device, speech_port, &voices).await {
        return (StatusCode::INTERNAL_SERVER_ERROR, format!("speech.cpp サーバーの準備に失敗しました: {}", e)).into_response();
    }

    match state.speech_cpp.synthesize(speech_port, text, voice_opt.as_deref(), speed).await {
        Ok((wav_bytes, elapsed)) => {
            let out_dir = Path::new("generated_outputs");
            let _ = std::fs::create_dir_all(out_dir);
            let ts = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs();
            let out_file = out_dir.join(format!("irodori_{}_speechcpp_cand1.wav", ts));
            let _ = std::fs::write(&out_file, &wav_bytes);

            let abs_path = std::fs::canonicalize(&out_file)
                .unwrap_or(out_file)
                .to_string_lossy()
                .to_string()
                .replace(r"\\?\", "");

            let resp_obj = GenerateResponse {
                status: "success".to_string(),
                output_paths: vec![abs_path],
                num_candidates: 1,
                total_to_decode_sec: elapsed,
                used_seed: seed,
                route: "server".to_string(),
                timing_breakdown: TimingBreakdown {
                    route: "server".to_string(),
                    voice_prep_sec: 0.0,
                    backend_exec_sec: (elapsed * 10000.0).round() / 10000.0,
                    python_overhead_sec: 0.0,
                    total_sec: (elapsed * 10000.0).round() / 10000.0,
                },
                stage_timings: vec![
                    StageTiming { stage: "python_overhead".to_string(), duration_sec: 0.0 },
                    StageTiming { stage: "voice_prep".to_string(), duration_sec: 0.0 },
                    StageTiming { stage: "speech_cpp_server_exec".to_string(), duration_sec: (elapsed * 10000.0).round() / 10000.0 },
                ],
                backend: "speech_cpp".to_string(),
            };

            Json(resp_obj).into_response()
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, format!("speech.cpp 生成エラー: {}", e)).into_response(),
    }
}

/// Attach VOICEVOX compatible routes to an existing Router
pub fn add_voicevox_routes(router: Router<Arc<AppState>>) -> Router<Arc<AppState>> {
    router
        .route("/version", get(version_handler))
        .route("/api/version", get(version_handler))
        .route("/core_versions", get(core_versions_handler))
        .route("/api/core_versions", get(core_versions_handler))
        .route("/is_initialized_speaker", get(is_initialized_speaker_handler))
        .route("/api/is_initialized_speaker", get(is_initialized_speaker_handler))
        .route("/engine_manifest", get(engine_manifest_handler))
        .route("/api/engine_manifest", get(engine_manifest_handler))
        .route("/speakers", get(speakers_handler))
        .route("/api/speakers", get(speakers_handler))
        .route("/singers", get(speakers_handler))
        .route("/api/singers", get(speakers_handler))
        .route("/presets", get(presets_handler))
        .route("/api/presets", get(presets_handler))
        .route("/speaker_info", get(speaker_info_handler))
        .route("/api/speaker_info", get(speaker_info_handler))
        .route("/audio_query", post(audio_query_handler).get(audio_query_handler))
        .route("/api/audio_query", post(audio_query_handler).get(audio_query_handler))
        .route("/synthesis", post(synthesis_handler))
        .route("/api/synthesis", post(synthesis_handler))
        .route("/api/generate", post(generate_handler))
        .route("/api/sync_characters", post(sync_characters_handler))
        .route("/api/sync_settings", post(sync_settings_handler))
}

