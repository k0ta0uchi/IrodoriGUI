#!/usr/bin/env python3
"""
Irodori-TTS Bridge Server for Tauri Desktop GUI
Acts as a Multi-threaded HTTP/JSON RPC server linking Tauri frontend/Rust to Irodori-TTS Python codebase.
Includes VOICEVOX Engine API compatibility endpoints (/speakers, /speaker_info, /audio_query, /synthesis, /version, /presets, /is_initialized_speaker, /engine_manifest).
Outputs strict 16-bit PCM Signed Integer RIFF WAV format for 100% compatibility with OneCome (わんコメ) & YMM4.
Includes System Stats API (/api/system_stats) for RAM & VRAM real-time gauges.
"""
from __future__ import annotations

import argparse
import base64
import ctypes
import json
import os
import shutil
import sys
import threading
import time
import traceback
import uuid
import wave

try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass
from http.server import BaseHTTPRequestHandler, HTTPServer
from socketserver import ThreadingMixIn
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

# Resolve App directory dynamically
APP_DIR = Path(__file__).resolve().parent.parent

def detect_irodori_root() -> str:
    env_val = os.environ.get("IRODORI_TTS_ROOT")
    if env_val and os.path.exists(env_val):
        return str(Path(env_val).resolve())
    for cand in [
        APP_DIR / "Irodori-TTS",
        APP_DIR / "python_backend" / "Irodori-TTS",
        APP_DIR.parent / "Irodori-TTS",
        Path("Irodori-TTS").resolve(),
        Path(r"J:\Irodori-TTS"),
    ]:
        if cand.exists():
            return str(cand.resolve())
    return str(APP_DIR)

IRODORI_ROOT = detect_irodori_root()
if os.path.exists(IRODORI_ROOT) and IRODORI_ROOT not in sys.path:
    sys.path.insert(0, IRODORI_ROOT)

try:
    import torch
    import torchaudio
    import numpy as np
    from irodori_tts.inference_runtime import (
        InferenceRuntime,
        RuntimeKey,
        SamplingRequest,
        SamplingResult,
        clear_cached_runtime,
        default_runtime_device,
        download_hf_checkpoint,
        get_cached_runtime,
        list_available_runtime_devices,
        list_available_runtime_precisions,
        save_wav,
    )
    from irodori_tts.speaker_inversion import is_speaker_inversion_safetensors_path

    # Defensive runtime patch for Irodori-TTS caption mask CFG bug
    try:
        import irodori_tts.rf as _irodori_rf
        import inspect
        _src = inspect.getsource(_irodori_rf.sample_euler_rf_cfg)
        if "and caption_mask_cond is not None" in _src:
            _old_chk = """    if caption_mask_cond is not None and bool(caption_mask_cond.all().item()):
        caption_mask_cond = None"""
            _new_chk = """    has_caption_tokens = bool(caption_mask_cond is not None and caption_mask_cond.any().item())
    if caption_mask_cond is not None and bool(caption_mask_cond.all().item()):
        caption_mask_cond = None"""
            _old_cfg = """    has_caption_cfg = (
        model.cfg.use_caption_condition
        and cfg_scale_caption > 0
        and caption_mask_cond is not None
        and bool(caption_mask_cond.any().item())
    )"""
            _new_cfg = """    has_caption_cfg = (
        model.cfg.use_caption_condition
        and cfg_scale_caption > 0
        and has_caption_tokens
    )"""
            if _old_chk in _src and _old_cfg in _src:
                _fixed_src = _src.replace(_old_chk, _new_chk).replace(_old_cfg, _new_cfg)
                _ld = {}
                exec(_fixed_src, _irodori_rf.__dict__, _ld)
                _patched_fn = _ld["sample_euler_rf_cfg"]
                setattr(_patched_fn, "_is_caption_patched", True)
                _irodori_rf.sample_euler_rf_cfg = _patched_fn
                import irodori_tts.inference_runtime as _inf_rt
                _inf_rt.sample_euler_rf_cfg = _patched_fn
                print("[IrodoriBridge] Applied defensive runtime patch for caption CFG guidance.", flush=True)
    except Exception as _patch_err:
        print(f"[IrodoriBridge] Note on caption CFG patch: {_patch_err}", file=sys.stderr, flush=True)
except ImportError as exc:
    print(f"[IrodoriBridge] Failed to import irodori_tts from {IRODORI_ROOT}: {exc}", file=sys.stderr)
    list_available_runtime_devices = lambda: ["cpu"]
    list_available_runtime_precisions = lambda dev: ["fp32"]
    default_runtime_device = lambda: "cpu"

# Import self-contained ConvRot engine from this app
try:
    from convrot import ConvRotInt8Linear, apply_convrot_int8_to_model
    HAS_CONVROT = True
except ImportError:
    try:
        from python_backend.convrot import ConvRotInt8Linear, apply_convrot_int8_to_model
        HAS_CONVROT = True
    except ImportError:
        HAS_CONVROT = False
        print("[IrodoriBridge] Warning: convrot engine not found.", file=sys.stderr)

# Import capabilities and speech.cpp engine
try:
    from capabilities import is_feature_supported, sanitize_params_for_backend, get_backend_capabilities_summary
    from speech_cpp_engine import SpeechCppEngine, SpeechCppError, get_speech_cpp_engine
    from speech_cpp_updater import (
        check_update as speech_cpp_check_update,
        download_and_install_speech_cpp,
        get_installed_version as speech_cpp_get_installed_version,
    )
except ImportError:
    try:
        from python_backend.capabilities import is_feature_supported, sanitize_params_for_backend, get_backend_capabilities_summary
        from python_backend.speech_cpp_engine import SpeechCppEngine, SpeechCppError, get_speech_cpp_engine
        from python_backend.speech_cpp_updater import (
            check_update as speech_cpp_check_update,
            download_and_install_speech_cpp,
            get_installed_version as speech_cpp_get_installed_version,
        )
    except ImportError:
        is_feature_supported = lambda b, f: True
        sanitize_params_for_backend = lambda p, b: dict(p)
        get_backend_capabilities_summary = lambda: {}
        SpeechCppEngine = None
        SpeechCppError = RuntimeError
        get_speech_cpp_engine = None
        speech_cpp_check_update = None
        download_and_install_speech_cpp = None
        speech_cpp_get_installed_version = None
        print("[IrodoriBridge] Warning: speech_cpp_engine, capabilities, or speech_cpp_updater module not found.", file=sys.stderr)

# Output directory resolution
env_output = os.environ.get("IRODORI_OUTPUT_DIR")
if env_output:
    OUTPUT_DIR = Path(env_output).resolve()
elif (APP_DIR / "generated_outputs").exists():
    OUTPUT_DIR = (APP_DIR / "generated_outputs").resolve()
else:
    OUTPUT_DIR = (APP_DIR / "outputs").resolve()
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

USER_DESKTOP_DIR = Path(os.path.expanduser("~")) / "Desktop"
LAST_API_WAV_PATH = USER_DESKTOP_DIR / "irodori_api_last_synth.wav"

DEFAULT_CHECKPOINT = "Irodori-TTS-v4.1-Small-int8-convrot.safetensors"

# Global Debug Logging Flag controlled via GUI Settings
DEBUG_LOGS_ENABLED: bool = False
IS_MODEL_PRELOADED: bool = False

# 1x1 Transparent PNG Base64 for VOICEVOX Icon/Portrait placeholders
DUMMY_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

# Global Character presets cache synced from Tauri frontend
CHARACTERS_CACHE: list[dict[str, Any]] = [
    {
        "id": "default_char_1",
        "speaker_id": 0,
        "speaker_uuid": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
        "name": "サンプルキャラクター (落ち着いた女性)",
        "ref_wavs": [],
        "speaker_embed": "",
        "lora_adapter": "",
        "caption": "落ち着いた明るい女性の声で、親しみやすく自然に読み上げてください。",
    }
]

def get_default_speech_cpp_binary() -> str:
    local_bin = APP_DIR / "bin" / "speech_cpp" / "speech.exe"
    if local_bin.exists() and local_bin.is_file():
        return str(local_bin.resolve())
    local_bin_posix = APP_DIR / "bin" / "speech_cpp" / "speech"
    if local_bin_posix.exists() and local_bin_posix.is_file():
        return str(local_bin_posix.resolve())
    return "speech"

# Global Generation Settings synced from GUI Settings
GLOBAL_SETTINGS: dict[str, Any] = {
    "checkpoint": DEFAULT_CHECKPOINT,
    "model_device": "cuda" if torch.cuda.is_available() else "cpu",
    "model_precision": "bf16" if (torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else "fp32",
    "codec_device": "cuda" if torch.cuda.is_available() else "cpu",
    "codec_precision": "bf16" if (torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else "fp32",
    "num_steps": 20,
    "cfg_scale_text": 3.0,
    "cfg_scale_caption": 3.0,
    "tea_cache_strength": 0.7,
    "tea_cache_warmup_steps": 2,
    "compile_model": False,
    "compile_dynamic": False,
    "inference_backend": "pytorch",
    "speech_cpp_binary": get_default_speech_cpp_binary(),
    "speech_cpp_model": "irodori-tts-mf",
    "speech_cpp_device": "vulkan",
    "speech_cpp_port": 50022,
}

def get_system_stats() -> dict[str, Any]:
    """Retrieve system RAM and GPU VRAM usage and capacity."""
    ram_total_gb = 0.0
    ram_used_gb = 0.0
    ram_free_gb = 0.0
    ram_percent = 0.0

    try:
        import psutil
        mem = psutil.virtual_memory()
        ram_total_gb = round(mem.total / (1024**3), 2)
        ram_used_gb = round(mem.used / (1024**3), 2)
        ram_free_gb = round(mem.available / (1024**3), 2)
        ram_percent = round(mem.percent, 1)
    except ImportError:
        try:
            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ('dwLength', ctypes.c_ulong),
                    ('dwMemoryLoad', ctypes.c_ulong),
                    ('ullTotalPhys', ctypes.c_ulonglong),
                    ('ullAvailPhys', ctypes.c_ulonglong),
                    ('ullTotalPageFile', ctypes.c_ulonglong),
                    ('ullAvailPageFile', ctypes.c_ulonglong),
                    ('ullTotalVirtual', ctypes.c_ulonglong),
                    ('ullAvailVirtual', ctypes.c_ulonglong),
                    ('sAvailExtendedVirtual', ctypes.c_ulonglong),
                ]
            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat))
            ram_total_gb = round(stat.ullTotalPhys / (1024**3), 2)
            ram_free_gb = round(stat.ullAvailPhys / (1024**3), 2)
            ram_used_gb = round(ram_total_gb - ram_free_gb, 2)
            ram_percent = round((ram_used_gb / max(0.1, ram_total_gb)) * 100, 1)
        except Exception:
            pass

    vram_total_gb = 0.0
    vram_used_gb = 0.0
    vram_free_gb = 0.0
    vram_percent = 0.0
    has_gpu = False
    device_name = "N/A"

    try:
        if 'torch' in sys.modules and torch.cuda.is_available():
            has_gpu = True
            device_name = torch.cuda.get_device_name(0)
            free_bytes, total_bytes = torch.cuda.mem_get_info()
            used_bytes = total_bytes - free_bytes
            vram_total_gb = round(total_bytes / (1024**3), 2)
            vram_free_gb = round(free_bytes / (1024**3), 2)
            vram_used_gb = round(used_bytes / (1024**3), 2)
            vram_percent = round((used_bytes / max(1, total_bytes)) * 100, 1)
    except Exception:
        pass

    return {
        "ram": {
            "total_gb": ram_total_gb,
            "used_gb": ram_used_gb,
            "free_gb": ram_free_gb,
            "percent": ram_percent,
        },
        "vram": {
            "has_gpu": has_gpu,
            "device_name": device_name,
            "total_gb": vram_total_gb,
            "used_gb": vram_used_gb,
            "free_gb": vram_free_gb,
            "percent": vram_percent,
        }
    }

