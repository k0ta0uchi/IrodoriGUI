//! speech.cpp resident server supervisor.
//!
//! Voices of all characters are compiled to `.voice.gguf` in the background and registered on the
//! resident `speech serve` with `--add-voice spk_<id>=<file>`. A request whose reference audio maps
//! to a voice registered on the running server is synthesized there; any other reference audio goes
//! through a one-shot `speech tts` CLI run. A request for reference audio that cannot be resolved is
//! an error: it is never silently synthesized with the default voice.

use parking_lot::Mutex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{RwLock, RwLockReadGuard, RwLockWriteGuard};

use crate::backend_log::{add_backend_log, detect_app_root, PUBLIC_PORT};
use crate::process_guard::tie_to_app_lifetime;
use crate::state_store::Character;

/// How long a request waits for an in-progress (re)start before answering 503.
const RESTART_WAIT: Duration = Duration::from_secs(60);
/// How long a freshly spawned `speech serve` may take to become healthy (includes model load).
const START_TIMEOUT: Duration = Duration::from_secs(120);
/// Default maximum reference audio length (seconds) compiled into `.voice.gguf`.
/// Benchmarks show 5-8s gives the best balance of voice similarity and TTFA/RTFx.
const DEFAULT_MAX_REF_SECONDS: f64 = 8.0;
const MIN_REF_SECONDS: f64 = 3.0;
const MAX_REF_SECONDS_LIMIT: f64 = 60.0;
/// Scheduled voice syncs wait this long and are dropped if a newer one arrives meanwhile, so that
/// a burst of character edits compiles and restarts once.
const VOICE_SYNC_DEBOUNCE: Duration = Duration::from_secs(1);

#[derive(Debug, Deserialize)]
pub struct SynthesisQuery {
    pub speaker: Option<i32>,
    #[allow(dead_code)]
    pub enable_interrogative_upspeak: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimingBreakdown {
    pub route: String,
    pub voice_prep_sec: f64,
    pub backend_exec_sec: f64,
    pub python_overhead_sec: f64,
    pub total_sec: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageTiming {
    pub stage: String,
    pub duration_sec: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerateResponse {
    pub status: String,
    pub output_paths: Vec<String>,
    pub num_candidates: usize,
    pub total_to_decode_sec: f64,
    pub used_seed: i64,
    pub route: String,
    pub timing_breakdown: TimingBreakdown,
    pub stage_timings: Vec<StageTiming>,
    pub backend: String,
}

/// speech.cpp settings taken from the Rust StateStore (the single source of truth).
#[derive(Debug, Clone, PartialEq)]
pub struct SpeechCppConfig {
    pub binary: String,
    pub model: String,
    pub device: String,
    pub port: u16,
    pub max_ref_seconds: f64,
    pub eager_start: bool,
}

impl SpeechCppConfig {
    pub fn from_settings(settings: &Value) -> Self {
        let s = |key: &str, default: &str| {
            settings
                .get(key)
                .and_then(|v| v.as_str())
                .filter(|v| !v.trim().is_empty())
                .unwrap_or(default)
                .to_string()
        };
        let max_ref_seconds = settings
            .get("speech_cpp_max_ref_seconds")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite())
            .map(|v| v.clamp(MIN_REF_SECONDS, MAX_REF_SECONDS_LIMIT))
            .unwrap_or(DEFAULT_MAX_REF_SECONDS);
        let eager_start = settings
            .get("speech_cpp_eager_start")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        Self {
            binary: s("speech_cpp_binary", "speech"),
            model: s("speech_cpp_model", "irodori-tts-mf"),
            device: s("speech_cpp_device", "vulkan"),
            port: settings
                .get("speech_cpp_port")
                .and_then(|v| v.as_u64())
                .and_then(|p| u16::try_from(p).ok())
                .unwrap_or(50022),
            max_ref_seconds,
            eager_start,
        }
    }
}

/// Per-request synthesis options. Keys follow the snake_case names `speech serve` accepts.
#[derive(Debug, Clone, Default)]
pub struct SynthOptions {
    pub instructions: Option<String>,
    pub voice_caption: Option<String>,
    pub original_audio: Option<String>,
    pub original_text: Option<String>,
    pub seed: Option<i64>,
    pub speed: Option<f64>,
    pub duration_scale: Option<f64>,
    pub seconds: Option<f64>,
    /// Sampling steps and guidance: only the full/v5 Irodori-TTS takes the CFG scales; MF refuses
    /// them with 400. Normally filled from the model profile (`with_model_defaults`).
    pub steps: Option<i64>,
    pub cfg_scale_text: Option<f64>,
    pub cfg_scale_speaker: Option<f64>,
    pub cfg_scale_instructions: Option<f64>,
    pub cfg_scale_voice_caption: Option<f64>,
    pub cfg_scale_tag: Option<f64>,
    pub cfg_guidance_mode: Option<String>,
    pub cfg_min_t_voice_caption: Option<f64>,
    pub cfg_min_t_instructions: Option<f64>,
    pub cfg_min_t_tag: Option<f64>,
    pub cfg_min_t: Option<f64>,
    pub cfg_max_t: Option<f64>,
    pub sway_coeff: Option<f64>,
    pub speaker_uncond_mode: Option<String>,
    pub speaker_kv_scale: Option<f64>,
    pub speaker_kv_min_t: Option<f64>,
    pub speaker_kv_max_layers: Option<i64>,
    pub truncation_factor: Option<f64>,
    pub rescale_k: Option<f64>,
    pub rescale_sigma: Option<f64>,
    pub keep_tail: Option<bool>,
    pub tail_window_size: Option<i64>,
    pub tail_std_threshold: Option<f64>,
    pub tail_mean_threshold: Option<f64>,
}

impl SynthOptions {
    fn instructions(&self) -> Option<&str> {
        self.instructions.as_deref().map(str::trim).filter(|s| !s.is_empty())
    }
    fn voice_caption(&self) -> Option<&str> {
        self.voice_caption.as_deref().map(str::trim).filter(|s| !s.is_empty())
    }
    fn original_audio(&self) -> Option<&str> {
        self.original_audio.as_deref().map(str::trim).filter(|s| !s.is_empty())
    }
    fn original_text(&self) -> Option<&str> {
        self.original_text.as_deref().map(str::trim).filter(|s| !s.is_empty())
    }
    fn seed(&self) -> Option<i64> {
        self.seed.filter(|s| *s >= 0)
    }
    fn speed(&self) -> Option<f64> {
        self.speed.filter(|s| *s > 0.0)
    }
    fn seconds(&self) -> Option<f64> {
        self.seconds.filter(|s| *s >= 0.5 && s.is_finite())
    }
    fn duration_scale(&self) -> Option<f64> {
        // speech.cpp refuses `seconds` and `duration_scale` together; explicit `seconds` wins.
        if self.seconds().is_some() {
            return None;
        }
        self.duration_scale.filter(|s| *s > 0.0)
    }
    fn steps(&self) -> Option<i64> {
        self.steps.filter(|s| *s > 0)
    }
    fn cfg_guidance_mode(&self) -> Option<&str> {
        self.cfg_guidance_mode
            .as_deref()
            .map(str::trim)
            .filter(|m| matches!(*m, "independent" | "joint" | "alternating"))
    }
    fn speaker_uncond_mode(&self) -> Option<&str> {
        self.speaker_uncond_mode
            .as_deref()
            .map(str::trim)
            .filter(|m| matches!(*m, "mask" | "noise"))
    }
    /// The CFG scales and v5 timing options that are set, as (snake_case option name, value).
    fn cfg(&self) -> Vec<(&'static str, f64)> {
        [
            ("cfg_scale_text", self.cfg_scale_text),
            ("cfg_scale_speaker", self.cfg_scale_speaker),
            ("cfg_scale_instructions", self.cfg_scale_instructions),
            ("cfg_scale_voice_caption", self.cfg_scale_voice_caption),
            ("cfg_scale_tag", self.cfg_scale_tag),
            ("cfg_min_t_voice_caption", self.cfg_min_t_voice_caption),
            ("cfg_min_t_instructions", self.cfg_min_t_instructions),
            ("cfg_min_t_tag", self.cfg_min_t_tag),
            ("cfg_min_t", self.cfg_min_t),
            ("cfg_max_t", self.cfg_max_t),
        ]
        .into_iter()
        .filter_map(|(k, v)| v.filter(|v| *v >= 0.0 && v.is_finite()).map(|v| (k, v)))
        .collect()
    }
    fn extra_floats(&self) -> Vec<(&'static str, f64)> {
        [
            ("sway_coeff", self.sway_coeff.filter(|v| v.is_finite())),
            ("speaker_kv_scale", self.speaker_kv_scale.filter(|v| *v > 0.0 && v.is_finite())),
            ("speaker_kv_min_t", self.speaker_kv_min_t.filter(|v| *v >= 0.0 && v.is_finite())),
            ("truncation_factor", self.truncation_factor.filter(|v| *v > 0.0 && v.is_finite())),
            ("rescale_k", self.rescale_k.filter(|v| *v > 0.0 && v.is_finite())),
            ("rescale_sigma", self.rescale_sigma.filter(|v| *v > 0.0 && v.is_finite())),
            ("tail_std_threshold", self.tail_std_threshold.filter(|v| *v > 0.0 && v.is_finite())),
            ("tail_mean_threshold", self.tail_mean_threshold.filter(|v| *v > 0.0 && v.is_finite())),
        ]
        .into_iter()
        .filter_map(|(k, v)| v.map(|v| (k, v)))
        .collect()
    }

    /// Validates cross-option and v5 rules before sending a request.
    pub fn validate(&self, model: &str, has_reference_voice: bool) -> Result<(), String> {
        let profile = ModelProfile::of(model);
        if has_reference_voice && self.voice_caption().is_some() {
            return Err("参照音声を指定している場合、voice_caption（声質説明）は使用できません。".to_string());
        }
        if self.voice_caption().is_some() && profile == ModelProfile::V5MeanFlow {
            return Err("Irodori-TTS v5-Small-MF では voice_caption（声質説明）は非対応です。参照音声を指定するか、Irodori-TTS v5 Small を使用してください。".to_string());
        }
        let has_orig_audio = self.original_audio().is_some();
        let has_orig_text = self.original_text().is_some();
        if has_orig_audio != has_orig_text {
            return Err("継続発話（original_audio / original_text）は音声とテキストの両方を指定してください。".to_string());
        }
        if has_orig_audio && !profile.is_v5() {
            return Err("継続発話（original_audio / original_text）は Irodori-TTS v5 / v5-MF でのみ利用できます。".to_string());
        }
        Ok(())
    }

    /// These options with the sampling settings that suit `model` (see `ModelProfile`).
    /// Steps given explicitly are kept; CFG never reaches a model that refuses it.
    pub fn with_model_defaults(&self, model: &str) -> Self {
        let mut o = self.clone();
        // speech.cpp refuses rescale_k or rescale_sigma unless both are provided.
        if o.rescale_k.is_some() != o.rescale_sigma.is_some() {
            o.rescale_k = None;
            o.rescale_sigma = None;
        }
        match ModelProfile::of(model) {
            ModelProfile::Full => {
                o.steps = o.steps().or(Some(FULL_MODEL_STEPS));
                o.cfg_scale_text = o.cfg_scale_text.or(Some(FULL_MODEL_CFG_TEXT));
                o.cfg_scale_speaker = o.cfg_scale_speaker.or(Some(FULL_MODEL_CFG_SPEAKER));
                o.cfg_scale_instructions = o.cfg_scale_instructions.or(Some(FULL_MODEL_CFG_INSTRUCTIONS));
                o.voice_caption = None;
                o.original_audio = None;
                o.original_text = None;
                o.cfg_scale_voice_caption = None;
                o.cfg_scale_tag = None;
                o.cfg_min_t_voice_caption = None;
                o.cfg_min_t_instructions = None;
                o.cfg_min_t_tag = None;
                o.seconds = o.seconds.map(|s| s.min(30.0));
            }
            ModelProfile::V5 => {
                o.steps = o.steps().or(Some(V5_MODEL_STEPS));
                o.cfg_scale_text = o.cfg_scale_text.or(Some(V5_MODEL_CFG_TEXT));
                o.cfg_scale_speaker = o.cfg_scale_speaker.or(Some(V5_MODEL_CFG_SPEAKER));
                o.cfg_scale_instructions = o.cfg_scale_instructions.or(Some(V5_MODEL_CFG_INSTRUCTIONS));
                if o.cfg_guidance_mode.as_deref() == Some("joint") {
                    o.cfg_guidance_mode = Some("independent".to_string());
                }
                o.seconds = o.seconds.map(|s| s.min(60.0));
            }
            ModelProfile::V5MeanFlow => {
                o.cfg_scale_text = None;
                o.cfg_scale_speaker = None;
                o.cfg_scale_instructions = None;
                o.cfg_scale_voice_caption = None;
                o.cfg_scale_tag = None;
                o.cfg_guidance_mode = None;
                o.cfg_min_t_voice_caption = None;
                o.cfg_min_t_instructions = None;
                o.cfg_min_t_tag = None;
                o.cfg_min_t = None;
                o.cfg_max_t = None;
                o.sway_coeff = None;
                o.speaker_uncond_mode = None;
                o.speaker_kv_scale = None;
                o.speaker_kv_min_t = None;
                o.speaker_kv_max_layers = None;
                o.truncation_factor = None;
                o.rescale_k = None;
                o.rescale_sigma = None;
                o.voice_caption = None;
                o.seconds = o.seconds.map(|s| s.min(60.0));
            }
            ModelProfile::MeanFlow | ModelProfile::Unknown => {
                o.cfg_scale_text = None;
                o.cfg_scale_speaker = None;
                o.cfg_scale_instructions = None;
                o.cfg_scale_voice_caption = None;
                o.cfg_scale_tag = None;
                o.cfg_guidance_mode = None;
                o.cfg_min_t_voice_caption = None;
                o.cfg_min_t_instructions = None;
                o.cfg_min_t_tag = None;
                o.cfg_min_t = None;
                o.cfg_max_t = None;
                o.sway_coeff = None;
                o.speaker_uncond_mode = None;
                o.speaker_kv_scale = None;
                o.speaker_kv_min_t = None;
                o.speaker_kv_max_layers = None;
                o.truncation_factor = None;
                o.rescale_k = None;
                o.rescale_sigma = None;
                o.voice_caption = None;
                o.original_audio = None;
                o.original_text = None;
            }
        }
        o
    }
}

/// Steps for the full Irodori-TTS (its own default is 40). 16 read the short test texts as
/// cleanly as 40 by ASR, in 2.1 s instead of 4.8 s for a sentence (RTX, Vulkan, 2026-10-16).
pub const FULL_MODEL_STEPS: i64 = 16;
/// The full model's own CFG defaults (`speech info irodori-tts`), the same as the PyTorch settings.
pub const FULL_MODEL_CFG_TEXT: f64 = 3.0;
pub const FULL_MODEL_CFG_SPEAKER: f64 = 5.0;
pub const FULL_MODEL_CFG_INSTRUCTIONS: f64 = 3.0;

/// Steps and CFG defaults for Irodori-TTS v5 (upstream `nyosegawa/speech.cpp: docs/models/irodori-tts.md`).
pub const V5_MODEL_STEPS: i64 = 40;
pub const V5_MODEL_CFG_TEXT: f64 = 3.0;
pub const V5_MODEL_CFG_SPEAKER: f64 = 5.0;
pub const V5_MODEL_CFG_INSTRUCTIONS: f64 = 5.0;

/// Which sampling settings a speech.cpp model takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModelProfile {
    /// Irodori-TTS-MF (v4.1): 4 MeanFlow steps, guidance folded into training; refuses CFG options.
    MeanFlow,
    /// Irodori-TTS v4.1-Small / v4-Large: Euler steps with CFG.
    Full,
    /// Irodori-TTS v5: 40 steps with CFG, paragraph-level continuing speech, tags, and voice_caption.
    V5,
    /// Irodori-TTS v5-Small-MF: 4 MeanFlow steps, paragraph-level continuing speech and tags; refuses CFG and voice_caption.
    V5MeanFlow,
    /// Anything else: send no sampling settings, so a wrong guess never fails every request.
    Unknown,
}

impl ModelProfile {
    /// Whether this model supports v5 features (paragraph-level synthesis, tags, continuing speech, 60s max).
    pub fn is_v5(self) -> bool {
        matches!(self, Self::V5 | Self::V5MeanFlow)
    }

