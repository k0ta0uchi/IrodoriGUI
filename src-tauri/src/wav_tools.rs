//! WAV editing endpoints (`/api/merge_wavs`, `/api/trim_wav`, `/api/normalize_wav`), ported from
//! the Python bridge with the same parameters, defaults and response shapes. Used by the UI and the
//! MCP server. Sample math follows the Python (NumPy float32) version, so outputs match it within
//! one LSB.

use axum::{http::StatusCode, response::IntoResponse, response::Response, Json};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

use crate::speech_cpp::{output_dir, unique_stamp};

/// Interleaved PCM samples widened to i32, with their format.
#[derive(Debug, Clone, PartialEq)]
pub struct Pcm {
    pub spec: hound::WavSpec,
    pub samples: Vec<i32>,
}

impl Pcm {
    fn channels(&self) -> usize {
        self.spec.channels.max(1) as usize
    }
    fn frames(&self) -> usize {
        self.samples.len() / self.channels()
    }
    fn max_val(&self) -> f32 {
        if self.spec.bits_per_sample == 16 {
            32767.0
        } else {
            2147483647.0
        }
    }
}

pub fn read_pcm(path: &Path) -> Result<Pcm, String> {
    let mut reader = hound::WavReader::open(path).map_err(|e| format!("{} を読み込めません: {}", path.display(), e))?;
    let spec = reader.spec();
    if spec.sample_format != hound::SampleFormat::Int || !matches!(spec.bits_per_sample, 16 | 32) {
        return Err(format!(
            "{} は対応していない形式です（16bit / 32bit 整数 PCM のみ対応）",
            path.display()
        ));
    }
    let samples = reader
        .samples::<i32>()
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("{} のサンプルを読み込めません: {}", path.display(), e))?;
    Ok(Pcm { spec, samples })
}

pub fn write_pcm(path: &Path, pcm: &Pcm) -> Result<(), String> {
    let mut writer = hound::WavWriter::create(path, pcm.spec).map_err(|e| format!("{} を作成できません: {}", path.display(), e))?;
    for s in &pcm.samples {
        let r = if pcm.spec.bits_per_sample == 16 {
            writer.write_sample(*s as i16)
        } else {
            writer.write_sample(*s)
        };
        r.map_err(|e| format!("{} に書き込めません: {}", path.display(), e))?;
    }
    writer.finalize().map_err(|e| format!("{} を保存できません: {}", path.display(), e))
}

/// Concatenate with `silence_ms` of silence between clips. All clips must share one format, except
/// all-silent clips (the UI's silence rows, made at 24 kHz), which are rebuilt at the same length in
/// the format of the first clip with sound.
pub fn merge(clips: &[Pcm], silence_ms: i64) -> Result<Pcm, String> {
    let first = clips.first().ok_or("結合対象の音声ファイルが存在しません")?;
    let is_silent = |c: &Pcm| c.samples.iter().all(|&s| s == 0);
    let spec = clips.iter().find(|c| !is_silent(c)).unwrap_or(first).spec;
    let rebuilt: Vec<Pcm>;
    let clips = if clips.iter().any(|c| c.spec != spec && is_silent(c)) {
        rebuilt = clips
            .iter()
            .map(|c| {
                if c.spec == spec || !is_silent(c) {
                    return c.clone();
                }
                let frames = c.samples.len() / c.spec.channels.max(1) as usize;
                let secs = frames as f64 / c.spec.sample_rate.max(1) as f64;
                let len = (secs * spec.sample_rate as f64).round() as usize * spec.channels as usize;
                Pcm { spec, samples: vec![0; len] }
            })
            .collect();
        &rebuilt[..]
    } else {
        clips
    };
    if let Some(other) = clips.iter().find(|c| c.spec != spec) {
        return Err(format!(
            "音声の形式が一致しないため結合できません（{} Hz / {} ch / {} bit と {} Hz / {} ch / {} bit）",
            spec.sample_rate, spec.channels, spec.bits_per_sample, other.spec.sample_rate, other.spec.channels, other.spec.bits_per_sample
        ));
    }
    let silence = (spec.sample_rate as f64 * (silence_ms as f64 / 1000.0)) as i64;
    let silence = silence.max(0) as usize * spec.channels as usize;
    let mut samples = Vec::new();
    for (i, clip) in clips.iter().enumerate() {
        samples.extend_from_slice(&clip.samples);
        if i + 1 < clips.len() && silence_ms > 0 {
            samples.extend(std::iter::repeat(0).take(silence));
        }
    }
    Ok(Pcm { spec, samples })
}

