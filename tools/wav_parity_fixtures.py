#!/usr/bin/env python3
"""
Generate WAV fixtures and the Python bridge's merge / trim / normalize outputs for them, so the
Rust port (src-tauri/src/wav_tools.rs) can be checked against the original implementation:

    python tools/wav_parity_fixtures.py <dir>
    WAV_PARITY_DIR=<dir> cargo test --manifest-path src-tauri/Cargo.toml wav_parity -- --ignored
"""

import json
import math
import sys
import wave
from pathlib import Path
from unittest.mock import MagicMock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "python_backend"))

import numpy as np  # noqa: E402
from irodori_bridge_server import IrodoriBridgeHandler  # noqa: E402


def write_wav(path: Path, samples: np.ndarray, rate: int, channels: int, width: int) -> str:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(width)
        w.setframerate(rate)
        w.writeframes(samples.tobytes())
    return str(path)


def tone(rate: int, seconds: float, amp: float, silence_head: float = 0.0, silence_tail: float = 0.0) -> np.ndarray:
    t = np.arange(int(rate * seconds)) / rate
    body = amp * np.sin(2 * math.pi * 220 * t) * (0.6 + 0.4 * np.sin(2 * math.pi * 3 * t))
    return np.concatenate([np.zeros(int(rate * silence_head)), body, np.zeros(int(rate * silence_tail))])


def call(method: str, params: dict) -> dict:
    handler = MagicMock()
    sent = {}
    handler._send_json = lambda status, data: sent.update(status=status, data=data)
    getattr(IrodoriBridgeHandler, method)(handler, params)
    if sent.get("status") != 200:
        raise RuntimeError(f"{method} failed: {sent}")
    return sent["data"]


def main() -> None:
    out = Path(sys.argv[1]).resolve()
    out.mkdir(parents=True, exist_ok=True)

    a = write_wav(out / "a16.wav", (tone(48000, 0.8, 0.5, 0.3, 0.4) * 32767).astype(np.int16), 48000, 1, 2)
    b = write_wav(out / "b16.wav", (tone(48000, 0.5, 0.9) * 32767).astype(np.int16), 48000, 1, 2)
    st = np.stack([tone(24000, 0.6, 0.3, 0.2, 0.2), tone(24000, 0.6, 0.1, 0.2, 0.2)], axis=1)
    s = write_wav(out / "stereo16.wav", (st * 32767).astype(np.int16).reshape(-1), 24000, 2, 2)
    q = write_wav(out / "a32.wav", (tone(16000, 0.5, 0.4, 0.1, 0.1) * 2147483647).astype(np.int32), 16000, 1, 4)

    cases = [
        ("merge", "handle_merge_wavs", {"paths": [a, b, a], "silence_ms": 150}),
        ("merge", "handle_merge_wavs", {"paths": [b, a], "silence_ms": 0}),
        ("trim", "handle_trim_wav", {"path": a, "auto_trim_silence": True, "threshold_db": -42.0, "fade_ms": 15}),
        ("trim", "handle_trim_wav", {"path": a, "start_sec": 0.25, "end_sec": 0.9, "fade_ms": 30}),
        ("trim", "handle_trim_wav", {"path": s, "auto_trim_silence": True, "threshold_db": -30.0, "fade_ms": 10}),
        ("trim", "handle_trim_wav", {"path": q, "auto_trim_silence": True, "fade_ms": 20}),
        ("normalize", "handle_normalize_wav", {"path": a, "target_db": -0.5}),
        ("normalize", "handle_normalize_wav", {"path": s, "target_db": -6.0}),
        ("normalize", "handle_normalize_wav", {"path": q, "target_db": -1.0}),
    ]
    manifest = []
    for i, (op, method, params) in enumerate(cases):
        py_out = str(out / f"python_{i}_{op}.wav")
        call(method, {**params, "output_path": py_out})
        manifest.append({"name": f"{i}_{op}", "op": op, "params": params, "python_output": py_out})
    (out / "cases.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{len(manifest)} cases written to {out}")


if __name__ == "__main__":
    main()