    /// Whether this model is a MeanFlow variant (4 fixed steps, no CFG / sampling guidance).
    pub fn is_meanflow(self) -> bool {
        matches!(self, Self::MeanFlow | Self::V5MeanFlow)
    }

    /// From a catalog name (`irodori-tts-mf`, `irodori-tts`, `irodori-tts-large[:type]`, `irodori-tts-v5[:type]`, `irodori-tts-v5-mf[:type]`) or a GGUF path.
    pub fn of(model: &str) -> Self {
        let name = Path::new(model.trim())
            .file_name()
            .map(|n| n.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let name = name.split(':').next().unwrap_or_default();
        if !name.contains("irodori") {
            return Self::Unknown;
        }
        let mut tokens = name.split(|c: char| !c.is_ascii_alphanumeric());
        let has_mf = tokens.clone().any(|token| token == "mf");
        let has_v5 = tokens.any(|token| token == "v5");
        match (has_v5, has_mf) {
            (true, true) => Self::V5MeanFlow,
            (false, true) => Self::MeanFlow,
            (true, false) => Self::V5,
            (false, false) => Self::Full,
        }
    }
}

fn encode_original_audio_base64(source: &str) -> String {
    use base64::Engine;
    if let Some((_, b64)) = source.split_once(";base64,") {
        return b64.trim().to_string();
    }
    let path = Path::new(source);
    if path.is_file() {
        if let Ok(bytes) = fs::read(path) {
            return base64::engine::general_purpose::STANDARD.encode(bytes);
        }
    }
    source.to_string()
}

/// JSON body for `POST /v1/audio/speech`. Only options the Irodori model takes are sent:
/// an unknown option (e.g. `temperature`) makes the server answer 400.
pub fn build_speech_payload(text: &str, voice: Option<&str>, opts: &SynthOptions) -> Value {
    let resolved_voice = voice.unwrap_or("none");
    let mut body = json!({
        "input": text,
        "response_format": "wav",
        "voice": resolved_voice,
    });
    if let Some(v) = opts.instructions() {
        body["instructions"] = json!(v);
    }
    if resolved_voice == "none" {
        if let Some(v) = opts.voice_caption() {
            body["voice_caption"] = json!(v);
        }
    }
    if let (Some(audio), Some(orig_text)) = (opts.original_audio(), opts.original_text()) {
        body["original_audio"] = json!(encode_original_audio_base64(audio));
        body["original_text"] = json!(orig_text);
    }
    if let Some(v) = opts.seed() {
        body["seed"] = json!(v);
    }
    if let Some(v) = opts.speed() {
        body["speed"] = json!(v);
    }
    if let Some(v) = opts.seconds() {
        body["seconds"] = json!(v);
    }
    if let Some(v) = opts.duration_scale() {
        body["duration_scale"] = json!(v);
    }
    if let Some(v) = opts.steps() {
        body["steps"] = json!(v);
    }
    if let Some(v) = opts.cfg_guidance_mode() {
        body["cfg_guidance_mode"] = json!(v);
    }
    if let Some(v) = opts.speaker_uncond_mode() {
        body["speaker_uncond_mode"] = json!(v);
    }
    if let Some(v) = opts.speaker_kv_max_layers.filter(|n| *n > 0) {
        body["speaker_kv_max_layers"] = json!(v);
    }
    if opts.keep_tail == Some(true) {
        body["keep_tail"] = json!(true);
    }
    if let Some(v) = opts.tail_window_size.filter(|n| *n > 0) {
        body["tail_window_size"] = json!(v);
    }
    for (k, v) in opts.cfg() {
        body[k] = json!(v);
    }
    for (k, v) in opts.extra_floats() {
        body[k] = json!(v);
    }
    body
}

// ==============================================================================
// Text preprocessing: keep sentences together in one request
// ==============================================================================
//
// `speech serve` / `speech tts` speak an Irodori-TTS text of several sentences one sentence per
// request (tools/common/sentences.cpp in speech.cpp). Each request loses the context of the others,
// so the voice and the reading drift from sentence to sentence, unlike the PyTorch engine, which
// reads the whole text at once. A request speaks at most 30 s, so the sentences are grouped into
// chunks that fit and the sentence ends inside a chunk are hidden from speech.cpp's splitter.
// The chunks themselves are still cut by speech.cpp, which joins them with its sentence pause.

/// Characters of a chunk at normal speed (~15 s of Japanese speech with its pauses, well under the
/// 30 s limit; 226 characters were predicted at 33 s in speech.cpp's own measurement).
const CHUNK_CHARS: f64 = 80.0;
/// A chunk is never made shorter than this, however slow the speech.
const MIN_CHUNK_CHARS: usize = 20;
/// A chunk shorter than this is spoken badly by Irodori-TTS-MF with a reference voice: the
/// model predicts about twice its length and fills the rest with made-up words. Such a chunk is
/// merged into a neighbour, up to MAX_CHUNK_CHARS (~24 s at a reference voice's ~0.24 s/char).
const SMALL_CHUNK_CHARS: usize = 25;
const MAX_CHUNK_CHARS: f64 = 100.0;
/// What a 。 inside a chunk becomes: ︒ (U+FE12) is not a sentence end to speech.cpp's splitter,
/// and the model's text normalizer turns it back into 。 by NFKC, so the model reads a real 。.
const HIDDEN_SENTENCE_STOP: char = '︒';

/// Marks that end a sentence wherever they stand (speech.cpp's `ends_anywhere`).
fn ends_sentence_anywhere(c: char) -> bool {
    matches!(c, '。' | '｡' | '！' | '？' | '．')
}

/// Marks that end a sentence only before a space or the end (so that 3.14 stays whole).
fn ends_sentence_before_space(c: char) -> bool {
    matches!(c, '.' | '!' | '?')
}

/// Closing brackets and quotation marks, which stay with the sentence before them.
fn closes_sentence(c: char) -> bool {
    matches!(c, '」' | '』' | '）' | '】' | '〕' | '〉' | '》' | '］' | '｝' | '｣' | '”' | '’' | '"' | '\'' | ')' | ']' | '}')
}

/// The sentences speech.cpp would speak as separate requests (a port of its `cut_text`).
pub fn split_sentences(text: &str) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut pieces = Vec::new();
    let mut add = |piece: &[char]| {
        let s: String = piece.iter().collect::<String>().trim().to_string();
        if !s.is_empty() {
            pieces.push(s);
        }
    };
    let (mut start, mut at) = (0, 0);
    while at < chars.len() {
        let c = chars[at];
        let mut end = None;
        if c == '\n' || c == '\r' {
            end = Some(at + 1);
        } else if ends_sentence_anywhere(c) || ends_sentence_before_space(c) {
            let mut after = at;
            let mut anywhere = false;
            while after < chars.len() {
                let d = chars[after];
                if !ends_sentence_anywhere(d) && !ends_sentence_before_space(d) && !closes_sentence(d) {
                    break;
                }
                anywhere |= ends_sentence_anywhere(d);
                after += 1;
            }
            if anywhere || after == chars.len() || chars[after].is_whitespace() {
                end = Some(after);
            } else {
                at = after;
                continue;
            }
        }
        match end {
            Some(e) => {
                add(&chars[start..e]);
                start = e;
                at = e;
            }
            None => at += 1,
        }
    }
    add(&chars[start..]);
    pieces
}

/// A sentence whose end no longer splits, with every mark read the same by the model (its text
/// normalizer applies NFKC and maps ！？ to !?): ！→!, ？→?, ．→., 。｡→HIDDEN_SENTENCE_STOP.
/// A sentence cut at a line break gets HIDDEN_SENTENCE_STOP appended.
fn hide_sentence_end(sentence: &str) -> String {
    let chars: Vec<char> = sentence.chars().collect();
    let mut body = chars.len();
    while body > 0 && (ends_sentence_anywhere(chars[body - 1]) || ends_sentence_before_space(chars[body - 1]) || closes_sentence(chars[body - 1])) {
        body -= 1;
    }
    let mut out: String = chars[..body].iter().collect();
    let tail = &chars[body..];
    out.extend(tail.iter().map(|&c| match c {
        '！' => '!',
        '？' => '?',
        '．' => '.',
        '。' | '｡' => HIDDEN_SENTENCE_STOP,
        c => c,
    }));
    if tail.iter().all(|c| closes_sentence(*c)) && !out.ends_with(['、', '，', ',', '…']) {
        // No end mark (a line break, or only a closing bracket)
        out.push(HIDDEN_SENTENCE_STOP);
    }
    out
}

/// Rewrites `text` for v4 models so speech.cpp speaks it in as few requests as fit.
/// Irodori-TTS v5 speaks an entire paragraph in one request with continuing speech and preserves
/// scoped tags, so it is passed through unchanged.
pub fn prepare_text_for_model<'a>(
    model: &str,
    text: &'a str,
    speed: Option<f64>,
    duration_scale: Option<f64>,
) -> std::borrow::Cow<'a, str> {
    if ModelProfile::of(model).is_v5() {
        std::borrow::Cow::Borrowed(text)
    } else {
        std::borrow::Cow::Owned(prepare_text(text, speed, duration_scale))
    }
}

