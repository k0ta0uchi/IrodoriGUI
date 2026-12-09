//! Rust-native MCP (Model Context Protocol) JSON-RPC 2.0 server over stdio.
//! Replaces `python_backend/mcp_server.py` and talks to the IrodoriGUI local HTTP API (`50021`).

use serde_json::{json, Value};
use std::path::PathBuf;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::history_db::HistoryDb;
use crate::state_store::StateStore;

pub fn default_bridge_url() -> String {
    std::env::var("IRODORI_BRIDGE_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "http://127.0.0.1:50021".to_string())
}

fn jsonrpc_ok(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result,
    })
}

fn jsonrpc_err(id: Value, code: i64, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message,
        }
    })
}

async fn call_bridge_api(
    client: &reqwest::Client,
    bridge_url: &str,
    path: &str,
    method: reqwest::Method,
    body: Option<Value>,
) -> Result<Value, String> {
    let url = format!("{}{}", bridge_url.trim_end_matches('/'), path);
    let mut req = client.request(method, &url);
    if let Some(data) = body {
        req = req.json(&data);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("IrodoriGUI API への接続に失敗しました ({}): {}", url, e))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    let parsed: Value = serde_json::from_str(&text).unwrap_or_else(|_| json!({ "raw": text }));
    if !status.is_success() {
        let msg = parsed
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("API error");
        return Err(format!("HTTP {}: {}", status.as_u16(), msg));
    }
    Ok(parsed)
}

pub fn split_japanese_text(text: &str, max_chars: usize) -> Vec<String> {
    let max_chars = max_chars.max(10);
    let mut sentences: Vec<String> = Vec::new();
    let mut current = String::new();

    for ch in text.chars() {
        if ch == '\n' {
            let trimmed = current.trim();
            if !trimmed.is_empty() {
                sentences.push(trimmed.to_string());
            }
            current.clear();
            continue;
        }
        current.push(ch);
        if matches!(ch, '。' | '！' | '？' | '!' | '?') {
            let trimmed = current.trim();
            if !trimmed.is_empty() {
                sentences.push(trimmed.to_string());
            }
            current.clear();
        }
    }
    let rest = current.trim();
    if !rest.is_empty() {
        sentences.push(rest.to_string());
    }

    let mut chunks: Vec<String> = Vec::new();
    let mut buf = String::new();
    for s in sentences {
        if !buf.is_empty() && buf.chars().count() + s.chars().count() > max_chars {
            chunks.push(buf);
            buf = s;
        } else {
            buf.push_str(&s);
        }
    }
    if !buf.is_empty() {
        chunks.push(buf);
    }
    chunks
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "generate_speech",
            "description": "Synthesize Japanese speech using speech.cpp (Irodori-TTS). Supports character selection, acting instructions, v5 voice_caption, emotion tags, and continuing speech.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "text": { "type": "string", "description": "Text to synthesize" },
                    "character_id": { "type": "string", "description": "Character ID" },
                    "speaker_id": { "type": "integer", "description": "Speaker ID" },
                    "caption": { "type": "string", "description": "Acting/style instructions" },
                    "voice_caption": { "type": "string", "description": "v5 voice description (only when no reference voice is used)" },
                    "original_audio": { "type": "string", "description": "v5 continuing speech: previous WAV path or base64" },
                    "original_text": { "type": "string", "description": "v5 continuing speech: text of original_audio" },
                    "cfg_scale_tag": { "type": "number", "description": "v5 tag CFG scale (default 5.0)" },
                    "duration_scale": { "type": "number", "description": "Duration multiplier" },
                    "speed": { "type": "number", "description": "Speech speed multiplier (0.25-4.0)" },
                    "steps": { "type": "integer", "description": "Sampling steps" },
                    "seed": { "type": "integer", "description": "Random seed" }
                },
                "required": ["text"]
            }
        },
        {
            "name": "get_server_status",
            "description": "Get IrodoriGUI server status, active speech.cpp model, and native RAM/VRAM usage.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "list_characters",
            "description": "List all registered characters and speaker IDs.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "get_character",
            "description": "Get a single character by character_id, speaker_id, or name.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "character_id": { "type": "string" },
                    "speaker_id": { "type": "integer" },
                    "name": { "type": "string" }
                }
            }
        },
        {
            "name": "save_character",
            "description": "Create or update a character preset and sync with IrodoriGUI.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string" },
                    "speaker_id": { "type": "integer" },
                    "name": { "type": "string", "description": "Display name of the character" },
                    "caption": { "type": "string" },
                    "ref_wavs": { "type": "array", "items": { "type": "string" } }
                },
                "required": ["name"]
            }
        },
        {
            "name": "list_models",
            "description": "List available speech.cpp catalog models and local GGUF files in models/speech_cpp.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "list_history",
            "description": "List recent generation records from history.db.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "limit": { "type": "integer", "default": 20 },
                    "search": { "type": "string" },
                    "favorite_only": { "type": "boolean" }
                }
            }
        },
        {
            "name": "trim_audio",
            "description": "Trim a WAV file by time range or auto-trim silence.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source_path": { "type": "string" },
                    "start_sec": { "type": "number" },
                    "end_sec": { "type": "number" },
                    "auto_trim": { "type": "boolean" },
                    "threshold_db": { "type": "number" }
                },
                "required": ["source_path"]
            }
        },
        {
            "name": "merge_audios",
            "description": "Merge multiple WAV files sequentially with optional silence gaps.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "paths": { "type": "array", "items": { "type": "string" } },
                    "silence_ms": { "type": "integer", "default": 300 },
                    "output_path": { "type": "string" }
                },
                "required": ["paths"]
            }
        },
        {
            "name": "normalize_audio",
            "description": "Normalize peak loudness of a WAV file.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source_path": { "type": "string" },
                    "target_db": { "type": "number", "default": -1.0 }
                },
                "required": ["source_path"]
            }
        },
        {
            "name": "get_settings",
            "description": "Get current speech.cpp backend settings.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "update_settings",
            "description": "Merge and sync settings keys to IrodoriGUI.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "settings": { "type": "object" }
                },
                "required": ["settings"]
            }
        },
        {
            "name": "get_system_logs",
            "description": "Fetch buffered backend logs.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "limit": { "type": "integer", "default": 50 },
                    "level": { "type": "string" }
                }
            }
        },
        {
            "name": "split_text",
            "description": "Split Japanese script text into sentence-aligned chunks.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "text": { "type": "string" },
                    "max_chars": { "type": "integer", "default": 120 }
                },
                "required": ["text"]
            }
        },
        {
            "name": "batch_direct_dialogue",
            "description": "Synthesize multiple dialogue lines sequentially and optionally merge them into one WAV.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "lines": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "text": { "type": "string" },
                                "character_id": { "type": "string" },
                                "speaker_id": { "type": "integer" },
                                "caption": { "type": "string" },
                                "voice_caption": { "type": "string" },
                                "duration_scale": { "type": "number" }
                            },
                            "required": ["text"]
                        }
                    },
                    "silence_ms": { "type": "integer", "default": 250 },
                    "merge": { "type": "boolean", "default": true }
                },
                "required": ["lines"]
            }
        }
    ])
}