def save_pcm16_wav(filepath: Path, wav_tensor: Any, sample_rate: int, pad_start_ms: int = 0, pad_end_ms: int = 0) -> None:
    """
    Saves audio tensor as strict 16-bit Signed PCM RIFF WAV format
    compatible with all audio players (OneCome, Electron, WebAudio, YMM4).
    Optionally prepends/appends silence padding in milliseconds for video timeline alignment.
    """
    try:
        if hasattr(wav_tensor, "detach"):
            audio = wav_tensor.detach().cpu().numpy()
        else:
            audio = np.array(wav_tensor)

        if audio.ndim > 1:
            audio = audio.squeeze()
            if audio.ndim > 1:
                audio = audio[0]  # Take first channel for mono

        # Normalize/clamp to [-1.0, 1.0]
        audio = np.clip(audio, -1.0, 1.0)

        # Convert to 16-bit signed integer PCM [-32768, 32767]
        pcm16 = (audio * 32767.0).astype(np.int16)

        # Apply start and end silence padding
        start_pad_frames = int(sample_rate * (max(0, pad_start_ms) / 1000.0))
        end_pad_frames = int(sample_rate * (max(0, pad_end_ms) / 1000.0))
        if start_pad_frames > 0 or end_pad_frames > 0:
            start_silence = np.zeros(start_pad_frames, dtype=np.int16)
            end_silence = np.zeros(end_pad_frames, dtype=np.int16)
            pcm16 = np.concatenate([start_silence, pcm16, end_silence])

        with wave.open(str(filepath), 'wb') as wf:
            wf.setnchannels(1)  # Mono
            wf.setsampwidth(2)  # 16-bit (2 bytes per sample)
            wf.setframerate(sample_rate)
            wf.writeframes(pcm16.tobytes())
    except Exception as e:
        print(f"[IrodoriBridge] PCM16 Save Fallback Warning: {e}", file=sys.stderr)
        save_wav(filepath, wav_tensor, sample_rate=sample_rate)

def resolve_checkpoint(raw_path: str, for_base_model: bool = False) -> str:
    path_str = str(raw_path).strip()
    if not path_str:
        path_str = DEFAULT_CHECKPOINT
    
    target = Path(path_str)
    if target.is_absolute() and target.exists():
        if for_base_model and "convrot" in target.stem.lower():
            # If base model is requested, try finding non-convrot version
            clean_stem = target.stem.replace("-int8-convrot", "").replace("_int8_convrot", "").replace("-convrot", "")
            cand = target.parent / f"{clean_stem}.safetensors"
            if cand.exists():
                return str(cand.resolve())
            repo_id = "phasefield-audio/Irodori-TTS-v4.1-Anime" if "anime" in clean_stem.lower() else "Aratako/Irodori-TTS-v4.1-Small"
            try:
                return str(download_hf_checkpoint(repo_id))
            except Exception:
                return repo_id
        return str(target.resolve())

    # Check local models directory inside this app
    models_dir = Path(__file__).resolve().parent.parent / "models"

    if not for_base_model:
        local_models_target = models_dir / path_str
        if local_models_target.exists():
            return str(local_models_target.resolve())

        # Check if .safetensors was omitted in models directory
        local_models_safetensors = models_dir / f"{path_str}.safetensors"
        if local_models_safetensors.exists():
            return str(local_models_safetensors.resolve())

    # Check aliases for v4.1-Small and v4.1-Anime
    lower_path = path_str.lower()
    if "anime" in lower_path:
        if not for_base_model:
            anime_local = models_dir / "Irodori-TTS-v4.1-Anime-int8-convrot.safetensors"
            if anime_local.exists():
                return str(anime_local.resolve())
        try:
            return str(download_hf_checkpoint("phasefield-audio/Irodori-TTS-v4.1-Anime"))
        except Exception:
            return "phasefield-audio/Irodori-TTS-v4.1-Anime"
    elif "v4.1" in lower_path or "4.1" in lower_path:
        if not for_base_model:
            v41_local = models_dir / "Irodori-TTS-v4.1-Small-int8-convrot.safetensors"
            if v41_local.exists():
                return str(v41_local.resolve())
        try:
            return str(download_hf_checkpoint("Aratako/Irodori-TTS-v4.1-Small"))
        except Exception:
            return "Aratako/Irodori-TTS-v4.1-Small"

    irodori_target = Path(IRODORI_ROOT) / path_str
    if irodori_target.exists():
        return str(irodori_target.resolve())

    if not for_base_model:
        for cand in [
            DEFAULT_CHECKPOINT,
            "Irodori-TTS-v4.1-Small-int8-convrot.safetensors",
            "Irodori-TTS-v4.1-Anime-int8-convrot.safetensors",
            "Irodori-TTS-v4-Small-int8-convrot.safetensors",
        ]:
            local_cand = models_dir / cand
            if local_cand.exists():
                return str(local_cand.resolve())
            irodori_cand = Path(IRODORI_ROOT) / cand
            if irodori_cand.exists():
                return str(irodori_cand.resolve())

    # Check if path_str is a Hugging Face repo ID (e.g. Aratako/Irodori-TTS-v4.1-Small)
    if "/" in path_str:
        try:
            downloaded = download_hf_checkpoint(path_str)
            if downloaded and Path(downloaded).exists():
                return str(downloaded)
        except Exception as e:
            print(f"[IrodoriBridge] download_hf_checkpoint lookup error for '{path_str}': {e}", file=sys.stderr)

    return path_str