/// Rewrites `text` so that speech.cpp speaks it in as few requests as fit its length limit,
/// instead of one request per sentence. A text of one sentence is returned unchanged.
pub fn prepare_text(text: &str, speed: Option<f64>, duration_scale: Option<f64>) -> String {
    let sentences = split_sentences(text);
    if sentences.len() <= 1 {
        return text.to_string();
    }
    // Slower speech (speed < 1, duration_scale > 1) fits fewer characters in a request
    let stretch = duration_scale.filter(|d| *d > 1.0).unwrap_or(1.0) / speed.filter(|s| *s > 0.0 && *s < 1.0).unwrap_or(1.0);
    let budget = ((CHUNK_CHARS / stretch) as usize).max(MIN_CHUNK_CHARS);
    let cap = ((MAX_CHUNK_CHARS / stretch) as usize).max(budget);

    // (sentences, characters)
    let mut chunks: Vec<(Vec<&str>, usize)> = Vec::new();
    for s in &sentences {
        let n = s.chars().count();
        match chunks.last_mut() {
            Some((chunk, len)) if *len + n <= budget => {
                chunk.push(s);
                *len += n;
            }
            _ => chunks.push((vec![s], n)),
        }
    }
    merge_small_chunks(&mut chunks, cap);
    chunks
        .iter()
        .map(|(chunk, _)| {
            let (last, rest) = chunk.split_last().expect("chunks are never empty");
            rest.iter().map(|s| hide_sentence_end(s)).chain(std::iter::once(last.to_string())).collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Merges each chunk under SMALL_CHUNK_CHARS into its shorter neighbour that it fits with.
fn merge_small_chunks(chunks: &mut Vec<(Vec<&str>, usize)>, cap: usize) {
    let mut i = 0;
    while i < chunks.len() {
        let len = chunks[i].1;
        if len >= SMALL_CHUNK_CHARS || chunks.len() == 1 {
            i += 1;
            continue;
        }
        let prev = (i > 0).then(|| chunks[i - 1].1).filter(|n| n + len <= cap);
        let next = chunks.get(i + 1).map(|c| c.1).filter(|n| n + len <= cap);
        let into_prev = match (prev, next) {
            (Some(p), Some(n)) => p <= n,
            (Some(_), None) => true,
            (None, Some(_)) => false,
            (None, None) => {
                i += 1;
                continue;
            }
        };
        let (small, n) = chunks.remove(i);
        if into_prev {
            chunks[i - 1].0.extend(small);
            chunks[i - 1].1 += n;
            i -= 1;
        } else {
            let next = &mut chunks[i];
            next.0.splice(0..0, small);
            next.1 += n;
        }
    }
}

/// Arguments for `speech voice MODEL REFERENCE... VOICE.gguf --device D` (positional, no -r/-o flags).
pub fn build_voice_args(model: &str, refs: &[String], out: &Path, device: &str) -> Vec<String> {
    let mut args = vec!["voice".to_string(), model.to_string()];
    args.extend(refs.iter().cloned());
    args.push(out.to_string_lossy().to_string());
    args.push("--device".to_string());
    args.push(device.to_string());
    args
}

/// Arguments for a one-shot `speech tts` run with a reference voice.
pub fn build_tts_args(
    model: &str,
    out: &Path,
    voice_file: &str,
    text: &str,
    opts: &SynthOptions,
    device: &str,
) -> Vec<String> {
    let mut args = vec![
        "tts".to_string(),
        model.to_string(),
        "-o".to_string(),
        out.to_string_lossy().to_string(),
        "--add-voice".to_string(),
        format!("voice_ref={}", voice_file),
        "--voice".to_string(),
        "voice_ref".to_string(),
    ];
    if let Some(v) = opts.instructions() {
        args.extend(["--instructions".to_string(), v.to_string()]);
    }
    if let (Some(audio), Some(orig_text)) = (opts.original_audio(), opts.original_text()) {
        args.extend(["--original-audio".to_string(), audio.to_string()]);
        args.extend(["--original-text".to_string(), orig_text.to_string()]);
    }
    if let Some(v) = opts.seconds() {
        args.extend(["--seconds".to_string(), v.to_string()]);
    }
    if let Some(v) = opts.duration_scale() {
        args.extend(["--duration-scale".to_string(), v.to_string()]);
    }
    if let Some(v) = opts.speed() {
        args.extend(["--speed".to_string(), v.to_string()]);
    }
    if let Some(v) = opts.seed() {
        args.extend(["--seed".to_string(), v.to_string()]);
    }
    if let Some(v) = opts.steps() {
        args.extend(["--steps".to_string(), v.to_string()]);
    }
    if let Some(v) = opts.cfg_guidance_mode() {
        args.extend(["--cfg-guidance-mode".to_string(), v.to_string()]);
    }
    if let Some(v) = opts.speaker_uncond_mode() {
        args.extend(["--speaker-uncond-mode".to_string(), v.to_string()]);
    }
    if let Some(v) = opts.speaker_kv_max_layers.filter(|n| *n > 0) {
        args.extend(["--speaker-kv-max-layers".to_string(), v.to_string()]);
    }
    if opts.keep_tail == Some(true) {
        args.push("--keep-tail".to_string());
    }
    if let Some(v) = opts.tail_window_size.filter(|n| *n > 0) {
        args.extend(["--tail-window-size".to_string(), v.to_string()]);
    }
    for (k, v) in opts.cfg() {
        args.extend([format!("--{}", k.replace('_', "-")), v.to_string()]);
    }
    for (k, v) in opts.extra_floats() {
        args.extend([format!("--{}", k.replace('_', "-")), v.to_string()]);
    }
    if device == "cpu" {
        args.extend(["--device".to_string(), "cpu".to_string()]);
    }
    args.push(text.to_string());
    args
}

/// Reference audio of a character: its WAV references, or its speaker embedding when it has none.
pub fn character_refs(c: &Character) -> Vec<String> {
    let wavs: Vec<String> = c
        .ref_wavs
        .iter()
        .map(|w| w.trim().to_string())
        .filter(|w| !w.is_empty())
        .collect();
    if !wavs.is_empty() {
        return wavs;
    }
    c.speaker_embed
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty())
        .map(|e| vec![e.to_string()])
        .unwrap_or_default()
}

fn existing_refs(refs: &[String]) -> Vec<String> {
    refs.iter().filter(|r| Path::new(r).is_file()).cloned().collect()
}

fn app_data_dir() -> PathBuf {
    std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("irodori-gui")
}

/// Path of the compiled voice for these references (hash of model, max_ref_seconds, paths, mtimes and sizes).
/// Does not compile anything. A single `.gguf` reference is already a voice file.
pub fn voice_cache_path_with_max_ref(model: &str, refs: &[String], max_ref_seconds: f64) -> Option<PathBuf> {
    let valid = existing_refs(refs);
    if valid.is_empty() {
        return None;
    }
    if valid.len() == 1 && valid[0].to_lowercase().ends_with(".gguf") {
        return Some(PathBuf::from(&valid[0]));
    }
    let clamped_ref = max_ref_seconds.clamp(MIN_REF_SECONDS, MAX_REF_SECONDS_LIMIT);
    let mut hasher = Sha256::new();
    hasher.update(model.as_bytes());
    hasher.update(format!("ref_{:.1}", clamped_ref).as_bytes());
    for r in &valid {
        hasher.update(r.as_bytes());
        if let Ok(meta) = fs::metadata(r) {
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .unwrap_or_default();
            hasher.update(format!("{}_{}", mtime.as_secs(), meta.len()).as_bytes());
        }
    }
    let hash: String = hasher.finalize().iter().map(|b| format!("{:02x}", b)).collect();
    Some(
        app_data_dir()
            .join("cache")
            .join("speech_cpp_voices")
            .join(format!("voice_{}.gguf", &hash[..20])),
    )
}

pub fn voice_cache_path(model: &str, refs: &[String]) -> Option<PathBuf> {
    voice_cache_path_with_max_ref(model, refs, DEFAULT_MAX_REF_SECONDS)
}

/// Requested references → the voice file they need. `Ok(None)`: no reference requested (default
/// voice). `Err`: references were requested but none of the files exist.
pub fn resolve_requested_voice_with_max_ref(model: &str, refs: &[String], max_ref_seconds: f64) -> Result<Option<PathBuf>, String> {
    if refs.is_empty() {
        return Ok(None);
    }
    voice_cache_path_with_max_ref(model, refs, max_ref_seconds)
        .map(Some)
        .ok_or_else(|| format!("指定された参照音声ファイルが存在しません: {}", refs.join(", ")))
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn resolve_requested_voice(model: &str, refs: &[String]) -> Result<Option<PathBuf>, String> {
    resolve_requested_voice_with_max_ref(model, refs, DEFAULT_MAX_REF_SECONDS)
}

#[derive(Debug, PartialEq)]
pub enum Route {
    Server { voice: Option<String> },
    Cli,
}

/// Server route only when the needed voice is registered on the *running* server.
pub fn choose_route(voice_path: Option<&Path>, running_voices: &HashMap<String, String>) -> Route {
    match voice_path {
        None => Route::Server { voice: None },
        Some(p) => running_voices
            .iter()
            .find(|(_, v)| Path::new(v) == p)
            .map(|(name, _)| Route::Server { voice: Some(name.clone()) })
            .unwrap_or(Route::Cli),
    }
}

fn ref_cache_entry(path: &str, suffix: &str) -> (String, PathBuf) {
    let mut hasher = Sha256::new();
    hasher.update(path.as_bytes());
    let tag: String = hasher.finalize().iter().take(4).map(|b| format!("{:02x}", b)).collect();
    let stem = Path::new(path)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let dir = app_data_dir().join("cache").join("speech_cpp_refs");
    let _ = fs::create_dir_all(&dir);
    (stem.clone(), dir.join(format!("{}_{}_{}.wav", stem, tag, suffix)))
}

fn trim_leading_silence_f32(samples: &[f32], sample_rate: u32, channels: usize, limit: f64) -> (&[f32], f64) {
    let ch = channels.max(1);
    let total_f = samples.len() / ch;
    let max_lead_skip_frames = (sample_rate as f64 * 2.0) as usize;
    let keep_frames = (sample_rate as f64 * limit) as usize;
    let threshold_f32 = 0.005f32;

    let mut start_f = 0usize;
    while start_f < total_f.min(max_lead_skip_frames) {
        let frame_peak = (0..ch)
            .map(|c| samples[start_f * ch + c].abs())
            .fold(0.0f32, f32::max);
        if frame_peak >= threshold_f32 {
            break;
        }
        start_f += 1;
    }
    if total_f.saturating_sub(start_f) < (sample_rate as usize / 2) {
        start_f = 0;
    }
    let start_s = start_f * ch;
    let end_s = (start_s + keep_frames * ch).min(samples.len());
    let slice = &samples[start_s..end_s];
    let used_sec = (slice.len() / ch) as f64 / sample_rate.max(1) as f64;
    (slice, used_sec)
}

fn write_pcm16_wav_atomic(out: &Path, sample_rate: u32, channels: u16, samples: &[f32]) -> Result<(), String> {
    let tmp = out.with_extension(format!("tmp_{}_{}.wav", std::process::id(), unique_stamp()));
    let spec = hound::WavSpec {
        channels,
        sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let res = (|| -> Result<(), hound::Error> {
        let mut writer = hound::WavWriter::create(&tmp, spec)?;
        for &s in samples {
            let clamped = s.clamp(-1.0, 1.0);
            let v = (clamped * i16::MAX as f32).round() as i16;
            writer.write_sample(v)?;
        }
        writer.finalize()
    })();
    if let Err(e) = res {
        let _ = fs::remove_file(&tmp);
        return Err(format!("WAV 書き出しエラー: {}", e));
    }
    let _ = fs::remove_file(out);
    fs::rename(&tmp, out).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("WAV 保存エラー: {}", e)
    })
}

/// Decode compressed audio (MP3, FLAC, OGG/Vorbis, M4A/AAC, etc.) to a 16-bit PCM WAV file
/// using symphonia, trimming leading silence up to 2s and capping duration to `limit` seconds.
fn decode_compressed_audio_to_wav(path: &str, out: &Path, limit: f64) -> Result<f64, String> {
    use symphonia::core::audio::SampleBuffer;
    use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
    use symphonia::core::errors::Error as SymphoniaError;
    use symphonia::core::formats::FormatOptions;
    use symphonia::core::io::MediaSourceStream;
    use symphonia::core::meta::MetadataOptions;
    use symphonia::core::probe::Hint;

    let file = fs::File::open(path).map_err(|e| format!("ファイルを開けません: {}", e))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = Path::new(path).extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| format!("音声フォーマットの解析に失敗しました: {}", e))?;

    let mut format = probed.format;
    let (track_id, codec_params) = {
        let track = format
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            .ok_or_else(|| "音声トラックが見つかりません".to_string())?;
        (track.id, track.codec_params.clone())
    };

    let mut decoder = symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|e| format!("デコーダの初期化に失敗しました: {}", e))?;

    let mut sample_rate = codec_params.sample_rate.unwrap_or(0);
    let mut channels = codec_params.channels.map(|c| c.count()).unwrap_or(0);
    let mut samples: Vec<f32> = Vec::new();
    let mut sample_buf: Option<SampleBuffer<f32>> = None;

    loop {
        if sample_rate > 0 && channels > 0 {
            let max_needed = ((sample_rate as f64 * (limit + 2.0)) as usize) * channels;
            if samples.len() >= max_needed {
                break;
            }
        }
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymphoniaError::IoError(ref e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(SymphoniaError::ResetRequired) => break,
            Err(_) => break,
        };
        if packet.track_id() != track_id {
            continue;
        }
        match decoder.decode(&packet) {
            Ok(decoded) => {
                let spec = *decoded.spec();
                if sample_rate == 0 {
                    sample_rate = spec.rate;
                }
                if channels == 0 {
                    channels = spec.channels.count();
                }
                if decoded.frames() == 0 {
                    continue;
                }
                let buf = sample_buf.get_or_insert_with(|| SampleBuffer::<f32>::new(decoded.capacity() as u64, spec));
                if buf.capacity() < decoded.capacity() {
                    *buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
                }
                buf.copy_interleaved_ref(decoded);
                samples.extend_from_slice(buf.samples());
            }
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(_) => break,
        }
    }

    if sample_rate == 0 || channels == 0 || samples.is_empty() {
        return Err("音声サンプルをデコードできませんでした".to_string());
    }
    let (trimmed, used_sec) = trim_leading_silence_f32(&samples, sample_rate, channels, limit);
    write_pcm16_wav_atomic(out, sample_rate, channels as u16, trimmed)?;
    Ok(used_sec)
}