async fn execute_tool(
    name: &str,
    args: &Value,
    bridge_url: &str,
    client: &reqwest::Client,
) -> Result<Value, String> {
    match name {
        "generate_speech" => {
            call_bridge_api(client, bridge_url, "/api/generate", reqwest::Method::POST, Some(args.clone())).await
        }
        "get_server_status" => {
            let status = call_bridge_api(client, bridge_url, "/api/status", reqwest::Method::GET, None).await?;
            let stats = call_bridge_api(client, bridge_url, "/api/system_stats", reqwest::Method::GET, None).await?;
            Ok(json!({ "server": status, "system_stats": stats }))
        }
        "list_characters" => {
            let speakers = call_bridge_api(client, bridge_url, "/speakers", reqwest::Method::GET, None).await?;
            let store = StateStore::new();
            Ok(json!({ "speakers": speakers, "characters": store.get_characters() }))
        }
        "get_character" => {
            let store = StateStore::new();
            let chars = store.get_characters();
            let cid = args.get("character_id").and_then(|v| v.as_str());
            let sid = args.get("speaker_id").and_then(|v| v.as_i64()).map(|v| v as i32);
            let cname = args.get("name").and_then(|v| v.as_str());
            let found = chars.into_iter().find(|c| {
                cid.map(|id| c.id == id).unwrap_or(false)
                    || sid.map(|id| c.speaker_id == id).unwrap_or(false)
                    || cname.map(|n| c.name == n).unwrap_or(false)
            });
            match found {
                Some(c) => serde_json::to_value(c).map_err(|e| e.to_string()),
                None => Err("指定されたキャラクターが見つかりません".to_string()),
            }
        }
        "save_character" => {
            let char_name = args
                .get("name")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "name は必須です".to_string())?;
            let store = StateStore::new();
            let mut chars = store.get_characters();
            let next_sid = chars.iter().map(|c| c.speaker_id).max().unwrap_or(-1) + 1;
            let req_id = args.get("id").and_then(|v| v.as_str()).map(|s| s.to_string());
            let req_sid = args.get("speaker_id").and_then(|v| v.as_i64()).map(|v| v as i32);

            let ref_wavs: Vec<String> = args
                .get("ref_wavs")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|v| v.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let caption = args.get("caption").and_then(|v| v.as_str()).map(String::from);

            if let Some(existing) = chars.iter_mut().find(|c| {
                req_id.as_deref() == Some(c.id.as_str()) || req_sid == Some(c.speaker_id)
            }) {
                existing.name = char_name.to_string();
                if caption.is_some() {
                    existing.caption = caption;
                }
                if !ref_wavs.is_empty() {
                    existing.ref_wavs = ref_wavs;
                }
            } else {
                let id = req_id.unwrap_or_else(|| {
                    format!(
                        "char_{}",
                        std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_millis()
                    )
                });
                let new_char: crate::state_store::Character = serde_json::from_value(json!({
                    "id": id,
                    "speaker_id": req_sid.unwrap_or(next_sid),
                    "name": char_name,
                    "caption": caption,
                    "ref_wavs": ref_wavs,
                }))
                .map_err(|e| e.to_string())?;
                chars.push(new_char);
            }

            let payload = serde_json::to_value(&chars).map_err(|e| e.to_string())?;
            call_bridge_api(client, bridge_url, "/api/sync_characters", reqwest::Method::POST, Some(payload)).await
        }
        "list_models" => {
            call_bridge_api(client, bridge_url, "/api/models", reqwest::Method::GET, None).await
        }
        "list_history" => {
            let limit = args.get("limit").and_then(|v| v.as_i64()).unwrap_or(20);
            let search = args.get("search").and_then(|v| v.as_str()).map(|s| s.to_lowercase());
            let fav_only = args.get("favorite_only").and_then(|v| v.as_bool()).unwrap_or(false);
            let db = HistoryDb::new();
            let records = db.list(Some(limit.max(1)))?;
            let filtered: Vec<_> = records
                .into_iter()
                .filter(|r| !fav_only || r.is_favorite)
                .filter(|r| {
                    search
                        .as_ref()
                        .map(|q| r.text.to_lowercase().contains(q) || r.tags.to_lowercase().contains(q))
                        .unwrap_or(true)
                })
                .collect();
            serde_json::to_value(filtered).map_err(|e| e.to_string())
        }
        "trim_audio" => {
            call_bridge_api(client, bridge_url, "/api/trim_wav", reqwest::Method::POST, Some(args.clone())).await
        }
        "merge_audios" => {
            call_bridge_api(client, bridge_url, "/api/merge_wavs", reqwest::Method::POST, Some(args.clone())).await
        }
        "normalize_audio" => {
            call_bridge_api(client, bridge_url, "/api/normalize_wav", reqwest::Method::POST, Some(args.clone())).await
        }
        "get_settings" => {
            call_bridge_api(client, bridge_url, "/api/backend_status", reqwest::Method::GET, None).await
        }
        "update_settings" => {
            let payload = args.get("settings").cloned().unwrap_or_else(|| args.clone());
            call_bridge_api(client, bridge_url, "/api/sync_settings", reqwest::Method::POST, Some(payload)).await
        }
        "get_system_logs" => {
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(50) as usize;
            let level = args.get("level").and_then(|v| v.as_str());
            let res = call_bridge_api(client, bridge_url, "/api/logs", reqwest::Method::GET, None).await?;
            let logs = res
                .get("logs")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let filtered: Vec<Value> = logs
                .into_iter()
                .filter(|entry| {
                    level
                        .map(|lv| entry.get("level").and_then(|v| v.as_str()) == Some(lv))
                        .unwrap_or(true)
                })
                .collect();
            let start = filtered.len().saturating_sub(limit);
            Ok(json!({ "logs": &filtered[start..] }))
        }
        "split_text" => {
            let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
            let max_chars = args.get("max_chars").and_then(|v| v.as_u64()).unwrap_or(120) as usize;
            let chunks = split_japanese_text(text, max_chars);
            Ok(json!({ "chunks": chunks, "count": chunks.len() }))
        }
        "batch_direct_dialogue" => {
            let lines = args
                .get("lines")
                .and_then(|v| v.as_array())
                .ok_or_else(|| "lines array is required".to_string())?;
            let silence_ms = args.get("silence_ms").and_then(|v| v.as_i64()).unwrap_or(250);
            let merge = args.get("merge").and_then(|v| v.as_bool()).unwrap_or(true);

            let mut outputs: Vec<String> = Vec::new();
            let mut results: Vec<Value> = Vec::new();
            for line in lines {
                let res = call_bridge_api(client, bridge_url, "/api/generate", reqwest::Method::POST, Some(line.clone())).await?;
                if let Some(path) = res
                    .get("output_paths")
                    .and_then(|v| v.as_array())
                    .and_then(|a| a.first())
                    .and_then(|p| p.as_str())
                {
                    outputs.push(path.to_string());
                }
                results.push(res);
            }

            let merged = if merge && outputs.len() > 1 {
                let out_path = PathBuf::from(&outputs[0])
                    .parent()
                    .map(|p| p.join(format!("dialogue_merged_{}.wav", chrono_like_stamp())))
                    .unwrap_or_else(|| PathBuf::from("dialogue_merged.wav"));
                let merge_req = json!({
                    "paths": outputs,
                    "silence_ms": silence_ms,
                    "output_path": out_path.to_string_lossy(),
                });
                Some(call_bridge_api(client, bridge_url, "/api/merge_wavs", reqwest::Method::POST, Some(merge_req)).await?)
            } else {
                None
            };

            Ok(json!({
                "generated_count": results.len(),
                "output_paths": outputs,
                "merged": merged,
            }))
        }
        other => Err(format!("Unknown tool: {}", other)),
    }
}

