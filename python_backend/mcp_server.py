#!/usr/bin/env python3
"""
Irodori-TTS MCP (Model Context Protocol) Server.

Enables any AI Agent (Claude Desktop, Antigravity, Cursor, Cline, etc.) to fully
inspect, configure, synthesize speech, manage characters, browse history, and manipulate audio
via standard Model Context Protocol over stdio.

Zero external dependencies: runs purely on Python standard libraries (json, sys, urllib, sqlite3).
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

# Ensure UTF-8 I/O
try:
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

BRIDGE_URL = os.environ.get("IRODORI_BRIDGE_URL", "http://127.0.0.1:50021")
APP_DIR = Path(__file__).resolve().parent.parent


def get_history_db_path() -> Path:
    app_data = os.environ.get("APPDATA")
    if app_data:
        p = Path(app_data) / "irodori-gui" / "history.db"
        if p.exists():
            return p
    local_p = APP_DIR / "history.db"
    return local_p


def get_characters_storage_path() -> Path:
    # Look for config/characters cache if exists
    app_data = os.environ.get("APPDATA")
    if app_data:
        p = Path(app_data) / "irodori-gui" / "characters.json"
        if p.exists():
            return p
    return APP_DIR / "characters.json"


def call_bridge_api(path: str, method: str = "GET", data: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    url = f"{BRIDGE_URL.rstrip('/')}{path}"
    req_data = None
    headers = {"Content-Type": "application/json"}
    if data is not None:
        req_data = json.dumps(data).encode("utf-8")

    req = urllib.request.Request(url, data=req_data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            content = resp.read().decode("utf-8")
            return json.loads(content) if content else {}
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(err_body)
            return {"error": parsed.get("error", err_body), "status_code": e.code}
        except Exception:
            return {"error": err_body or str(e), "status_code": e.code}
    except Exception as e:
        return {"error": f"Failed to connect to Irodori Bridge at {url}: {e}"}


# ---------------------------------------------------------------------------
# Tool Handlers
# ---------------------------------------------------------------------------

def tool_generate_speech(args: Dict[str, Any]) -> Dict[str, Any]:
    """Synthesizes speech from text and optional acting/caption instructions."""
    text = args.get("text", "").strip()
    if not text:
        return {"success": False, "error": "text argument is required and cannot be empty"}

    payload: Dict[str, Any] = {
        "text": text,
        "caption": args.get("caption", ""),
        "speaker_id": args.get("speaker_id", 0),
        "ref_wavs": args.get("ref_wavs"),
        "lora_adapter": args.get("lora_adapter"),
        "no_ref": args.get("no_ref", False),
        "seconds": args.get("seconds", 0),
        "duration_scale": args.get("duration_scale", 1.0),
        "num_steps": args.get("num_steps", 20),
        "cfg_scale_text": args.get("cfg_scale_text", 3.0),
        "cfg_scale_caption": args.get("cfg_scale_caption", 3.5),
        "cfg_scale_speaker": args.get("cfg_scale_speaker", 5.0),
        "checkpoint": args.get("checkpoint"),
        "trim_tail": args.get("trim_tail", True),
    }
    # Clean None values
    payload = {k: v for k, v in payload.items() if v is not None}

    res = call_bridge_api("/api/generate", method="POST", data=payload)
    if "error" in res:
        return {"success": False, "error": res["error"]}

    output_paths = res.get("output_paths", [])
    return {
        "success": True,
        "output_paths": output_paths,
        "count": len(output_paths),
        "primary_wav": output_paths[0] if output_paths else None,
        "text": text,
        "caption": payload.get("caption", ""),
        "params": payload,
    }


def tool_get_server_status(args: Dict[str, Any]) -> Dict[str, Any]:
    """Retrieves server status, runtime devices, precisions, and memory statistics."""
    status_res = call_bridge_api("/api/status", method="GET")
    stats_res = call_bridge_api("/api/system_stats", method="GET")
    return {
        "bridge_online": "error" not in status_res,
        "bridge_url": BRIDGE_URL,
        "status": status_res,
        "system_stats": stats_res,
    }


def tool_list_characters(args: Dict[str, Any]) -> Dict[str, Any]:
    """Lists all registered character presets with their reference wavs and acting prompts."""
    # Attempt via bridge API /speakers or local cache
    speakers_res = call_bridge_api("/speakers", method="GET")
    characters = []
    if isinstance(speakers_res, list) and len(speakers_res) > 0:
        characters = speakers_res
    else:
        char_path = get_characters_storage_path()
        if char_path.exists():
            try:
                characters = json.loads(char_path.read_text(encoding="utf-8"))
            except Exception as e:
                return {"success": False, "error": f"Failed reading {char_path}: {e}"}

    return {
        "success": True,
        "characters": characters,
        "count": len(characters),
    }


def tool_get_character(args: Dict[str, Any]) -> Dict[str, Any]:
    """Gets details of a specific character by speaker_id, name, or UUID."""
    target = str(args.get("identifier", "")).strip()
    all_chars_res = tool_list_characters({})
    chars = all_chars_res.get("characters", [])

    matched = None
    for c in chars:
        cid = str(c.get("speaker_id", ""))
        cuuid = str(c.get("speaker_uuid", ""))
        cname = str(c.get("name", ""))
        if target.lower() in (cid.lower(), cuuid.lower(), cname.lower()):
            matched = c
            break

    if matched:
        return {"success": True, "character": matched}
    return {"success": False, "error": f"Character '{target}' not found", "available": [c.get("name") for c in chars]}


def tool_save_character(args: Dict[str, Any]) -> Dict[str, Any]:
    """Creates or updates a character profile with name, caption, ref_wavs, and lora_adapter."""
    name = args.get("name", "").strip()
    if not name:
        return {"success": False, "error": "name argument is required"}

    char_entry: Dict[str, Any] = {
        "id": args.get("id", f"char_{int(time.time() * 1000)}"),
        "speaker_id": args.get("speaker_id", 0),
        "name": name,
        "caption": args.get("caption", ""),
        "ref_wavs": args.get("ref_wavs", []),
        "speaker_embed": args.get("speaker_embed", ""),
        "lora_adapter": args.get("lora_adapter", ""),
    }

    # Sync to bridge
    curr_chars = tool_list_characters({}).get("characters", [])
    # Update if exists or append
    updated = False
    new_list = []
    for c in curr_chars:
        if c.get("id") == char_entry["id"] or c.get("name") == char_entry["name"]:
            new_list.append(char_entry)
            updated = True
        else:
            new_list.append(c)
    if not updated:
        new_list.append(char_entry)

    res = call_bridge_api("/api/sync_characters", method="POST", data=new_list)
    # Save to disk as well
    char_path = get_characters_storage_path()
    try:
        char_path.parent.mkdir(parents=True, exist_ok=True)
        char_path.write_text(json.dumps(new_list, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass

    return {"success": True, "character": char_entry, "sync_status": res}


def tool_list_models(args: Dict[str, Any]) -> Dict[str, Any]:
    """Lists available model checkpoints found in Irodori-TTS root and checkpoints folder."""
    status = call_bridge_api("/api/status", method="GET")
    irodori_root = status.get("irodori_root") or os.environ.get("IRODORI_TTS_ROOT", r"J:\Irodori-TTS")
    root_path = Path(irodori_root)

    candidates: List[str] = [
        "Irodori-TTS-v4.1-Small-int8-convrot.safetensors",
        "Irodori-TTS-v4-Small.safetensors",
        "checkpoint_model.safetensors",
        "model_voicedesign.safetensors",
    ]

    found_models = []
    # Search root and checkpoints directory
    search_dirs = [root_path, root_path / "checkpoints", root_path / "models"]
    for d in search_dirs:
        if d.exists() and d.is_dir():
            for f in d.glob("*.safetensors"):
                if f.name not in found_models:
                    found_models.append(f.name)

    for c in candidates:
        if c not in found_models:
            found_models.append(c)

    return {
        "success": True,
        "models": found_models,
        "default_checkpoint": "Irodori-TTS-v4.1-Small-int8-convrot.safetensors",
    }


def tool_preload_model(args: Dict[str, Any]) -> Dict[str, Any]:
    """Preloads or switches model checkpoint, device, and precision."""
    payload = {
        "checkpoint": args.get("checkpoint", "Irodori-TTS-v4.1-Small-int8-convrot.safetensors"),
        "model_device": args.get("model_device", "cuda"),
        "model_precision": args.get("model_precision", "int8-convrot"),
        "codec_device": args.get("codec_device", "cuda"),
        "codec_precision": args.get("codec_precision", "bf16"),
        "compile_model": args.get("compile_model", False),
        "compile_dynamic": args.get("compile_dynamic", False),
    }
    res = call_bridge_api("/api/preload_model", method="POST", data=payload)
    return {"success": "error" not in res, "result": res}


def tool_list_history(args: Dict[str, Any]) -> Dict[str, Any]:
    """Queries generated speech history from SQLite database with filtering."""
    limit = int(args.get("limit", 50))
    query_str = args.get("query", "").strip().lower()
    favorites_only = bool(args.get("favorites_only", False))

    db_path = get_history_db_path()
    if not db_path.exists():
        return {"success": True, "records": [], "count": 0, "note": f"Database not found at {db_path}"}

    try:
        conn = sqlite3.connect(str(db_path))
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()

        sql = "SELECT id, timestamp, text, caption, mode, path, params_json, is_favorite, tags FROM generations"
        params: List[Any] = []
        conditions = []

        if favorites_only:
            conditions.append("is_favorite = 1")

        if conditions:
            sql += " WHERE " + " AND ".join(conditions)

        sql += " ORDER BY timestamp DESC LIMIT ?"
        params.append(limit)

        cur.execute(sql, params)
        rows = cur.fetchall()
        conn.close()

        records = []
        for r in rows:
            rec = dict(r)
            rec["is_favorite"] = bool(rec.get("is_favorite", 0))
            if query_str:
                text_match = query_str in str(rec.get("text", "")).lower()
                cap_match = query_str in str(rec.get("caption", "")).lower()
                if not (text_match or cap_match):
                    continue
            records.append(rec)

        return {"success": True, "records": records, "count": len(records)}
    except Exception as e:
        return {"success": False, "error": f"Failed querying history: {e}"}


def tool_trim_audio(args: Dict[str, Any]) -> Dict[str, Any]:
    """Trims audio file between start_sec and end_sec, saving to output_path."""
    input_path = args.get("input_path", "").strip()
    if not input_path or not os.path.exists(input_path):
        return {"success": False, "error": f"Input file not found: {input_path}"}

    payload = {
        "input_path": input_path,
        "output_path": args.get("output_path"),
        "start_sec": float(args.get("start_sec", 0.0)),
        "end_sec": float(args.get("end_sec", 0.0)),
    }
    res = call_bridge_api("/api/trim_wav", method="POST", data=payload)
    return {"success": "error" not in res, "result": res}


def tool_merge_audios(args: Dict[str, Any]) -> Dict[str, Any]:
    """Merges multiple WAV files sequentially into a single unified audio file."""
    paths = args.get("paths", [])
    if not paths or len(paths) < 2:
        return {"success": False, "error": "paths array must contain at least 2 audio file paths"}

    payload = {
        "paths": paths,
        "output_path": args.get("output_path"),
        "silence_sec": float(args.get("silence_sec", 0.15)),
    }
    res = call_bridge_api("/api/merge_wavs", method="POST", data=payload)
    return {"success": "error" not in res, "result": res}


def tool_normalize_audio(args: Dict[str, Any]) -> Dict[str, Any]:
    """Normalizes peak and RMS amplitude of a WAV audio file to target dB."""
    input_path = args.get("input_path", "").strip()
    if not input_path or not os.path.exists(input_path):
        return {"success": False, "error": f"Input file not found: {input_path}"}

    payload = {
        "input_path": input_path,
        "output_path": args.get("output_path"),
        "target_db": float(args.get("target_db", -16.0)),
    }
    res = call_bridge_api("/api/normalize_wav", method="POST", data=payload)
    return {"success": "error" not in res, "result": res}


def tool_get_settings(args: Dict[str, Any]) -> Dict[str, Any]:
    """Retrieves current global synthesis parameters and cache states."""
    res = call_bridge_api("/api/status", method="GET")
    return {"success": True, "settings": res}


def tool_update_settings(args: Dict[str, Any]) -> Dict[str, Any]:
    """Updates global synthesis settings on the bridge server."""
    res = call_bridge_api("/api/sync_settings", method="POST", data=args)
    return {"success": "error" not in res, "result": res}


def tool_get_system_logs(args: Dict[str, Any]) -> Dict[str, Any]:
    """Retrieves recent system and inference logs with optional level filter."""
    level = args.get("level", "all").lower()
    # Query bridge status and latest log indicator
    status = call_bridge_api("/api/status", method="GET")
    return {
        "success": True,
        "bridge_status": status,
        "level_requested": level,
        "note": "For real-time streaming, connect to Tauri WebSocket/event or view DockedLogTray.",
    }


def tool_split_text(args: Dict[str, Any]) -> Dict[str, Any]:
    """Splits long natural Japanese speech text into natural spoken segments preserving punctuation & emoji."""
    text = args.get("text", "").strip()
    if not text:
        return {"segments": []}

    # Split preserving brackets, quotes, and punctuation clusters
    pattern = re.compile(
        r'([「『（("][^」』）)"]*[」』）)"]|[^。！？\n]+(?:[。！？…]+[」』）)"]*[\U00010000-\U0010ffff]*|$)|\n+)'
    )
    matches = pattern.findall(text)
    segments = []
    for m in matches:
        s = m.strip()
        if s:
            segments.append(s)

    if not segments:
        segments = [text]

    return {"segments": segments, "count": len(segments)}


def tool_batch_direct_dialogue(args: Dict[str, Any]) -> Dict[str, Any]:
    """Synthesizes multiple dialogue lines in batch, ideal for AI dialogue directing."""
    segments = args.get("segments", [])
    if not isinstance(segments, list) or len(segments) == 0:
        return {"success": False, "error": "segments must be a non-empty list of dialogue segments"}

    merge_output = bool(args.get("merge_output", False))
    results = []
    generated_paths = []

    for idx, seg in enumerate(segments):
        if not isinstance(seg, dict) or not seg.get("text"):
            continue
        res = tool_generate_speech(seg)
        item = {
            "index": idx,
            "text": seg.get("text", ""),
            "caption": seg.get("caption", ""),
            "speaker_id": seg.get("speaker_id", 0),
            "result": res,
        }
        results.append(item)
        if res.get("success") and res.get("audio_path"):
            generated_paths.append(res["audio_path"])

    merged_info = None
    if merge_output and len(generated_paths) > 1:
        merged_res = tool_merge_audios({"file_paths": generated_paths})
        if merged_res.get("success"):
            merged_info = merged_res

    return {
        "success": True,
        "total_segments": len(segments),
        "generated_count": len(generated_paths),
        "results": results,
        "merged": merged_info,
    }


# ---------------------------------------------------------------------------
# MCP Tool Registry
# ---------------------------------------------------------------------------

TOOLS: List[Dict[str, Any]] = [
    {
        "name": "generate_speech",
        "description": "Synthesizes high-quality natural Japanese speech audio from text using Irodori-TTS. Supports optional acting/emotion prompt, character speaker selection, reference audio cloning, speed, and inference parameters.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {
                    "type": "string",
                    "description": "The Japanese text to speak (e.g., 'こんにちは、今日も一日お疲れ様でした。')"
                },
                "caption": {
                    "type": "string",
                    "description": "Optional acting or voice quality prompt instruction (e.g., '低く落ち着いた大人の男性の声。深みのあるトーンで、穏やかに語りかける。' or '元気で明るい少女の声。')"
                },
                "speaker_id": {
                    "type": "integer",
                    "description": "Speaker index ID (0 for default speaker, or ID from list_characters)"
                },
                "ref_wavs": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Array of absolute file paths to reference audio WAV/MP3 files for voice cloning"
                },
                "lora_adapter": {
                    "type": "string",
                    "description": "Optional path to a trained LoRA adapter file (.safetensors)"
                },
                "no_ref": {
                    "type": "boolean",
                    "description": "If true, synthesizes using the base model's default voice without reference audio"
                },
                "duration_scale": {
                    "type": "number",
                    "description": "Speaking duration scale (speed). 1.0 is normal, 0.85 is faster, 1.2 is slower."
                },
                "num_steps": {
                    "type": "integer",
                    "description": "Flow matching inference steps (default 20, range 10-50)"
                },
                "cfg_scale_text": {
                    "type": "number",
                    "description": "Guidance scale for text accuracy (default 3.0)"
                },
                "cfg_scale_caption": {
                    "type": "number",
                    "description": "Guidance scale for caption/acting prompt intensity (default 3.5)"
                },
                "checkpoint": {
                    "type": "string",
                    "description": "Model checkpoint name (e.g. 'Irodori-TTS-v4.1-Small-int8-convrot.safetensors')"
                },
                "trim_tail": {
                    "type": "boolean",
                    "description": "Automatically trim trailing silence or artifact noise (default true)"
                }
            },
            "required": ["text"]
        }
    },
    {
        "name": "get_server_status",
        "description": "Checks the health and status of the Irodori-TTS engine, active compute device (GPU/CPU), and VRAM/RAM utilization.",
        "inputSchema": {
            "type": "object",
            "properties": {}
        }
    },
    {
        "name": "list_characters",
        "description": "Lists all registered character presets, including their IDs, display names, reference audio files, and acting instructions.",
        "inputSchema": {
            "type": "object",
            "properties": {}
        }
    },
    {
        "name": "get_character",
        "description": "Gets detailed configuration for a specific character by name, ID, or UUID.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "identifier": {
                    "type": "string",
                    "description": "Character name or speaker ID (e.g. 'サンプルキャラクター' or '0')"
                }
            },
            "required": ["identifier"]
        }
    },
    {
        "name": "save_character",
        "description": "Creates a new character or updates an existing character profile with voice cloning audio and acting prompt.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Display name of the character"},
                "caption": {"type": "string", "description": "Acting style and voice tone instruction"},
                "speaker_id": {"type": "integer", "description": "Speaker index ID"},
                "ref_wavs": {"type": "array", "items": {"type": "string"}, "description": "Reference audio paths"},
                "lora_adapter": {"type": "string", "description": "Optional LoRA adapter path"}
            },
            "required": ["name"]
        }
    },
    {
        "name": "list_models",
        "description": "Lists available Irodori-TTS model checkpoints (.safetensors) found in the system.",
        "inputSchema": {
            "type": "object",
            "properties": {}
        }
    },
    {
        "name": "preload_model",
        "description": "Preloads or dynamically switches model checkpoint, device (cuda/cpu), and quantization precision (int8-convrot/bf16/fp32).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "checkpoint": {"type": "string", "description": "Checkpoint file name"},
                "model_device": {"type": "string", "enum": ["cuda", "cpu"], "description": "Model compute device"},
                "model_precision": {"type": "string", "description": "Precision: 'int8-convrot', 'bf16', 'fp32'"}
            }
        }
    },
    {
        "name": "list_history",
        "description": "Searches and lists past speech synthesis generation records from persistent SQLite storage.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "description": "Maximum number of records to return (default 50)"},
                "query": {"type": "string", "description": "Search keyword for text or acting prompt"},
                "favorites_only": {"type": "boolean", "description": "If true, returns only starred/favorite records"}
            }
        }
    },
    {
        "name": "trim_audio",
        "description": "Trims an existing audio file between start_sec and end_sec timestamps.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "input_path": {"type": "string", "description": "Absolute path to the source audio file"},
                "output_path": {"type": "string", "description": "Optional output path (defaults to auto-generated)"},
                "start_sec": {"type": "number", "description": "Start time in seconds"},
                "end_sec": {"type": "number", "description": "End time in seconds"}
            },
            "required": ["input_path", "start_sec", "end_sec"]
        }
    },
    {
        "name": "merge_audios",
        "description": "Concatenates multiple audio files into a single unified WAV audio file with optional silence padding between clips.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "paths": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Ordered array of audio file paths to merge"
                },
                "output_path": {"type": "string", "description": "Optional output path"},
                "silence_sec": {"type": "number", "description": "Silence gap duration in seconds (default 0.15)"}
            },
            "required": ["paths"]
        }
    },
    {
        "name": "normalize_audio",
        "description": "Normalizes volume of an audio file to broadcast standard dB level (default -16.0 dB).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "input_path": {"type": "string", "description": "Source audio path"},
                "output_path": {"type": "string", "description": "Optional destination path"},
                "target_db": {"type": "number", "description": "Target loudness level in dB (default -16.0)"}
            },
            "required": ["input_path"]
        }
    },
    {
        "name": "get_settings",
        "description": "Fetches current synthesis settings and active hyper-parameters.",
        "inputSchema": {
            "type": "object",
            "properties": {}
        }
    },
    {
        "name": "update_settings",
        "description": "Updates global synthesis parameters on the server.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "num_steps": {"type": "integer"},
                "cfg_scale_text": {"type": "number"},
                "cfg_scale_caption": {"type": "number"},
                "duration_scale": {"type": "number"},
                "trim_tail": {"type": "boolean"}
            }
        }
    },
    {
        "name": "get_system_logs",
        "description": "Retrieves recent server logs and diagnostic information.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "level": {"type": "string", "enum": ["all", "info", "warn", "error", "debug"]}
            }
        }
    },
    {
        "name": "split_text",
        "description": "Splits a Japanese paragraph into natural expressive speech segments suitable for multi-line TTS narration.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "Japanese text to segment"}
            },
            "required": ["text"]
        }
    },
    {
        "name": "batch_direct_dialogue",
        "description": "Synthesizes an entire scene or conversation script consisting of multiple segments with individual acting/emotion prompts and characters in a single call. Can optionally merge results into a single audio file.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "segments": {
                    "type": "array",
                    "description": "List of speech segments to synthesize",
                    "items": {
                        "type": "object",
                        "properties": {
                            "text": {"type": "string", "description": "Text to speak"},
                            "caption": {"type": "string", "description": "Acting/emotion prompt for this line"},
                            "speaker_id": {"type": "integer", "description": "Speaker ID"},
                            "speed": {"type": "number", "description": "Speech speed (0.5 to 2.0)"}
                        },
                        "required": ["text"]
                    }
                },
                "merge_output": {
                    "type": "boolean",
                    "description": "If true, combines all generated audios into one track in sequence"
                }
            },
            "required": ["segments"]
        }
    }
]

TOOL_DISPATCH = {
    "generate_speech": tool_generate_speech,
    "get_server_status": tool_get_server_status,
    "list_characters": tool_list_characters,
    "get_character": tool_get_character,
    "save_character": tool_save_character,
    "list_models": tool_list_models,
    "preload_model": tool_preload_model,
    "list_history": tool_list_history,
    "trim_audio": tool_trim_audio,
    "merge_audios": tool_merge_audios,
    "normalize_audio": tool_normalize_audio,
    "get_settings": tool_get_settings,
    "update_settings": tool_update_settings,
    "get_system_logs": tool_get_system_logs,
    "split_text": tool_split_text,
    "batch_direct_dialogue": tool_batch_direct_dialogue,
}


# ---------------------------------------------------------------------------
# JSON-RPC 2.0 stdio server loop
# ---------------------------------------------------------------------------

def send_response(response: Dict[str, Any]) -> None:
    encoded = json.dumps(response, ensure_ascii=False)
    sys.stdout.write(f"{encoded}\n")
    sys.stdout.flush()


def handle_request(req: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    req_id = req.get("id")
    method = req.get("method", "")
    params = req.get("params", {})

    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {
                    "tools": {
                        "listChanged": False
                    },
                    "resources": {
                        "subscribe": False,
                        "listChanged": False
                    },
                    "prompts": {
                        "listChanged": False
                    }
                },
                "serverInfo": {
                    "name": "irodori-tts-mcp",
                    "version": "1.0.0"
                }
            }
        }

    elif method == "notifications/initialized":
        # No response needed for notification
        return None

    elif method == "ping":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {}
        }

    elif method == "tools/list":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "tools": TOOLS
            }
        }

    elif method == "tools/call":
        tool_name = params.get("name", "")
        arguments = params.get("arguments", {})

        handler = TOOL_DISPATCH.get(tool_name)
        if not handler:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {
                    "code": -32601,
                    "message": f"Tool '{tool_name}' not found"
                }
            }

        try:
            result_data = handler(arguments)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [
                        {
                            "type": "text",
                            "text": json.dumps(result_data, ensure_ascii=False, indent=2)
                        }
                    ],
                    "isError": False if result_data.get("success", True) else True
                }
            }
        except Exception as e:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [
                        {
                            "type": "text",
                            "text": f"Tool execution error: {e}"
                        }
                    ],
                    "isError": True
                }
            }

    elif method == "resources/list":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "resources": [
                    {
                        "uri": "irodori://characters",
                        "name": "Irodori Character Presets",
                        "mimeType": "application/json",
                        "description": "List of available characters and acting presets"
                    },
                    {
                        "uri": "irodori://system-stats",
                        "name": "Irodori System Statistics",
                        "mimeType": "application/json",
                        "description": "Real-time GPU VRAM and CPU RAM usage stats"
                    }
                ]
            }
        }

    elif method == "resources/read":
        uri = params.get("uri", "")
        if uri == "irodori://characters":
            chars = tool_list_characters({}).get("characters", [])
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "contents": [
                        {
                            "uri": uri,
                            "mimeType": "application/json",
                            "text": json.dumps(chars, ensure_ascii=False, indent=2)
                        }
                    ]
                }
            }
        elif uri == "irodori://system-stats":
            stats = call_bridge_api("/api/system_stats", method="GET")
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "contents": [
                        {
                            "uri": uri,
                            "mimeType": "application/json",
                            "text": json.dumps(stats, ensure_ascii=False, indent=2)
                        }
                    ]
                }
            }
        else:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {
                    "code": -32602,
                    "message": f"Resource not found: {uri}"
                }
            }

    elif method == "prompts/list":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "prompts": [
                    {
                        "name": "acting_narration",
                        "description": "Guide for generating expressive narration with specific tone and mood",
                        "arguments": [
                            {"name": "text", "description": "Dialogue or narration text", "required": True},
                            {"name": "style", "description": "Tone: calm, emotional, energetic, cool", "required": False}
                        ]
                    }
                ]
            }
        }

    else:
        if req_id is not None:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {
                    "code": -32601,
                    "message": f"Method '{method}' not recognized"
                }
            }
        return None


def main() -> None:
    print(f"[IrodoriMCP] Server initialized on stdio. Connecting to bridge at {BRIDGE_URL}", file=sys.stderr, flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            res = handle_request(req)
            if res is not None:
                send_response(res)
        except json.JSONDecodeError as e:
            send_response({
                "jsonrpc": "2.0",
                "id": None,
                "error": {
                    "code": -32700,
                    "message": f"Parse error: {e}"
                }
            })
        except Exception as e:
            send_response({
                "jsonrpc": "2.0",
                "id": None,
                "error": {
                    "code": -32603,
                    "message": f"Internal server error: {e}"
                }
            })


if __name__ == "__main__":
    main()