fn decode_with_ffmpeg_fallback(path: &str, out: &Path, limit: f64) -> Result<f64, String> {
    let tmp = out.with_extension(format!("ffmpeg_{}_{}.wav", std::process::id(), unique_stamp()));
    let mut cmd = Command::new("ffmpeg");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd
        .args(["-y", "-i", path, "-t", &format!("{:.2}", limit), "-acodec", "pcm_s16le"])
        .arg(&tmp)
        .output()
        .map_err(|e| format!("ffmpeg の起動に失敗しました: {}", e))?;
    if !output.status.success() || !tmp.is_file() {
        let _ = fs::remove_file(&tmp);
        return Err(format!("ffmpeg 変換に失敗しました: {}", String::from_utf8_lossy(&output.stderr).trim()));
    }
    let dur = hound::WavReader::open(&tmp)
        .ok()
        .and_then(|r| {
            let sr = r.spec().sample_rate;
            (sr > 0).then_some(r.duration() as f64 / sr as f64)
        })
        .unwrap_or(limit);
    let _ = fs::remove_file(out);
    fs::rename(&tmp, out).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("ffmpeg 出力の保存に失敗しました: {}", e)
    })?;
    Ok(dur)
}

/// Slice a reference recording longer than `max_seconds` (or decode compressed audio like MP3/FLAC/OGG/M4A
/// into a cached 16-bit WAV file), returning `(prepared_path, used_seconds)`.
fn prepare_reference_audio_with_limit(path: &str, max_seconds: f64) -> (String, f64) {
    let lower = path.to_lowercase();
    if lower.ends_with(".gguf") || lower.ends_with(".safetensors") {
        return (path.to_string(), max_seconds);
    }
    let limit = max_seconds.max(0.5);

    if let Ok(mut reader) = hound::WavReader::open(path) {
        let spec = reader.spec();
        let channels = spec.channels.max(1) as usize;
        if spec.sample_rate == 0 {
            return (path.to_string(), limit);
        }
        let total_frames = reader.duration() as usize;
        let orig_sec = total_frames as f64 / spec.sample_rate as f64;
        if orig_sec <= limit {
            return (path.to_string(), orig_sec);
        }

        let (stem, out) = ref_cache_entry(path, &format!("sliced_{:.1}s", limit));
        let src_mtime = fs::metadata(path).and_then(|m| m.modified()).ok();
        let out_mtime = fs::metadata(&out).and_then(|m| m.modified()).ok();
        if let (Some(s), Some(o)) = (src_mtime, out_mtime) {
            if o >= s {
                return (out.to_string_lossy().to_string(), limit);
            }
        }

        let max_lead_skip_frames = (spec.sample_rate as f64 * 2.0) as usize;
        let keep_frames = (spec.sample_rate as f64 * limit) as usize;
        let read_limit_samples = (max_lead_skip_frames + keep_frames) * channels;
        let max_int_val = ((1i64 << (spec.bits_per_sample.saturating_sub(1).min(30))) - 1).max(1) as f32;

        let f32_samples: Result<Vec<f32>, _> = match spec.sample_format {
            hound::SampleFormat::Float => reader.samples::<f32>().take(read_limit_samples).collect(),
            hound::SampleFormat::Int => reader
                .samples::<i32>()
                .take(read_limit_samples)
                .map(|r| r.map(|v| v as f32 / max_int_val))
                .collect(),
        };

        if let Ok(samples) = f32_samples {
            let (trimmed, used_sec) = trim_leading_silence_f32(&samples, spec.sample_rate, channels, limit);
            let write_res = (|| -> Result<(), hound::Error> {
                let mut writer = hound::WavWriter::create(&out, spec)?;
                match spec.sample_format {
                    hound::SampleFormat::Float => {
                        for &s in trimmed {
                            writer.write_sample(s)?;
                        }
                    }
                    hound::SampleFormat::Int => {
                        for &s in trimmed {
                            let v = (s.clamp(-1.0, 1.0) * max_int_val).round() as i32;
                            writer.write_sample(v)?;
                        }
                    }
                }
                writer.finalize()
            })();
            if write_res.is_ok() {
                add_backend_log("info", &format!("[speech.cpp] 参照音声 '{}' を {:.1} 秒に最適化しました", stem, limit), None);
                return (out.to_string_lossy().to_string(), used_sec);
            }
        }
        return (path.to_string(), limit);
    }

    // Compressed audio path (MP3, FLAC, OGG, M4A, AAC, etc.): decode to cached WAV
    let (stem, out) = ref_cache_entry(path, &format!("decoded_{:.1}s", limit));
    let src_mtime = fs::metadata(path).and_then(|m| m.modified()).ok();
    let out_mtime = fs::metadata(&out).and_then(|m| m.modified()).ok();
    if let (Some(s), Some(o)) = (src_mtime, out_mtime) {
        if o >= s {
            let cached_sec = hound::WavReader::open(&out)
                .ok()
                .and_then(|r| {
                    let sr = r.spec().sample_rate;
                    (sr > 0).then_some(r.duration() as f64 / sr as f64)
                })
                .unwrap_or(limit);
            return (out.to_string_lossy().to_string(), cached_sec);
        }
    }

    match decode_compressed_audio_to_wav(path, &out, limit).or_else(|_| decode_with_ffmpeg_fallback(path, &out, limit)) {
        Ok(used_sec) => {
            add_backend_log("info", &format!("[speech.cpp] 参照音声 '{}' を WAV ({:.1} 秒) に自動変換しました", stem, used_sec), None);
            (out.to_string_lossy().to_string(), used_sec)
        }
        Err(e) => {
            add_backend_log("warn", &format!("[speech.cpp] 参照音声 '{}' の自動 WAV 変換に失敗しました: {}", stem, e), None);
            (path.to_string(), limit)
        }
    }
}

/// Prepare multiple reference files while capping their combined duration to `max_total_seconds`.
fn prepare_reference_audios(refs: &[String], max_total_seconds: f64) -> Vec<String> {
    let mut remaining = max_total_seconds.clamp(MIN_REF_SECONDS, MAX_REF_SECONDS_LIMIT);
    let mut out = Vec::new();
    for r in refs {
        if remaining < 1.0 && !out.is_empty() {
            break;
        }
        let (path, used) = prepare_reference_audio_with_limit(r, remaining);
        out.push(path);
        remaining = (remaining - used).max(0.0);
    }
    out
}

/// Output post-processing applied to speech.cpp audio, matching the PyTorch backend's
/// `save_pcm16_wav` (and its VOICEVOX `volumeScale` handling) so both backends sound the same.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PostProcess {
    pub volume: f64,
    pub pad_start_ms: u32,
    pub pad_end_ms: u32,
}

/// Default silence padding (ms) before / after speech, same as the PyTorch backend and the UI.
pub const DEFAULT_PAD_START_MS: u32 = 50;
pub const DEFAULT_PAD_END_MS: u32 = 150;

impl PostProcess {
    /// Padding from `primary` (e.g. request params), else the store settings, else the defaults.
    pub fn padding_from(primary: Option<&Value>, settings: &Value) -> Self {
        let pick = |key: &str, default: u32| {
            primary
                .and_then(|p| p.get(key))
                .and_then(non_negative_ms)
                .or_else(|| settings.get(key).and_then(non_negative_ms))
                .unwrap_or(default)
        };
        Self {
            volume: 1.0,
            pad_start_ms: pick("pad_start_ms", DEFAULT_PAD_START_MS),
            pad_end_ms: pick("pad_end_ms", DEFAULT_PAD_END_MS),
        }
    }
}

fn non_negative_ms(v: &Value) -> Option<u32> {
    let n = v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))?;
    n.is_finite().then(|| n.max(0.0).min(60_000.0) as u32)
}

/// VOICEVOX `speedScale` → speech.cpp `duration_scale` (same conversion as the PyTorch backend).
pub fn duration_scale_for_speed_scale(speed_scale: f64) -> f64 {
    let s = if speed_scale.is_finite() { speed_scale } else { 1.0 };
    1.0 / s.max(0.2)
}

/// Apply volume (clamped) and silence padding, producing 16-bit PCM mono like the PyTorch backend
/// (multi-channel input keeps its first channel). 16-bit input at volume 1.0 keeps its samples
/// bit-exact.
pub fn postprocess_wav(wav: &[u8], pp: &PostProcess) -> Result<Vec<u8>, String> {
    let mut reader = hound::WavReader::new(std::io::Cursor::new(wav))
        .map_err(|e| format!("speech.cpp の出力 WAV を読み込めません: {}", e))?;
    let spec = reader.spec();
    let channels = spec.channels.max(1) as usize;
    let volume = if pp.volume.is_finite() { pp.volume.max(0.0) } else { 1.0 };

    let samples: Vec<i16> = match (spec.sample_format, spec.bits_per_sample) {
        (hound::SampleFormat::Int, 16) => reader
            .samples::<i16>()
            .step_by(channels)
            .map(|s| s.map(|v| (v as f64 * volume).round().clamp(-32768.0, 32767.0) as i16))
            .collect::<Result<_, _>>(),
        (hound::SampleFormat::Int, bits) => {
            let full_scale = (1i64 << (bits - 1)) as f64;
            reader
                .samples::<i32>()
                .step_by(channels)
                .map(|s| s.map(|v| ((v as f64 / full_scale * volume).clamp(-1.0, 1.0) * 32767.0) as i16))
                .collect::<Result<_, _>>()
        }
        (hound::SampleFormat::Float, _) => reader
            .samples::<f32>()
            .step_by(channels)
            .map(|s| s.map(|v| ((v as f64 * volume).clamp(-1.0, 1.0) * 32767.0) as i16))
            .collect::<Result<_, _>>(),
    }
    .map_err(|e| format!("speech.cpp の出力 WAV のサンプルを読み込めません: {}", e))?;

    let pad = |ms: u32| (spec.sample_rate as u64 * ms as u64 / 1000) as usize;
    let out_spec = hound::WavSpec {
        channels: 1,
        sample_rate: spec.sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut out = std::io::Cursor::new(Vec::with_capacity(44 + 2 * (samples.len() + pad(pp.pad_start_ms) + pad(pp.pad_end_ms))));
    let written = (|| -> Result<(), hound::Error> {
        let mut writer = hound::WavWriter::new(&mut out, out_spec)?;
        for _ in 0..pad(pp.pad_start_ms) {
            writer.write_sample(0i16)?;
        }
        for s in &samples {
            writer.write_sample(*s)?;
        }
        for _ in 0..pad(pp.pad_end_ms) {
            writer.write_sample(0i16)?;
        }
        writer.finalize()
    })();
    written.map_err(|e| format!("後処理した WAV を書き出せません: {}", e))?;
    Ok(out.into_inner())
}

/// Where speech.exe keeps its models: `models/speech_cpp` of the app, next to the PyTorch models
/// (passed as `SPEECH_MODEL_DIR`, which replaces speech.cpp's `%LOCALAPPDATA%\speech.cpp\models`).
pub fn speech_model_dir() -> PathBuf {
    let root = detect_app_root();
    let root = std::path::absolute(&root).unwrap_or(root);
    root.join("models").join("speech_cpp")
}

/// `Command` for speech.exe: no console window, and the models in the app's `models` folder.
fn speech_command(binary: &Path) -> Command {
    let mut cmd = Command::new(binary);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let models = speech_model_dir();
    if let Err(e) = fs::create_dir_all(&models) {
        eprintln!("[speech.cpp] Cannot create model folder {:?}: {}", models, e);
    }
    cmd.env("SPEECH_MODEL_DIR", models);
    cmd
}

/// Resolve speech.exe: an explicit path, a name on PATH, or the app's bundled `bin/speech_cpp`.
pub fn resolve_binary(configured: &str) -> Result<PathBuf, String> {
    let configured = configured.trim();
    let p = Path::new(configured);
    if p.is_absolute() {
        return if p.is_file() {
            Ok(p.to_path_buf())
        } else {
            Err(format!("speech.cpp バイナリが見つかりません ('{}')。指定されたフルパスにファイルが存在しません。", configured))
        };
    }
    let name = if configured.is_empty() { "speech" } else { configured };
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for cand in [dir.join(name), dir.join(format!("{}.exe", name))] {
                if cand.is_file() {
                    return Ok(cand);
                }
            }
        }
    }
    if matches!(name, "speech" | "speech.exe") {
        let root = detect_app_root();
        for cand in [
            root.join("bin").join("speech_cpp").join("speech.exe"),
            root.join("bin").join("speech_cpp").join("speech"),
            root.join("bin").join("speech.exe"),
        ] {
            if cand.is_file() {
                return Ok(cand);
            }
        }
    }
    Err("speech.cpp バイナリが見つかりません。設定画面で speech.exe のパスを指定してください。".to_string())
}