def preload_model_in_background(
    checkpoint_raw: str = DEFAULT_CHECKPOINT,
    model_device: str = "auto",
    model_precision: str = "bf16",
    codec_device: str = "auto",
    codec_precision: str = "bf16",
) -> None:
    """Preloads the Irodori-TTS model in a background thread upon startup."""
    def _loader():
        global IS_MODEL_PRELOADED
        try:
            checkpoint_path = resolve_checkpoint(checkpoint_raw)
            dev = default_runtime_device() if model_device == "auto" else model_device
            c_dev = default_runtime_device() if codec_device == "auto" else codec_device
            m_prec = "bf16" if (model_precision == "auto" and torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else model_precision
            c_prec = "bf16" if (codec_precision == "auto" and torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else codec_precision

            print(f"[IrodoriBridge] Preloading model on startup: '{checkpoint_path}' (dev={dev}, prec={m_prec})...", flush=True)

            runtime_key = RuntimeKey(
                checkpoint=checkpoint_path,
                model_device=dev,
                codec_repo="Aratako/Semantic-DACVAE-Japanese-32dim",
                model_precision=m_prec,
                codec_device=c_dev,
                codec_precision=c_prec,
                compile_model=False,
                compile_dynamic=False,
            )

            start_t = time.time()
            runtime, _ = get_app_runtime(runtime_key)
            IS_MODEL_PRELOADED = True
            print(f"[IrodoriBridge] Preload complete in {time.time() - start_t:.2f}s! Model is ready for zero-latency inference.", flush=True)
        except Exception as e:
            print(f"[IrodoriBridge] Preload failed: {e}", file=sys.stderr, flush=True)

    t = threading.Thread(target=_loader, daemon=True)
    t.start()

_VOICE_SYNC_GENERATION: int = 0
_VOICE_SYNC_LOCK = threading.Lock()

def sync_speech_cpp_voices_async(characters: list[dict[str, Any]]) -> None:
    """
    Background worker that pre-compiles .voice.gguf files for characters
    and registers them with SpeechCppEngine resident server to enable zero-latency synthesis.
    Uses generation counter to discard stale results when characters are modified rapidly.
    """
    global _VOICE_SYNC_GENERATION
    with _VOICE_SYNC_LOCK:
        _VOICE_SYNC_GENERATION += 1
        current_gen = _VOICE_SYNC_GENERATION

    def _worker(gen_id: int, char_list: list[dict[str, Any]]):
        try:
            if get_speech_cpp_engine is None:
                return
            # Do not compile voices or touch speech serve while another backend is active
            if GLOBAL_SETTINGS.get("inference_backend", "pytorch") != "speech_cpp":
                return
            # When launched by the Tauri app, Rust compiles and registers the voices itself
            if os.environ.get("IRODORI_RUST_MANAGES_SPEECH_CPP") == "1":
                return
            engine = get_speech_cpp_engine(
                binary_path=GLOBAL_SETTINGS.get("speech_cpp_binary", "speech"),
                model_path=GLOBAL_SETTINGS.get("speech_cpp_model", "irodori-tts-mf"),
                device=GLOBAL_SETTINGS.get("speech_cpp_device", "vulkan"),
                port=int(GLOBAL_SETTINGS.get("speech_cpp_port", 50022)),
            )

            voice_map: dict[str, str] = {}
            for c in char_list:
                # Early abort if a newer generation was triggered
                if gen_id != _VOICE_SYNC_GENERATION:
                    print(f"[IrodoriBridge] Aborting stale voice sync generation {gen_id} in favor of {_VOICE_SYNC_GENERATION}", flush=True)
                    return

                spk_id = c.get("speaker_id")
                if spk_id is None:
                    continue
                v_name = f"spk_{spk_id}"

                refs: list[str] = []
                c_refs = c.get("ref_wavs")
                c_embed = c.get("speaker_embed")
                if c_refs and isinstance(c_refs, list):
                    refs.extend([str(w).strip() for w in c_refs if w and os.path.exists(str(w).strip())])
                elif c_embed and os.path.exists(str(c_embed).strip()):
                    refs.append(str(c_embed).strip())

                if not refs:
                    continue

                try:
                    voice_file = engine.get_or_create_voice_file(refs)
                    if voice_file and os.path.exists(voice_file):
                        voice_map[v_name] = voice_file
                except Exception as ex:
                    print(f"[IrodoriBridge] Failed to compile voice for character {c.get('name')}: {ex}", file=sys.stderr, flush=True)

            # Final check: only apply registration if this worker is still the latest generation.
            # An empty map is applied too, so voices of removed characters are unregistered.
            if gen_id == _VOICE_SYNC_GENERATION:
                print(f"[IrodoriBridge] Registering {len(voice_map)} voice profile(s) (gen {gen_id}) with speech.cpp resident server: {list(voice_map.keys())}", flush=True)
                engine.register_voices(voice_map, debounce_sec=1.5)
        except Exception as e:
            print(f"[IrodoriBridge] sync_speech_cpp_voices_async error: {e}", file=sys.stderr, flush=True)

    threading.Thread(target=_worker, args=(current_gen, list(characters)), daemon=True, name=f"SpeechCppVoiceSyncWorker-{current_gen}").start()

def build_safe_sampling_request(**kwargs) -> Any:
    """Build a SamplingRequest instance containing only the fields supported by the imported irodori_tts."""
    try:
        import dataclasses
        valid_fields = {f.name for f in dataclasses.fields(SamplingRequest)}
        filtered_kwargs = {k: v for k, v in kwargs.items() if k in valid_fields and v is not None}
        return SamplingRequest(**filtered_kwargs)
    except Exception:
        return SamplingRequest(
            text=kwargs.get("text", ""),
            caption=kwargs.get("caption"),
            ref_wavs=kwargs.get("ref_wavs"),
            ref_embed=kwargs.get("ref_embed"),
            no_ref=kwargs.get("no_ref", False),
            num_candidates=kwargs.get("num_candidates", 1),
            num_steps=kwargs.get("num_steps", 20),
            cfg_scale_text=kwargs.get("cfg_scale_text", 3.0),
            cfg_scale_caption=kwargs.get("cfg_scale_caption", 3.0),
            duration_scale=kwargs.get("duration_scale", 1.0),
        )

import gc

def purge_gpu_memory() -> None:
    """Force complete garbage collection and release all cached PyTorch VRAM memory."""
    try:
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()
    except Exception:
        pass

_ACTIVE_RUNTIME_KEY: Any = None
_ACTIVE_APP_RUNTIME: Any = None

def get_app_runtime(runtime_key: Any) -> tuple[Any, bool]:
    """Retrieve or build cached runtime, purging old models to maintain strict single-instance VRAM."""
    global _ACTIVE_RUNTIME_KEY, _ACTIVE_APP_RUNTIME

    # Normalize checkpoint path to absolute path
    norm_ckpt = resolve_checkpoint(getattr(runtime_key, "checkpoint", ""))
    
    # Check if active model matches normalized request
    if _ACTIVE_APP_RUNTIME is not None and _ACTIVE_RUNTIME_KEY is not None:
        active_ckpt = resolve_checkpoint(getattr(_ACTIVE_RUNTIME_KEY, "checkpoint", ""))
        active_prec = str(getattr(_ACTIVE_RUNTIME_KEY, "model_precision", "")).lower()
        req_prec = str(getattr(runtime_key, "model_precision", "")).lower()
        active_dev = str(getattr(_ACTIVE_RUNTIME_KEY, "model_device", ""))
        req_dev = str(getattr(runtime_key, "model_device", ""))

        if (active_ckpt == norm_ckpt or Path(active_ckpt).stem == Path(norm_ckpt).stem) and active_prec == req_prec and active_dev == req_dev:
            return _ACTIVE_APP_RUNTIME, False

    # Purge old runtime and free VRAM before loading new model/precision
    if _ACTIVE_APP_RUNTIME is not None:
        try:
            print("[IrodoriBridge] Purging previous model from VRAM...", flush=True)
            clear_cached_runtime()
            _ACTIVE_APP_RUNTIME = None
            _ACTIVE_RUNTIME_KEY = None
            purge_gpu_memory()
        except Exception as e:
            print(f"[IrodoriBridge] Runtime clear warning: {e}", file=sys.stderr)

    is_convrot = (
        str(getattr(runtime_key, "model_precision", "")).lower() in ("int8-convrot", "convrot")
        or "convrot" in str(getattr(runtime_key, "checkpoint", "")).lower()
    )

    if is_convrot and HAS_CONVROT:
        base_ckpt = norm_ckpt
        if "convrot" in Path(norm_ckpt).stem.lower():
            clean_stem = Path(norm_ckpt).stem.replace("-int8-convrot", "").replace("_int8_convrot", "").replace("-convrot", "")
            candidate_base = Path(norm_ckpt).parent / f"{clean_stem}.safetensors"
            candidate_irodori = Path(IRODORI_ROOT) / f"{clean_stem}.safetensors"
            if candidate_base.exists():
                base_ckpt = str(candidate_base.resolve())
            elif candidate_irodori.exists():
                base_ckpt = str(candidate_irodori.resolve())
            else:
                if "anime" in clean_stem.lower():
                    base_ckpt = "phasefield-audio/Irodori-TTS-v4.1-Anime"
                elif "v4.1" in clean_stem.lower() or "4.1" in clean_stem.lower():
                    base_ckpt = "Aratako/Irodori-TTS-v4.1-Small"
                else:
                    base_ckpt = resolve_checkpoint(DEFAULT_CHECKPOINT)

        base_prec = "bf16" if (torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else "fp32"
        
        # Build modified key
        key_dict = {f.name: getattr(runtime_key, f.name) for f in runtime_key.__dataclass_fields__.values()}
        key_dict["checkpoint"] = resolve_checkpoint(base_ckpt, for_base_model=True)
        key_dict["model_precision"] = base_prec
        adapted_key = type(runtime_key)(**key_dict)

        with torch.inference_mode():
            runtime, reloaded = get_cached_runtime(adapted_key)
            if getattr(runtime, "_convrot_applied", False) is not True:
                try:
                    n_quant = apply_convrot_int8_to_model(runtime.model)
                    runtime._convrot_applied = True
                    print(f"[IrodoriBridge] Successfully applied zero-fragmentation ConvRot W8A8 INT8 to {n_quant} Linear layers!", flush=True)
                except Exception as e:
                    print(f"[IrodoriBridge] ConvRot application fallback warning: {e}", file=sys.stderr)
        
        purge_gpu_memory()
        _ACTIVE_RUNTIME_KEY = runtime_key
        _ACTIVE_APP_RUNTIME = runtime
        return runtime, reloaded

    key_dict = {f.name: getattr(runtime_key, f.name) for f in runtime_key.__dataclass_fields__.values()}
    key_dict["checkpoint"] = norm_ckpt
    normalized_key = type(runtime_key)(**key_dict)

    with torch.inference_mode():
        runtime, reloaded = get_cached_runtime(normalized_key)
    
    purge_gpu_memory()
    _ACTIVE_RUNTIME_KEY = runtime_key
    _ACTIVE_APP_RUNTIME = runtime
    return runtime, reloaded

def get_app_precisions(device: str = "cuda") -> list[str]:
    """Return available precisions including self-contained ConvRot W8A8."""
    precisions = ["int8-convrot"]
    if torch.cuda.is_available() and torch.cuda.is_bf16_supported():
        precisions.append("bf16")
    precisions.extend(["fp32", "int8"])
    return precisions

class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

class IrodoriBridgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        if DEBUG_LOGS_ENABLED:
            print(f"[IrodoriBridge HTTP] {self.client_address[0]} - {format % args}", flush=True)

    def _send_json(self, status_code: int, data: Any) -> None:
        try:
            body = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status_code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "*")
            self.send_header("Access-Control-Allow-Methods", "*")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass
        except Exception as e:
            print(f"[IrodoriBridge] Error sending response: {e}", file=sys.stderr)

    def do_OPTIONS(self) -> None:
        if DEBUG_LOGS_ENABLED:
            print(f"[DEBUG REQUEST] OPTIONS {self.path}", flush=True)
        try:
            self.send_response(200)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "*")
            self.send_header("Access-Control-Allow-Methods", "*")
            self.end_headers()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass

    def do_GET(self) -> None:
        if DEBUG_LOGS_ENABLED:
            print(f"[DEBUG REQUEST] GET {self.path} | User-Agent={self.headers.get('User-Agent')}", flush=True)
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        # Standard IrodoriGUI endpoints
        if path == "/api/status":
            devices = list_available_runtime_devices()
            dev = devices[0] if devices else "cpu"
            precisions = get_app_precisions(dev)
            self._send_json(200, {
                "status": "ok",
                "irodori_root": IRODORI_ROOT,
                "devices": devices,
                "default_device": dev,
                "default_precisions": precisions,
                "characters_count": len(CHARACTERS_CACHE),
                "debug_logs_enabled": DEBUG_LOGS_ENABLED,
                "is_model_preloaded": IS_MODEL_PRELOADED,
                "inference_backend": GLOBAL_SETTINGS.get("inference_backend", "pytorch"),
                "last_api_wav_path": str(LAST_API_WAV_PATH) if LAST_API_WAV_PATH.exists() else None,
            })
        elif path == "/api/backend_status":
            current_backend = GLOBAL_SETTINGS.get("inference_backend", "pytorch")
            speech_running = False
            if current_backend == "speech_cpp" and get_speech_cpp_engine:
                try:
                    speech_engine = get_speech_cpp_engine(
                        binary_path=GLOBAL_SETTINGS.get("speech_cpp_binary", "speech"),
                        model_path=GLOBAL_SETTINGS.get("speech_cpp_model", "irodori-tts-mf"),
                        device=GLOBAL_SETTINGS.get("speech_cpp_device", "vulkan"),
                        port=int(GLOBAL_SETTINGS.get("speech_cpp_port", 50022)),
                    )
                    speech_running = speech_engine.is_running()
                except Exception:
                    speech_running = False

            self._send_json(200, {
                "status": "ok",
                "current_backend": current_backend,
                "speech_cpp_running": speech_running,
                "settings": {
                    "speech_cpp_binary": GLOBAL_SETTINGS.get("speech_cpp_binary", "speech"),
                    "speech_cpp_model": GLOBAL_SETTINGS.get("speech_cpp_model", "irodori-tts-mf"),
                    "speech_cpp_device": GLOBAL_SETTINGS.get("speech_cpp_device", "vulkan"),
                    "speech_cpp_port": GLOBAL_SETTINGS.get("speech_cpp_port", 50022),
                },
                "capabilities": get_backend_capabilities_summary() if get_backend_capabilities_summary else {},
            })
        elif path == "/api/system_stats":
            self._send_json(200, get_system_stats())
        elif path == "/api/speech_cpp/check_update":
            binary_param = query.get("binary_path", [None])[0]
            target_binary = binary_param or GLOBAL_SETTINGS.get("speech_cpp_binary")
            if speech_cpp_check_update:
                try:
                    res = speech_cpp_check_update(target_binary)
                    self._send_json(200, res)
                except Exception as e:
                    self._send_json(500, {
                        "status": "error",
                        "error": str(e),
                        "is_installed": False,
                        "has_update": False,
                    })
            else:
                self._send_json(500, {
                    "status": "error",
                    "error": "speech_cpp_updater モジュールが見つかりません。",
                    "is_installed": False,
                    "has_update": False,
                })
        elif path == "/api/devices":
            devices = list_available_runtime_devices()
            device_precisions = {}
            for d in devices:
                device_precisions[d] = get_app_precisions(d)
            self._send_json(200, {
                "devices": devices,
                "precisions": device_precisions
            })
        elif path == "/api/file":
            file_paths = query.get("path", [])
            if not file_paths:
                self._send_json(400, {"error": "Missing path parameter"})
                return
            target = Path(file_paths[0])
            if not target.exists() or not target.is_file():
                self._send_json(404, {"error": "File not found"})
                return
            
            try:
                data = target.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Disposition", "inline; filename=\"audio.wav\"")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                pass
            except Exception as e:
                self._send_json(500, {"error": str(e)})

        # VOICEVOX Engine API Compatibility Endpoints (OneCome & YMM4 & Aivis support)
        elif path in ("/version", "/api/version"):
            self._send_json(200, "0.14.0")
        elif path in ("/core_versions", "/api/core_versions"):
            self._send_json(200, ["0.14.0"])
        elif path in ("/is_initialized_speaker", "/api/is_initialized_speaker"):
            self._send_json(200, True)
        elif path in ("/engine_manifest", "/api/engine_manifest"):
            manifest = {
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
            }
            self._send_json(200, manifest)

        elif path in ("/speakers", "/api/speakers", "/singers", "/api/singers"):
            speakers_response = []
            for c in CHARACTERS_CACHE:
                spk_id = int(c.get("speaker_id", 0))
                name = c.get("name", f"Speaker #{spk_id}")
                
                spk_uuid = c.get("speaker_uuid")
                if not spk_uuid or not str(spk_uuid).strip():
                    spk_uuid = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"irodori-spk-{spk_id}"))

                speakers_response.append({
                    "name": name,
                    "speaker_uuid": spk_uuid,
                    "styles": [
                        {
                            "name": "ノーマル",
                            "id": spk_id,
                            "type": "talk"
                        }
                    ],
                    "version": "0.14.0",
                    "supported_features": {
                        "permitted_synthesis_morphing": "ALL"
                    }
                })
            if DEBUG_LOGS_ENABLED:
                print(f"[DEBUG RESPONSE] GET {path} returning {len(speakers_response)} speakers", flush=True)
            self._send_json(200, speakers_response)

        elif path in ("/presets", "/api/presets"):
            presets_response = []
            for c in CHARACTERS_CACHE:
                spk_id = int(c.get("speaker_id", 0))
                name = c.get("name", f"Speaker #{spk_id}")
                spk_uuid = c.get("speaker_uuid") or str(uuid.uuid5(uuid.NAMESPACE_DNS, f"irodori-spk-{spk_id}"))
                presets_response.append({
                    "id": spk_id,
                    "name": name,
                    "speaker_uuid": spk_uuid,
                    "style_id": spk_id,
                    "speedScale": 1.0,
                    "pitchScale": 0.0,
                    "intonationScale": 1.0,
                    "volumeScale": 1.0,
                    "prePhonemeLength": 0.1,
                    "postPhonemeLength": 0.1
                })
            self._send_json(200, presets_response)

        elif path in ("/speaker_info", "/api/speaker_info"):
            spk_uuid_query = query.get("speaker_uuid", [""])[0]
            resource_format = query.get("resource_format", ["base64"])[0]

            target_char = None
            for c in CHARACTERS_CACHE:
                c_uuid = c.get("speaker_uuid") or str(uuid.uuid5(uuid.NAMESPACE_DNS, f"irodori-spk-{c.get('speaker_id', 0)}"))
                if c_uuid.lower() == spk_uuid_query.lower():
                    target_char = c
                    break
            
            if target_char is None and CHARACTERS_CACHE:
                target_char = CHARACTERS_CACHE[0]

            spk_id = int(target_char.get("speaker_id", 0)) if target_char else 0

            voice_samples_b64: list[str] = []
            if target_char and target_char.get("ref_wavs"):
                for wav_path in target_char.get("ref_wavs", []):
                    p = Path(wav_path)
                    if p.exists() and p.is_file():
                        try:
                            b_data = p.read_bytes()
                            if resource_format == "url":
                                voice_samples_b64.append(f"http://127.0.0.1:50021/api/file?path={urllib.parse.quote(str(p), safe='')}")
                            else:
                                voice_samples_b64.append(base64.b64encode(b_data).decode("utf-8"))
                        except Exception:
                            pass

            if resource_format == "url":
                portrait_res = "http://127.0.0.1:50021/api/file?path=dummy_portrait.png"
                icon_res = "http://127.0.0.1:50021/api/file?path=dummy_icon.png"
            else:
                portrait_res = DUMMY_PNG_BASE64
                icon_res = DUMMY_PNG_BASE64

            speaker_info = {
                "policy": "Irodori-TTS Open License. Free to use for personal & commercial voice synthesis.",
                "portrait": portrait_res,
                "style_infos": [
                    {
                        "id": spk_id,
                        "icon": icon_res,
                        "portrait": portrait_res,
                        "voice_samples": voice_samples_b64
                    }
                ]
            }
            self._send_json(200, speaker_info)
        else:
            if DEBUG_LOGS_ENABLED:
                print(f"[DEBUG UNHANDLED GET] 404 Not Found for path: {self.path}", flush=True)
            self._send_json(404, {"error": f"Path not found: {self.path}"})

    def do_POST(self) -> None:
        global DEBUG_LOGS_ENABLED, GLOBAL_SETTINGS, CHARACTERS_CACHE
        if DEBUG_LOGS_ENABLED:
            print(f"[DEBUG REQUEST] POST {self.path} | User-Agent={self.headers.get('User-Agent')}", flush=True)
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        content_length = int(self.headers.get("Content-Length", 0))
        raw_data = self.rfile.read(content_length) if content_length > 0 else b"{}"

        # Toggle debug logs setting dynamically
        if path == "/api/set_debug_logs":
            try:
                data = json.loads(raw_data.decode("utf-8"))
                DEBUG_LOGS_ENABLED = bool(data.get("enabled", False))
                print(f"[IrodoriBridge] Debug logging set to: {DEBUG_LOGS_ENABLED}", flush=True)
                self._send_json(200, {"status": "ok", "debug_logs_enabled": DEBUG_LOGS_ENABLED})
                return
            except Exception as e:
                self._send_json(400, {"error": f"Invalid payload: {e}"})
                return

        # Inference backend switching endpoint
        if path == "/api/set_backend":
            try:
                data = json.loads(raw_data.decode("utf-8"))
                new_backend = data.get("backend", "pytorch")
                if new_backend not in ("pytorch", "speech_cpp"):
                    self._send_json(400, {"error": f"Invalid backend: {new_backend}. Must be 'pytorch' or 'speech_cpp'"})
                    return

                old_backend = GLOBAL_SETTINGS.get("inference_backend", "pytorch")
                GLOBAL_SETTINGS["inference_backend"] = new_backend
                if "speech_cpp_binary" in data:
                    GLOBAL_SETTINGS["speech_cpp_binary"] = str(data["speech_cpp_binary"])
                if "speech_cpp_model" in data:
                    GLOBAL_SETTINGS["speech_cpp_model"] = str(data["speech_cpp_model"])
                if "speech_cpp_device" in data:
                    GLOBAL_SETTINGS["speech_cpp_device"] = str(data["speech_cpp_device"])
                if "speech_cpp_port" in data:
                    GLOBAL_SETTINGS["speech_cpp_port"] = int(data["speech_cpp_port"])

                print(f"[IrodoriBridge] Backend switched: {old_backend} -> {new_backend}", flush=True)
                if new_backend == "speech_cpp" and CHARACTERS_CACHE:
                    sync_speech_cpp_voices_async(list(CHARACTERS_CACHE))
                self._send_json(200, {
                    "status": "ok",
                    "previous_backend": old_backend,
                    "active_backend": new_backend,
                })
                return
            except Exception as e:
                self._send_json(400, {"error": f"Failed to switch backend: {e}"})
                return

        # speech.cpp automated download / update endpoint
        if path == "/api/speech_cpp/download_update":
            if not download_and_install_speech_cpp:
                self._send_json(500, {"status": "error", "error": "speech_cpp_updater モジュールが利用できません。"})
                return

            download_url = None
            if raw_data:
                try:
                    req_data = json.loads(raw_data.decode("utf-8"))
                    download_url = req_data.get("download_url")
                except Exception:
                    pass

            try:
                res = download_and_install_speech_cpp(download_url=download_url)
                if "binary_path" in res:
                    GLOBAL_SETTINGS["speech_cpp_binary"] = res["binary_path"]
                self._send_json(200, {
                    "status": "ok",
                    "binary_path": res.get("binary_path"),
                    "version": res.get("version"),
                    "message": f"speech.cpp ({res.get('version')}) のダウンロード・セットアップが完了しました。"
                })
                return
            except Exception as e:
                traceback.print_exc()
                self._send_json(500, {"status": "error", "error": f"speech.cpp のダウンロード・更新に失敗しました: {e}"})
                return

        # Preload model API trigger
        if path == "/api/preload_model":
            try:
                data = json.loads(raw_data.decode("utf-8")) if raw_data else {}
                ckpt = data.get("checkpoint", DEFAULT_CHECKPOINT)
                preload_model_in_background(ckpt)
                self._send_json(200, {"status": "started", "checkpoint": ckpt})
                return
            except Exception as e:
                self._send_json(400, {"error": str(e)})
                return

        # Sync characters from Tauri UI
        if path == "/api/sync_characters":
            try:
                data = json.loads(raw_data.decode("utf-8"))
                if isinstance(data, list):
                    CHARACTERS_CACHE = data
                    sync_speech_cpp_voices_async(list(CHARACTERS_CACHE))
                    if DEBUG_LOGS_ENABLED:
                        print(f"[IrodoriBridge] Synced {len(CHARACTERS_CACHE)} characters from UI.", flush=True)
                    self._send_json(200, {"status": "ok", "count": len(CHARACTERS_CACHE)})
                    return
            except Exception as e:
                self._send_json(400, {"error": f"Invalid sync data: {e}"})
                return

        # Sync generation settings from Tauri UI
        if path == "/api/sync_settings":
            try:
                data = json.loads(raw_data.decode("utf-8"))
                if isinstance(data, dict):
                    prev_model = GLOBAL_SETTINGS.get("speech_cpp_model")
                    prev_backend = GLOBAL_SETTINGS.get("inference_backend", "pytorch")
                    GLOBAL_SETTINGS.update(data)
                    # Sync voices when speech.cpp becomes active, or when its model changes (voice gguf is model-specific)
                    if GLOBAL_SETTINGS.get("inference_backend") == "speech_cpp" and CHARACTERS_CACHE and (
                        prev_backend != "speech_cpp" or GLOBAL_SETTINGS.get("speech_cpp_model") != prev_model
                    ):
                        sync_speech_cpp_voices_async(list(CHARACTERS_CACHE))
                    if DEBUG_LOGS_ENABLED:
                        print(f"[IrodoriBridge] Synced settings from UI: {GLOBAL_SETTINGS}", flush=True)
                    self._send_json(200, {"status": "ok", "settings": GLOBAL_SETTINGS})
                    return
            except Exception as e:
                self._send_json(400, {"error": f"Invalid settings sync data: {e}"})
                return

        # VOICEVOX API: /audio_query
        if path in ("/audio_query", "/api/audio_query"):
            text = query.get("text", [""])[0] or query.get("kana", [""])[0]
            speaker_str = query.get("speaker", ["0"])[0]
            try:
                speaker_id = int(speaker_str)
            except ValueError:
                speaker_id = 0

            audio_query = {
                "accent_phrases": [],
                "speedScale": 1.0,
                "pitchScale": 0.0,
                "intonationScale": 1.0,
                "volumeScale": 1.0,
                "prePhonemeLength": 0.1,
                "postPhonemeLength": 0.1,
                "outputSamplingRate": 24000,
                "outputStereo": False,
                "kana": text if text else "こんにちは",
                "text": text if text else "こんにちは",
                "speaker": speaker_id
            }
            self._send_json(200, audio_query)
            return

        # VOICEVOX API: /synthesis
        if path in ("/synthesis", "/api/synthesis"):
            speaker_str = query.get("speaker", ["0"])[0]
            try:
                speaker_id = int(speaker_str)
            except ValueError:
                speaker_id = 0

            text = ""
            query_json = {}
            if raw_data:
                try:
                    query_json = json.loads(raw_data.decode("utf-8"))
                    text = query_json.get("text") or query_json.get("kana") or ""
                except Exception:
                    pass

            if not text:
                text = query.get("text", [""])[0] or query.get("kana", [""])[0]

            self.handle_voicevox_synthesis(speaker_id=speaker_id, text=text, query_json=query_json)
            return

        if path == "/api/generate":
            try:
                req_json = json.loads(raw_data.decode("utf-8"))
            except Exception as e:
                self._send_json(400, {"error": f"Invalid JSON: {e}"})
                return

            if "debug_logs" in req_json:
                DEBUG_LOGS_ENABLED = bool(req_json["debug_logs"])

            self.handle_generate(req_json)
        elif path == "/api/merge_wavs":
            try:
                req_json = json.loads(raw_data.decode("utf-8"))
            except Exception as e:
                self._send_json(400, {"error": f"Invalid JSON: {e}"})
                return
            self.handle_merge_wavs(req_json)
        elif path == "/api/trim_wav":
            try:
                req_json = json.loads(raw_data.decode("utf-8"))
            except Exception as e:
                self._send_json(400, {"error": f"Invalid JSON: {e}"})
                return
            self.handle_trim_wav(req_json)
        elif path == "/api/normalize_wav":
            try:
                req_json = json.loads(raw_data.decode("utf-8"))
            except Exception as e:
                self._send_json(400, {"error": f"Invalid JSON: {e}"})
                return
            self.handle_normalize_wav(req_json)
        elif path == "/api/save_text_file":
            try:
                req_json = json.loads(raw_data.decode("utf-8"))
                target_path = req_json.get("path")
                file_content = req_json.get("content", "")
                if not target_path:
                    self._send_json(400, {"error": "Missing target path"})
                    return
                p = Path(target_path)
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(file_content, encoding="utf-8")
                self._send_json(200, {"status": "success", "path": str(p.resolve())})
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return
        elif path == "/api/batch_export_audio":
            try:
                req_json = json.loads(raw_data.decode("utf-8"))
                dest_dir = req_json.get("destination_dir")
                items = req_json.get("items", [])
                script_text = req_json.get("script_text", "")
                if not dest_dir or not items:
                    self._send_json(400, {"error": "Missing destination_dir or items"})
                    return
                dest_p = Path(dest_dir)
                dest_p.mkdir(parents=True, exist_ok=True)
                copied_count = 0
                for item in items:
                    src = item.get("source_path")
                    t_name = item.get("target_name")
                    if src and t_name and os.path.exists(src):
                        shutil.copyfile(src, dest_p / t_name)
                        copied_count += 1
                if script_text:
                    (dest_p / "script_list.txt").write_text(script_text, encoding="utf-8")
                self._send_json(200, {
                    "status": "success",
                    "copied_count": copied_count,
                    "destination_dir": str(dest_p.resolve()),
                })
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return
        elif path in ("/api/purge_vram", "/api/clean_memory"):
            purge_gpu_memory()
            stats = get_system_stats()
            self._send_json(200, {"status": "success", "message": "VRAM and system memory purged", "stats": stats})
        elif path == "/api/precisions":
            try:
                req_json = json.loads(raw_data.decode("utf-8"))
            except Exception:
                req_json = {}
            device = req_json.get("device", "cpu")
            precisions = list_available_runtime_precisions(device)
            self._send_json(200, {"device": device, "precisions": precisions})
        else:
            if DEBUG_LOGS_ENABLED:
                print(f"[DEBUG UNHANDLED POST] 404 Not Found for path: {self.path}", flush=True)
            self._send_json(404, {"error": f"Path not found: {self.path}"})

    def handle_merge_wavs(self, req_json: dict[str, Any]) -> None:
        try:
            paths = req_json.get("paths", [])
            out_path = req_json.get("output_path")
            silence_ms = int(req_json.get("silence_ms", 150))

            valid_paths = [p for p in paths if os.path.exists(p)]
            if not valid_paths:
                self._send_json(400, {"status": "error", "error": "結合対象の音声ファイルが存在しません"})
                return

            if not out_path or not str(out_path).strip():
                timestamp_str = time.strftime("%Y%m%d_%H%M%S")
                out_path = str(OUTPUT_DIR / f"merged_{timestamp_str}.wav")

            os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)

            with wave.open(valid_paths[0], "rb") as first_w:
                params = first_w.getparams()
                sample_rate = params.framerate
                sample_width = params.sampwidth
                n_channels = params.nchannels

            silence_frames = int(sample_rate * (silence_ms / 1000.0))
            silence_data = b"\x00" * (silence_frames * sample_width * n_channels)

            with wave.open(out_path, "wb") as out_w:
                out_w.setparams(params)
                for idx, p in enumerate(valid_paths):
                    with wave.open(p, "rb") as w:
                        frames = w.readframes(w.getnframes())
                        out_w.writeframes(frames)
                        if idx < len(valid_paths) - 1 and silence_ms > 0:
                            out_w.writeframes(silence_data)

            self._send_json(200, {"status": "success", "output_path": str(Path(out_path).resolve())})
        except Exception as e:
            traceback.print_exc()
            self._send_json(500, {"status": "error", "error": str(e)})

    def handle_trim_wav(self, req_json: dict[str, Any]) -> None:
        try:
            in_path = req_json.get("path")
            if not in_path or not os.path.exists(in_path):
                self._send_json(400, {"status": "error", "error": "入力ファイルが存在しません"})
                return

            out_path = req_json.get("output_path")
            if not out_path or not str(out_path).strip():
                timestamp_str = time.strftime("%Y%m%d_%H%M%S")
                rand_id = uuid.uuid4().hex[:6]
                out_path = str(OUTPUT_DIR / f"trimmed_{timestamp_str}_{rand_id}.wav")

            os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)

            auto_trim = bool(req_json.get("auto_trim_silence", False))
            threshold_db = float(req_json.get("threshold_db", -42.0))
            fade_ms = int(req_json.get("fade_ms", 15))
            start_sec = req_json.get("start_sec")
            end_sec = req_json.get("end_sec")

            with wave.open(in_path, "rb") as w:
                nchannels = w.getnchannels()
                sampwidth = w.getsampwidth()
                framerate = w.getframerate()
                nframes = w.getnframes()
                raw_bytes = w.readframes(nframes)

            dtype = np.int16 if sampwidth == 2 else np.int32
            max_val = 32767.0 if sampwidth == 2 else 2147483647.0

            audio_data = np.frombuffer(raw_bytes, dtype=dtype)
            if nchannels > 1:
                audio_data = audio_data.reshape(-1, nchannels)

            total_samples = len(audio_data)
            start_idx = 0
            end_idx = total_samples

            if start_sec is not None:
                start_idx = max(0, int(float(start_sec) * framerate))
            if end_sec is not None:
                end_idx = min(total_samples, int(float(end_sec) * framerate))

            if auto_trim:
                norm_amp = np.abs(audio_data.astype(np.float32) / max_val)
                if nchannels > 1:
                    norm_amp = np.max(norm_amp, axis=1)
                thresh_linear = 10.0 ** (threshold_db / 20.0)
                active_indices = np.where(norm_amp > thresh_linear)[0]
                if len(active_indices) > 0:
                    pad_samples = int(framerate * 0.05)
                    start_idx = max(start_idx, max(0, active_indices[0] - pad_samples))
                    end_idx = min(end_idx, min(total_samples, active_indices[-1] + pad_samples))

            if start_idx >= end_idx:
                end_idx = min(total_samples, start_idx + int(framerate * 0.5))

            trimmed = audio_data[start_idx:end_idx].copy()

            fade_samples = int(framerate * (fade_ms / 1000.0))
            if fade_samples > 1 and len(trimmed) > fade_samples * 2:
                fade_in = np.linspace(0.0, 1.0, fade_samples, dtype=np.float32)
                fade_out = np.linspace(1.0, 0.0, fade_samples, dtype=np.float32)
                if nchannels > 1:
                    fade_in = fade_in[:, None]
                    fade_out = fade_out[:, None]

                trimmed[:fade_samples] = (trimmed[:fade_samples].astype(np.float32) * fade_in).astype(dtype)
                trimmed[-fade_samples:] = (trimmed[-fade_samples:].astype(np.float32) * fade_out).astype(dtype)

            with wave.open(out_path, "wb") as out_w:
                out_w.setnchannels(nchannels)
                out_w.setsampwidth(sampwidth)
                out_w.setframerate(framerate)
                out_w.writeframes(trimmed.tobytes())

            duration_sec = round(len(trimmed) / framerate, 3)
            self._send_json(200, {
                "status": "success",
                "output_path": str(Path(out_path).resolve()),
                "duration_sec": duration_sec,
            })
        except Exception as e:
            traceback.print_exc()
            self._send_json(500, {"status": "error", "error": str(e)})

    def handle_normalize_wav(self, req_json: dict[str, Any]) -> None:
        try:
            in_path = req_json.get("path")
            if not in_path or not os.path.exists(in_path):
                self._send_json(400, {"status": "error", "error": "入力ファイルが存在しません"})
                return

            out_path = req_json.get("output_path")
            if not out_path or not str(out_path).strip():
                timestamp_str = time.strftime("%Y%m%d_%H%M%S")
                rand_id = uuid.uuid4().hex[:6]
                out_path = str(OUTPUT_DIR / f"normalized_{timestamp_str}_{rand_id}.wav")

            os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)

            target_db = float(req_json.get("target_db", -0.5))
            target_linear = min(0.999, 10.0 ** (target_db / 20.0))

            with wave.open(in_path, "rb") as w:
                nchannels = w.getnchannels()
                sampwidth = w.getsampwidth()
                framerate = w.getframerate()
                nframes = w.getnframes()
                raw_bytes = w.readframes(nframes)

            dtype = np.int16 if sampwidth == 2 else np.int32
            max_val = 32767.0 if sampwidth == 2 else 2147483647.0

            audio_data = np.frombuffer(raw_bytes, dtype=dtype).astype(np.float32)
            peak = np.max(np.abs(audio_data))

            if peak > 0:
                gain = (target_linear * max_val) / peak
                normalized = np.clip(audio_data * gain, -max_val, max_val).astype(dtype)
            else:
                normalized = audio_data.astype(dtype)

            with wave.open(out_path, "wb") as out_w:
                out_w.setnchannels(nchannels)
                out_w.setsampwidth(sampwidth)
                out_w.setframerate(framerate)
                out_w.writeframes(normalized.tobytes())

            self._send_json(200, {
                "status": "success",
                "output_path": str(Path(out_path).resolve()),
                "target_db": target_db,
            })
        except Exception as e:
            traceback.print_exc()
            self._send_json(500, {"status": "error", "error": str(e)})

    def handle_speech_cpp_voicevox_synthesis(self, speaker_id: int, text: str, query_json: dict[str, Any]) -> None:
        """Execute VOICEVOX synthesis routing to speech.cpp backend."""
        try:
            target_char = None
            for c in CHARACTERS_CACHE:
                if int(c.get("speaker_id", -1)) == speaker_id:
                    target_char = c
                    break
            if target_char is None and CHARACTERS_CACHE:
                target_char = CHARACTERS_CACHE[0]

            target_refs: list[str] = []
            if target_char:
                ref_wavs = target_char.get("ref_wavs")
                speaker_embed = target_char.get("speaker_embed")
                if ref_wavs and isinstance(ref_wavs, list):
                    target_refs.extend([str(w).strip() for w in ref_wavs if w and os.path.exists(str(w).strip())])
                elif speaker_embed and os.path.exists(str(speaker_embed).strip()):
                    target_refs.append(str(speaker_embed).strip())

            caption = target_char.get("caption") if target_char else None

            if not text and query_json:
                text = query_json.get("text") or query_json.get("kana") or ""
            if not text:
                text = "こんにちは"

            if get_speech_cpp_engine is None:
                raise RuntimeError("speech_cpp_engine モジュールが利用できません。")

            engine = get_speech_cpp_engine(
                binary_path=GLOBAL_SETTINGS.get("speech_cpp_binary", "speech"),
                model_path=GLOBAL_SETTINGS.get("speech_cpp_model", "irodori-tts-mf"),
                device=GLOBAL_SETTINGS.get("speech_cpp_device", "vulkan"),
                port=int(GLOBAL_SETTINGS.get("speech_cpp_port", 50022)),
            )

            speed_scale = float(query_json.get("speedScale", 1.0)) if query_json else 1.0

            # Prefer registered voice name if available in resident server
            spk_name = f"spk_{speaker_id}"
            if spk_name in getattr(engine, "_registered_voices", {}):
                voice_input = spk_name
            else:
                voice_input = target_refs if target_refs else None

            print(f"[VOICEVOX API speech.cpp] Generating voice for speaker={speaker_id} (voice_input={voice_input}), speed={speed_scale}, text='{text[:20]}'", flush=True)
            wav_bytes, elapsed = engine.synthesize(
                text=text,
                voice_wav=voice_input,
                instructions=caption,
                speed=speed_scale,
                output_format="wav",
                use_server=True,
            )

            out_file = OUTPUT_DIR / f"voicevox_synth_speechcpp_{int(time.time())}.wav"
            out_file.write_bytes(wav_bytes)

            try:
                shutil.copyfile(out_file, LAST_API_WAV_PATH)
            except Exception:
                pass

            try:
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Disposition", "inline; filename=\"synthesis.wav\"")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Headers", "*")
                self.send_header("Access-Control-Allow-Methods", "*")
                self.send_header("Content-Length", str(len(wav_bytes)))
                self.end_headers()
                self.wfile.write(wav_bytes)
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                pass
        except Exception as err:
            print(f"[VOICEVOX API speech.cpp] Synthesis Exception: {err}", file=sys.stderr, flush=True)
            traceback.print_exc()
            self._send_json(500, {"error": f"speech.cpp 音声合成エラー: {err}"})

    def handle_voicevox_synthesis(self, speaker_id: int, text: str, query_json: dict[str, Any]) -> None:
        try:
            current_backend = GLOBAL_SETTINGS.get("inference_backend", "pytorch")
            if current_backend == "speech_cpp":
                self.handle_speech_cpp_voicevox_synthesis(speaker_id, text, query_json)
                return

            target_char = None
            for c in CHARACTERS_CACHE:
                if int(c.get("speaker_id", -1)) == speaker_id:
                    target_char = c
                    break
            if target_char is None and CHARACTERS_CACHE:
                target_char = CHARACTERS_CACHE[0]

            ref_wavs = target_char.get("ref_wavs") if target_char else None
            speaker_embed = target_char.get("speaker_embed") if target_char else None
            lora_adapter = target_char.get("lora_adapter") if target_char else None
            caption = target_char.get("caption") if target_char else None

            if ref_wavs and isinstance(ref_wavs, list):
                ref_wavs = [w for w in ref_wavs if w]
                if not ref_wavs:
                    ref_wavs = None

            if speaker_embed and not str(speaker_embed).strip():
                speaker_embed = None

            if lora_adapter and not str(lora_adapter).strip():
                lora_adapter = None

            # Enforce strict speaker conditioning exclusivity: exactly one of (ref_wavs, ref_embed, no_ref)
            if ref_wavs:
                speaker_embed = None
                no_ref = False
            elif speaker_embed:
                ref_wavs = None
                no_ref = False
            else:
                ref_wavs = None
                speaker_embed = None
                no_ref = True

            if not text and query_json:
                text = query_json.get("text") or query_json.get("kana") or ""

            if not text:
                text = "こんにちは"

            if not caption or not caption.strip():
                caption = "親しみやすく自然なトーンの日本語音声で話してください。"

            speed_scale = float(query_json.get("speedScale", 1.0)) if query_json else 1.0
            volume_scale = float(query_json.get("volumeScale", 1.0)) if query_json else 1.0
            target_sr = int(query_json.get("outputSamplingRate", 24000)) if query_json else 24000

            duration_scale = 1.0 / max(0.2, speed_scale)

            checkpoint_raw = GLOBAL_SETTINGS.get("checkpoint", DEFAULT_CHECKPOINT)
            checkpoint_path = resolve_checkpoint(checkpoint_raw)
            dev = default_runtime_device()

            model_device = GLOBAL_SETTINGS.get("model_device", dev)
            model_precision = GLOBAL_SETTINGS.get("model_precision", "bf16" if (torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else "fp32")
            codec_device = GLOBAL_SETTINGS.get("codec_device", dev)
            codec_precision = GLOBAL_SETTINGS.get("codec_precision", "bf16" if (torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else "fp32")
            compile_model = bool(GLOBAL_SETTINGS.get("compile_model", False))
            compile_dynamic = bool(GLOBAL_SETTINGS.get("compile_dynamic", False))

            num_steps = int(GLOBAL_SETTINGS.get("num_steps", 20))
            tea_cache_strength = float(GLOBAL_SETTINGS.get("tea_cache_strength", 0.7))
            tea_cache_warmup_steps = int(GLOBAL_SETTINGS.get("tea_cache_warmup_steps", 2))

            runtime_key = RuntimeKey(
                checkpoint=checkpoint_path,
                model_device=model_device,
                codec_repo="Aratako/Semantic-DACVAE-Japanese-32dim",
                model_precision=model_precision,
                codec_device=codec_device,
                codec_precision=codec_precision,
                compile_model=compile_model,
                compile_dynamic=compile_dynamic,
            )

            runtime, _ = get_app_runtime(runtime_key)

            sample_req = build_safe_sampling_request(
                text=text,
                caption=caption,
                ref_wavs=ref_wavs,
                ref_embed=speaker_embed,
                no_ref=no_ref,
                num_candidates=1,
                num_steps=num_steps,
                cfg_scale_text=float(GLOBAL_SETTINGS.get("cfg_scale_text", 3.0)),
                cfg_scale_caption=float(GLOBAL_SETTINGS.get("cfg_scale_caption", 3.0)),
                cfg_scale_speaker=float(GLOBAL_SETTINGS.get("cfg_scale_speaker", 5.0)),
                cfg_guidance_mode=str(GLOBAL_SETTINGS.get("cfg_guidance_mode", "independent")).strip().lower(),
                cfg_min_t=float(GLOBAL_SETTINGS.get("cfg_min_t", 0.5)),
                cfg_max_t=float(GLOBAL_SETTINGS.get("cfg_max_t", 1.0)),
                t_schedule_mode=str(GLOBAL_SETTINGS.get("t_schedule_mode", "linear")),
                sway_coeff=float(GLOBAL_SETTINGS.get("sway_coeff", -1.0)),
                duration_scale=duration_scale,
                truncation_factor=float(GLOBAL_SETTINGS["truncation_factor"]) if GLOBAL_SETTINGS.get("truncation_factor") is not None else None,
                trim_tail=bool(GLOBAL_SETTINGS.get("trim_tail", True)),
                lora_adapter=lora_adapter,
                tea_cache_strength=tea_cache_strength,
                tea_cache_warmup_steps=tea_cache_warmup_steps,
            )

            print(f"[VOICEVOX API] Synthesizing speaker_id={speaker_id} (steps={num_steps}, prec={model_precision}, tea_cache={tea_cache_strength}) text='{text}'", flush=True)
            with torch.inference_mode():
                result: SamplingResult = runtime.synthesize(sample_req)

            audios_list = getattr(result, "audios", None)
            if audios_list is None:
                single_audio = getattr(result, "audio", None)
                audios_list = [single_audio] if single_audio is not None else []

            sample_rate = getattr(result, "sample_rate", 48000)

            if not audios_list:
                self._send_json(500, {"error": "No audio generated"})
                return

            wav_tensor = audios_list[0]

            if volume_scale != 1.0:
                wav_tensor = wav_tensor * volume_scale

            if target_sr > 0 and target_sr != sample_rate and 'torchaudio' in sys.modules:
                try:
                    resampler = torchaudio.transforms.Resample(orig_freq=sample_rate, new_freq=target_sr)
                    wav_tensor = resampler(wav_tensor)
                    sample_rate = target_sr
                except Exception as resample_err:
                    print(f"[IrodoriBridge] Resample warning: {resample_err}", file=sys.stderr)

            out_file = OUTPUT_DIR / f"voicevox_synth_{int(time.time())}.wav"
            
            # Save strict 16-bit Signed PCM RIFF WAV format for 100% player/Electron/OneCome compatibility
            pad_start = int(GLOBAL_SETTINGS.get("pad_start_ms", 50))
            pad_end = int(GLOBAL_SETTINGS.get("pad_end_ms", 150))
            save_pcm16_wav(out_file, wav_tensor, sample_rate=sample_rate, pad_start_ms=pad_start, pad_end_ms=pad_end)

            # Purge temporary GPU tensors immediately after saving
            del result, sample_req, wav_tensor, audios_list
            purge_gpu_memory()

            # Copy to Desktop for easy user inspection
            try:
                shutil.copyfile(out_file, LAST_API_WAV_PATH)
            except Exception:
                pass

            wav_bytes = out_file.read_bytes()
            print(f"[VOICEVOX API AUDIO CHECK] Voicevox WAV saved to: {out_file} ({len(wav_bytes)} bytes, sr={sample_rate}Hz)", flush=True)
            print(f"[VOICEVOX API AUDIO CHECK] Copy saved to Desktop: {LAST_API_WAV_PATH}", flush=True)

            try:
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Disposition", "inline; filename=\"synthesis.wav\"")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Headers", "*")
                self.send_header("Access-Control-Allow-Methods", "*")
                self.send_header("Content-Length", str(len(wav_bytes)))
                self.end_headers()
                self.wfile.write(wav_bytes)
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                pass

        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass
        except Exception as err:
            print(f"[VOICEVOX API] Synthesis Exception: {err}", file=sys.stderr, flush=True)
            traceback.print_exc()
            self._send_json(500, {"error": str(err)})

    def handle_speech_cpp_generate(self, params: dict[str, Any]) -> None:
        """Handle generation request using speech.cpp backend."""
        try:
            # Backend boundary parameter sanitization
            clean_params = sanitize_params_for_backend(params, "speech_cpp") if sanitize_params_for_backend else dict(params)

            text = clean_params.get("text", "")
            if not text or not str(text).strip():
                text = "こんにちは！音声合成のテストです。"

            caption = clean_params.get("caption") if clean_params.get("caption") else None

            # Resolve reference audio/speaker files
            ref_wavs = clean_params.get("ref_wavs")
            ref_wav = clean_params.get("ref_wav")
            speaker_embed = clean_params.get("speaker_embed")
            
            target_refs: list[str] = []
            if ref_wavs and isinstance(ref_wavs, list):
                target_refs.extend([str(w).strip() for w in ref_wavs if w and str(w).strip()])
            elif ref_wav and str(ref_wav).strip():
                target_refs.append(str(ref_wav).strip())
            elif speaker_embed and str(speaker_embed).strip():
                target_refs.append(str(speaker_embed).strip())

            # Resolve character if character_id or speaker_id is provided
            target_char = None
            char_id = params.get("character_id") or clean_params.get("character_id")
            spk_id = params.get("speaker_id") if params.get("speaker_id") is not None else clean_params.get("speaker_id")
            if spk_id is None and "speaker" in params:
                spk_id = params.get("speaker")

            if char_id or spk_id is not None:
                for c in CHARACTERS_CACHE:
                    if char_id and str(c.get("id")) == str(char_id):
                        target_char = c
                        break
                    if spk_id is not None and str(c.get("speaker_id")) == str(spk_id):
                        target_char = c
                        break

            # Use the resolved character's references only if no direct reference audio was provided.
            # Never substitute another character when none was specified (no silent fallback).
            if not target_refs:
                if target_char:
                    char_refs = target_char.get("ref_wavs") or []
                    char_embed = target_char.get("speaker_embed")
                    if char_refs and isinstance(char_refs, list):
                        target_refs.extend([str(w).strip() for w in char_refs if w and str(w).strip()])
                    elif char_embed and str(char_embed).strip():
                        target_refs.append(str(char_embed).strip())

                    if not caption and target_char.get("caption"):
                        caption = target_char.get("caption")
                    print(f"[IrodoriBridge speech.cpp] Resolved character '{target_char.get('name')}' (ID: {target_char.get('speaker_id')}) -> {len(target_refs)} reference(s)", flush=True)

            # Filter existing files
            target_refs = [r for r in target_refs if os.path.exists(r)]

            if get_speech_cpp_engine is None:
                raise RuntimeError("speech_cpp_engine モジュールが利用できません。")

            port = int(GLOBAL_SETTINGS.get("speech_cpp_port", 50022))
            if params.get("speech_cpp_port"):
                try:
                    port = int(params["speech_cpp_port"])
                except Exception:
                    pass

            engine = get_speech_cpp_engine(
                binary_path=params.get("speech_cpp_binary") or GLOBAL_SETTINGS.get("speech_cpp_binary", "speech"),
                model_path=params.get("speech_cpp_model") or GLOBAL_SETTINGS.get("speech_cpp_model", "irodori-tts-mf"),
                device=params.get("speech_cpp_device") or GLOBAL_SETTINGS.get("speech_cpp_device", "vulkan"),
                port=port,
            )

            prompt = clean_params.get("prompt")
            duration_scale = clean_params.get("duration_scale")
            speed = clean_params.get("speed")
            cfg_scale_speaker = clean_params.get("cfg_scale_speaker")
            seed = clean_params.get("seed")

            # Check if resolved character corresponds to a registered resident voice
            voice_input: Any = target_refs if target_refs else None
            resolved_spk_id = target_char.get("speaker_id") if target_char else (params.get("speaker_id") or clean_params.get("speaker_id"))
            if resolved_spk_id is not None:
                cand_name = f"spk_{resolved_spk_id}"
                if cand_name in getattr(engine, "_registered_voices", {}):
                    voice_input = cand_name

            print(f"[IrodoriBridge speech.cpp] Starting speech.cpp synthesis: text='{text[:30]}...', voice_input={voice_input}", flush=True)
            t_start = time.time()
            wav_bytes, elapsed = engine.synthesize(
                text=text,
                voice_wav=voice_input,
                instructions=caption,
                prompt=prompt,
                duration_scale=duration_scale,
                speed=speed,
                cfg_scale_speaker=cfg_scale_speaker,
                seed=seed,
                output_format="wav",
                use_server=True,
            )
            gen_duration = time.time() - t_start

            timestamp_str = time.strftime("%Y%m%d_%H%M%S")
            fn = f"irodori_{timestamp_str}_speechcpp_cand1.wav"
            out_path = OUTPUT_DIR / fn
            out_path.write_bytes(wav_bytes)

            stats = getattr(engine, "last_run_stats", {})
            route = stats.get("route", "cli" if target_refs else "server")
            voice_prep_sec = stats.get("voice_prep_sec", 0.0)
            backend_exec_sec = stats.get("backend_exec_sec", gen_duration)
            py_overhead_sec = max(0.0, gen_duration - (voice_prep_sec + backend_exec_sec))

            stage_timings = [
                {"stage": "python_overhead", "duration_sec": round(py_overhead_sec, 4)},
                {"stage": "voice_prep", "duration_sec": round(voice_prep_sec, 4)},
                {"stage": f"speech_cpp_{route}_exec", "duration_sec": round(backend_exec_sec, 4)},
            ]

            print(f"[IrodoriBridge speech.cpp] Generation complete in {gen_duration:.2f}s (route={route}, exec={backend_exec_sec:.2f}s, prep={voice_prep_sec:.2f}s, py_overhead={py_overhead_sec:.4f}s) -> {out_path}", flush=True)

            self._send_json(200, {
                "status": "success",
                "output_paths": [str(out_path)],
                "num_candidates": 1,
                "total_to_decode_sec": gen_duration,
                "used_seed": clean_params.get("seed", 0),
                "route": route,
                "timing_breakdown": {
                    "route": route,
                    "voice_prep_sec": round(voice_prep_sec, 4),
                    "backend_exec_sec": round(backend_exec_sec, 4),
                    "python_overhead_sec": round(py_overhead_sec, 4),
                    "total_sec": round(gen_duration, 4),
                },
                "stage_timings": stage_timings,
                "backend": "speech_cpp",
            })

        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass
        except Exception as err:
            print(f"[IrodoriBridge speech.cpp] Generation Exception: {err}", file=sys.stderr, flush=True)
            traceback.print_exc()
            self._send_json(500, {
                "status": "error",
                "error": f"speech.cpp 推論エラー: {err}",
                "backend": "speech_cpp",
            })

    def handle_generate(self, params: dict[str, Any]) -> None:
        try:
            backend = params.get("inference_backend") or GLOBAL_SETTINGS.get("inference_backend", "pytorch")
            if backend == "speech_cpp":
                self.handle_speech_cpp_generate(params)
                return

            checkpoint_raw = params.get("checkpoint", DEFAULT_CHECKPOINT)
            checkpoint_path = resolve_checkpoint(checkpoint_raw)

            dev = default_runtime_device()
            model_device = params.get("model_device", GLOBAL_SETTINGS.get("model_device", dev))
            default_prec = "bf16" if (torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else "fp32"
            model_precision = params.get("model_precision", GLOBAL_SETTINGS.get("model_precision", default_prec))
            codec_device = params.get("codec_device", GLOBAL_SETTINGS.get("codec_device", dev))
            codec_precision = params.get("codec_precision", GLOBAL_SETTINGS.get("codec_precision", default_prec))

            compile_model = bool(params.get("compile_model", GLOBAL_SETTINGS.get("compile_model", False)))
            compile_dynamic = bool(params.get("compile_dynamic", GLOBAL_SETTINGS.get("compile_dynamic", False)))

            runtime_key = RuntimeKey(
                checkpoint=checkpoint_path,
                model_device=model_device,
                codec_repo="Aratako/Semantic-DACVAE-Japanese-32dim",
                model_precision=model_precision,
                codec_device=codec_device,
                codec_precision=codec_precision,
                compile_model=compile_model,
                compile_dynamic=compile_dynamic,
            )

            print(f"[IrodoriBridge] Loading runtime for checkpoint: {checkpoint_path} (prec={model_precision})", flush=True)
            runtime, reloaded = get_app_runtime(runtime_key)

            text = params.get("text", "")
            if not text or not str(text).strip():
                text = "こんにちは！音声合成のテストです。"

            caption = params.get("caption") if params.get("caption") else None
            if caption and isinstance(caption, str):
                cap_clean = caption.strip()
                # If the prompt is a minimal single keyword like "男性" or "男", expand it to rich acoustic phrasing
                if cap_clean in ("男性", "男", "おとこ", "man", "male"):
                    caption = "低く落ち着いた大人の男性の声。低めのトーンで、深みのある穏やかな語り口。"
                    print(f"[IrodoriBridge] Auto-expanded minimal caption '{cap_clean}' -> '{caption}' for robust male acoustic conditioning.", flush=True)
                elif cap_clean in ("女性", "女", "おんな", "woman", "female"):
                    caption = "落ち着いた大人の女性の声。優しく穏やかなトーンで話す。"
                    print(f"[IrodoriBridge] Auto-expanded minimal caption '{cap_clean}' -> '{caption}'", flush=True)

            ref_wavs = params.get("ref_wavs")
            ref_wav = params.get("ref_wav")
            no_ref = bool(params.get("no_ref", False))

            if ref_wavs and isinstance(ref_wavs, list):
                ref_wavs = [w for w in ref_wavs if w]
            elif ref_wav:
                ref_wavs = [ref_wav]
            else:
                ref_wavs = None

            speaker_embed = params.get("speaker_embed")
            if speaker_embed and not str(speaker_embed).strip():
                speaker_embed = None

            lora_adapter = params.get("lora_adapter")
            if lora_adapter and not str(lora_adapter).strip():
                lora_adapter = None

            # Enforce strict speaker conditioning exclusivity: exactly one of (ref_wavs, ref_embed, no_ref)
            if ref_wavs:
                speaker_embed = None
                no_ref = False
            elif speaker_embed:
                ref_wavs = None
                no_ref = False
            else:
                ref_wavs = None
                speaker_embed = None
                no_ref = True

            # Core Quality & Sampling
            num_candidates = int(params.get("num_candidates", 1))
            num_steps = int(params.get("num_steps", 20))
            cfg_scale = params.get("cfg_scale")
            cfg_scale = float(cfg_scale) if cfg_scale is not None else None
            
            cfg_scale_text = float(params.get("cfg_scale_text", 3.0))
            default_cfg_caption = 3.5 if caption else 3.0
            cfg_scale_caption = float(params.get("cfg_scale_caption", default_cfg_caption))
            cfg_scale_speaker = float(params.get("cfg_scale_speaker", 5.0))
            cfg_guidance_mode = str(params.get("cfg_guidance_mode", "independent")).strip().lower()
            cfg_min_t = float(params.get("cfg_min_t", 0.5))
            cfg_max_t = float(params.get("cfg_max_t", 1.0))

            t_schedule_mode = str(params.get("t_schedule_mode", "linear"))
            sway_coeff = float(params.get("sway_coeff", -1.0))
            duration_scale = float(params.get("duration_scale", 1.0))

            seconds = params.get("seconds")
            seconds = float(seconds) if seconds is not None and float(seconds) > 0 else None

            truncation_factor = params.get("truncation_factor")
            truncation_factor = float(truncation_factor) if truncation_factor is not None and float(truncation_factor) > 0 else None

            rescale_k = params.get("rescale_k")
            rescale_k = float(rescale_k) if rescale_k is not None and float(rescale_k) > 0 else None
            rescale_sigma = params.get("rescale_sigma")
            rescale_sigma = float(rescale_sigma) if rescale_sigma is not None and float(rescale_sigma) > 0 else None

            seed = params.get("seed")
            seed = int(seed) if seed is not None and seed != "" else None

            # Speaker K/V controls
            speaker_kv_scale = params.get("speaker_kv_scale")
            speaker_kv_scale = float(speaker_kv_scale) if speaker_kv_scale is not None and float(speaker_kv_scale) > 0 else None
            speaker_kv_min_t = params.get("speaker_kv_min_t")
            speaker_kv_min_t = float(speaker_kv_min_t) if speaker_kv_min_t is not None else None
            speaker_kv_max_layers = params.get("speaker_kv_max_layers")
            speaker_kv_max_layers = int(speaker_kv_max_layers) if speaker_kv_max_layers is not None and int(speaker_kv_max_layers) > 0 else None
            speaker_uncond_mode = str(params.get("speaker_uncond_mode", "mask"))

            # Reference audio conditioning options
            max_ref_seconds = params.get("max_ref_seconds")
            max_ref_seconds = float(max_ref_seconds) if max_ref_seconds is not None else None
            ref_normalize_db = params.get("ref_normalize_db")
            if ref_normalize_db is not None:
                if str(ref_normalize_db).lower() in ("none", "null", "false"):
                    ref_normalize_db = None
                else:
                    ref_normalize_db = float(ref_normalize_db)
            else:
                ref_normalize_db = -16.0
            ref_ensure_max = bool(params.get("ref_ensure_max", True))

            # Decode mode & Tail trimming
            decode_mode = str(params.get("decode_mode", "sequential"))
            trim_tail = bool(params.get("trim_tail", True))
            tail_window_size = int(params.get("tail_window_size", 20))
            tail_std_threshold = float(params.get("tail_std_threshold", 0.05))
            tail_mean_threshold = float(params.get("tail_mean_threshold", 0.1))

            # Context KV Cache & length limits
            context_kv_cache = bool(params.get("context_kv_cache", True))
            max_text_len = params.get("max_text_len")
            max_text_len = int(max_text_len) if max_text_len is not None and int(max_text_len) > 0 else None
            max_caption_len = params.get("max_caption_len")
            max_caption_len = int(max_caption_len) if max_caption_len is not None and int(max_caption_len) > 0 else None

            # TeaCache
            tea_cache_strength = float(params.get("tea_cache_strength", 0.0))
            tea_cache_cosine_threshold = float(params.get("tea_cache_cosine_threshold", 0.0))
            tea_cache_warmup_steps = int(params.get("tea_cache_warmup_steps", 3))
            tea_cache_max_skip_ratio = float(params.get("tea_cache_max_skip_ratio", 0.5))

            sample_req = build_safe_sampling_request(
                text=text,
                caption=caption,
                ref_wavs=ref_wavs,
                ref_embed=speaker_embed,
                no_ref=no_ref,
                num_candidates=num_candidates,
                num_steps=num_steps,
                cfg_scale=cfg_scale,
                cfg_scale_text=cfg_scale_text,
                cfg_scale_caption=cfg_scale_caption,
                cfg_scale_speaker=cfg_scale_speaker,
                cfg_guidance_mode=cfg_guidance_mode,
                cfg_min_t=cfg_min_t,
                cfg_max_t=cfg_max_t,
                t_schedule_mode=t_schedule_mode,
                sway_coeff=sway_coeff,
                duration_scale=duration_scale,
                seconds=seconds,
                truncation_factor=truncation_factor,
                rescale_k=rescale_k,
                rescale_sigma=rescale_sigma,
                seed=seed,
                speaker_kv_scale=speaker_kv_scale,
                speaker_kv_min_t=speaker_kv_min_t,
                speaker_kv_max_layers=speaker_kv_max_layers,
                speaker_uncond_mode=speaker_uncond_mode,
                max_ref_seconds=max_ref_seconds,
                ref_normalize_db=ref_normalize_db,
                ref_ensure_max=ref_ensure_max,
                decode_mode=decode_mode,
                trim_tail=trim_tail,
                tail_window_size=tail_window_size,
                tail_std_threshold=tail_std_threshold,
                tail_mean_threshold=tail_mean_threshold,
                context_kv_cache=context_kv_cache,
                max_text_len=max_text_len,
                max_caption_len=max_caption_len,
                lora_adapter=lora_adapter,
                tea_cache_strength=tea_cache_strength,
                tea_cache_cosine_threshold=tea_cache_cosine_threshold,
                tea_cache_warmup_steps=tea_cache_warmup_steps,
                tea_cache_max_skip_ratio=tea_cache_max_skip_ratio,
            )

            print(f"[IrodoriBridge] Starting inference (steps={num_steps}, prec={model_precision}, tea_cache={tea_cache_strength}) text='{text[:30]}...'", flush=True)
            t_gen_start = time.time()
            with torch.inference_mode():
                result: SamplingResult = runtime.synthesize(sample_req)
            gen_duration = time.time() - t_gen_start
            print(f"[IrodoriBridge] Synthesis calculation complete in {gen_duration:.2f}s!", flush=True)

            audios_list = getattr(result, "audios", None)
            if audios_list is None:
                single_audio = getattr(result, "audio", None)
                audios_list = [single_audio] if single_audio is not None else []

            sample_rate = getattr(result, "sample_rate", 48000)

            output_paths: list[str] = []
            timestamp_str = time.strftime("%Y%m%d_%H%M%S")

            pad_start_ms = int(params.get("pad_start_ms", GLOBAL_SETTINGS.get("pad_start_ms", 50)))
            pad_end_ms = int(params.get("pad_end_ms", GLOBAL_SETTINGS.get("pad_end_ms", 150)))

            for idx, wav_tensor in enumerate(audios_list):
                fn = f"irodori_{timestamp_str}_cand{idx+1}.wav"
                out_path = OUTPUT_DIR / fn
                save_pcm16_wav(out_path, wav_tensor, sample_rate=sample_rate, pad_start_ms=pad_start_ms, pad_end_ms=pad_end_ms)
                output_paths.append(str(out_path))

            used_seed = getattr(result, "used_seed", seed)
            stage_timings = getattr(result, "stage_timings", [])
            total_to_decode_sec = getattr(result, "total_to_decode", 0.0)

            # Purge temporary GPU tensors immediately
            del result, sample_req, audios_list
            purge_gpu_memory()

            print(f"[IrodoriBridge] Generation complete: {output_paths}", flush=True)

            self._send_json(200, {
                "status": "success",
                "output_paths": output_paths,
                "num_candidates": len(output_paths),
                "total_to_decode_sec": total_to_decode_sec,
                "used_seed": used_seed,
                "stage_timings": stage_timings,
            })

        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass
        except Exception as err:
            print(f"[IrodoriBridge] Generation Exception: {err}", file=sys.stderr, flush=True)
            traceback.print_exc()
            self._send_json(500, {
            "status": "error",
                "error": str(err),
                "traceback": traceback.format_exc()
            })

def start_parent_watchdog() -> None:
    """Monitors the parent process (Tauri application) and immediately self-terminates if parent exits or crashes."""
    parent_pid = os.getppid()
    if parent_pid <= 1:
        return

    def _watch():
        try:
            import ctypes
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            SYNCHRONIZE = 0x00100000
            handle = ctypes.windll.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, False, parent_pid)
            if not handle:
                return
            while True:
                res = ctypes.windll.kernel32.WaitForSingleObject(handle, 1000)
                if res != 0x00000102:  # 0x102 is WAIT_TIMEOUT
                    print(f"[IrodoriBridge Watchdog] Parent process (PID {parent_pid}) terminated. Self-terminating immediately...", flush=True)
                    try:
                        ctypes.windll.kernel32.CloseHandle(handle)
                    except Exception:
                        pass
                    os._exit(0)
        except Exception:
            while True:
                time.sleep(1.0)
                if os.getppid() != parent_pid:
                    print(f"[IrodoriBridge Watchdog] Parent PID changed from {parent_pid}. Self-terminating...", flush=True)
                    os._exit(0)

    t = threading.Thread(target=_watch, daemon=True)
    t.start()

def run_server(
    port: int = 50021,
    preload: bool = False,
    checkpoint: str = DEFAULT_CHECKPOINT,
    device: str = "auto",
    precision: str = "fp32",
    codec_device: str = "auto",
    codec_precision: str = "fp32",
):
    # Start parent liveness watchdog immediately
    start_parent_watchdog()

    if preload:
        preload_model_in_background(
            checkpoint_raw=checkpoint,
            model_device=device,
            model_precision=precision,
            codec_device=codec_device,
            codec_precision=codec_precision,
        )

    server_address = ("127.0.0.1", port)
    
    # Robust socket binding with retry
    httpd = None
    for attempt in range(5):
        try:
            httpd = ThreadedHTTPServer(server_address, IrodoriBridgeHandler)
            break
        except (PermissionError, OSError) as bind_err:
            if attempt < 4:
                print(f"[IrodoriBridge] Port {port} busy ({bind_err}), retrying in 1s... (attempt {attempt+1}/5)", flush=True)
                time.sleep(1.0)
            else:
                print(f"[IrodoriBridge] Port {port} is occupied by another process. Please close previous instances.", file=sys.stderr, flush=True)
                raise

    print(f"[IrodoriBridge] Multi-threaded VOICEVOX Compatible Server running on http://127.0.0.1:{port}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("[IrodoriBridge] Shutting down server...", flush=True)
        httpd.server_close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Irodori-TTS Bridge Server with VOICEVOX API")
    parser.add_argument("--port", type=int, default=50021, help="Port to run server on")
    parser.add_argument("--preload", action="store_true", help="Preload model in background on startup")
    parser.add_argument("--checkpoint", type=str, default=DEFAULT_CHECKPOINT, help="Checkpoint for preloading")
    parser.add_argument("--device", type=str, default="auto", help="Device for model (cuda, cpu, auto)")
    parser.add_argument("--precision", type=str, default="fp32", help="Model precision (fp32, bf16, int8)")
    parser.add_argument("--codec-device", type=str, default="auto", help="Device for codec (cuda, cpu, auto)")
    parser.add_argument("--codec-precision", type=str, default="fp32", help="Codec precision (fp32, bf16, int8)")
    args, unknown = parser.parse_known_args()
    if unknown:
        print(f"[IrodoriBridge] Ignoring unknown arguments: {unknown}", flush=True)
    run_server(
        port=args.port,
        preload=args.preload,
        checkpoint=args.checkpoint,
        device=args.device,
        precision=args.precision,
        codec_device=args.codec_device,
        codec_precision=args.codec_precision,
    )
