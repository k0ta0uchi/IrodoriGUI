use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Character {
    pub id: String,
    #[serde(default)]
    pub speaker_id: i32,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub prompt: Option<String>,
    #[serde(default)]
    pub caption: Option<String>,
    #[serde(default)]
    pub ref_wavs: Vec<String>,
    #[serde(default)]
    pub speaker_embed: Option<String>,
    #[serde(default)]
    pub speaker_uuid: Option<String>,
    /// Fields not modeled above (e.g. `lora_adapter`) are kept verbatim so that
    /// saving through Rust never drops data the frontend or the PyTorch worker relies on.
    #[serde(flatten)]
    pub extra: serde_json::Map<String, Value>,
}

pub fn get_or_create_speaker_uuid(c: &Character) -> String {
    if let Some(ref u) = c.speaker_uuid {
        if !u.trim().is_empty() {
            return u.clone();
        }
    }
    let name_str = format!("irodori-spk-{}", c.speaker_id);
    uuid::Uuid::new_v5(&uuid::Uuid::NAMESPACE_DNS, name_str.as_bytes()).to_string()
}

pub struct StateStore {
    characters: RwLock<Vec<Character>>,
    settings: RwLock<Value>,
    characters_path: PathBuf,
    settings_path: PathBuf,
}

impl StateStore {
    pub fn new() -> Arc<Self> {
        let app_dir = std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("irodori-gui");
        Self::with_dir(app_dir)
    }

    /// Store backed by `characters.json` / `settings.json` in `app_dir`.
    pub fn with_dir(app_dir: PathBuf) -> Arc<Self> {
        let _ = fs::create_dir_all(&app_dir);

        let characters_path = app_dir.join("characters.json");
        let settings_path = app_dir.join("settings.json");

        // Load existing characters or default empty
        let initial_characters: Vec<Character> = if characters_path.exists() {
            fs::read_to_string(&characters_path)
                .ok()
                .and_then(|data| serde_json::from_str(&data).ok())
                .unwrap_or_default()
        } else {
            Vec::new()
        };

        // Load existing settings or default empty JSON object
        let initial_settings: Value = if settings_path.exists() {
            fs::read_to_string(&settings_path)
                .ok()
                .and_then(|data| serde_json::from_str(&data).ok())
                .unwrap_or_else(|| serde_json::json!({}))
        } else {
            serde_json::json!({})
        };

        Arc::new(Self {
            characters: RwLock::new(initial_characters),
            settings: RwLock::new(initial_settings),
            characters_path,
            settings_path,
        })
    }

    pub fn get_characters(&self) -> Vec<Character> {
        self.characters.read().clone()
    }

    pub fn save_characters(&self, new_chars: Vec<Character>, python_port: Option<u16>) -> Result<(), String> {
        let json_str = serde_json::to_string_pretty(&new_chars)
            .map_err(|e| format!("JSON serialization error: {}", e))?;
        fs::write(&self.characters_path, &json_str)
            .map_err(|e| format!("Failed to write characters file: {}", e))?;

        *self.characters.write() = new_chars.clone();

        // Forward to Python worker in background if running (for PyTorch backend fallback)
        if let Some(port) = python_port {
            let client = reqwest::Client::new();
            let url = format!("http://127.0.0.1:{}/api/sync_characters", port);
            tauri::async_runtime::spawn(async move {
                let _ = client
                    .post(&url)
                    .json(&new_chars)
                    .timeout(std::time::Duration::from_secs(3))
                    .send()
                    .await;
            });
        }

        Ok(())
    }

    pub fn get_settings(&self) -> Value {
        self.settings.read().clone()
    }

    pub fn save_settings(&self, new_settings: Value, python_port: Option<u16>) -> Result<(), String> {
        let json_str = serde_json::to_string_pretty(&new_settings)
            .map_err(|e| format!("JSON serialization error: {}", e))?;
        fs::write(&self.settings_path, &json_str)
            .map_err(|e| format!("Failed to write settings file: {}", e))?;

        *self.settings.write() = new_settings.clone();

        // Forward to Python worker in background if running
        if let Some(port) = python_port {
            let client = reqwest::Client::new();
            let url = format!("http://127.0.0.1:{}/api/sync_settings", port);
            tauri::async_runtime::spawn(async move {
                let _ = client
                    .post(&url)
                    .json(&new_settings)
                    .timeout(std::time::Duration::from_secs(3))
                    .send()
                    .await;
            });
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn character_roundtrip_preserves_unmodeled_fields() {
        let input = serde_json::json!([{
            "id": "c1",
            "speaker_id": 3,
            "speaker_uuid": "",
            "name": "LoRA キャラ",
            "ref_wavs": ["a.wav"],
            "speaker_embed": "",
            "lora_adapter": "C:/lora/adapter.safetensors",
            "caption": "明るく",
            "future_field": {"nested": [1, 2]}
        }]);

        let chars: Vec<Character> = serde_json::from_value(input.clone()).unwrap();
        let output = serde_json::to_value(&chars).unwrap();

        assert_eq!(output[0]["lora_adapter"], "C:/lora/adapter.safetensors");
        assert_eq!(output[0]["future_field"], input[0]["future_field"]);
        assert_eq!(output[0]["speaker_id"], 3);
        assert_eq!(output[0]["caption"], "明るく");
    }

    #[test]
    fn character_without_speaker_id_does_not_reject_the_whole_list() {
        let input = serde_json::json!([
            {"id": "legacy", "name": "旧データ"},
            {"id": "c2", "speaker_id": 5, "name": "通常"}
        ]);

        let chars: Vec<Character> = serde_json::from_value(input).unwrap();
        assert_eq!(chars.len(), 2);
        assert_eq!(chars[0].speaker_id, 0);
        assert_eq!(chars[1].speaker_id, 5);
    }
}