/// Directory generated audio is written to (same rule as the Python backend's OUTPUT_DIR).
pub fn output_dir() -> PathBuf {
    let dir = if let Ok(env_dir) = std::env::var("IRODORI_OUTPUT_DIR") {
        PathBuf::from(env_dir)
    } else {
        let root = detect_app_root();
        let generated = root.join("generated_outputs");
        if generated.exists() {
            generated
        } else {
            root.join("outputs")
        }
    };
    let _ = fs::create_dir_all(&dir);
    dir
}

/// Unique, sortable file stamp (milliseconds plus a counter, so back-to-back segments never collide).
pub fn unique_stamp() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("{}_{}", ms, COUNTER.fetch_add(1, Ordering::Relaxed))
}

fn is_port_free(port: u16) -> bool {
    std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn pick_port(preferred: u16) -> u16 {
    (0..20u16)
        .filter_map(|i| preferred.checked_add(i))
        .filter(|p| *p != PUBLIC_PORT)
        .find(|p| is_port_free(*p))
        .unwrap_or(preferred)
}

fn forward_output<R: std::io::Read + Send + 'static>(stream: R) {
    std::thread::spawn(move || {
        for line in BufReader::new(stream).lines().map_while(Result::ok) {
            if !line.trim().is_empty() {
                add_backend_log("info", &format!("[speech.cpp] {}", line), None);
            }
        }
    });
}

#[derive(Debug)]
pub enum SpeechError {
    /// The request cannot be served as asked (e.g. its reference audio does not exist).
    BadRequest(String),
    /// The server is being (re)started and did not become available in time.
    Busy(String),
    Failed(String),
}

impl SpeechError {
    pub fn message(&self) -> &str {
        match self {
            SpeechError::BadRequest(m) | SpeechError::Busy(m) | SpeechError::Failed(m) => m,
        }
    }
}

#[derive(Default)]
pub struct ServerState {
    config: Option<SpeechCppConfig>,
    port: u16,
    voices: HashMap<String, String>,
}

pub struct SynthResult {
    pub wav: Vec<u8>,
    pub elapsed_sec: f64,
    pub route: &'static str,
}

pub struct SpeechCppSupervisor {
    /// Read: a request using the running server. Write: (re)starting it.
    state: RwLock<ServerState>,
    /// Kept outside the RwLock so it can be killed synchronously on exit.
    child: Mutex<Option<Child>>,
    /// Voices (`spk_<id>` → compiled file) the server should be running with.
    desired_voices: Mutex<HashMap<String, String>>,
    sync_generation: AtomicU64,
    /// Scheduled syncs that survived the debounce and actually ran.
    sync_runs: AtomicU64,
    compile_locks: Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>,
    start_count: AtomicU64,
    eager_start_enabled: AtomicBool,
    client: Client,
}

