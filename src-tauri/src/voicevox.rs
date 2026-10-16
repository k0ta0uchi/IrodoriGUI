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
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::server::ProxyConfig;
use crate::speech_cpp::{
    character_refs, duration_scale_for_speed_scale, is_speech_cpp_backend, output_dir, postprocess_wav, unique_stamp,
    GenerateResponse, PostProcess, SpeechCppConfig, SpeechCppSupervisor, SpeechError, StageTiming, SynthOptions,
    SynthesisQuery, TimingBreakdown,
};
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
        let uuid = urlencoding::encode(&get_or_create_speaker_uuid(c)).to_string();
        for (index, wav_path) in c.ref_wavs.iter().enumerate() {
            let p = Path::new(wav_path);
            if p.exists() && p.is_file() {
                if resource_format == "url" {
                    // Served by `speaker_voice_sample_handler`, which only reads registered samples
                    voice_samples.push(format!(
                        "http://127.0.0.1:50021/speaker_voice_sample?speaker_uuid={}&index={}",
                        uuid, index
                    ));
                } else if let Ok(data) = std::fs::read(p) {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
                    voice_samples.push(b64);
                }
            }
        }
    }

    let (portrait_res, icon_res) = if resource_format == "url" {
        (
            "http://127.0.0.1:50021/speaker_image".to_string(),
            "http://127.0.0.1:50021/speaker_image".to_string(),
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

#[derive(Debug, Deserialize)]
pub struct VoiceSampleQuery {
    pub speaker_uuid: Option<String>,
    pub index: Option<usize>,
}

// Handler: /speaker_voice_sample — a character's reference WAV, for `/speaker_info?resource_format=url`.
// Only files registered as a character's `ref_wavs` can be read through it.
async fn speaker_voice_sample_handler(
    State(state): State<Arc<AppState>>,
    Query(query): Query<VoiceSampleQuery>,
) -> axum::response::Response {
    let uuid = query.speaker_uuid.unwrap_or_default().to_lowercase();
    let characters = state.store.get_characters();
    let path = characters
        .iter()
        .find(|c| get_or_create_speaker_uuid(c).to_lowercase() == uuid)
        .and_then(|c| c.ref_wavs.get(query.index.unwrap_or(0)).cloned());
    match path.map(std::fs::read) {
        Some(Ok(data)) => ([(axum::http::header::CONTENT_TYPE, "audio/wav")], data).into_response(),
        _ => (StatusCode::NOT_FOUND, Json(json!({"error": "Voice sample not found"}))).into_response(),
    }
}

// Handler: /speaker_image — placeholder portrait / icon for `/speaker_info?resource_format=url`
async fn speaker_image_handler() -> axum::response::Response {
    let png = base64::engine::general_purpose::STANDARD.decode(DUMMY_PNG_BASE64).unwrap_or_default();
    ([(axum::http::header::CONTENT_TYPE, "image/png")], png).into_response()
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
        Ok(_) => {
            state.speech_cpp.schedule_voice_sync(characters.clone(), state.store.get_settings());
            (StatusCode::OK, Json(json!({ "status": "ok", "count": characters.len() })))
        }
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
    }
}

/// `update` applied over `base` key by key (like Python's `dict.update`), so a caller sending a few
/// keys (e.g. the MCP `update_settings` tool) does not wipe the others.
pub fn merge_settings(base: &Value, update: &serde_json::Map<String, Value>) -> Value {
    let mut merged = base.as_object().cloned().unwrap_or_default();
    for (k, v) in update {
        merged.insert(k.clone(), v.clone());
    }
    Value::Object(merged)
}

// Handler: /api/sync_settings — merges the given keys into the stored settings
async fn sync_settings_handler(
    State(state): State<Arc<AppState>>,
    Json(update): Json<Value>,
) -> impl IntoResponse {
    let Some(update) = update.as_object() else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Invalid settings sync data: an object is required" })));
    };
    let target_port = state.proxy_config.target_port;
    let previous = state.store.get_settings();
    let settings = merge_settings(&previous, update);
    match state.store.save_settings(settings.clone(), Some(target_port)) {
        Ok(_) => {
            apply_speech_cpp_settings_change(&state.speech_cpp, &state.store, &previous, &settings);
            let backend = settings.get("inference_backend").and_then(|v| v.as_str()).unwrap_or("pytorch").to_string();
            tokio::task::spawn_blocking(move || crate::python_manager::on_backend_selected(&backend));
            (StatusCode::OK, Json(json!({ "status": "ok", "settings": settings })))
        }
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
    }
}

