"""
capabilities.py - Inference backend capability matrix and parameter validation.
Defines supported features and parameter filtering for PyTorch and speech.cpp.
"""

from __future__ import annotations

from typing import Any, Dict, Optional

BACKEND_FEATURES = {
    "pytorch": {
        "voice_synthesis": True,
        "ref_wav_clone": True,
        "prompt_caption": True,
        "speaker_embed": True,
        "lora_adapter": True,
        "convrot_int8": True,
        "tea_cache": True,
        "torch_compile": True,
        "advanced_cfg": True,
        "speaker_kv_cache": True,
        "precision_selection": True,
        "pad_silence": True,
    },
    "speech_cpp": {
        "voice_synthesis": True,
        "ref_wav_clone": True,
        "prompt_caption": True,
        "speaker_embed": False,
        "lora_adapter": False,
        "convrot_int8": False,
        "tea_cache": False,
        "torch_compile": False,
        "advanced_cfg": False,
        "speaker_kv_cache": False,
        "precision_selection": False,
        "pad_silence": True,
    },
}

FEATURE_UNSUPPORTED_REASONS = {
    "speech_cpp": {
        "speaker_embed": "speech.cpp では未対応です。参照音声 WAV をご利用ください。",
        "lora_adapter": "speech.cpp は現在 LoRA アダプターの動的適用に対応していません。",
        "convrot_int8": "speech.cpp では GGUF 形式の量子化モデルを使用します。",
        "tea_cache": "speech.cpp は C++ ネイティブ実装のため TeaCache は非対応です。",
        "torch_compile": "speech.cpp は C++ ネイティブ実行のため Torch Compile は不要です。",
        "advanced_cfg": "speech.cpp は標準 CFG スケールのみ対応しています。",
        "speaker_kv_cache": "speech.cpp バックエンドでは未対応です。",
        "precision_selection": "speech.cpp では読み込む GGUF モデルの量子化型に依存します。",
    }
}

PARAM_FEATURE_MAP = {
    "lora_adapter": "lora_adapter",
    "tea_cache_strength": "tea_cache",
    "tea_cache_cosine_threshold": "tea_cache",
    "tea_cache_warmup_steps": "tea_cache",
    "tea_cache_max_skip_ratio": "tea_cache",
    "compile_model": "torch_compile",
    "compile_dynamic": "torch_compile",
    "cfg_guidance_mode": "advanced_cfg",
    "cfg_min_t": "advanced_cfg",
    "cfg_max_t": "advanced_cfg",
    "sway_coeff": "advanced_cfg",
    "t_schedule_mode": "advanced_cfg",
    "speaker_kv_scale": "speaker_kv_cache",
    "speaker_kv_min_t": "speaker_kv_cache",
    "speaker_kv_max_layers": "speaker_kv_cache",
    "speaker_uncond_mode": "speaker_kv_cache",
    "model_precision": "precision_selection",
    "codec_precision": "precision_selection",
    "speaker_embed": "speaker_embed",
}


def is_feature_supported(backend: str, feature: str) -> bool:
    """Return True if the backend supports the given feature."""
    backend_key = "speech_cpp" if backend == "speech_cpp" else "pytorch"
    return BACKEND_FEATURES.get(backend_key, {}).get(feature, False)


def get_feature_unsupported_reason(backend: str, feature: str) -> Optional[str]:
    """Return a descriptive message why the feature is not supported."""
    backend_key = "speech_cpp" if backend == "speech_cpp" else "pytorch"
    if is_feature_supported(backend_key, feature):
        return None
    return FEATURE_UNSUPPORTED_REASONS.get(backend_key, {}).get(
        feature, f"{backend} バックエンドでは未対応です。"
    )


def sanitize_params_for_backend(params: Dict[str, Any], backend: str) -> Dict[str, Any]:
    """
    Sanitize parameters for backend execution.
    For speech_cpp, removes unsupported parameters (or sets them to safe neutral values)
    without modifying the original params dictionary.
    """
    cleaned = dict(params)
    backend_key = "speech_cpp" if backend == "speech_cpp" else "pytorch"

    if backend_key == "speech_cpp":
        # Remove parameters not supported by speech.cpp
        unsupported_keys = [
            "lora_adapter",
            "speaker_embed",
            "compile_model",
            "compile_dynamic",
            "tea_cache_strength",
            "tea_cache_cosine_threshold",
            "tea_cache_warmup_steps",
            "tea_cache_max_skip_ratio",
            "speaker_kv_scale",
            "speaker_kv_min_t",
            "speaker_kv_max_layers",
            "speaker_uncond_mode",
            "sway_coeff",
            "t_schedule_mode",
            "cfg_min_t",
            "cfg_max_t",
            "cfg_guidance_mode",
        ]
        for key in unsupported_keys:
            if key in cleaned:
                cleaned.pop(key, None)

    return cleaned


def get_backend_capabilities_summary() -> Dict[str, Any]:
    """Return complete capabilities dictionary for API responses."""
    return {
        "features": BACKEND_FEATURES,
        "reasons": FEATURE_UNSUPPORTED_REASONS,
        "param_map": PARAM_FEATURE_MAP,
    }