impl SpeechCppSupervisor {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            state: RwLock::new(ServerState::default()),
            child: Mutex::new(None),
            desired_voices: Mutex::new(HashMap::new()),
            sync_generation: AtomicU64::new(0),
            sync_runs: AtomicU64::new(0),
            compile_locks: Mutex::new(HashMap::new()),
            start_count: AtomicU64::new(0),
            eager_start_enabled: AtomicBool::new(!cfg!(test)),
            client: Client::builder()
                .no_proxy()
                .timeout(Duration::from_secs(300))
                .build()
                .unwrap_or_default(),
        })
    }

    #[cfg(test)]
    #[allow(dead_code)]
    pub fn set_eager_start_enabled(&self, enabled: bool) {
        self.eager_start_enabled.store(enabled, Ordering::SeqCst);
    }

    /// Number of times `speech serve` has been spawned (used to verify that requests do not restart it).
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn start_count(&self) -> u64 {
        self.start_count.load(Ordering::SeqCst)
    }

    /// Whether the resident `speech serve` process is alive.
    pub fn is_running(&self) -> bool {
        self.child_alive()
    }

    fn child_alive(&self) -> bool {
        match self.child.lock().as_mut() {
            Some(child) => matches!(child.try_wait(), Ok(None)),
            None => false,
        }
    }

    /// Kill the resident server (synchronous; safe to call on exit).
    pub fn stop_server(&self) {
        if let Some(mut child) = self.child.lock().take() {
            println!("[SpeechCppSupervisor] Stopping resident speech serve process...");
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    fn is_current(&self, state: &ServerState, cfg: &SpeechCppConfig, desired: &HashMap<String, String>) -> bool {
        state.config.as_ref() == Some(cfg) && state.voices == *desired && self.child_alive()
    }

    /// Make sure the server runs with `cfg` and the desired voices, (re)starting it if needed,
    /// and hold it (read lock) for the caller's request.
    pub async fn ensure_running(&self, cfg: &SpeechCppConfig) -> Result<RwLockReadGuard<'_, ServerState>, SpeechError> {
        let busy = || SpeechError::Busy("speech.cpp サーバーの再起動待ちがタイムアウトしました。しばらくしてから再試行してください。".to_string());
        {
            let desired = self.desired_voices.lock().clone();
            let guard = tokio::time::timeout(RESTART_WAIT, self.state.read()).await.map_err(|_| busy())?;
            if self.is_current(&guard, cfg, &desired) {
                return Ok(guard);
            }
        }
        let mut guard = tokio::time::timeout(RESTART_WAIT, self.state.write()).await.map_err(|_| busy())?;
        let desired = self.desired_voices.lock().clone();
        if !self.is_current(&guard, cfg, &desired) {
            self.start_locked(&mut guard, cfg, desired).await?;
        }
        Ok(RwLockWriteGuard::downgrade(guard))
    }

    async fn start_locked(
        &self,
        state: &mut ServerState,
        cfg: &SpeechCppConfig,
        voices: HashMap<String, String>,
    ) -> Result<(), SpeechError> {
        self.stop_server();
        *state = ServerState::default();

        let binary = resolve_binary(&cfg.binary).map_err(SpeechError::Failed)?;
        let port = pick_port(cfg.port);
        if port != cfg.port {
            add_backend_log("warn", &format!("[speech.cpp] ポート {} は使用中のため {} で起動します", cfg.port, port), None);
        }

        let mut cmd = speech_command(&binary);
        cmd.arg("serve").arg(&cfg.model).arg("--port").arg(port.to_string());
        if cfg.device == "cpu" {
            cmd.arg("--device").arg("cpu");
        }
        let mut names: Vec<&String> = voices.keys().collect();
        names.sort();
        for name in names {
            cmd.arg("--add-voice").arg(format!("{}={}", name, voices[name]));
        }
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

        add_backend_log(
            "info",
            &format!("[speech.cpp] speech serve を起動中 (port={}, model={}, device={}, voices={})", port, cfg.model, cfg.device, voices.len()),
            None,
        );
        let mut child = cmd
            .spawn()
            .map_err(|e| SpeechError::Failed(format!("speech.exe の起動に失敗しました: {}", e)))?;
        // Killed by the OS with the app, even after a crash that skips `stop_server`
        if let Err(e) = tie_to_app_lifetime(&child) {
            add_backend_log("warn", &format!("[speech.cpp] speech serve をアプリ終了時に自動停止させる設定に失敗しました: {}", e), None);
        }
        if let Some(out) = child.stdout.take() {
            forward_output(out);
        }
        if let Some(err) = child.stderr.take() {
            forward_output(err);
        }
        *self.child.lock() = Some(child);
        self.start_count.fetch_add(1, Ordering::SeqCst);

        let started = Instant::now();
        while started.elapsed() < START_TIMEOUT {
            tokio::time::sleep(Duration::from_millis(300)).await;
            if !self.child_alive() {
                self.stop_server();
                return Err(SpeechError::Failed(
                    "speech serve が起動直後に終了しました。ログを確認してください。".to_string(),
                ));
            }
            if self.check_health(port).await {
                add_backend_log("info", &format!("[speech.cpp] speech serve 起動完了 ({:.2}s)", started.elapsed().as_secs_f64()), None);
                *state = ServerState { config: Some(cfg.clone()), port, voices };
                return Ok(());
            }
        }
        self.stop_server();
        Err(SpeechError::Failed("speech.cpp 常駐サーバーの起動待機がタイムアウトしました。".to_string()))
    }

    async fn check_health(&self, port: u16) -> bool {
        self.client
            .get(format!("http://127.0.0.1:{}/health", port))
            .timeout(Duration::from_secs(1))
            .send()
            .await
            .map(|r| r.status().is_success())
            .unwrap_or(false)
    }

    fn compile_lock(&self, path: &Path) -> Arc<Mutex<()>> {
        self.compile_locks.lock().entry(path.to_path_buf()).or_default().clone()
    }

    /// Compile (or reuse) the voice file for these references. Blocking: call from `spawn_blocking`.
    pub fn compile_voice(&self, cfg: &SpeechCppConfig, refs: &[String]) -> Result<String, String> {
        let target = voice_cache_path_with_max_ref(&cfg.model, refs, cfg.max_ref_seconds)
            .ok_or_else(|| format!("指定された参照音声ファイルが存在しません: {}", refs.join(", ")))?;
        let valid = existing_refs(refs);
        if valid.len() == 1 && Path::new(&valid[0]) == target {
            return Ok(valid[0].clone());
        }

        let lock = self.compile_lock(&target);
        let _held = lock.lock();
        if fs::metadata(&target).map(|m| m.len() > 1000).unwrap_or(false) {
            return Ok(target.to_string_lossy().to_string());
        }

        let binary = resolve_binary(&cfg.binary)?;
        let prepared = prepare_reference_audios(&valid, cfg.max_ref_seconds);
        if let Some(dir) = target.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let tmp = target.with_file_name(format!(
            "{}_tmp_{}_{}.gguf",
            target.file_stem().unwrap_or_default().to_string_lossy(),
            std::process::id(),
            unique_stamp()
        ));

        let devices: &[&str] = if cfg.device == "cpu" { &["cpu"] } else { &["gpu", "cpu"] };
        let mut last_err = String::new();
        for device in devices {
            let output = speech_command(&binary)
                .args(build_voice_args(&cfg.model, &prepared, &tmp, device))
                .output();
            match output {
                Ok(out) if out.status.success() && tmp.is_file() => {
                    let _ = fs::remove_file(&target);
                    let renamed = fs::rename(&tmp, &target);
                    let _ = fs::remove_file(&tmp);
                    renamed.map_err(|e| format!("ボイスファイルの保存に失敗しました: {}", e))?;
                    add_backend_log("info", &format!("[speech.cpp] ボイスをコンパイルしました ({} 件の参照, device={})", prepared.len(), device), None);
                    return Ok(target.to_string_lossy().to_string());
                }
                Ok(out) => last_err = String::from_utf8_lossy(&out.stderr).trim().to_string(),
                Err(e) => last_err = e.to_string(),
            }
            let _ = fs::remove_file(&tmp);
        }
        Err(format!("speech voice によるボイス作成に失敗しました: {}", last_err))
    }

    /// Recompile the voices of all characters and make them the desired set. Stale runs (superseded
    /// by a newer call) are discarded. A running server is restarted to pick the new set up; a
    /// stopped one is left stopped. Does nothing unless speech.cpp is the active backend.
    /// Immediate (undebounced) sync; the app uses `schedule_voice_sync`.
    #[cfg_attr(not(test), allow(dead_code))]
    pub async fn sync_voices(self: &Arc<Self>, characters: Vec<Character>, settings: Value) {
        let generation = self.next_sync_generation();
        self.sync_voices_as(generation, characters, settings).await;
    }

    fn next_sync_generation(&self) -> u64 {
        self.sync_generation.fetch_add(1, Ordering::SeqCst) + 1
    }

    async fn sync_voices_as(self: &Arc<Self>, generation: u64, characters: Vec<Character>, settings: Value) {
        let cfg = SpeechCppConfig::from_settings(&settings);

        let this = self.clone();
        let cfg_for_compile = cfg.clone();
        let compiled = tauri::async_runtime::spawn_blocking(move || {
            let mut voices = HashMap::new();
            for c in &characters {
                if this.sync_generation.load(Ordering::SeqCst) != generation {
                    return None;
                }
                let refs = character_refs(c);
                if refs.is_empty() {
                    continue;
                }
                match this.compile_voice(&cfg_for_compile, &refs) {
                    Ok(path) => {
                        voices.insert(format!("spk_{}", c.speaker_id), path);
                    }
                    Err(e) => add_backend_log("warn", &format!("[speech.cpp] キャラクター '{}' のボイスを作成できませんでした: {}", c.name, e), None),
                }
            }
            Some(voices)
        })
        .await;

        let Ok(Some(voices)) = compiled else { return };
        if self.sync_generation.load(Ordering::SeqCst) != generation {
            return;
        }
        *self.desired_voices.lock() = voices;

        let running_same_config = {
            let state = self.state.read().await;
            state.config.as_ref() == Some(&cfg) && self.child_alive()
        };
        let should_eager_start = self.eager_start_enabled.load(Ordering::SeqCst) && cfg.eager_start;
        if (running_same_config || should_eager_start) && self.sync_generation.load(Ordering::SeqCst) == generation {
            if let Err(e) = self.ensure_running(&cfg).await {
                add_backend_log("error", &format!("[speech.cpp] speech serve の事前起動/再起動に失敗しました: {}", e.message()), None);
            }
        }
    }

    /// Debounced `sync_voices` in the background: superseded by any sync scheduled within
    /// `VOICE_SYNC_DEBOUNCE` (and cancels any sync still compiling).
    pub fn schedule_voice_sync(self: &Arc<Self>, characters: Vec<Character>, settings: Value) {
        let generation = self.next_sync_generation();
        let this = self.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(VOICE_SYNC_DEBOUNCE).await;
            if this.sync_generation.load(Ordering::SeqCst) != generation {
                return;
            }
            this.sync_runs.fetch_add(1, Ordering::SeqCst);
            this.sync_voices_as(generation, characters, settings).await;
        });
    }

    /// Synthesize `text` with the given reference audio (empty = default voice).
    pub async fn synthesize(
        self: &Arc<Self>,
        cfg: &SpeechCppConfig,
        refs: Vec<String>,
        text: &str,
        opts: &SynthOptions,
    ) -> Result<SynthResult, SpeechError> {
        opts.validate(&cfg.model, !refs.is_empty()).map_err(SpeechError::BadRequest)?;
        let prepared = prepare_text_for_model(&cfg.model, text, opts.speed(), opts.duration_scale());
        let text = prepared.as_ref();
        let opts = &opts.with_model_defaults(&cfg.model);
        let voice_path = resolve_requested_voice_with_max_ref(&cfg.model, &refs, cfg.max_ref_seconds).map_err(SpeechError::BadRequest)?;
        let desired_has_voice = match &voice_path {
            None => true,
            Some(p) => self.desired_voices.lock().values().any(|v| Path::new(v) == p.as_path()),
        };

        let preemptive_opts = if should_preemptively_fix_short_length(text, opts) {
            short_text_fallback_options(opts)
        } else {
            None
        };
        let initial_opts = preemptive_opts.as_ref().unwrap_or(opts);

        if desired_has_voice {
            let guard = self.ensure_running(cfg).await?;
            if let Route::Server { voice } = choose_route(voice_path.as_deref(), &guard.voices) {
                let started = Instant::now();
                let wav = match self.post_speech(guard.port, &build_speech_payload(text, voice.as_deref(), initial_opts)).await {
                    Ok(wav) => wav,
                    Err(SpeechError::Failed(msg)) if preemptive_opts.is_none() && is_too_short_out_of_range(&msg) => {
                        if let Some(retry_opts) = short_text_fallback_options(opts) {
                            add_backend_log(
                                "info",
                                &format!("[speech.cpp] 予測音声長が 0.5s 未満のため固定長 ({:.1}s) で自動リトライします。", SHORT_TEXT_FALLBACK_SECONDS),
                                None,
                            );
                            self.post_speech(guard.port, &build_speech_payload(text, voice.as_deref(), &retry_opts)).await?
                        } else {
                            return Err(SpeechError::Failed(msg));
                        }
                    }
                    Err(e) => return Err(e),
                };
                return Ok(SynthResult { wav, elapsed_sec: started.elapsed().as_secs_f64(), route: "server" });
            }
        }

        // Reference audio not registered on the running server: one-shot CLI run with that voice.
        let this = self.clone();
        let (cfg, text, opts) = (cfg.clone(), text.to_string(), initial_opts.clone());
        let started = Instant::now();
        let wav = tauri::async_runtime::spawn_blocking(move || this.synthesize_cli(&cfg, &refs, &text, &opts))
            .await
            .map_err(|e| SpeechError::Failed(format!("speech.cpp CLI の実行に失敗しました: {}", e)))?
            .map_err(SpeechError::Failed)?;
        Ok(SynthResult { wav, elapsed_sec: started.elapsed().as_secs_f64(), route: "cli" })
    }

    async fn post_speech(&self, port: u16, payload: &Value) -> Result<Vec<u8>, SpeechError> {
        let resp = self
            .client
            .post(format!("http://127.0.0.1:{}/v1/audio/speech", port))
            .json(payload)
            .send()
            .await
            .map_err(|e| SpeechError::Failed(format!("speech.cpp サーバーへのリクエスト失敗: {}", e)))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(SpeechError::Failed(format!("speech.cpp 合成エラー ({}): {}", status, body)));
        }
        resp.bytes()
            .await
            .map(|b| b.to_vec())
            .map_err(|e| SpeechError::Failed(format!("WAV データの受信に失敗しました: {}", e)))
    }

    /// One-shot `speech tts`. Uses the compiled voice, or the first reference directly if compiling
    /// fails (still the requested speaker, never the default voice). Blocking.
    fn synthesize_cli(&self, cfg: &SpeechCppConfig, refs: &[String], text: &str, opts: &SynthOptions) -> Result<Vec<u8>, String> {
        let valid = existing_refs(refs);
        let first = valid
            .first()
            .ok_or_else(|| format!("指定された参照音声ファイルが存在しません: {}", refs.join(", ")))?;
        let voice_file = match self.compile_voice(cfg, refs) {
            Ok(path) => path,
            Err(e) => {
                add_backend_log("warn", &format!("[speech.cpp] {}。参照音声を直接使用します。", e), None);
                prepare_reference_audio_with_limit(first, cfg.max_ref_seconds).0
            }
        };

        let binary = resolve_binary(&cfg.binary)?;
        let run_once = |run_opts: &SynthOptions| -> Result<Vec<u8>, String> {
            let out = std::env::temp_dir().join(format!("irodori_speechcpp_{}_{}.wav", std::process::id(), unique_stamp()));
            let res = speech_command(&binary)
                .args(build_tts_args(&cfg.model, &out, &voice_file, text, run_opts, &cfg.device))
                .output()
                .map_err(|e| format!("speech.exe の起動に失敗しました: {}", e))
                .and_then(|o| {
                    if o.status.success() {
                        fs::read(&out).map_err(|e| format!("生成された WAV を読み込めません: {}", e))
                    } else {
                        Err(format!(
                            "speech.cpp CLI 実行が失敗しました (code {:?}): {}",
                            o.status.code(),
                            String::from_utf8_lossy(&o.stderr).trim()
                        ))
                    }
                });
            let _ = fs::remove_file(&out);
            res
        };

        match run_once(opts) {
            Ok(wav) => Ok(wav),
            Err(msg) if is_too_short_out_of_range(&msg) => {
                if let Some(retry_opts) = short_text_fallback_options(opts) {
                    add_backend_log(
                        "info",
                        &format!("[speech.cpp] 予測音声長が 0.5s 未満のため固定長 ({:.1}s) で自動リトライします。", SHORT_TEXT_FALLBACK_SECONDS),
                        None,
                    );
                    run_once(&retry_opts)
                } else {
                    Err(msg)
                }
            }
            Err(msg) => Err(msg),
        }
    }
}

const SHORT_TEXT_FALLBACK_SECONDS: f64 = 0.6;

/// Strip v5 `[...]` and `<...>` tags so we can estimate spoken character count.
fn strip_v5_tags(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut bracket_depth = 0usize;
    let mut angle_depth = 0usize;
    for ch in text.chars() {
        match ch {
            '[' => bracket_depth += 1,
            ']' if bracket_depth > 0 => bracket_depth -= 1,
            '<' => angle_depth += 1,
            '>' if angle_depth > 0 => angle_depth -= 1,
            _ if bracket_depth == 0 && angle_depth == 0 => out.push(ch),
            _ => {}
        }
    }
    out
}

/// Preemptively lock duration for ultra-short inputs (1-4 spoken chars whose scaled estimate is < 0.48s)
/// to skip the guaranteed HTTP 400 round-trip.
fn should_preemptively_fix_short_length(text: &str, opts: &SynthOptions) -> bool {
    if opts.seconds().is_some() {
        return false;
    }
    let clean = strip_v5_tags(text);
    let spoken_chars = clean
        .chars()
        .filter(|c| !c.is_whitespace() && !matches!(c, '。' | '、' | '！' | '？' | '!' | '?' | '.' | ',' | '…' | '・' | '「' | '」' | '『' | '』' | '（' | '）' | '(' | ')'))
        .count();
    if spoken_chars == 0 || spoken_chars > 4 {
        return false;
    }
    let dur_scale = opts.duration_scale().unwrap_or(1.0);
    let speed = opts.speed().unwrap_or(1.0).max(0.25);
    let estimated_sec = (spoken_chars as f64) * 0.11 * dur_scale / speed;
    estimated_sec < 0.48
}

fn is_too_short_out_of_range(err: &str) -> bool {
    if !err.contains("out_of_range") {
        return false;
    }
    let Some(idx) = err.find("outside the 0.5 to") else {
        return false;
    };
    let prefix = &err[..idx];
    let Some(is_idx) = prefix.rfind(" is ") else {
        return false;
    };
    let Some(num_str) = prefix[is_idx + 4..].split_whitespace().next() else {
        return false;
    };
    num_str
        .trim_end_matches(|c: char| !c.is_ascii_digit() && c != '.')
        .parse::<f64>()
        .map(|val| val.is_finite() && (0.0..0.5).contains(&val))
        .unwrap_or(false)
}