fn chrono_like_stamp() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

pub async fn handle_jsonrpc_request(
    req: &Value,
    bridge_url: &str,
    client: &reqwest::Client,
) -> Option<Value> {
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let id = req.get("id").cloned();

    if method == "notifications/initialized" {
        return None;
    }

    let id = id?;

    let resp = match method {
        "initialize" => jsonrpc_ok(
            id,
            json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {
                    "tools": {},
                    "resources": {},
                    "prompts": {}
                },
                "serverInfo": {
                    "name": "irodori-tts-mcp",
                    "version": "0.2.0"
                }
            }),
        ),
        "ping" => jsonrpc_ok(id, json!({})),
        "tools/list" => jsonrpc_ok(id, json!({ "tools": tool_definitions() })),
        "tools/call" => {
            let params = req.get("params").unwrap_or(&Value::Null);
            let tool_name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").unwrap_or(&Value::Null);
            match execute_tool(tool_name, args, bridge_url, client).await {
                Ok(val) => jsonrpc_ok(
                    id,
                    json!({
                        "content": [{
                            "type": "text",
                            "text": serde_json::to_string_pretty(&val).unwrap_or_else(|_| val.to_string())
                        }],
                        "isError": false
                    }),
                ),
                Err(err) => jsonrpc_ok(
                    id,
                    json!({
                        "content": [{ "type": "text", "text": format!("Error: {}", err) }],
                        "isError": true
                    }),
                ),
            }
        }
        "resources/list" => jsonrpc_ok(
            id,
            json!({
                "resources": [
                    {
                        "uri": "irodori://characters",
                        "name": "Irodori Character Presets",
                        "mimeType": "application/json"
                    },
                    {
                        "uri": "irodori://system/stats",
                        "name": "Irodori System Statistics",
                        "mimeType": "application/json"
                    }
                ]
            }),
        ),
        "resources/read" => {
            let uri = req
                .get("params")
                .and_then(|p| p.get("uri"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let data_res = match uri {
                "irodori://characters" => {
                    call_bridge_api(client, bridge_url, "/speakers", reqwest::Method::GET, None).await
                }
                "irodori://system/stats" => {
                    call_bridge_api(client, bridge_url, "/api/system_stats", reqwest::Method::GET, None).await
                }
                _ => Err(format!("Unknown resource URI: {}", uri)),
            };
            match data_res {
                Ok(val) => jsonrpc_ok(
                    id,
                    json!({
                        "contents": [{
                            "uri": uri,
                            "mimeType": "application/json",
                            "text": serde_json::to_string_pretty(&val).unwrap_or_default()
                        }]
                    }),
                ),
                Err(err) => jsonrpc_err(id, -32602, &err),
            }
        }
        "prompts/list" => jsonrpc_ok(
            id,
            json!({
                "prompts": [
                    {
                        "name": "acting_narration",
                        "description": "Generate expressive Japanese acting instructions and v5 tags for Irodori-TTS.",
                        "arguments": [
                            { "name": "text", "description": "Dialogue or narration text", "required": true },
                            { "name": "style", "description": "Tone: calm, emotional, energetic, cool", "required": false }
                        ]
                    }
                ]
            }),
        ),
        "prompts/get" => {
            let params = req.get("params").unwrap_or(&Value::Null);
            let prompt_name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            if prompt_name != "acting_narration" {
                return Some(jsonrpc_err(id, -32602, &format!("Unknown prompt: {}", prompt_name)));
            }
            let args = params.get("arguments").unwrap_or(&Value::Null);
            let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
            let style = args.get("style").and_then(|v| v.as_str()).unwrap_or("natural");
            let msg = format!(
                "Irodori-TTS (speech.cpp) 向けに、以下のテキストを「{}」スタイルで読み上げるための演技指示 (`caption`) と、必要に応じて v5 タグ（`[calm]`, `<whisper>...</whisper>` 等）を提案してください。\n\nテキスト: {}",
                style, text
            );
            jsonrpc_ok(
                id,
                json!({
                    "description": "Acting narration prompt for Irodori-TTS",
                    "messages": [{
                        "role": "user",
                        "content": { "type": "text", "text": msg }
                    }]
                }),
            )
        }
        _ => jsonrpc_err(id, -32601, &format!("Method not found: {}", method)),
    };

    Some(resp)
}