#[derive(Debug, Clone)]
pub struct TrimOptions {
    pub start_sec: Option<f64>,
    pub end_sec: Option<f64>,
    pub auto_trim_silence: bool,
    pub threshold_db: f64,
    pub fade_ms: i64,
}

/// NumPy `linspace(start, stop, n)` cast to float32.
fn linspace_f32(start: f64, stop: f64, n: usize) -> Vec<f32> {
    let step = (stop - start) / (n.saturating_sub(1).max(1)) as f64;
    (0..n)
        .map(|i| if i + 1 == n && n > 1 { stop as f32 } else { (start + i as f64 * step) as f32 })
        .collect()
}

pub fn trim(pcm: &Pcm, opts: &TrimOptions) -> Pcm {
    let ch = pcm.channels();
    let rate = pcm.spec.sample_rate as f64;
    let total = pcm.frames() as i64;
    let mut start = 0i64;
    let mut end = total;
    if let Some(s) = opts.start_sec {
        start = ((s * rate) as i64).max(0);
    }
    if let Some(e) = opts.end_sec {
        end = total.min((e * rate) as i64);
    }

    if opts.auto_trim_silence {
        let max_val = pcm.max_val();
        let thresh = 10f64.powf(opts.threshold_db / 20.0) as f32;
        let loud = |frame: usize| {
            pcm.samples[frame * ch..(frame + 1) * ch]
                .iter()
                .map(|s| (*s as f32 / max_val).abs())
                .fold(0f32, f32::max)
                > thresh
        };
        let first = (0..total as usize).find(|f| loud(*f));
        let last = (0..total as usize).rev().find(|f| loud(*f));
        if let (Some(first), Some(last)) = (first, last) {
            let pad = (rate * 0.05) as i64;
            start = start.max((first as i64 - pad).max(0));
            end = end.min(total.min(last as i64 + pad));
        }
    }
    if start >= end {
        end = total.min(start + (rate * 0.5) as i64);
    }

    let (s, e) = (start.clamp(0, total) as usize, end.clamp(0, total) as usize);
    let mut samples = if s < e { pcm.samples[s * ch..e * ch].to_vec() } else { Vec::new() };

    let frames = samples.len() / ch;
    let fade = (rate * (opts.fade_ms as f64 / 1000.0)) as i64;
    if fade > 1 && frames as i64 > fade * 2 {
        let fade = fade as usize;
        let apply = |x: i32, w: f32| -> i32 {
            let v = x as f32 * w;
            if pcm.spec.bits_per_sample == 16 {
                v as i16 as i32
            } else {
                v as i32
            }
        };
        let fade_in = linspace_f32(0.0, 1.0, fade);
        let fade_out = linspace_f32(1.0, 0.0, fade);
        for f in 0..fade {
            for c in 0..ch {
                let i = f * ch + c;
                samples[i] = apply(samples[i], fade_in[f]);
                let j = (frames - fade + f) * ch + c;
                samples[j] = apply(samples[j], fade_out[f]);
            }
        }
    }
    Pcm { spec: pcm.spec, samples }
}

/// Scale so the peak sits at `target_db` dBFS (capped at 0.999 of full scale).
pub fn normalize(pcm: &Pcm, target_db: f64) -> Pcm {
    let max_val = pcm.max_val();
    let target_linear = 10f64.powf(target_db / 20.0).min(0.999);
    let peak = pcm.samples.iter().map(|s| (*s as f32).abs()).fold(0f32, f32::max);
    if peak <= 0.0 {
        return pcm.clone();
    }
    let gain = ((target_linear * max_val as f64) / peak as f64) as f32;
    let samples = pcm
        .samples
        .iter()
        .map(|s| {
            let v = (*s as f32 * gain).clamp(-max_val, max_val);
            if pcm.spec.bits_per_sample == 16 {
                v as i16 as i32
            } else {
                v as i32
            }
        })
        .collect();
    Pcm { spec: pcm.spec, samples }
}