/// React to a settings change: stop the resident server when speech.cpp is no longer the backend,
/// and recompile / re-register voices when it becomes active or its binary/model/device/port changes.
pub fn apply_speech_cpp_settings_change(
    speech_cpp: &Arc<SpeechCppSupervisor>,
    store: &Arc<StateStore>,
    previous: &Value,
    current: &Value,
) {
    let was = is_speech_cpp_backend(previous);
    let now = is_speech_cpp_backend(current);
    if was && !now {
        speech_cpp.stop_server();
    }
    if now && (!was || SpeechCppConfig::from_settings(previous) != SpeechCppConfig::from_settings(current)) {
        speech_cpp.schedule_voice_sync(store.get_characters(), current.clone());
    }
}

// Forward request directly to Python backend
pub(crate) async fn forward_to_python(
    state: &AppState,
    path_and_query: &str,
    method: axum::http::Method,
    headers: axum::http::HeaderMap,
    body: axum::body::Bytes,
) -> axum::response::Response {
    let target_url = format!("http://127.0.0.1:{}{}", state.proxy_config.target_port, path_and_query);
    let mut req = state.proxy_config.client.request(method, &target_url);

    for (name, val) in headers {
        if let Some(hname) = name.filter(|n| !crate::server::is_unforwarded_request_header(n.as_str())) {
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
        Err(e) => crate::server::python_unavailable(state.proxy_config.target_port, &e),
    }
}

fn speech_error_status(e: &SpeechError) -> StatusCode {
    match e {
        SpeechError::BadRequest(_) => StatusCode::BAD_REQUEST,
        SpeechError::Busy(_) => StatusCode::SERVICE_UNAVAILABLE,
        SpeechError::Failed(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

/// Error body in the shape the Python backend used (`commands::generate_speech` reads `error`).
fn speech_error_response(prefix: &str, e: &SpeechError) -> axum::response::Response {
    (
        speech_error_status(e),
        Json(json!({
            "status": "error",
            "error": format!("{}: {}", prefix, e.message()),
            "backend": "speech_cpp",
        })),
    )
        .into_response()
}

/// Silence padding / volume like the PyTorch backend (D6). A WAV that cannot be processed is an
/// error rather than being returned unprocessed.
fn postprocess(mut result: crate::speech_cpp::SynthResult, post: &PostProcess) -> Result<crate::speech_cpp::SynthResult, SpeechError> {
    result.wav = postprocess_wav(&result.wav, post).map_err(SpeechError::Failed)?;
    Ok(result)
}

fn non_empty_str(v: Option<&Value>) -> Option<String> {
    v.and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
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

    // No characters at all: an error on either backend, never a silent default voice (D5)
    if state.store.get_characters().is_empty() {
        let backend = settings.get("inference_backend").and_then(|v| v.as_str()).unwrap_or("pytorch");
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "status": "error",
                "error": "VOICEVOX 音声合成エラー: キャラクターが登録されていません。IrodoriGUI でキャラクターを作成してから合成してください。",
                "backend": backend,
            })),
        )
            .into_response();
    }

    if !is_speech_cpp_backend(&settings) {
        return forward_to_python(&state, &path_and_query, method, headers, body_bytes).await;
    }

    // speech.cpp synthesis: handled entirely in Rust
    let query_json: Value = serde_json::from_slice(&body_bytes).unwrap_or_else(|_| json!({}));
    let speaker_id = query.speaker.unwrap_or(0);
    let text = non_empty_str(query_json.get("text"))
        .or_else(|| non_empty_str(query_json.get("kana")))
        .unwrap_or_else(|| "こんにちは".to_string());
    let speed_scale = query_json.get("speedScale").and_then(|v| v.as_f64()).unwrap_or(1.0);
    let post = PostProcess {
        volume: query_json.get("volumeScale").and_then(|v| v.as_f64()).unwrap_or(1.0),
        ..PostProcess::padding_from(None, &settings)
    };

    // Unknown speaker → first character (VOICEVOX compatibility, D5)
    let characters = state.store.get_characters();
    let target_char = characters
        .iter()
        .find(|c| c.speaker_id == speaker_id)
        .or_else(|| characters.first());

    let refs = target_char.map(character_refs).unwrap_or_default();
    let opts = SynthOptions {
        instructions: target_char.and_then(|c| c.caption.clone()),
        duration_scale: Some(duration_scale_for_speed_scale(speed_scale)),
        ..Default::default()
    };
    let cfg = SpeechCppConfig::from_settings(&settings);

    let synthesized = state.speech_cpp.synthesize(&cfg, refs, &text, &opts).await;
    match synthesized.and_then(|r| postprocess(r, &post)) {
        Ok(result) => {
            let out_file = output_dir().join(format!("voicevox_synth_speechcpp_{}.wav", unique_stamp()));
            if let Err(e) = std::fs::write(&out_file, &result.wav) {
                eprintln!("[VOICEVOX speech.cpp] Failed to save {:?}: {}", out_file, e);
            }
            if let Ok(userprofile) = std::env::var("USERPROFILE") {
                let last = PathBuf::from(userprofile).join("Desktop").join("irodori_api_last_synth.wav");
                let _ = std::fs::write(last, &result.wav);
            }

            axum::response::Response::builder()
                .status(StatusCode::OK)
                .header("Content-Type", "audio/wav")
                .header("Content-Disposition", "inline; filename=\"synthesis.wav\"")
                .header("Access-Control-Allow-Origin", "*")
                .header("Access-Control-Allow-Headers", "*")
                .header("Access-Control-Allow-Methods", "*")
                .header("Content-Length", result.wav.len().to_string())
                .body(axum::body::Body::from(result.wav))
                .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Failed to build audio response").into_response())
        }
        Err(e) => speech_error_response("speech.cpp 音声合成エラー", &e),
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

    // speech.cpp UI generation: handled entirely in Rust
    let text = non_empty_str(params.get("text")).unwrap_or_else(|| "こんにちは！音声合成のテストです。".to_string());

    // Explicit references in the request win (ref_wavs → ref_wav → speaker_embed)
    let mut refs: Vec<String> = params
        .get("ref_wavs")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|r| non_empty_str(Some(r))).collect())
        .unwrap_or_default();
    if refs.is_empty() {
        if let Some(r) = non_empty_str(params.get("ref_wav")).or_else(|| non_empty_str(params.get("speaker_embed"))) {
            refs.push(r);
        }
    }

    // Otherwise the specified character's references. No character specified → default voice
    // (the UI's explicit "no reference"); never substitute another character.
    let mut caption = non_empty_str(params.get("caption"));
    if refs.is_empty() {
        let characters = state.store.get_characters();
        let char_id = non_empty_str(params.get("character_id"));
        let spk_id = params
            .get("speaker_id")
            .or_else(|| params.get("speaker"))
            .and_then(|v| v.as_i64())
            .map(|v| v as i32);
        let target_char = char_id
            .and_then(|cid| characters.iter().find(|c| c.id == cid))
            .or_else(|| spk_id.and_then(|sid| characters.iter().find(|c| c.speaker_id == sid)));
        if let Some(c) = target_char {
            refs = character_refs(c);
            if caption.is_none() {
                caption = c.caption.clone().filter(|s| !s.trim().is_empty());
            }
        }
    }

    let seed = params.get("seed").and_then(|v| v.as_i64());
    let opts = SynthOptions {
        instructions: caption,
        seed,
        speed: params.get("speed").and_then(|v| v.as_f64()),
        duration_scale: params.get("duration_scale").and_then(|v| v.as_f64()),
        // Only an explicit speech.cpp `steps`; the GUI's num_steps / CFG sliders are PyTorch's.
        // The model profile fills in the rest (SynthOptions::with_model_defaults).
        steps: params.get("steps").and_then(|v| v.as_i64()),
        ..Default::default()
    };
    let post = PostProcess::padding_from(Some(&params), &settings);
    let cfg = SpeechCppConfig::from_settings(&settings);

    let synthesized = state.speech_cpp.synthesize(&cfg, refs, &text, &opts).await;
    match synthesized.and_then(|r| postprocess(r, &post)) {
        Ok(result) => {
            let out_file = output_dir().join(format!("irodori_{}_speechcpp_cand1.wav", unique_stamp()));
            if let Err(e) = std::fs::write(&out_file, &result.wav) {
                return speech_error_response(
                    "speech.cpp 生成エラー",
                    &SpeechError::Failed(format!("出力ファイルを保存できません ({}): {}", out_file.display(), e)),
                );
            }
            let abs_path = std::fs::canonicalize(&out_file)
                .unwrap_or(out_file)
                .to_string_lossy()
                .replace(r"\\?\", "");
            let exec = (result.elapsed_sec * 10000.0).round() / 10000.0;

            Json(GenerateResponse {
                status: "success".to_string(),
                output_paths: vec![abs_path],
                num_candidates: 1,
                total_to_decode_sec: result.elapsed_sec,
                used_seed: seed.unwrap_or(0),
                route: result.route.to_string(),
                timing_breakdown: TimingBreakdown {
                    route: result.route.to_string(),
                    voice_prep_sec: 0.0,
                    backend_exec_sec: exec,
                    python_overhead_sec: 0.0,
                    total_sec: exec,
                },
                stage_timings: vec![
                    StageTiming { stage: "python_overhead".to_string(), duration_sec: 0.0 },
                    StageTiming { stage: "voice_prep".to_string(), duration_sec: 0.0 },
                    StageTiming { stage: format!("speech_cpp_{}_exec", result.route), duration_sec: exec },
                ],
                backend: "speech_cpp".to_string(),
            })
            .into_response()
        }
        Err(e) => speech_error_response("speech.cpp 推論エラー", &e),
    }
}