fn short_text_fallback_options(opts: &SynthOptions) -> Option<SynthOptions> {
    if opts.seconds().is_some() {
        return None;
    }
    let mut retry = opts.clone();
    retry.seconds = Some(SHORT_TEXT_FALLBACK_SECONDS);
    retry.duration_scale = None;
    retry.speed = None;
    Some(retry)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts() -> SynthOptions {
        SynthOptions {
            instructions: Some("  明るく  ".to_string()),
            seed: Some(42),
            speed: Some(1.5),
            duration_scale: Some(1.2),
            ..Default::default()
        }
    }

    #[test]
    fn payload_has_only_supported_snake_case_options() {
        let body = build_speech_payload("テスト", Some("spk_1"), &opts());
        let keys: Vec<&String> = body.as_object().unwrap().keys().collect();
        for k in &keys {
            assert!(
                ["input", "response_format", "voice", "instructions", "seed", "speed", "duration_scale", "steps", "cfg_scale_text", "cfg_scale_speaker", "cfg_scale_instructions"]
                    .contains(&k.as_str()),
                "unexpected key {}",
                k
            );
        }
        assert!(body.get("temperature").is_none());
        assert_eq!(body["voice"], "spk_1");
        assert_eq!(body["instructions"], "明るく");
        assert_eq!(body["seed"], 42);
        assert_eq!(body["speed"], 1.5);
        assert_eq!(body["duration_scale"], 1.2);
    }

    #[test]
    fn payload_omits_unset_or_invalid_options() {
        let o = SynthOptions { instructions: Some("  ".into()), seed: Some(-1), speed: Some(0.0), ..Default::default() };
        let body = build_speech_payload("テスト", None, &o);
        assert_eq!(body["voice"], "none");
        for k in ["instructions", "seed", "speed", "duration_scale"] {
            assert!(body.get(k).is_none(), "{} should be omitted", k);
        }
    }

    #[test]
    fn model_profile_tells_mf_from_the_full_model() {
        for m in ["irodori-tts-mf", "irodori-tts-mf:q8_0", r"C:\models\Irodori-TTS-866M-MF-v4.1-F16.gguf"] {
            assert_eq!(ModelProfile::of(m), ModelProfile::MeanFlow, "{}", m);
        }
        for m in ["irodori-tts", "irodori-tts-large", r"C:\models\Irodori-TTS-859M-v4.1-F16.gguf"] {
            assert_eq!(ModelProfile::of(m), ModelProfile::Full, "{}", m);
        }
        for m in [
            "irodori-tts-v5",
            "irodori-tts-v5:q8_0",
            r"C:\models\Irodori-TTS-1.3B-v5-Q8_0.gguf",
            "Aratako/Irodori-TTS-v5-Small",
        ] {
            assert_eq!(ModelProfile::of(m), ModelProfile::V5, "{}", m);
        }
        for m in [
            "irodori-tts-v5-mf",
            "irodori-tts-v5-mf:q8_0",
            r"C:\models\Irodori-TTS-1.3B-MF-v5-Q8_0.gguf",
            "Aratako/Irodori-TTS-v5-Small-MF",
        ] {
            assert_eq!(ModelProfile::of(m), ModelProfile::V5MeanFlow, "{}", m);
            assert!(ModelProfile::of(m).is_v5());
            assert!(ModelProfile::of(m).is_meanflow());
        }
        assert_eq!(ModelProfile::of("qwen3-tts-0.6b"), ModelProfile::Unknown);
    }

    #[test]
    fn v5_model_gets_v5_defaults_and_voice_caption_only_when_unconditioned() {
        let opts = SynthOptions {
            voice_caption: Some("落ち着いた低い声の中年男性".to_string()),
            ..Default::default()
        }
        .with_model_defaults("irodori-tts-v5");

        let unconditioned = build_speech_payload("t", None, &opts);
        assert_eq!(unconditioned["steps"], V5_MODEL_STEPS);
        assert_eq!(unconditioned["cfg_scale_text"], 3.0);
        assert_eq!(unconditioned["cfg_scale_speaker"], 5.0);
        assert_eq!(unconditioned["cfg_scale_instructions"], 5.0);
        assert_eq!(unconditioned["voice_caption"], "落ち着いた低い声の中年男性");

        let conditioned = build_speech_payload("t", Some("spk_1"), &opts);
        assert!(conditioned.get("voice_caption").is_none());

        // `Some("none")` behaves identically to `None` for voice_caption
        let explicit_none = build_speech_payload("t", Some("none"), &opts);
        assert_eq!(explicit_none["voice_caption"], "落ち着いた低い声の中年男性");

        // Refuses voice_caption when a reference voice is supplied
        assert!(opts.validate("irodori-tts-v5", true).is_err());
        assert!(opts.validate("irodori-tts-v5", false).is_ok());

        // Refuses partial continuing-speech arguments
        let partial_cont = SynthOptions {
            original_text: Some("前の発話".to_string()),
            ..Default::default()
        };
        assert!(partial_cont.validate("irodori-tts-v5", false).is_err());

        let full_cont = SynthOptions {
            original_audio: Some("AQID".to_string()),
            original_text: Some("前の発話".to_string()),
            seconds: Some(45.0),
            duration_scale: Some(1.2),
            cfg_scale_tag: Some(8.0),
            ..Default::default()
        }
        .with_model_defaults("irodori-tts-v5");
        assert!(full_cont.validate("irodori-tts-v5", false).is_ok());
        let cont_payload = build_speech_payload("t", None, &full_cont);
        assert_eq!(cont_payload["original_audio"], "AQID");
        assert_eq!(cont_payload["original_text"], "前の発話");
        assert_eq!(cont_payload["seconds"], 45.0);
        assert!(cont_payload.get("duration_scale").is_none());
        assert_eq!(cont_payload["cfg_scale_tag"], 8.0);

        // MF keeps tail options while stripping sway_coeff and CFG options
        let mf_opts = SynthOptions {
            sway_coeff: Some(-1.0),
            cfg_scale_text: Some(3.0),
            keep_tail: Some(true),
            tail_window_size: Some(25),
            ..Default::default()
        }
        .with_model_defaults("irodori-tts-mf");
        let mf_payload = build_speech_payload("t", None, &mf_opts);
        assert!(mf_payload.get("sway_coeff").is_none());
        assert!(mf_payload.get("cfg_scale_text").is_none());
        assert_eq!(mf_payload["keep_tail"], true);
        assert_eq!(mf_payload["tail_window_size"], 25);

        // v4 full model drops voice_caption even when voice is none
        let v4_unconditioned = build_speech_payload(
            "t",
            None,
            &SynthOptions {
                voice_caption: Some("落ち着いた声".to_string()),
                ..Default::default()
            }
            .with_model_defaults("irodori-tts"),
        );
        assert!(v4_unconditioned.get("voice_caption").is_none());
    }

    #[test]
    fn v5_mf_model_supports_continuing_speech_and_60s_while_stripping_cfg_and_voice_caption() {
        let vc_opts = SynthOptions {
            voice_caption: Some("落ち着いた声".to_string()),
            ..Default::default()
        };
        assert!(vc_opts.validate("irodori-tts-v5-mf", false).is_err());

        let cont_opts = SynthOptions {
            original_audio: Some("AQID".to_string()),
            original_text: Some("前の発話".to_string()),
            voice_caption: Some("落ち着いた声".to_string()),
            seconds: Some(75.0),
            cfg_scale_text: Some(3.0),
            cfg_scale_tag: Some(8.0),
            sway_coeff: Some(-1.0),
            ..Default::default()
        }
        .with_model_defaults("irodori-tts-v5-mf");

        assert!(cont_opts.validate("irodori-tts-v5-mf", false).is_ok());
        let payload = build_speech_payload("t", None, &cont_opts);
        assert!(payload.get("steps").is_none());
        assert!(payload.get("cfg_scale_text").is_none());
        assert!(payload.get("cfg_scale_tag").is_none());
        assert!(payload.get("sway_coeff").is_none());
        assert!(payload.get("voice_caption").is_none());
        assert_eq!(payload["original_audio"], "AQID");
        assert_eq!(payload["original_text"], "前の発話");
        assert_eq!(payload["seconds"], 60.0);
    }

    #[test]
    fn full_model_gets_steps_and_cfg_but_mf_never_gets_cfg() {
        let full = build_speech_payload("t", None, &SynthOptions::default().with_model_defaults("irodori-tts"));
        assert_eq!(full["steps"], FULL_MODEL_STEPS);
        assert_eq!(full["cfg_scale_text"], 3.0);
        assert_eq!(full["cfg_scale_speaker"], 5.0);
        assert_eq!(full["cfg_scale_instructions"], 3.0);

        let asked = SynthOptions { steps: Some(30), cfg_scale_speaker: Some(4.0), ..Default::default() };
        let full = build_speech_payload("t", None, &asked.with_model_defaults("irodori-tts"));
        assert_eq!(full["steps"], 30);
        assert_eq!(full["cfg_scale_speaker"], 4.0);

        for model in ["irodori-tts-mf", "my-model.gguf"] {
            let body = build_speech_payload("t", None, &asked.with_model_defaults(model));
            for k in ["cfg_scale_text", "cfg_scale_speaker", "cfg_scale_instructions"] {
                assert!(body.get(k).is_none(), "{} sent to {}", k, model);
            }
            // Steps asked for explicitly are kept (MF takes steps)
            assert_eq!(body["steps"], 30);
        }
        assert!(build_speech_payload("t", None, &SynthOptions::default().with_model_defaults("irodori-tts-mf")).get("steps").is_none());

        let args = build_tts_args("irodori-tts", Path::new("o.wav"), "v.gguf", "本文", &SynthOptions::default().with_model_defaults("irodori-tts"), "vulkan");
        assert!(args.windows(2).any(|w| w == ["--steps", "16"]));
        assert!(args.windows(2).any(|w| w == ["--cfg-scale-speaker", "5"]));
        assert!(args.windows(2).any(|w| w == ["--cfg-scale-instructions", "3"]));
        assert_eq!(args.last().unwrap(), "本文");
    }

    #[test]
    fn voice_args_are_positional() {
        let args = build_voice_args("irodori-tts-mf", &["a.wav".into(), "b.wav".into()], Path::new("out.gguf"), "gpu");
        assert_eq!(args, vec!["voice", "irodori-tts-mf", "a.wav", "b.wav", "out.gguf", "--device", "gpu"]);
        assert!(!args.iter().any(|a| a == "-r" || a == "-o"));
    }

    #[test]
    fn tts_args_use_kebab_flags_and_end_with_text() {
        let args = build_tts_args("m", Path::new("o.wav"), "v.gguf", "本文", &opts(), "vulkan");
        assert_eq!(&args[..8], &["tts", "m", "-o", "o.wav", "--add-voice", "voice_ref=v.gguf", "--voice", "voice_ref"]);
        assert!(args.windows(2).any(|w| w == ["--duration-scale", "1.2"]));
        assert!(args.windows(2).any(|w| w == ["--speed", "1.5"]));
        assert!(!args.iter().any(|a| a == "--device"));
        assert_eq!(args.last().unwrap(), "本文");
    }

    #[test]
    fn route_uses_server_only_for_voices_registered_on_running_server() {
        let mut running = HashMap::new();
        running.insert("spk_3".to_string(), "C:/cache/voice_a.gguf".to_string());

        assert_eq!(choose_route(None, &running), Route::Server { voice: None });
        assert_eq!(
            choose_route(Some(Path::new("C:/cache/voice_a.gguf")), &running),
            Route::Server { voice: Some("spk_3".to_string()) }
        );
        assert_eq!(choose_route(Some(Path::new("C:/cache/voice_b.gguf")), &running), Route::Cli);
    }

    #[test]
    fn missing_requested_reference_is_an_error_not_the_default_voice() {
        assert_eq!(resolve_requested_voice("m", &[]).unwrap(), None);
        assert!(resolve_requested_voice("m", &["C:/does/not/exist.wav".to_string()]).is_err());
    }

    #[test]
    fn voice_cache_path_is_stable_and_model_specific() {
        let dir = tempfile::tempdir().unwrap();
        let wav = dir.path().join("ref.wav");
        fs::write(&wav, b"RIFF....WAVE").unwrap();
        let refs = vec![wav.to_string_lossy().to_string()];

        let a1 = voice_cache_path("model-a", &refs).unwrap();
        let a2 = voice_cache_path("model-a", &refs).unwrap();
        let b = voice_cache_path("model-b", &refs).unwrap();
        assert_eq!(a1, a2);
        assert_ne!(a1, b);
    }

    #[test]
    fn character_refs_prefers_wavs_then_embedding() {
        let mut c: Character = serde_json::from_value(json!({"id": "c", "ref_wavs": [" a.wav ", ""], "speaker_embed": "e.speaker.safetensors"})).unwrap();
        assert_eq!(character_refs(&c), vec!["a.wav"]);
        c.ref_wavs.clear();
        assert_eq!(character_refs(&c), vec!["e.speaker.safetensors"]);
    }

    fn pcm16(rate: u32, channels: u16, samples: &[i16]) -> Vec<u8> {
        let spec = hound::WavSpec { channels, sample_rate: rate, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
        let mut out = std::io::Cursor::new(Vec::new());
        let mut w = hound::WavWriter::new(&mut out, spec).unwrap();
        for s in samples {
            w.write_sample(*s).unwrap();
        }
        w.finalize().unwrap();
        out.into_inner()
    }

    fn read_pcm16(wav: &[u8]) -> (hound::WavSpec, Vec<i16>) {
        let mut r = hound::WavReader::new(std::io::Cursor::new(wav)).unwrap();
        let spec = r.spec();
        (spec, r.samples::<i16>().map(Result::unwrap).collect())
    }

    #[test]
    fn postprocess_pads_silence_and_keeps_samples_at_unit_volume() {
        let input = pcm16(48000, 1, &[1000, -2000, 32767, -32768]);
        let pp = PostProcess { volume: 1.0, pad_start_ms: 50, pad_end_ms: 150 };
        let (spec, out) = read_pcm16(&postprocess_wav(&input, &pp).unwrap());
        assert_eq!((spec.channels, spec.sample_rate, spec.bits_per_sample), (1, 48000, 16));
        assert_eq!(out.len(), 2400 + 4 + 7200);
        assert!(out[..2400].iter().all(|s| *s == 0));
        assert_eq!(&out[2400..2404], &[1000, -2000, 32767, -32768]);
        assert!(out[2404..].iter().all(|s| *s == 0));
    }

    #[test]
    fn postprocess_scales_volume_with_clipping_and_takes_first_channel() {
        let input = pcm16(24000, 2, &[1000, 5, -20000, 5, 30000, 5]);
        let pp = PostProcess { volume: 2.0, pad_start_ms: 0, pad_end_ms: 0 };
        let (spec, out) = read_pcm16(&postprocess_wav(&input, &pp).unwrap());
        assert_eq!((spec.channels, spec.sample_rate), (1, 24000));
        assert_eq!(out, vec![2000, -32768, 32767]);

        let half = PostProcess { volume: 0.5, ..pp };
        assert_eq!(read_pcm16(&postprocess_wav(&input, &half).unwrap()).1, vec![500, -10000, 15000]);
    }

    #[test]
    fn postprocess_rejects_non_wav_instead_of_passing_it_through() {
        let pp = PostProcess { volume: 1.0, pad_start_ms: 50, pad_end_ms: 150 };
        assert!(postprocess_wav(b"not a wav", &pp).is_err());
    }

    #[test]
    fn padding_prefers_request_then_settings_then_defaults() {
        let settings = json!({"pad_start_ms": 10, "pad_end_ms": "20"});
        let req = json!({"pad_start_ms": 0});
        let pp = PostProcess::padding_from(Some(&req), &settings);
        assert_eq!((pp.pad_start_ms, pp.pad_end_ms), (0, 20));
        let pp = PostProcess::padding_from(None, &json!({}));
        assert_eq!((pp.pad_start_ms, pp.pad_end_ms), (DEFAULT_PAD_START_MS, DEFAULT_PAD_END_MS));
        let pp = PostProcess::padding_from(Some(&json!({"pad_start_ms": -5})), &json!({}));
        assert_eq!(pp.pad_start_ms, 0);
    }

    #[test]
    fn speed_scale_maps_to_inverse_duration_scale() {
        assert_eq!(duration_scale_for_speed_scale(1.0), 1.0);
        assert_eq!(duration_scale_for_speed_scale(2.0), 0.5);
        assert_eq!(duration_scale_for_speed_scale(0.1), 5.0);
        assert_eq!(duration_scale_for_speed_scale(f64::NAN), 1.0);
    }

    #[test]
    fn rapid_scheduled_syncs_run_once() {
        let speech = SpeechCppSupervisor::new();
        for _ in 0..5 {
            speech.schedule_voice_sync(Vec::new(), json!({}));
        }
        std::thread::sleep(VOICE_SYNC_DEBOUNCE + Duration::from_millis(700));
        assert_eq!(speech.sync_runs.load(Ordering::SeqCst), 1);

        speech.schedule_voice_sync(Vec::new(), json!({}));
        std::thread::sleep(VOICE_SYNC_DEBOUNCE + Duration::from_millis(700));
        assert_eq!(speech.sync_runs.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn speech_cpp_config_reads_store_settings() {
        let cfg = SpeechCppConfig::from_settings(&json!({"speech_cpp_model": "x", "speech_cpp_port": 50040, "speech_cpp_binary": ""}));
        assert_eq!(cfg.model, "x");
        assert_eq!(cfg.port, 50040);
        assert_eq!(cfg.binary, "speech");
        assert_eq!(cfg.device, "vulkan");
    }

    #[test]
    fn split_sentences_follows_speech_cpp_rules() {
        assert_eq!(split_sentences("こんにちは。元気？うん！"), ["こんにちは。", "元気？", "うん！"]);
        assert_eq!(split_sentences("円周率は3.14です。"), ["円周率は3.14です。"]);
        assert_eq!(split_sentences("「えっ？本当？」と言った。"), ["「えっ？", "本当？」", "と言った。"]);
        assert_eq!(split_sentences("Hi! How are you?"), ["Hi!", "How are you?"]);
        assert_eq!(split_sentences("一行目\n二行目"), ["一行目", "二行目"]);
    }

    #[test]
    fn prepare_text_keeps_a_single_sentence_unchanged() {
        for t in ["こんにちは。", "円周率は3.14です", "  前後に空白。 "] {
            assert_eq!(prepare_text(t, None, None), t);
        }
    }

    #[test]
    fn prepare_text_makes_short_sentences_one_request() {
        let out = prepare_text("こんにちは。今日はいい天気ですね！散歩に行きませんか？", None, None);
        assert_eq!(out, "こんにちは︒今日はいい天気ですね!散歩に行きませんか？");
        assert_eq!(split_sentences(&out).len(), 1);

        let out = prepare_text("「えっ？本当？」と言った。\n次の行", None, None);
        assert_eq!(out, "「えっ?本当?」と言った︒次の行");
        assert_eq!(split_sentences(&out).len(), 1);

        let out = prepare_text("そうなの...。うん。", None, None);
        assert_eq!(out, "そうなの...︒うん。");
        assert_eq!(split_sentences(&out).len(), 1);
    }

    #[test]
    fn prepare_text_keeps_chunks_within_the_request_limit() {
        let sentence = "これは長さを確かめるための文章です。"; // 18 chars
        let text = sentence.repeat(12);
        let out = prepare_text(&text, None, None);
        let chunks = split_sentences(&out);
        assert!(chunks.len() >= 3, "{:?}", chunks);
        assert!(chunks.iter().all(|c| c.chars().count() <= CHUNK_CHARS as usize));
        // Every character survives, the hidden stops as ︒
        assert_eq!(out.replace('\n', "").replace('︒', "。"), text);

        // Slower speech fits fewer sentences in a chunk
        let slow = split_sentences(&prepare_text(&text, None, Some(2.0))).len();
        assert!(slow > chunks.len());
        assert_eq!(split_sentences(&prepare_text(&text, Some(0.5), None)).len(), slow);
    }

    #[test]
    fn prepare_text_merges_a_short_tail_into_the_previous_chunk() {
        // 天の川: greedy chunks 66 73 69 27 85 13 — the 13-char tail went to a request of its own
        let first = "あ".repeat(84) + "。";
        let out = prepare_text(&format!("{}この模型をごらんなさい。」", first), None, None);
        assert_eq!(split_sentences(&out).len(), 1, "{}", out);

        // A short head goes into the following chunk
        let out = prepare_text(&format!("はい。{}{}", "い".repeat(70) + "。", "う".repeat(70) + "。"), None, None);
        let chunks = split_sentences(&out);
        assert_eq!(chunks.len(), 2, "{:?}", chunks);
        assert!(chunks[0].starts_with("はい︒"));

        // Never past the cap: a short piece next to two full chunks stays alone
        let full = "え".repeat(99) + "。";
        let out = prepare_text(&format!("{}短い。{}", full, full), None, None);
        assert_eq!(split_sentences(&out).len(), 3);
    }

    #[test]
    fn prepare_text_leaves_an_overlong_sentence_to_speech_cpp() {
        let long = "あ".repeat(150) + "。";
        let out = prepare_text(&format!("短い。{}短い。", long), None, None);
        assert_eq!(split_sentences(&out), ["短い。", long.as_str(), "短い。"]);
    }

    #[test]
    fn prepare_text_for_model_passes_v5_through_unchanged() {
        let text = "<whisper>こんにちは。今日はいい天気ですね。</whisper>\n[pause]次の段落です。";
        assert_eq!(prepare_text_for_model("irodori-tts-v5", text, None, None).as_ref(), text);
        assert_eq!(prepare_text_for_model("irodori-tts-v5-mf", text, None, None).as_ref(), text);
        assert_ne!(prepare_text_for_model("irodori-tts", text, None, None).as_ref(), text);
    }

    #[test]
    fn too_short_out_of_range_detection_and_fallback_options() {
        assert!(is_too_short_out_of_range(
            "speech.cpp 合成エラー (400 Bad Request): out_of_range: the predicted length of 0.574575 s, times the duration scale and over the speed, is 0.48 s, outside the 0.5 to 60 s that Irodori-TTS speaks; ask for a length within them"
        ));
        assert!(is_too_short_out_of_range(
            "out_of_range: the predicted length of 0.12 s, times the duration scale and over the speed, is 0.12 s, outside the 0.5 to 30 s that Irodori-TTS speaks"
        ));
        assert!(!is_too_short_out_of_range(
            "out_of_range: the predicted length of 65.2 s, times the duration scale and over the speed, is 65.2 s, outside the 0.5 to 60 s that Irodori-TTS speaks"
        ));
        assert!(!is_too_short_out_of_range("some other error"));

        let opts = SynthOptions {
            duration_scale: Some(0.8),
            speed: Some(1.2),
            ..Default::default()
        };
        let retry = short_text_fallback_options(&opts).expect("should build retry options");
        assert_eq!(retry.seconds, Some(0.6));
        assert!(retry.duration_scale.is_none());
        assert!(retry.speed.is_none());
        let payload = build_speech_payload("うん", None, &retry);
        assert_eq!(payload["seconds"], 0.6);
        assert!(payload.get("duration_scale").is_none());
        assert!(payload.get("speed").is_none());

        let explicit = SynthOptions {
            seconds: Some(2.0),
            ..Default::default()
        };
        assert!(short_text_fallback_options(&explicit).is_none());

        // Preemptive short text detection (avoids 400 round-trip)
        assert_eq!(strip_v5_tags("[giggle]うん！"), "うん！");
        assert_eq!(strip_v5_tags("<whisper>はい。</whisper>"), "はい。");
        assert!(should_preemptively_fix_short_length("[giggle]うん！", &SynthOptions::default()));
        assert!(should_preemptively_fix_short_length("了解です", &SynthOptions { speed: Some(1.2), ..Default::default() }));
        assert!(!should_preemptively_fix_short_length("了解しました、すぐに対応いたします。", &SynthOptions::default()));
        assert!(!should_preemptively_fix_short_length("うん", &explicit));
    }

    #[test]
    fn config_reads_eager_start_and_max_ref_seconds_with_clamping() {
        let def = SpeechCppConfig::from_settings(&json!({}));
        assert_eq!(def.max_ref_seconds, DEFAULT_MAX_REF_SECONDS);
        assert!(def.eager_start);

        let custom = SpeechCppConfig::from_settings(&json!({
            "speech_cpp_max_ref_seconds": 5.0,
            "speech_cpp_eager_start": false
        }));
        assert_eq!(custom.max_ref_seconds, 5.0);
        assert!(!custom.eager_start);

        let clamped = SpeechCppConfig::from_settings(&json!({
            "speech_cpp_max_ref_seconds": 1.0
        }));
        assert_eq!(clamped.max_ref_seconds, MIN_REF_SECONDS);
    }

    #[test]
    fn voice_cache_path_changes_with_max_ref_seconds() {
        let f = tempfile::NamedTempFile::new().unwrap();
        let refs = vec![f.path().to_string_lossy().to_string()];
        let p8 = voice_cache_path_with_max_ref("irodori-tts-v5-mf", &refs, 8.0).unwrap();
        let p5 = voice_cache_path_with_max_ref("irodori-tts-v5-mf", &refs, 5.0).unwrap();
        assert_ne!(p8, p5);
    }

    #[test]
    fn decode_compressed_audio_to_wav_decodes_and_trims() {
        // Minimal valid MPEG-1 Layer III (MP3) 44.1kHz mono 128kbps frame (417 bytes: header 0xFF 0xFB 0x90 0xC4 + zero payload)
        let dir = tempfile::tempdir().unwrap();
        let mp3_path = dir.path().join("sample_test.mp3");
        let mut mp3_bytes = Vec::new();
        for _ in 0..40 {
            mp3_bytes.extend_from_slice(&[0xFF, 0xFB, 0x90, 0xC4]);
            mp3_bytes.extend(std::iter::repeat(0u8).take(413));
        }
        fs::write(&mp3_path, &mp3_bytes).unwrap();

        let out_wav = dir.path().join("out.wav");
        let used = decode_compressed_audio_to_wav(&mp3_path.to_string_lossy(), &out_wav, 0.5).unwrap();
        assert!(out_wav.is_file());
        assert!(used > 0.0 && used <= 0.51);
        let reader = hound::WavReader::open(&out_wav).unwrap();
        assert_eq!(reader.spec().sample_format, hound::SampleFormat::Int);
        assert_eq!(reader.spec().bits_per_sample, 16);
        assert_eq!(reader.spec().sample_rate, 44100);
    }
}
