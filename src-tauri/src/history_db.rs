//! SQLite-backed persistence for generation history.
//!
//! All executed generations are stored in `%APPDATA%/irodori-gui/history.db`
//! (same directory as config.json), so results survive tab switches and app restarts.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerationRecord {
    pub id: String,
    pub timestamp: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub caption: Option<String>,
    pub mode: String,
    pub path: String,
    #[serde(default)]
    pub params_json: String,
}

pub struct HistoryDb {
    conn: Arc<Mutex<Connection>>,
}

impl HistoryDb {
    fn db_path() -> PathBuf {
        let app_dir = std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("irodori-gui");
        let _ = fs::create_dir_all(&app_dir);
        app_dir.join("history.db")
    }

    pub fn new() -> Self {
        let path = Self::db_path();
        let conn = Connection::open(&path).expect("failed to open history.db");
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS generations (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                text TEXT NOT NULL,
                caption TEXT,
                mode TEXT NOT NULL,
                path TEXT NOT NULL,
                params_json TEXT NOT NULL DEFAULT ''
            );",
        )
        .expect("failed to create generations table");
        Self {
            conn: Arc::new(Mutex::new(conn)),
        }
    }

    pub fn insert(&self, records: &[GenerationRecord]) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        for record in records {
            conn.execute(
                "INSERT OR REPLACE INTO generations
                 (id, timestamp, text, caption, mode, path, params_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    record.id,
                    record.timestamp,
                    record.text,
                    record.caption,
                    record.mode,
                    record.path,
                    record.params_json,
                ],
            )
            .map_err(|e| format!("Failed to insert generation: {}", e))?;
        }
        Ok(())
    }

    pub fn list(&self, limit: Option<i64>) -> Result<Vec<GenerationRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let query = match limit {
            Some(n) => format!(
                "SELECT id, timestamp, text, caption, mode, path, params_json
                 FROM generations ORDER BY rowid DESC LIMIT {}",
                n
            ),
            None => {
                "SELECT id, timestamp, text, caption, mode, path, params_json
                 FROM generations ORDER BY rowid DESC".to_string()
            }
        };
        let mut stmt = conn.prepare(&query).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(GenerationRecord {
                    id: row.get(0)?,
                    timestamp: row.get(1)?,
                    text: row.get(2)?,
                    caption: row.get(3)?,
                    mode: row.get(4)?,
                    path: row.get(5)?,
                    params_json: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn delete(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM generations WHERE id = ?1", params![id])
            .map_err(|e| format!("Failed to delete generation: {}", e))?;
        Ok(())
    }

    pub fn clear(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM generations", [])
            .map_err(|e| format!("Failed to clear generations: {}", e))?;
        Ok(())
    }
}

impl Default for HistoryDb {
    fn default() -> Self {
        Self::new()
    }
}