#[cfg(test)]
mod real_binary_tests {
    //! End-to-end checks against a real speech.exe. Run with:
    //! `SPEECH_EXE=... SPEECH_REF_WAV=... SPEECH_REF_WAV2=... cargo test -- --ignored --nocapture`
    use super::*;
    use crate::server::create_router;

    fn env_path(key: &str) -> String {
        std::env::var(key).unwrap_or_else(|_| panic!("set {} to run this test", key))
    }

    #[tokio::test]
    #[ignore]
    async fn speech_cpp_routes_with_real_binary() {
        let speech_exe = env_path("SPEECH_EXE");
        let ref_wav = env_path("SPEECH_REF_WAV");
        let adhoc_wav = env_path("SPEECH_REF_WAV2");

        let work = tempfile::tempdir().unwrap();
        std::env::set_var("IRODORI_OUTPUT_DIR", work.path().join("out"));

        let store = StateStore::with_dir(work.path().join("store"));
        let characters: Vec<Character> = serde_json::from_value(json!([{
            "id": "c1", "speaker_id": 7, "name": "テスト", "caption": "落ち着いた声で", "ref_wavs": [ref_wav]
        }]))
        .unwrap();
        let settings = json!({
            "inference_backend": "speech_cpp",
            "speech_cpp_binary": speech_exe,
            "speech_cpp_model": "irodori-tts-mf",
            "speech_cpp_device": "vulkan",
            "speech_cpp_port": 50041
        });
        store.save_characters(characters.clone(), None).unwrap();
        store.save_settings(settings.clone(), None).unwrap();

        let speech = SpeechCppSupervisor::new();
        let settings_for_sync = settings.clone();
        speech.sync_voices(characters, settings).await;

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let app = create_router(1, store, speech.clone());
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let generate = |body: Value| {
            let client = client.clone();
            async move {
                let res = client
                    .post(format!("http://127.0.0.1:{}/api/generate", port))
                    .json(&body)
                    .send()
                    .await
                    .unwrap();
                let status = res.status();
                (status, res.json::<Value>().await.unwrap())
            }
        };

        // Character reference as the UI sends it (ref_wavs + character_id), twice: server route, one start
        for i in 0..2 {
            let (status, body) = generate(json!({"text": "こんにちは", "ref_wavs": [ref_wav], "character_id": "c1", "seed": 1})).await;
            println!("generate #{} -> {} {}", i + 1, status, body);
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["route"], "server");
            assert!(Path::new(body["output_paths"][0].as_str().unwrap()).is_file());
        }
        assert_eq!(speech.start_count(), 1, "repeated requests must not restart speech serve");
        assert!(speech.is_running(), "backend_status must see the resident server");

