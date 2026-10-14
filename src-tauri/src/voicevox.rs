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
use std::path::Path;
use std::sync::Arc;

use crate::server::ProxyConfig;
use crate::state_store::{get_or_create_speaker_uuid, Character, StateStore};

pub const DUMMY_PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

#[derive(Clone)]
pub struct AppState {
    pub proxy_config: Arc<ProxyConfig>,
    pub store: Arc<StateStore>,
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
        .route("/api/sync_characters", post(sync_characters_handler))
        .route("/api/sync_settings", post(sync_settings_handler))
}