pub async fn run_stdio_server() {
    let bridge_url = default_bridge_url();
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .unwrap_or_default();

    let stdin = tokio::io::stdin();
    let mut stdout = tokio::io::stdout();
    let mut lines = BufReader::new(stdin).lines();

    while let Ok(Some(line)) = lines.next_line().await {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let resp = match serde_json::from_str::<Value>(trimmed) {
            Ok(req) => handle_jsonrpc_request(&req, &bridge_url, &client).await,
            Err(e) => Some(jsonrpc_err(Value::Null, -32700, &format!("Parse error: {}", e))),
        };
        if let Some(payload) = resp {
            let mut out = serde_json::to_string(&payload).unwrap_or_default();
            out.push('\n');
            let _ = stdout.write_all(out.as_bytes()).await;
            let _ = stdout.flush().await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn initialize_returns_server_info() {
        let client = reqwest::Client::new();
        let req = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} });
        let resp = handle_jsonrpc_request(&req, "http://127.0.0.1:50021", &client)
            .await
            .unwrap();
        assert_eq!(resp["id"], 1);
        assert_eq!(resp["result"]["serverInfo"]["name"], "irodori-tts-mcp");
        assert_eq!(resp["result"]["protocolVersion"], "2024-11-05");
    }

    #[tokio::test]
    async fn tools_list_contains_15_tools_without_preload_model() {
        let client = reqwest::Client::new();
        let req = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" });
        let resp = handle_jsonrpc_request(&req, "http://127.0.0.1:50021", &client)
            .await
            .unwrap();
        let tools = resp["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 15);
        assert!(!tools.iter().any(|t| t["name"] == "preload_model"));
        assert!(tools.iter().any(|t| t["name"] == "generate_speech"));
        assert!(tools.iter().any(|t| t["name"] == "list_models"));
    }

    #[test]
    fn split_text_splits_japanese_sentences() {
        let chunks = split_japanese_text("こんにちは。今日は良い天気ですね！散歩しましょう。", 20);
        assert_eq!(chunks.len(), 2);
        assert_eq!(chunks[0], "こんにちは。今日は良い天気ですね！");
        assert_eq!(chunks[1], "散歩しましょう。");
    }

    #[tokio::test]
    async fn prompts_list_and_get_work() {
        let client = reqwest::Client::new();
        let list_req = json!({ "jsonrpc": "2.0", "id": 3, "method": "prompts/list" });
        let list_resp = handle_jsonrpc_request(&list_req, "http://127.0.0.1:50021", &client)
            .await
            .unwrap();
        assert_eq!(list_resp["result"]["prompts"][0]["name"], "acting_narration");

        let get_req = json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "prompts/get",
            "params": { "name": "acting_narration", "arguments": { "text": "おはよう", "style": "calm" } }
        });
        let get_resp = handle_jsonrpc_request(&get_req, "http://127.0.0.1:50021", &client)
            .await
            .unwrap();
        assert!(get_resp["result"]["messages"][0]["content"]["text"]
            .as_str()
            .unwrap()
            .contains("おはよう"));
    }

    #[tokio::test]
    async fn unknown_method_returns_method_not_found() {
        let client = reqwest::Client::new();
        let req = json!({ "jsonrpc": "2.0", "id": 5, "method": "unknown/foo" });
        let resp = handle_jsonrpc_request(&req, "http://127.0.0.1:50021", &client)
            .await
            .unwrap();
        assert_eq!(resp["error"]["code"], -32601);
    }
}