        // VOICEVOX synthesis of the same character: same server, no restart
        let res = client
            .post(format!("http://127.0.0.1:{}/synthesis?speaker=7", port))
            .json(&json!({"text": "ボイスボックス互換", "speedScale": 1.0}))
            .send()
            .await
            .unwrap();
        println!("synthesis -> {} {:?}", res.status(), res.headers().get("content-type"));
        assert_eq!(res.status(), StatusCode::OK);
        assert!(res.bytes().await.unwrap().starts_with(b"RIFF"));
        assert_eq!(speech.start_count(), 1, "VOICEVOX after UI must not restart speech serve");

        // Reference not tied to any character: CLI route, still no restart
        let (status, body) = generate(json!({"text": "臨時の参照音声", "ref_wavs": [adhoc_wav]})).await;
        println!("ad-hoc generate -> {} {}", status, body);
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["route"], "cli");
        assert_eq!(speech.start_count(), 1);

        // Missing reference: an error, never the default voice
        let (status, body) = generate(json!({"text": "存在しない参照", "ref_wavs": ["C:/does/not/exist.wav"]})).await;
        println!("missing ref -> {} {}", status, body);
        assert_eq!(status, StatusCode::BAD_REQUEST);

        // No reference and no character: default voice ("voice": "none") on the server route
        let (status, body) = generate(json!({"text": "参照なし"})).await;
        println!("no-ref generate -> {} {}", status, body);
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["route"], "server");

        // duration_scale is sent as duration_scale (not speed): 1.5 must give longer audio than 1.0
        let wav_len = |body: &Value| std::fs::metadata(body["output_paths"][0].as_str().unwrap()).unwrap().len();
        let (_, normal) = generate(json!({"text": "長さの比較です。", "character_id": "c1", "seed": 3, "duration_scale": 1.0})).await;
        let (_, slow) = generate(json!({"text": "長さの比較です。", "character_id": "c1", "seed": 3, "duration_scale": 1.5})).await;
        println!("duration_scale 1.0 -> {} bytes, 1.5 -> {} bytes", wav_len(&normal), wav_len(&slow));
        assert!(wav_len(&slow) > wav_len(&normal));

        // D6: default padding (50 ms + 150 ms of silence, 48 kHz 16-bit) vs. none, same seed
        let read_samples = |wav: &[u8]| -> (u32, Vec<i16>) {
            let mut r = hound::WavReader::new(std::io::Cursor::new(wav)).unwrap();
            let rate = r.spec().sample_rate;
            (rate, r.samples::<i16>().map(Result::unwrap).collect())
        };
        let (_, padded) = generate(json!({"text": "無音の確認です。", "character_id": "c1", "seed": 9})).await;
        let (_, bare) = generate(json!({"text": "無音の確認です。", "character_id": "c1", "seed": 9, "pad_start_ms": 0, "pad_end_ms": 0})).await;
        let (rate, padded_samples) = read_samples(&std::fs::read(padded["output_paths"][0].as_str().unwrap()).unwrap());
        let (_, bare_samples) = read_samples(&std::fs::read(bare["output_paths"][0].as_str().unwrap()).unwrap());
        println!(
            "padding: default {} samples vs none {} samples at {} Hz (+{:.3} s)",
            padded_samples.len(),
            bare_samples.len(),
            rate,
            (padded_samples.len() as f64 - bare_samples.len() as f64) / rate as f64
        );
        let (head, tail) = ((rate / 20) as usize, (rate * 3 / 20) as usize);
        assert_eq!(padded_samples.len(), bare_samples.len() + head + tail);
        assert!(padded_samples[..head].iter().all(|s| *s == 0));
        assert!(padded_samples[padded_samples.len() - tail..].iter().all(|s| *s == 0));

        // D6: VOICEVOX volumeScale and speedScale reach the audio
        let synth = |body: Value| {
            let client = client.clone();
            async move {
                let res = client.post(format!("http://127.0.0.1:{}/synthesis?speaker=7", port)).json(&body).send().await.unwrap();
                assert_eq!(res.status(), StatusCode::OK);
                res.bytes().await.unwrap().to_vec()
            }
        };
        let (_, muted) = read_samples(&synth(json!({"text": "音量ゼロ", "volumeScale": 0.0})).await);
        assert!(!muted.is_empty() && muted.iter().all(|s| *s == 0), "volumeScale 0 must silence the output");
        let (_, normal_speed) = read_samples(&synth(json!({"text": "話速の比較をしています。", "speedScale": 1.0})).await);
        let (_, fast) = read_samples(&synth(json!({"text": "話速の比較をしています。", "speedScale": 2.0})).await);
        println!("speedScale 1.0 -> {} samples, 2.0 -> {} samples", normal_speed.len(), fast.len());
        assert!(fast.len() < normal_speed.len());
        assert_eq!(speech.start_count(), 1);

        // Same seed twice: reported only (GPU kernels may not be bit-exact)
        let (_, s1) = generate(json!({"text": "シードの確認", "character_id": "c1", "seed": 5})).await;
        let (_, s2) = generate(json!({"text": "シードの確認", "character_id": "c1", "seed": 5})).await;
        let same = std::fs::read(s1["output_paths"][0].as_str().unwrap()).unwrap()
            == std::fs::read(s2["output_paths"][0].as_str().unwrap()).unwrap();
        println!("same seed -> identical output: {}", same);
        assert_eq!(speech.start_count(), 1);

        // Changing the character's reference: background sync restarts the running server once,
        // after which the new reference is served from the resident server
        let updated: Vec<Character> = serde_json::from_value(json!([{
            "id": "c1", "speaker_id": 7, "name": "テスト", "ref_wavs": [adhoc_wav]
        }]))
        .unwrap();
        speech.sync_voices(updated, settings_for_sync).await;
        assert_eq!(speech.start_count(), 2, "voice change must restart the running server once");
        let (status, body) = generate(json!({"text": "新しい声", "ref_wavs": [adhoc_wav], "character_id": "c1"})).await;
        println!("after voice change -> {} {}", status, body);
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["route"], "server");
        assert_eq!(speech.start_count(), 2);

        speech.stop_server();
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
        .route("/speaker_voice_sample", get(speaker_voice_sample_handler))
        .route("/speaker_image", get(speaker_image_handler))
        .route("/api/speaker_info", get(speaker_info_handler))
        .route("/audio_query", post(audio_query_handler).get(audio_query_handler))
        .route("/api/audio_query", post(audio_query_handler).get(audio_query_handler))
        .route("/synthesis", post(synthesis_handler))
        .route("/api/synthesis", post(synthesis_handler))
        .route("/api/generate", post(generate_handler))
        .route("/api/sync_characters", post(sync_characters_handler))
        .route("/api/sync_settings", post(sync_settings_handler))
}


#[cfg(test)]
mod settings_tests {
    use super::*;

    #[test]
    fn partial_settings_update_keeps_other_keys() {
        let base = json!({"inference_backend": "speech_cpp", "num_steps": 20, "pad_end_ms": 150});
        let update = json!({"num_steps": 30});
        let merged = merge_settings(&base, update.as_object().unwrap());
        assert_eq!(merged, json!({"inference_backend": "speech_cpp", "num_steps": 30, "pad_end_ms": 150}));
    }
}