fn error(status: StatusCode, message: impl Into<String>) -> Response {
    (status, Json(json!({"status": "error", "error": message.into()}))).into_response()
}

fn display_path(p: &Path) -> String {
    std::fs::canonicalize(p)
        .unwrap_or_else(|_| std::path::absolute(p).unwrap_or_else(|_| p.to_path_buf()))
        .to_string_lossy()
        .replace(r"\\?\", "")
}

/// `output_path` from the request, or `<output_dir>/<prefix>_<stamp>.wav`; parent folders are created.
fn output_path(body: &Value, prefix: &str) -> Result<PathBuf, String> {
    let path = body
        .get("output_path")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| output_dir().join(format!("{}_{}.wav", prefix, unique_stamp())));
    if let Some(dir) = std::path::absolute(&path).ok().and_then(|p| p.parent().map(Path::to_path_buf)) {
        std::fs::create_dir_all(&dir).map_err(|e| format!("フォルダを作成できません: {}", e))?;
    }
    Ok(path)
}

/// Request JSON regardless of Content-Type, like the Python bridge (MCP and scripts may omit it).
fn parse_body(raw: &[u8]) -> Result<Value, Response> {
    serde_json::from_slice(raw).map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({"error": format!("Invalid JSON: {}", e)}))).into_response())
}

fn f64_field(body: &Value, key: &str) -> Option<f64> {
    body.get(key).and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())))
}

fn input_path(body: &Value) -> Option<PathBuf> {
    body.get("path").and_then(|v| v.as_str()).map(PathBuf::from).filter(|p| p.exists())
}

pub async fn merge_handler(raw: axum::body::Bytes) -> Response {
    let body = match parse_body(&raw) {
        Ok(b) => b,
        Err(r) => return r,
    };
    let paths: Vec<PathBuf> = body
        .get("paths")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|p| p.as_str()).map(PathBuf::from).filter(|p| p.exists()).collect())
        .unwrap_or_default();
    if paths.is_empty() {
        return error(StatusCode::BAD_REQUEST, "結合対象の音声ファイルが存在しません");
    }
    let silence_ms = f64_field(&body, "silence_ms").map(|v| v as i64).unwrap_or(150);
    let result = tokio::task::spawn_blocking(move || -> Result<Value, (StatusCode, String)> {
        let server = |e: String| (StatusCode::INTERNAL_SERVER_ERROR, e);
        let clips = paths.iter().map(|p| read_pcm(p)).collect::<Result<Vec<_>, _>>().map_err(server)?;
        let merged = merge(&clips, silence_ms).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
        let out = output_path(&body, "merged").map_err(server)?;
        write_pcm(&out, &merged).map_err(server)?;
        Ok(json!({"status": "success", "output_path": display_path(&out)}))
    })
    .await;
    respond(result)
}

pub async fn trim_handler(raw: axum::body::Bytes) -> Response {
    let body = match parse_body(&raw) {
        Ok(b) => b,
        Err(r) => return r,
    };
    let Some(input) = input_path(&body) else {
        return error(StatusCode::BAD_REQUEST, "入力ファイルが存在しません");
    };
    let opts = TrimOptions {
        start_sec: f64_field(&body, "start_sec"),
        end_sec: f64_field(&body, "end_sec"),
        auto_trim_silence: body.get("auto_trim_silence").and_then(|v| v.as_bool()).unwrap_or(false),
        threshold_db: f64_field(&body, "threshold_db").unwrap_or(-42.0),
        fade_ms: f64_field(&body, "fade_ms").map(|v| v as i64).unwrap_or(15),
    };
    let result = tokio::task::spawn_blocking(move || -> Result<Value, (StatusCode, String)> {
        let server = |e: String| (StatusCode::INTERNAL_SERVER_ERROR, e);
        let pcm = read_pcm(&input).map_err(server)?;
        let trimmed = trim(&pcm, &opts);
        let out = output_path(&body, "trimmed").map_err(server)?;
        write_pcm(&out, &trimmed).map_err(server)?;
        let duration = trimmed.frames() as f64 / trimmed.spec.sample_rate.max(1) as f64;
        Ok(json!({
            "status": "success",
            "output_path": display_path(&out),
            "duration_sec": (duration * 1000.0).round() / 1000.0,
        }))
    })
    .await;
    respond(result)
}

pub async fn normalize_handler(raw: axum::body::Bytes) -> Response {
    let body = match parse_body(&raw) {
        Ok(b) => b,
        Err(r) => return r,
    };
    let Some(input) = input_path(&body) else {
        return error(StatusCode::BAD_REQUEST, "入力ファイルが存在しません");
    };
    let target_db = f64_field(&body, "target_db").unwrap_or(-0.5);
    let result = tokio::task::spawn_blocking(move || -> Result<Value, (StatusCode, String)> {
        let server = |e: String| (StatusCode::INTERNAL_SERVER_ERROR, e);
        let pcm = read_pcm(&input).map_err(server)?;
        let out = output_path(&body, "normalized").map_err(server)?;
        write_pcm(&out, &normalize(&pcm, target_db)).map_err(server)?;
        Ok(json!({"status": "success", "output_path": display_path(&out), "target_db": target_db}))
    })
    .await;
    respond(result)
}

fn respond(result: Result<Result<Value, (StatusCode, String)>, tokio::task::JoinError>) -> Response {
    match result {
        Ok(Ok(body)) => Json(body).into_response(),
        Ok(Err((status, e))) => error(status, e),
        Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mono16(rate: u32, samples: Vec<i32>) -> Pcm {
        Pcm {
            spec: hound::WavSpec { channels: 1, sample_rate: rate, bits_per_sample: 16, sample_format: hound::SampleFormat::Int },
            samples,
        }
    }

    #[test]
    fn merge_inserts_silence_between_clips_only() {
        let merged = merge(&[mono16(1000, vec![1, 2]), mono16(1000, vec![3])], 3).unwrap();
        assert_eq!(merged.samples, vec![1, 2, 0, 0, 0, 3]);
        assert_eq!(merge(&[mono16(1000, vec![1]), mono16(1000, vec![2])], 0).unwrap().samples, vec![1, 2]);
    }

    #[test]
    fn merge_refuses_mixed_formats_instead_of_corrupting_audio() {
        assert!(merge(&[mono16(48000, vec![1]), mono16(24000, vec![1])], 150).is_err());
    }

    #[test]
    fn merge_rebuilds_silence_rows_in_the_speech_format() {
        // 0.5 s of 24 kHz silence (a silence row) first, then 48 kHz speech
        let merged = merge(&[mono16(24000, vec![0; 12000]), mono16(48000, vec![5, 6])], 0).unwrap();
        assert_eq!(merged.spec.sample_rate, 48000);
        assert_eq!(merged.samples.len(), 24000 + 2);
        assert_eq!(&merged.samples[24000..], &[5, 6]);
    }

    #[test]
    fn trim_cuts_range_and_auto_trims_silence_with_padding() {
        let mut s = vec![0; 1000];
        s[400] = 10000;
        s[500] = -10000;
        let pcm = mono16(1000, s);
        let opts = TrimOptions { start_sec: None, end_sec: None, auto_trim_silence: true, threshold_db: -42.0, fade_ms: 0 };
        // 50 ms padding = 50 frames at 1 kHz on both sides of the loud region
        let out = trim(&pcm, &opts);
        assert_eq!(out.samples.len(), 550 - 350);
        assert_eq!(out.samples[50], 10000);

        let ranged = trim(&pcm, &TrimOptions { start_sec: Some(0.1), end_sec: Some(0.3), auto_trim_silence: false, ..opts.clone() });
        assert_eq!(ranged.samples.len(), 200);
        // Empty selection falls back to 0.5 s from the start point
        let empty = trim(&pcm, &TrimOptions { start_sec: Some(0.9), end_sec: Some(0.1), auto_trim_silence: false, ..opts });
        assert_eq!(empty.samples.len(), 100);
    }

    #[test]
    fn trim_fades_in_and_out() {
        let pcm = mono16(1000, vec![10000; 100]);
        let out = trim(&pcm, &TrimOptions { start_sec: None, end_sec: None, auto_trim_silence: false, threshold_db: -42.0, fade_ms: 10 });
        assert_eq!(out.samples[0], 0);
        assert_eq!(*out.samples.last().unwrap(), 0);
        assert_eq!(out.samples[50], 10000);
        assert!(out.samples[5] > 0 && out.samples[5] < 10000);
    }

    #[test]
    fn normalize_scales_peak_to_target() {
        let out = normalize(&mono16(1000, vec![1000, -2000, 500]), 0.0);
        // target capped at 0.999 of full scale
        assert_eq!(out.samples[1], -32734);
        assert_eq!(out.samples[0], 16367);
        assert_eq!(normalize(&mono16(1000, vec![0, 0]), -0.5).samples, vec![0, 0]);
    }

    #[test]
    fn wav_roundtrip_keeps_format() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.wav");
        let pcm = Pcm {
            spec: hound::WavSpec { channels: 2, sample_rate: 24000, bits_per_sample: 16, sample_format: hound::SampleFormat::Int },
            samples: vec![1, -1, 32767, -32768],
        };
        write_pcm(&p, &pcm).unwrap();
        assert_eq!(read_pcm(&p).unwrap(), pcm);
    }

    #[tokio::test]
    async fn handlers_accept_json_without_content_type_and_keep_response_shape() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("in.wav");
        write_pcm(&src, &mono16(1000, vec![100, -400, 200])).unwrap();
        let out = dir.path().join("nested").join("out.wav");
        let body = json!({"path": src, "output_path": out, "target_db": -6.0}).to_string();

        let res = normalize_handler(axum::body::Bytes::from(body)).await;
        assert_eq!(res.status(), StatusCode::OK);
        let json: Value = serde_json::from_slice(&http_body_util::BodyExt::collect(res.into_body()).await.unwrap().to_bytes()).unwrap();
        assert_eq!(json["status"], "success");
        assert_eq!(json["target_db"], -6.0);
        assert_eq!(read_pcm(&out).unwrap().samples.len(), 3);

        let missing = trim_handler(axum::body::Bytes::from(r#"{"path": "C:/no/such.wav"}"#)).await;
        assert_eq!(missing.status(), StatusCode::BAD_REQUEST);
        let invalid = merge_handler(axum::body::Bytes::from("not json")).await;
        assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);
    }

    /// Compares against outputs of the Python handlers on the same inputs. Generate them with
    /// `python tools/wav_parity_fixtures.py <dir>`, then run
    /// `WAV_PARITY_DIR=<dir> cargo test wav_parity -- --ignored`.
    #[test]
    #[ignore]
    fn wav_parity_with_python() {
        let dir = PathBuf::from(std::env::var("WAV_PARITY_DIR").expect("set WAV_PARITY_DIR"));
        let cases: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("cases.json")).unwrap()).unwrap();
        for case in cases.as_array().unwrap() {
            let op = case["op"].as_str().unwrap();
            let params = &case["params"];
            let expected = read_pcm(Path::new(case["python_output"].as_str().unwrap())).unwrap();
            let actual = match op {
                "merge" => {
                    let clips: Vec<Pcm> = params["paths"].as_array().unwrap().iter().map(|p| read_pcm(Path::new(p.as_str().unwrap())).unwrap()).collect();
                    merge(&clips, params["silence_ms"].as_i64().unwrap_or(150)).unwrap()
                }
                "trim" => trim(
                    &read_pcm(Path::new(params["path"].as_str().unwrap())).unwrap(),
                    &TrimOptions {
                        start_sec: params["start_sec"].as_f64(),
                        end_sec: params["end_sec"].as_f64(),
                        auto_trim_silence: params["auto_trim_silence"].as_bool().unwrap_or(false),
                        threshold_db: params["threshold_db"].as_f64().unwrap_or(-42.0),
                        fade_ms: params["fade_ms"].as_i64().unwrap_or(15),
                    },
                ),
                "normalize" => normalize(&read_pcm(Path::new(params["path"].as_str().unwrap())).unwrap(), params["target_db"].as_f64().unwrap_or(-0.5)),
                _ => panic!("unknown op {}", op),
            };
            assert_eq!(actual.spec, expected.spec, "{}: format", case["name"]);
            assert_eq!(actual.samples.len(), expected.samples.len(), "{}: length", case["name"]);
            let max_diff = actual.samples.iter().zip(&expected.samples).map(|(a, b)| (*a as i64 - *b as i64).abs()).max().unwrap_or(0);
            println!("{}: {} samples, max diff {}", case["name"], actual.samples.len(), max_diff);
            assert!(max_diff <= 1, "{}: max sample diff {}", case["name"], max_diff);
        }
    }
}
