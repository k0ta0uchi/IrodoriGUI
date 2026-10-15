#!/usr/bin/env python3
"""
benchmark_backend.py - Enterprise-Grade Benchmark Tool for Irodori-TTS.
Compares PyTorch and speech.cpp inference engines across:
- Real-Time Factor (RTF), Elapsed Time, and Time To First Token/Audio (TTFT)
- Cold-start vs Warm-start latency, P50/P90/P95 percentiles, and Jitter (StdDev)
- Live Memory Profiling (Baseline, Peak, Delta, Residual, and Time-Series Tracking for RAM and GPU VRAM)
- Memory Leak and Drift Detection across repetitive runs (MB/run slope)
- Character Throughput (chars/sec) & Text Length Scaling (short, medium, long, super-long)
- Audio Quality Metrics (RMS dBFS, Silence Ratio, Peak Amplitude, Clipping Detection)
- Interactive HTML Reports with 4 dynamic Canvas charts, CSV, and JSON outputs.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import os
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

APP_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP_DIR / "python_backend"))


# ==============================================================================
# 1. System Memory & Audio Quality Metrics
# ==============================================================================

def measure_memory_usage() -> Dict[str, Optional[float]]:
    """
    Capture current system RAM and GPU VRAM usage in Gigabytes using multi-layered fallback:
    1. RAM: psutil.virtual_memory() -> Windows GlobalMemoryStatusEx
    2. VRAM: nvidia-smi (instant, torch-independent, low-overhead) -> torch.cuda.mem_get_info()
    """
    ram_gb: Optional[float] = None
    vram_gb: Optional[float] = None

    # RAM measurement
    try:
        import psutil
        mem = psutil.virtual_memory()
        ram_gb = round(mem.used / (1024**3), 3)
    except Exception:
        try:
            import ctypes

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
            ram_gb = round((stat.ullTotalPhys - stat.ullAvailPhys) / (1024**3), 3)
        except Exception:
            pass

    # GPU VRAM measurement via nvidia-smi (works for PyTorch, speech.cpp Vulkan, etc.)
    try:
        flags = 0x08000000 if sys.platform == "win32" else 0  # CREATE_NO_WINDOW
        res = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
            creationflags=flags,
            timeout=0.6,
            text=True,
        )
        first_line = res.strip().splitlines()[0]
        used_mb = float(first_line.strip())
        vram_gb = round(used_mb / 1024.0, 3)
    except Exception:
        try:
            import torch
            if torch.cuda.is_available():
                free_b, total_b = torch.cuda.mem_get_info()
                vram_gb = round((total_b - free_b) / (1024**3), 3)
        except Exception:
            pass

    return {
        "ram_used_gb": ram_gb,
        "vram_used_gb": vram_gb,
    }


class LiveMemoryTracker:
    """
    Background sampling tracker that records memory usage every 50-80ms during synthesis.
    Captures: baseline, peak, peak delta, post-run residual, drift, and time-series samples.
    """

    def __init__(self, interval_sec: float = 0.06):
        self.interval = interval_sec
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self.samples: List[Dict[str, float]] = []
        self.baseline: Dict[str, Optional[float]] = {}
        self.peak_ram_gb: Optional[float] = None
        self.peak_vram_gb: Optional[float] = None
        self.t0: float = 0.0

    def start(self):
        self.baseline = measure_memory_usage()
        self.samples = []
        self.t0 = time.perf_counter()
        self.peak_ram_gb = self.baseline.get("ram_used_gb")
        self.peak_vram_gb = self.baseline.get("vram_used_gb")

        self._stop_event.clear()
        self._thread = threading.Thread(target=self._poll_loop, daemon=True)
        self._thread.start()

    def _poll_loop(self):
        while not self._stop_event.is_set():
            now = time.perf_counter() - self.t0
            mem = measure_memory_usage()
            ram = mem.get("ram_used_gb")
            vram = mem.get("vram_used_gb")

            if ram is not None:
                if self.peak_ram_gb is None or ram > self.peak_ram_gb:
                    self.peak_ram_gb = ram
            if vram is not None:
                if self.peak_vram_gb is None or vram > self.peak_vram_gb:
                    self.peak_vram_gb = vram

            self.samples.append({
                "time_sec": round(now, 3),
                "ram_gb": ram or 0.0,
                "vram_gb": vram or 0.0,
            })
            time.sleep(self.interval)

    def stop(self) -> Dict[str, Any]:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.0)

        residual = measure_memory_usage()
        b_ram = self.baseline.get("ram_used_gb")
        b_vram = self.baseline.get("vram_used_gb")
        r_ram = residual.get("ram_used_gb")
        r_vram = residual.get("vram_used_gb")

        ram_delta = round(self.peak_ram_gb - b_ram, 3) if (self.peak_ram_gb is not None and b_ram is not None) else None
        vram_delta = round(self.peak_vram_gb - b_vram, 3) if (self.peak_vram_gb is not None and b_vram is not None) else None

        ram_drift = round(r_ram - b_ram, 3) if (r_ram is not None and b_ram is not None) else None
        vram_drift = round(r_vram - b_vram, 3) if (r_vram is not None and b_vram is not None) else None

        return {
            "baseline_ram_gb": b_ram,
            "baseline_vram_gb": b_vram,
            "peak_ram_gb": self.peak_ram_gb,
            "peak_vram_gb": self.peak_vram_gb,
            "ram_delta_gb": ram_delta,
            "vram_delta_gb": vram_delta,
            "residual_ram_gb": r_ram,
            "residual_vram_gb": r_vram,
            "ram_drift_gb": ram_drift,
            "vram_drift_gb": vram_drift,
            "timeline": self.samples[:60],  # Bound payload size for JSON storage
        }


def analyze_wav_file(wav_path_or_bytes: Any) -> Tuple[float, int, int]:
    """Return (duration_sec, sample_rate, num_channels)."""
    try:
        if isinstance(wav_path_or_bytes, (str, Path)):
            with wave.open(str(wav_path_or_bytes), "rb") as w:
                nchannels = w.getnchannels()
                framerate = w.getframerate()
                nframes = w.getnframes()
                duration = nframes / float(framerate) if framerate > 0 else 0.0
                return round(duration, 3), framerate, nchannels
        else:
            with wave.open(io.BytesIO(wav_path_or_bytes), "rb") as w:
                nchannels = w.getnchannels()
                framerate = w.getframerate()
                nframes = w.getnframes()
                duration = nframes / float(framerate) if framerate > 0 else 0.0
                return round(duration, 3), framerate, nchannels
    except Exception:
        return 0.0, 0, 0


def analyze_audio_quality(wav_path_or_bytes: Any) -> Dict[str, Any]:
    """
    Calculates audio quality metrics: RMS dBFS, Peak Amplitude, Clipping detection,
    and Silence Ratio (frames below -45 dBFS).
    """
    try:
        if isinstance(wav_path_or_bytes, (str, Path)):
            f = wave.open(str(wav_path_or_bytes), "rb")
        else:
            f = wave.open(io.BytesIO(wav_path_or_bytes), "rb")

        with f:
            nchannels = f.getnchannels()
            sampwidth = f.getsampwidth()
            framerate = f.getframerate()
            nframes = f.getnframes()
            if nframes == 0 or sampwidth != 2:
                return {
                    "rms_dbfs": None,
                    "peak_amplitude": None,
                    "is_clipped": False,
                    "silence_ratio": None,
                }

            raw = f.readframes(nframes)
            num_samples = len(raw) // 2
            samples = struct.unpack(f"<{num_samples}h", raw)
            if not samples:
                return {
                    "rms_dbfs": None,
                    "peak_amplitude": None,
                    "is_clipped": False,
                    "silence_ratio": None,
                }

            if nchannels > 1:
                samples = samples[::nchannels]

            max_val = 32768.0
            float_samples = [s / max_val for s in samples]

            peak = max(abs(s) for s in float_samples)
            is_clipped = peak >= 0.999

            sum_sq = sum(s * s for s in float_samples)
            rms = math.sqrt(sum_sq / len(float_samples))
            rms_dbfs = round(20 * math.log10(max(1e-5, rms)), 2)

            # Silence analysis in 20ms chunks
            chunk_size = max(1, int(framerate * 0.02))
            silent_chunks = 0
            total_chunks = len(float_samples) // chunk_size
            silence_thresh = 10 ** (-45.0 / 20.0)  # -45 dBFS

            for i in range(total_chunks):
                chunk = float_samples[i * chunk_size : (i + 1) * chunk_size]
                chunk_rms = math.sqrt(sum(s * s for s in chunk) / len(chunk))
                if chunk_rms < silence_thresh:
                    silent_chunks += 1

            silence_ratio = round(silent_chunks / max(1, total_chunks), 3)

            return {
                "rms_dbfs": rms_dbfs,
                "peak_amplitude": round(peak, 3),
                "is_clipped": is_clipped,
                "silence_ratio": silence_ratio,
            }
    except Exception:
        return {
            "rms_dbfs": None,
            "peak_amplitude": None,
            "is_clipped": False,
            "silence_ratio": None,
        }


# ==============================================================================
# 2. Advanced Statistics & Leak Profiler
# ==============================================================================

def percentile(sorted_vals: List[float], p: float) -> float:
    """Calculate percentile from sorted list."""
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * p
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return sorted_vals[int(k)]
    d0 = sorted_vals[int(f)] * (c - k)
    d1 = sorted_vals[int(c)] * (k - f)
    return d0 + d1


def calculate_extended_stats(runs: List[Dict[str, Any]], text_len: int) -> Dict[str, Any]:
    """
    Computes comprehensive statistics for runs:
    - Mean, Median (P50), P90, P95, Min, Max, StdDev (Jitter)
    - Cold-start (Run 1) vs Warm Mean (Runs 2..N)
    - Character processing throughput (chars/sec)
    - Average Peak RAM/VRAM and Residual Drift Slope (MB/run linear regression)
    - Audio Quality averages (RMS, Silence Ratio, Clipping Count)
    """
    successful = [r for r in runs if r.get("success")]
    if not successful:
        return {
            "total_runs": len(runs),
            "successful_runs": 0,
            "failed_runs": len(runs),
            "avg_elapsed_sec": None,
            "median_elapsed_sec": None,
            "p90_elapsed_sec": None,
            "p95_elapsed_sec": None,
            "min_elapsed_sec": None,
            "max_elapsed_sec": None,
            "std_dev_sec": None,
            "cold_start_sec": None,
            "warm_avg_sec": None,
            "chars_per_sec": None,
            "avg_rtf": None,
            "avg_audio_duration_sec": None,
            "avg_peak_vram_gb": None,
            "avg_peak_ram_gb": None,
            "vram_drift_mb_per_run": None,
            "ram_drift_mb_per_run": None,
            "leak_diagnosis": "N/A",
            "avg_rms_dbfs": None,
            "avg_silence_ratio": None,
            "clipping_count": 0,
        }

    elapsed_list = [r["elapsed_sec"] for r in successful if r.get("elapsed_sec") is not None]
    sorted_elapsed = sorted(elapsed_list)
    n = len(sorted_elapsed)

    mean_elapsed = round(sum(sorted_elapsed) / n, 4)
    median_elapsed = round(percentile(sorted_elapsed, 0.5), 4)
    p90_elapsed = round(percentile(sorted_elapsed, 0.9), 4)
    p95_elapsed = round(percentile(sorted_elapsed, 0.95), 4)
    min_elapsed = round(sorted_elapsed[0], 4)
    max_elapsed = round(sorted_elapsed[-1], 4)

    # Standard Deviation (Jitter)
    variance = sum((x - mean_elapsed) ** 2 for x in sorted_elapsed) / max(1, n - 1)
    std_dev = round(math.sqrt(variance), 4) if n > 1 else 0.0

    # Cold start (first run) vs Warm mean (runs 2..N)
    cold_start = successful[0]["elapsed_sec"]
    warm_runs = [r["elapsed_sec"] for r in successful[1:] if r.get("elapsed_sec") is not None]
    warm_avg = round(sum(warm_runs) / len(warm_runs), 4) if warm_runs else cold_start

    # Throughput (chars / warm second)
    chars_per_sec = round(text_len / max(0.01, warm_avg), 2) if warm_avg > 0 else None

    # RTF
    rtfs = [r["rtf"] for r in successful if r.get("rtf") is not None]
    avg_rtf = round(sum(rtfs) / len(rtfs), 4) if rtfs else None

    # Audio duration
    durs = [r["audio_duration_sec"] for r in successful if r.get("audio_duration_sec")]
    avg_dur = round(sum(durs) / len(durs), 3) if durs else None

    # Memory Averages
    peak_vrams = [r["mem_profile"]["peak_vram_gb"] for r in successful if r.get("mem_profile", {}).get("peak_vram_gb") is not None]
    peak_rams = [r["mem_profile"]["peak_ram_gb"] for r in successful if r.get("mem_profile", {}).get("peak_ram_gb") is not None]
    avg_peak_vram = round(sum(peak_vrams) / len(peak_vrams), 3) if peak_vrams else None
    avg_peak_ram = round(sum(peak_rams) / len(peak_rams), 3) if peak_rams else None

    # Drift Slope (linear regression of residual memory vs run index)
    vram_drift_mb: Optional[float] = None
    ram_drift_mb: Optional[float] = None
    leak_diagnosis = "LEAK_FREE"

    residual_vram_pts = [
        (i, r["mem_profile"].get("residual_vram_gb"))
        for i, r in enumerate(successful)
        if r.get("mem_profile", {}).get("residual_vram_gb") is not None
    ]
    if len(residual_vram_pts) >= 3:
        # Simple slope: sum((x - mx)*(y - my)) / sum((x - mx)^2)
        xs = [p[0] for p in residual_vram_pts]
        ys = [p[1] * 1024.0 for p in residual_vram_pts]  # convert to MB
        mx = sum(xs) / len(xs)
        my = sum(ys) / len(ys)
        denom = sum((x - mx) ** 2 for x in xs)
        if denom > 0:
            slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / denom
            vram_drift_mb = round(slope, 2)
            if vram_drift_mb > 15.0:  # Gaining more than 15MB VRAM per run
                leak_diagnosis = "VRAM_DRIFT_DETECTED"

    residual_ram_pts = [
        (i, r["mem_profile"].get("residual_ram_gb"))
        for i, r in enumerate(successful)
        if r.get("mem_profile", {}).get("residual_ram_gb") is not None
    ]
    if len(residual_ram_pts) >= 3:
        xs = [p[0] for p in residual_ram_pts]
        ys = [p[1] * 1024.0 for p in residual_ram_pts]
        mx = sum(xs) / len(xs)
        my = sum(ys) / len(ys)
        denom = sum((x - mx) ** 2 for x in xs)
        if denom > 0:
            slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / denom
            ram_drift_mb = round(slope, 2)
            if ram_drift_mb > 25.0 and leak_diagnosis == "LEAK_FREE":
                leak_diagnosis = "RAM_DRIFT_DETECTED"

    # Audio quality metrics
    rms_list = [r["audio_quality"]["rms_dbfs"] for r in successful if r.get("audio_quality", {}).get("rms_dbfs") is not None]
    sil_list = [r["audio_quality"]["silence_ratio"] for r in successful if r.get("audio_quality", {}).get("silence_ratio") is not None]
    clipped_count = sum(1 for r in successful if r.get("audio_quality", {}).get("is_clipped"))

    avg_rms = round(sum(rms_list) / len(rms_list), 2) if rms_list else None
    avg_sil = round(sum(sil_list) / len(sil_list), 3) if sil_list else None

    return {
        "total_runs": len(runs),
        "successful_runs": len(successful),
        "failed_runs": len(runs) - len(successful),
        "avg_elapsed_sec": mean_elapsed,
        "median_elapsed_sec": median_elapsed,
        "p90_elapsed_sec": p90_elapsed,
        "p95_elapsed_sec": p95_elapsed,
        "min_elapsed_sec": min_elapsed,
        "max_elapsed_sec": max_elapsed,
        "std_dev_sec": std_dev,
        "cold_start_sec": cold_start,
        "warm_avg_sec": warm_avg,
        "chars_per_sec": chars_per_sec,
        "avg_rtf": avg_rtf,
        "avg_audio_duration_sec": avg_dur,
        "avg_peak_vram_gb": avg_peak_vram,
        "avg_peak_ram_gb": avg_peak_ram,
        "vram_drift_mb_per_run": vram_drift_mb,
        "ram_drift_mb_per_run": ram_drift_mb,
        "leak_diagnosis": leak_diagnosis,
        "avg_rms_dbfs": avg_rms,
        "avg_silence_ratio": avg_sil,
        "clipping_count": clipped_count,
    }


# ==============================================================================
# 3. Managed Backend Server (Auto-Launch & Standalone Support)
# ==============================================================================

class ManagedBackendServer:
    """
    Context manager that ensures the backend server is reachable.
    If the target server is local and currently offline, it automatically starts
    a background Python bridge server instance, awaits health check readiness,
    and cleanly terminates it upon exiting the context.
    If the server was already running (e.g. GUI app or user-launched server),
    it attaches to it and leaves it untouched when exiting.
    """

    @staticmethod
    def find_backend_python() -> str:
        """Resolve python interpreter with Irodori-TTS and PyTorch dependencies."""
        env_py = os.environ.get("PYTHON_EXECUTABLE") or os.environ.get("IRODORI_PYTHON")
        if env_py and os.path.isfile(env_py):
            return env_py

        candidates = [
            Path(r"J:\Irodori-TTS\.venv\Scripts\python.exe"),
            APP_DIR / ".venv" / "Scripts" / "python.exe",
            APP_DIR / "Irodori-TTS" / ".venv" / "Scripts" / "python.exe",
            APP_DIR.parent / "Irodori-TTS" / ".venv" / "Scripts" / "python.exe",
            Path("Irodori-TTS/.venv/Scripts/python.exe"),
            Path(r"J:\Irodori-TTS\.venv\bin\python"),
        ]
        for cand in candidates:
            if cand.exists() and cand.is_file():
                return str(cand.resolve())

        return sys.executable

    def __init__(
        self,
        server_url: str = "http://127.0.0.1:50021",
        enabled: bool = True,
        mock_mode: bool = False,
    ) -> None:
        self.server_url = server_url.rstrip("/")
        self.enabled = enabled
        self.mock_mode = mock_mode
        self.process: Optional[subprocess.Popen] = None
        self.was_already_running = False

    def is_online(self) -> bool:
        if self.mock_mode:
            return True
        try:
            req = urllib.request.Request(f"{self.server_url}/api/status")
            with urllib.request.urlopen(req, timeout=1.5) as resp:
                return resp.status == 200
        except Exception:
            return False

    def __enter__(self) -> "ManagedBackendServer":
        if self.mock_mode:
            return self

        if self.is_online():
            self.was_already_running = True
            print(f"ℹ️ 稼働中のバックエンドサーバー ({self.server_url}) を検出しました。そのまま利用します。")
            return self

        if not self.enabled:
            print(f"⚠️ サーバー ({self.server_url}) が未起動で、自動起動は無効化されています。")
            return self

        parsed = urllib.parse.urlparse(self.server_url)
        hostname = parsed.hostname or "127.0.0.1"
        port = parsed.port or 50021

        if hostname not in ("127.0.0.1", "localhost", "0.0.0.0", "::1"):
            print(f"ℹ️ リモートホスト ({self.server_url}) のため、ローカルでの自動起動はスキップします。")
            return self

        bridge_script = APP_DIR / "python_backend" / "irodori_bridge_server.py"
        if not bridge_script.exists():
            print(f"⚠️ バックエンドスクリプトが見つかりません: {bridge_script}")
            return self

        python_bin = self.find_backend_python()
        print(f"⚡ バックエンドサーバーが未起動のため、一時サーバーを自動起動しています (ポート: {port}, Python: {Path(python_bin).name})...")

        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUTF8"] = "1"

        cmd = [python_bin, str(bridge_script), "--port", str(port)]
        flags = 0x08000000 if sys.platform == "win32" else 0  # CREATE_NO_WINDOW

        self.process = subprocess.Popen(
            cmd,
            cwd=str(APP_DIR),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=flags,
        )

        t_start = time.time()
        ready = False
        print("  ⏳ サーバーの起動とモデル初期化を待機中", end="", flush=True)
        while time.time() - t_start < 45.0:
            if self.process.poll() is not None:
                out = self.process.stdout.read() if self.process.stdout else ""
                print(" ✗")
                raise RuntimeError(f"バックエンドサーバーの起動プロセスが終了しました:\n{out}")
            if self.is_online():
                ready = True
                break
            time.sleep(0.8)
            print(".", end="", flush=True)

        if ready:
            print(f" ✓ 準備完了! ({time.time() - t_start:.1f}s)")
        else:
            print(" ✗ タイムアウト")
            self._terminate_process()
            raise TimeoutError("バックエンドサーバーの起動待機がタイムアウトしました。")

        return self

    def _terminate_process(self) -> None:
        if self.process and self.process.poll() is None:
            try:
                self.process.terminate()
                self.process.wait(timeout=5.0)
            except Exception:
                try:
                    self.process.kill()
                except Exception:
                    pass
            self.process = None

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        if self.process and not self.was_already_running:
            print("\n🧹 自動起動したバックエンドサーバーを停止しています...", end="", flush=True)
            self._terminate_process()
            print(" ✓ 停止完了")


# ==============================================================================
# 4. Benchmark Runner Core
# ==============================================================================

class BackendBenchmarkRunner:
    """Orchestrates comprehensive benchmark passes across PyTorch and speech.cpp engines."""

    def __init__(
        self,
        server_url: str = "http://127.0.0.1:50021",
        output_dir: Optional[Path] = None,
        mock_mode: bool = False,
    ) -> None:
        self.server_url = server_url.rstrip("/")
        self.output_dir = output_dir or (APP_DIR / "benchmark_results")
        self.audio_dir = self.output_dir / "audio"
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.audio_dir.mkdir(parents=True, exist_ok=True)
        self.mock_mode = mock_mode

    def is_server_online(self) -> bool:
        if self.mock_mode:
            return True
        try:
            req = urllib.request.Request(f"{self.server_url}/api/status")
            with urllib.request.urlopen(req, timeout=2.0) as resp:
                return resp.status == 200
        except Exception:
            return False

    def run_synthesis_request(
        self,
        backend: str,
        text: str,
        ref_wav: Optional[str] = None,
        caption: Optional[str] = None,
        config_override: Optional[Dict[str, Any]] = None,
        save_audio_path: Optional[Path] = None,
    ) -> Dict[str, Any]:
        """Execute a single synthesis pass, capturing live memory and audio quality."""
        tracker = LiveMemoryTracker(interval_sec=0.05)
        tracker.start()
        t_start = time.perf_counter()

        if self.mock_mode:
            # High-fidelity mock pass for automated unit tests
            time.sleep(0.04 if backend == "speech_cpp" else 0.08)
            elapsed = time.perf_counter() - t_start
            mem_profile = tracker.stop()
            mock_duration = round(len(text) * 0.08 + 1.2, 2)
            rtf = round(elapsed / mock_duration, 4)

            # Generate dummy WAV
            wav_bytes = b""
            if save_audio_path:
                with wave.open(str(save_audio_path), "wb") as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(24000)
                    w.writeframes(b"\x00\x00" * int(24000 * mock_duration))
                audio_quality = analyze_audio_quality(save_audio_path)
            else:
                audio_quality = {"rms_dbfs": -20.0, "peak_amplitude": 0.8, "is_clipped": False, "silence_ratio": 0.1}

            return {
                "success": True,
                "ttft_sec": round(elapsed * 0.35, 4),
                "elapsed_sec": round(elapsed, 4),
                "audio_duration_sec": mock_duration,
                "rtf": rtf,
                "sample_rate": 24000,
                "audio_path": str(save_audio_path) if save_audio_path else None,
                "route": "server",
                "timing_breakdown": {
                    "route": "server",
                    "voice_prep_sec": 0.0,
                    "backend_exec_sec": round(elapsed * 0.9, 4),
                    "python_overhead_sec": 0.0 if backend == "speech_cpp" else 0.02,
                    "total_sec": round(elapsed, 4),
                },
                "mem_profile": mem_profile,
                "audio_quality": audio_quality,
                "error": None,
            }

        # Real synthesis pass via HTTP API
        payload: Dict[str, Any] = {
            "inference_backend": backend,
            "text": text,
        }
        if ref_wav:
            payload["ref_wavs"] = [ref_wav]
        if caption:
            payload["caption"] = caption
        if config_override:
            payload.update(config_override)

        req_data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            f"{self.server_url}/api/generate",
            data=req_data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        ttft: Optional[float] = None
        try:
            with urllib.request.urlopen(req, timeout=120.0) as resp:
                ttft = time.perf_counter() - t_start
                resp_bytes = resp.read()
                elapsed = time.perf_counter() - t_start
                data = json.loads(resp_bytes.decode("utf-8"))

            mem_profile = tracker.stop()

            if data.get("status") != "success" or not data.get("output_paths"):
                raise RuntimeError(data.get("error", "Unknown server error"))

            generated_path = Path(data["output_paths"][0])
            audio_duration, sr, _ = analyze_wav_file(generated_path)
            audio_quality = analyze_audio_quality(generated_path)
            rtf = round(elapsed / audio_duration, 4) if audio_duration > 0 else None

            # Copy to benchmark audio folder for permanent reference
            saved_dest = None
            if save_audio_path and generated_path.exists():
                import shutil
                shutil.copyfile(generated_path, save_audio_path)
                saved_dest = str(save_audio_path)
            elif generated_path.exists():
                saved_dest = str(generated_path)

            tb = data.get("timing_breakdown") or {}
            route = data.get("route") or tb.get("route")
            if not route and backend == "speech_cpp":
                route = "cli" if ref_wav else "server"

            return {
                "success": True,
                "ttft_sec": round(ttft, 4) if ttft else None,
                "elapsed_sec": round(elapsed, 4),
                "audio_duration_sec": audio_duration,
                "rtf": rtf,
                "sample_rate": sr,
                "audio_path": saved_dest,
                "route": route,
                "timing_breakdown": tb,
                "stage_timings": data.get("stage_timings"),
                "mem_profile": mem_profile,
                "audio_quality": audio_quality,
                "error": None,
            }

        except Exception as exc:
            elapsed = time.perf_counter() - t_start
            mem_profile = tracker.stop()
            err_msg = str(exc)
            if isinstance(exc, urllib.error.HTTPError):
                try:
                    resp_body = exc.read().decode("utf-8", errors="replace")
                    body_json = json.loads(resp_body)
                    if "error" in body_json:
                        err_msg = str(body_json["error"])
                    elif "detail" in body_json:
                        err_msg = str(body_json["detail"])
                    else:
                        err_msg = resp_body.strip()
                except Exception:
                    pass

            return {
                "success": False,
                "ttft_sec": None,
                "elapsed_sec": round(elapsed, 4),
                "audio_duration_sec": 0.0,
                "rtf": None,
                "sample_rate": None,
                "audio_path": None,
                "mem_profile": mem_profile,
                "audio_quality": {"rms_dbfs": None, "peak_amplitude": None, "is_clipped": False, "silence_ratio": None},
                "error": err_msg,
            }

    def run_benchmark(
        self,
        backends: List[str],
        text: str,
        ref_wav: Optional[str] = None,
        caption: Optional[str] = None,
        warmup_runs: int = 1,
        measured_runs: int = 3,
        configs: Optional[Dict[str, Dict[str, Any]]] = None,
        suite_name: str = "Standard",
    ) -> Dict[str, Any]:
        """Execute full benchmark suite across requested backends."""
        timestamp_str = datetime.now().strftime("%Y%m%d_%H%M%S")
        benchmark_id = f"bench_{timestamp_str}"
        configs = configs or {}

        results: Dict[str, Any] = {
            "benchmark_id": benchmark_id,
            "suite_name": suite_name,
            "timestamp": datetime.now().isoformat(),
            "input_conditions": {
                "text": text,
                "text_length": len(text),
                "ref_wav": ref_wav,
                "caption": caption,
                "warmup_runs": warmup_runs,
                "measured_runs": measured_runs,
            },
            "backend_configs": configs,
            "results_by_backend": {},
        }

        print(f"\n================================================================================")
        print(f"🚀 Irodori-TTS 推論エンジン総合ベンチマーク [{suite_name}] ({benchmark_id})")
        print(f"================================================================================")
        print(f"入力テキスト: '{text[:50]}...' ({len(text)} 文字)")
        print(f"参照音声:     {ref_wav or 'なし'}")
        print(f"試行構成:     ウォームアップ: {warmup_runs}回, 本測定: {measured_runs}回\n")

        for backend in backends:
            backend_cfg = configs.get(backend, {})
            print(f"--- [バックエンド: {backend.upper()}] ---")
            backend_records: List[Dict[str, Any]] = []

            # 1. Warmup runs
            for w in range(warmup_runs):
                w_audio_path = self.audio_dir / f"{benchmark_id}_{backend}_warmup{w+1}.wav"
                print(f"  🔥 Warmup {w+1}/{warmup_runs}...", end="", flush=True)
                w_res = self.run_synthesis_request(
                    backend=backend,
                    text=text,
                    ref_wav=ref_wav,
                    caption=caption,
                    config_override=backend_cfg,
                    save_audio_path=w_audio_path,
                )
                status_str = "✓" if w_res["success"] else f"✗ ({w_res['error']})"
                print(f" {status_str} ({w_res['elapsed_sec']:.2f}s)")

            # 2. Measured runs
            for m in range(measured_runs):
                m_audio_path = self.audio_dir / f"{benchmark_id}_{backend}_run{m+1}.wav"
                print(f"  ⏱ Run {m+1}/{measured_runs}...", end="", flush=True)
                m_res = self.run_synthesis_request(
                    backend=backend,
                    text=text,
                    ref_wav=ref_wav,
                    caption=caption,
                    config_override=backend_cfg,
                    save_audio_path=m_audio_path,
                )
                m_res["run_index"] = m + 1
                backend_records.append(m_res)

                if m_res["success"]:
                    rtf_str = f"RTF={m_res['rtf']:.3f}" if m_res['rtf'] is not None else ""
                    route_val = m_res.get("route") or (backend if backend == "pytorch" else "server")
                    route_info = f" [{str(route_val).upper()}]"
                    tb = m_res.get("timing_breakdown") or {}
                    breakdown_str = ""
                    if tb.get("backend_exec_sec") is not None:
                        breakdown_str = f" (推論: {tb['backend_exec_sec']:.2f}s, Pyオーバーヘッド: {tb.get('python_overhead_sec', 0.0):.3f}s)"

                    mem = m_res.get("mem_profile") or {}
                    vram_str = f"Peak VRAM: {mem.get('peak_vram_gb', 0.0):.2f}GB" if mem.get("peak_vram_gb") else ""
                    ram_str = f"RAM: {mem.get('peak_ram_gb', 0.0):.1f}GB" if mem.get("peak_ram_gb") else ""
                    mem_info = f" | {vram_str}, {ram_str}" if (vram_str or ram_str) else ""

                    print(f" ✓ {m_res['elapsed_sec']:.2f}s{route_info}{breakdown_str} (音声: {m_res['audio_duration_sec']:.2f}s, {rtf_str}{mem_info})")
                else:
                    print(f" ✗ エラー: {m_res['error']}")

            # Calculate comprehensive statistics
            summary = calculate_extended_stats(backend_records, len(text))

            results["results_by_backend"][backend] = {
                "config": backend_cfg,
                "summary": summary,
                "runs": backend_records,
            }

        # Export JSON, CSV, and HTML Report
        json_file = self.output_dir / f"{benchmark_id}.json"
        csv_file = self.output_dir / f"{benchmark_id}.csv"
        html_file = self.output_dir / f"{benchmark_id}.html"

        with open(json_file, "w", encoding="utf-8") as f:
            json.dump(results, f, ensure_ascii=False, indent=2)

        self._export_csv(results, csv_file)
        self._export_html(results, html_file)

        print(f"\n================================================================================")
        print(f"📊 ベンチマーク結果サマリー")
        print(f"================================================================================")
        for b_name, b_data in results["results_by_backend"].items():
            summ = b_data["summary"]
            print(f"▶ バックエンド: {b_name.upper()}")
            print(f"   成功回数:     {summ['successful_runs']}/{summ['total_runs']}")
            if summ["avg_elapsed_sec"] is not None:
                print(f"   平均経過時間: {summ['avg_elapsed_sec']:.2f} 秒 (P50: {summ['median_elapsed_sec']:.2f}s, P90: {summ['p90_elapsed_sec']:.2f}s, ジッター: ±{summ['std_dev_sec']:.3f}s)")
                print(f"   ウォーム平均: {summ['warm_avg_sec']:.2f} 秒 (コールドスタート: {summ['cold_start_sec']:.2f}s)")
                print(f"   処理速度:     {summ['chars_per_sec']} 文字/秒 | RTF: {summ['avg_rtf']:.3f}")
                print(f"   ピークメモリ: VRAM {summ.get('avg_peak_vram_gb', 'N/A')} GB, RAM {summ.get('avg_peak_ram_gb', 'N/A')} GB")
                v_drift = f"{summ['vram_drift_mb_per_run']:+.1f} MB/run" if summ.get('vram_drift_mb_per_run') is not None else "N/A"
                print(f"   メモリ推移:   残留ドリフト {v_drift} -> 判定: [{summ['leak_diagnosis']}]")
            else:
                print(f"   結果: 全試行失敗")

        print(f"\n📁 出力レポートファイル:")
        print(f"   HTML: {html_file} (4種のグラフ・音声再生付き)")
        print(f"   JSON: {json_file}")
        print(f"   CSV:  {csv_file}")
        print(f"   音声: {self.audio_dir}")
        print(f"================================================================================\n")

        results["html_file"] = str(html_file)
        return results

    def run_scaling_benchmark(
        self,
        backends: List[str],
        ref_wav: Optional[str] = None,
        warmup_runs: int = 1,
        measured_runs: int = 3,
        configs: Optional[Dict[str, Dict[str, Any]]] = None,
    ) -> List[Dict[str, Any]]:
        """Run scaling benchmark across 4 text length tiers (short, medium, long, super-long)."""
        tiers = [
            ("短文 (会話応答)", "了解しました、すぐに対応いたします。"),
            ("中文 (通常台詞)", "こんにちは！音声合成の比較テストです。自然な発音とイントネーションを評価します。"),
            ("長文 (段落)", "本日は晴天なり。人工知能の発展により、音声合成技術は人間と聞き分けがつかないレベルにまで進化しました。豊かな感情表現をお楽しみください。"),
            ("超長文 (ナレーション)", "むかしむかしあるところに、おじいさんとおばあさんが住んでいました。おじいさんは山へ柴刈りに、おばあさんは川へ洗濯に行きました。川の上流からどんぶらこどんぶらこと、大きな桃が流れてきました。おばあさんは大変驚いてその桃を家に持ち帰りました。"),
        ]

        all_results = []
        for tier_name, tier_text in tiers:
            res = self.run_benchmark(
                backends=backends,
                text=tier_text,
                ref_wav=ref_wav,
                warmup_runs=warmup_runs,
                measured_runs=measured_runs,
                configs=configs,
                suite_name=f"Scale: {tier_name}",
            )
            all_results.append(res)
        return all_results

    def run_determinism_test(
        self,
        backends: List[str],
        text: str = "同じシード値での再現性をテストします。",
        ref_wav: Optional[str] = None,
        configs: Optional[Dict[str, Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Verify deterministic reproducibility: same seed must produce identical output audio."""
        import hashlib

        print(f"\n--- [フェーズ: 決定性・再現性検証 (同一Seedテスト)] ---")
        configs = configs or {}
        det_results: Dict[str, Any] = {}

        for backend in backends:
            cfg = dict(configs.get(backend, {}))
            cfg["seed"] = 42

            path1 = self.audio_dir / f"det_{backend}_run1.wav"
            path2 = self.audio_dir / f"det_{backend}_run2.wav"

            print(f"  🎲 {backend.upper()} (Seed=42) 試行 1...", end="", flush=True)
            r1 = self.run_synthesis_request(
                backend=backend,
                text=text,
                ref_wav=ref_wav,
                config_override=cfg,
                save_audio_path=path1,
            )
            print(f" ✓ ({r1['elapsed_sec']:.2f}s)")

            print(f"  🎲 {backend.upper()} (Seed=42) 試行 2...", end="", flush=True)
            r2 = self.run_synthesis_request(
                backend=backend,
                text=text,
                ref_wav=ref_wav,
                config_override=cfg,
                save_audio_path=path2,
            )
            print(f" ✓ ({r2['elapsed_sec']:.2f}s)")

            match = False
            hash1 = None
            hash2 = None
            if path1.exists() and path2.exists():
                b1 = path1.read_bytes()
                b2 = path2.read_bytes()
                hash1 = hashlib.sha256(b1).hexdigest()[:16]
                hash2 = hashlib.sha256(b2).hexdigest()[:16]
                match = (b1 == b2)

            det_results[backend] = {
                "seed": 42,
                "deterministic_match": match,
                "hash1": hash1,
                "hash2": hash2,
                "r1_elapsed_sec": r1.get("elapsed_sec"),
                "r2_elapsed_sec": r2.get("elapsed_sec"),
            }
            status_text = "一致 (完全再現性あり)" if match else "不一致 (非決定性あり)"
            print(f"     -> 結果: [{status_text}] (Hash1={hash1}, Hash2={hash2})")

        return det_results

    def run_full_suite(
        self,
        backends: List[str],
        ref_wav: Optional[str] = None,
        caption: Optional[str] = None,
        configs: Optional[Dict[str, Dict[str, Any]]] = None,
        leak_runs: int = 15,
    ) -> Dict[str, Any]:
        """Execute all benchmark phases in a single unified run and produce comprehensive dashboard."""
        timestamp_str = datetime.now().strftime("%Y%m%d_%H%M%S")
        suite_id = f"full_suite_{timestamp_str}"

        print(f"\n{'='*80}")
        print(f"🌟 Irodori-TTS 全機能一括ベンチマークスイート (Full Suite) [{suite_id}]")
        print(f"{'='*80}")
        print("以下の全4フェーズを連続実行し、総合ダッシュボード HTML を出力します:")
        print("  1. 【標準性能 & 音声品質】 通常文 5回測定 (TTFT/RTF/VRAM/RAM/RMS/無音率)")
        print("  2. 【長さスケーリング】 短文・中文・長文・超長文の4段階スループット比較")
        print(f"  3. 【メモリリーク検証】 {leak_runs}回連続合成によるVRAM/RAM残留ドリフト判定")
        print("  4. 【同一Seed決定性】 再現性・波形ハッシュ一致チェック")
        print(f"{'='*80}\n")

        # Phase 1: Standard Benchmark (5 runs)
        print(">>> [Phase 1/4] 標準性能ベンチマーク開始...")
        p1_res = self.run_benchmark(
            backends=backends,
            text="こんにちは！音声合成の比較テストです。自然な発音とイントネーションを評価します。",
            ref_wav=ref_wav,
            caption=caption,
            warmup_runs=1,
            measured_runs=5,
            configs=configs,
            suite_name="標準性能ベンチマーク (通常文)",
        )

        # Phase 2: Length Scaling Benchmark (4 tiers)
        print("\n>>> [Phase 2/4] テキスト長スケーリングテスト開始...")
        p2_res = self.run_scaling_benchmark(
            backends=backends,
            ref_wav=ref_wav,
            warmup_runs=1,
            measured_runs=2,
            configs=configs,
        )

        # Phase 3: Memory Leak Stress Test
        print(f"\n>>> [Phase 3/4] 連続稼働ストレステスト & メモリリーク検証開始 ({leak_runs}回)...")
        p3_res = self.run_benchmark(
            backends=backends,
            text="音声合成エンジンの連続稼働におけるメモリ安定性とリーク耐性を検証しています。",
            ref_wav=ref_wav,
            caption=caption,
            warmup_runs=1,
            measured_runs=leak_runs,
            configs=configs,
            suite_name="連続稼働・メモリリーク検証",
        )

        # Phase 4: Determinism Test
        print("\n>>> [Phase 4/4] 同一Seed決定性検証開始...")
        p4_res = self.run_determinism_test(
            backends=backends,
            text="同じシード値での再現性をテストします。",
            ref_wav=ref_wav,
            configs=configs,
        )

        full_suite_data: Dict[str, Any] = {
            "suite_id": suite_id,
            "timestamp": datetime.now().isoformat(),
            "backends": backends,
            "ref_wav": ref_wav,
            "phase1_standard": p1_res,
            "phase2_scaling": p2_res,
            "phase3_leak": p3_res,
            "phase4_determinism": p4_res,
        }

        master_html = self.output_dir / f"{suite_id}.html"
        master_json = self.output_dir / f"{suite_id}.json"

        with open(master_json, "w", encoding="utf-8") as f:
            json.dump(full_suite_data, f, ensure_ascii=False, indent=2)

        self._export_full_suite_html(full_suite_data, master_html)
        full_suite_data["html_file"] = str(master_html)

        print(f"\n{'='*80}")
        print("🎉 全機能一括ベンチマークスイートがすべて正常完了しました！")
        print(f"📊 総合ダッシュボード HTML: {master_html}")
        print(f"📄 総合 JSON データ:       {master_json}")
        print(f"{'='*80}\n")

        return full_suite_data

    def _export_full_suite_html(self, suite_data: Dict[str, Any], html_path: Path) -> Path:
        """Export master all-in-one HTML dashboard."""
        return generate_full_suite_html(suite_data, html_path)

    def _export_csv(self, results: Dict[str, Any], csv_path: Path) -> None:
        """Export tabular records to CSV format with memory & audio metrics."""
        headers = [
            "benchmark_id",
            "timestamp",
            "backend",
            "run_index",
            "success",
            "route",
            "elapsed_sec",
            "backend_exec_sec",
            "python_overhead_sec",
            "audio_duration_sec",
            "rtf",
            "ttft_sec",
            "baseline_ram_gb",
            "peak_ram_gb",
            "residual_ram_gb",
            "baseline_vram_gb",
            "peak_vram_gb",
            "residual_vram_gb",
            "vram_delta_gb",
            "rms_dbfs",
            "silence_ratio",
            "is_clipped",
            "audio_path",
            "error",
        ]

        with open(csv_path, "w", newline="", encoding="utf-8-sig") as f:
            writer = csv.writer(f)
            writer.writerow(headers)

            b_id = results.get("benchmark_id", "")
            ts = results.get("timestamp", "")

            for b_name, b_data in results.get("results_by_backend", {}).items():
                for run in b_data.get("runs", []):
                    tb = run.get("timing_breakdown") or {}
                    mem = run.get("mem_profile") or {}
                    aq = run.get("audio_quality") or {}
                    writer.writerow([
                        b_id,
                        ts,
                        b_name,
                        run.get("run_index", 1),
                        run.get("success", False),
                        run.get("route") or "",
                        run.get("elapsed_sec"),
                        tb.get("backend_exec_sec"),
                        tb.get("python_overhead_sec"),
                        run.get("audio_duration_sec"),
                        run.get("rtf"),
                        run.get("ttft_sec"),
                        mem.get("baseline_ram_gb"),
                        mem.get("peak_ram_gb"),
                        mem.get("residual_ram_gb"),
                        mem.get("baseline_vram_gb"),
                        mem.get("peak_vram_gb"),
                        mem.get("residual_vram_gb"),
                        mem.get("vram_delta_gb"),
                        aq.get("rms_dbfs"),
                        aq.get("silence_ratio"),
                        aq.get("is_clipped"),
                        run.get("audio_path"),
                        run.get("error") or "",
                    ])

    def _export_html(self, results: Dict[str, Any], html_path: Path) -> Path:
        """Export interactive HTML report with charts and audio comparison players."""
        return generate_html_report(results, html_path)


# ==============================================================================
# 4. Interactive HTML Report Generator
# ==============================================================================

def generate_html_report(results: Dict[str, Any], html_path: Path) -> Path:
    """Generate modern, dark-themed responsive HTML report with 4 interactive Canvas charts."""
    b_id = results.get("benchmark_id", "benchmark")
    ts = results.get("timestamp", "")
    suite_name = results.get("suite_name", "Standard")
    conditions = results.get("input_conditions", {})
    text = conditions.get("text", "")
    text_len = conditions.get("text_length", len(text))
    ref_wav = conditions.get("ref_wav") or "なし"
    caption = conditions.get("caption") or "なし"
    warmup_runs = conditions.get("warmup_runs", 1)
    measured_runs = conditions.get("measured_runs", 3)

    by_backend = results.get("results_by_backend", {})
    pt_summary = by_backend.get("pytorch", {}).get("summary", {})
    sp_summary = by_backend.get("speech_cpp", {}).get("summary", {})

    pt_avg = pt_summary.get("avg_elapsed_sec")
    sp_avg = sp_summary.get("avg_elapsed_sec")
    pt_warm = pt_summary.get("warm_avg_sec")
    sp_warm = sp_summary.get("warm_avg_sec")

    # Speedup ratio calculation
    speedup_text = ""
    speedup_badge_class = "speedup-pill"
    if pt_warm and sp_warm and sp_warm > 0:
        ratio = pt_warm / sp_warm
        speedup_text = f"⚡ speech.cpp は PyTorch 比で約 {ratio:.2f}倍 高速（ウォーム平均）"
    elif pt_avg and sp_avg and sp_avg > 0:
        ratio = pt_avg / sp_avg
        speedup_text = f"⚡ speech.cpp は PyTorch 比で約 {ratio:.2f}倍 高速"
    elif sp_avg and not pt_avg:
        speedup_text = "speech.cpp 単独ベンチマーク完了"
    elif pt_avg and not sp_avg:
        speedup_text = "PyTorch 単独ベンチマーク完了"

    # Prepare chart data in JSON
    chart_payload = {
        "backends": list(by_backend.keys()),
        "avg_elapsed": [by_backend[b]["summary"].get("avg_elapsed_sec") or 0 for b in by_backend],
        "warm_avg": [by_backend[b]["summary"].get("warm_avg_sec") or 0 for b in by_backend],
        "avg_rtf": [by_backend[b]["summary"].get("avg_rtf") or 0 for b in by_backend],
        "runs_by_backend": {},
    }

    for b in by_backend:
        chart_payload["runs_by_backend"][b] = []
        for r in by_backend[b].get("runs", []):
            mem = r.get("mem_profile") or {}
            chart_payload["runs_by_backend"][b].append({
                "run": r.get("run_index", 1),
                "elapsed": r.get("elapsed_sec") or 0.0,
                "rtf": r.get("rtf") or 0.0,
                "peak_ram": mem.get("peak_ram_gb") or 0.0,
                "peak_vram": mem.get("peak_vram_gb") or 0.0,
                "res_vram": mem.get("residual_vram_gb") or 0.0,
            })

    # Summary cards HTML
    summary_cards_html = ""
    for b_name, b_data in by_backend.items():
        s = b_data.get("summary", {})
        color = "#e4f222" if b_name == "pytorch" else "#00f5d4"
        bg_tint = "rgba(228, 242, 34, 0.08)" if b_name == "pytorch" else "rgba(0, 245, 212, 0.08)"

        leak_diag = s.get("leak_diagnosis", "LEAK_FREE")
        leak_color = "#00f5d4" if "FREE" in leak_diag else "#ff6b6b"
        leak_label = "完全リークフリー" if "FREE" in leak_diag else "メモリドリフト検出"

        summary_cards_html += f"""
        <div class="summary-card" style="border-top: 3px solid {color}; background: {bg_tint};">
          <div class="card-header">
            <span class="backend-title" style="color: {color};">{b_name.upper()}</span>
            <span class="leak-badge" style="color: {leak_color}; border-color: {leak_color};">{leak_label}</span>
          </div>
          <div class="metric-grid">
            <div class="metric-item">
              <span class="metric-label">平均時間 (ウォーム)</span>
              <span class="metric-value">{s.get('warm_avg_sec', 'N/A')}s</span>
            </div>
            <div class="metric-item">
              <span class="metric-label">中央値 P50 / P90</span>
              <span class="metric-value">{s.get('median_elapsed_sec', 'N/A')}s / {s.get('p90_elapsed_sec', 'N/A')}s</span>
            </div>
            <div class="metric-item">
              <span class="metric-label">RTF (リアルタイム係数)</span>
              <span class="metric-value">{s.get('avg_rtf', 'N/A')}</span>
            </div>
            <div class="metric-item">
              <span class="metric-label">スループット (文字/秒)</span>
              <span class="metric-value">{s.get('chars_per_sec', 'N/A')} 文字/s</span>
            </div>
            <div class="metric-item">
              <span class="metric-label">Peak VRAM / RAM</span>
              <span class="metric-value">{s.get('avg_peak_vram_gb', 'N/A')} GB / {s.get('avg_peak_ram_gb', 'N/A')} GB</span>
            </div>
            <div class="metric-item">
              <span class="metric-label">残存ドリフト</span>
              <span class="metric-value">{s.get('vram_drift_mb_per_run', '0.0')} MB/run</span>
            </div>
          </div>
        </div>
        """

    # Audio comparison cards HTML
    audio_cards_html = ""
    for b_name, b_data in by_backend.items():
        runs = b_data.get("runs", [])
        successful = [r for r in runs if r.get("success") and r.get("audio_path")]
        audio_src = ""
        dur_str = "N/A"
        rtf_str = "N/A"
        rms_str = "N/A"
        sil_str = "N/A"
        clip_str = "正常"

        if successful:
            first_audio = Path(successful[0]["audio_path"])
            try:
                rel_path = os.path.relpath(first_audio, html_path.parent).replace("\\", "/")
            except Exception:
                rel_path = f"audio/{first_audio.name}"
            audio_src = rel_path
            dur_str = f"{successful[0].get('audio_duration_sec', 0):.2f}s"
            rtf_str = f"{successful[0].get('rtf', 0):.3f}" if successful[0].get("rtf") else "N/A"
            aq = successful[0].get("audio_quality") or {}
            rms_str = f"{aq.get('rms_dbfs', 'N/A')} dBFS"
            sil_str = f"{int((aq.get('silence_ratio') or 0)*100)}%"
            clip_str = "⚠ 音割れ検出" if aq.get("is_clipped") else "正常"

        color = "#e4f222" if b_name == "pytorch" else "#00f5d4"
        audio_cards_html += f"""
        <div class="audio-card">
          <div class="audio-header">
            <span class="backend-tag" style="color: {color}; border-color: {color};">{b_name.upper()}</span>
            <span class="audio-meta">音声長: <strong>{dur_str}</strong> | RTF: <strong>{rtf_str}</strong> | 音量: {rms_str} | 無音率: {sil_str}</span>
          </div>
          {f'<audio controls src="{audio_src}" preload="metadata" style="width: 100%; margin-top: 10px;"></audio>' if audio_src else '<div class="no-audio">(生成音声なし)</div>'}
        </div>
        """

    # Detail table rows
    table_rows_html = ""
    for b_name, b_data in by_backend.items():
        for r in b_data.get("runs", []):
            success = r.get("success", False)
            status_badge = '<span class="status-success">✓ 成功</span>' if success else '<span class="status-fail">✗ 失敗</span>'
            elapsed_fmt = f"{r.get('elapsed_sec'):.3f}s" if r.get("elapsed_sec") is not None else "-"
            dur_fmt = f"{r.get('audio_duration_sec'):.2f}s" if r.get("audio_duration_sec") else "-"
            rtf_fmt = f"{r.get('rtf'):.3f}" if r.get("rtf") is not None else "-"
            route_fmt = str(r.get("route") or b_name).upper()

            mem = r.get("mem_profile") or {}
            pvram = f"{mem.get('peak_vram_gb', '-')} GB" if mem.get('peak_vram_gb') else "-"
            pram = f"{mem.get('peak_ram_gb', '-')} GB" if mem.get('peak_ram_gb') else "-"

            aq = r.get("audio_quality") or {}
            rms_fmt = f"{aq.get('rms_dbfs', '-')} dBFS" if aq.get('rms_dbfs') else "-"
            sil_fmt = f"{int((aq.get('silence_ratio') or 0)*100)}%" if aq.get('silence_ratio') is not None else "-"

            table_rows_html += f"""
            <tr>
              <td><strong>{b_name.upper()}</strong></td>
              <td>#{r.get('run_index', 1)}</td>
              <td>{status_badge}</td>
              <td><span class="badge-route">{route_fmt}</span></td>
              <td><strong>{elapsed_fmt}</strong></td>
              <td>{dur_fmt}</td>
              <td>{rtf_fmt}</td>
              <td>{pvram}</td>
              <td>{pram}</td>
              <td>{rms_fmt}</td>
              <td>{sil_fmt}</td>
            </tr>
            """

    html_content = f"""<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <title>Irodori-TTS ベンチマークレポート ({b_id})</title>
  <style>
    :root {{
      --bg: #0d1117;
      --card-bg: #161b22;
      --border: #30363d;
      --text: #e6edf3;
      --muted: #8b949e;
      --accent-pt: #e4f222;
      --accent-sp: #00f5d4;
      --success: #3fb950;
      --danger: #f85149;
    }}
    * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }}
    body {{ background: var(--bg); color: var(--text); padding: 32px 20px; line-height: 1.5; }}
    .container {{ max-width: 1200px; margin: 0 auto; }}

    header {{ margin-bottom: 24px; padding-bottom: 20px; border-bottom: 1px solid var(--border); }}
    .header-top {{ display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px; }}
    h1 {{ font-size: 22px; font-weight: 700; letter-spacing: -0.5px; }}
    .badge {{ display: inline-block; padding: 4px 10px; font-size: 12px; font-weight: 600; border-radius: 20px; background: rgba(0, 245, 212, 0.15); color: var(--accent-sp); border: 1px solid var(--accent-sp); }}
    .meta-line {{ font-size: 12px; color: var(--muted); margin-top: 6px; }}

    .speedup-banner {{ margin: 20px 0; padding: 14px 20px; background: rgba(0, 245, 212, 0.1); border: 1px solid var(--accent-sp); border-radius: 8px; font-size: 15px; font-weight: 600; color: #ffffff; display: flex; align-items: center; justify-content: space-between; }}

    .summary-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 16px; margin-bottom: 28px; }}
    .summary-card {{ background: var(--card-bg); border: 1px solid var(--border); border-radius: 8px; padding: 18px; }}
    .card-header {{ display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }}
    .backend-title {{ font-size: 18px; font-weight: 700; }}
    .leak-badge {{ font-size: 11px; padding: 2px 8px; border-radius: 12px; border: 1px solid; font-weight: 600; }}
    .metric-grid {{ display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }}
    .metric-item {{ display: flex; flex-direction: column; }}
    .metric-label {{ font-size: 11px; color: var(--muted); }}
    .metric-value {{ font-size: 16px; font-weight: 700; margin-top: 2px; }}

    .charts-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 16px; margin-bottom: 28px; }}
    .chart-box {{ background: var(--card-bg); border: 1px solid var(--border); border-radius: 8px; padding: 18px; }}
    .chart-title {{ font-size: 13px; font-weight: 600; color: var(--muted); margin-bottom: 12px; display: flex; justify-content: space-between; }}
    canvas {{ width: 100%; height: 220px; }}

    .audio-section {{ background: var(--card-bg); border: 1px solid var(--border); border-radius: 8px; padding: 18px; margin-bottom: 28px; }}
    .section-title {{ font-size: 15px; font-weight: 700; margin-bottom: 14px; }}
    .audio-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }}
    .audio-card {{ background: #0d1117; border: 1px solid var(--border); border-radius: 6px; padding: 14px; }}
    .audio-header {{ display: flex; justify-content: space-between; align-items: center; font-size: 11px; }}
    .backend-tag {{ font-weight: 700; border: 1px solid; padding: 2px 8px; border-radius: 4px; }}
    .audio-meta {{ color: var(--muted); }}

    .table-section {{ background: var(--card-bg); border: 1px solid var(--border); border-radius: 8px; padding: 18px; overflow-x: auto; }}
    table {{ width: 100%; border-collapse: collapse; font-size: 12px; }}
    th, td {{ padding: 10px 12px; text-align: left; border-bottom: 1px solid var(--border); }}
    th {{ color: var(--muted); font-weight: 600; }}
    tr:hover {{ background: rgba(255, 255, 255, 0.02); }}
    .status-success {{ color: var(--success); font-weight: 600; }}
    .status-fail {{ color: var(--danger); font-weight: 600; }}
    .badge-route {{ background: rgba(255, 255, 255, 0.06); padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 10px; }}
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="header-top">
        <div>
          <h1>🚀 Irodori-TTS 推論エンジン総合ベンチマークレポート</h1>
          <div class="meta-line">
            実行日時: <strong>{ts}</strong> | テストスイート: <strong>{suite_name}</strong> | 試行回数: 本測定 {measured_runs} 回 (ウォームアップ {warmup_runs} 回)
          </div>
        </div>
        <span class="badge">{b_id}</span>
      </div>
      <div class="meta-line" style="margin-top: 12px; background: rgba(255,255,255,0.03); padding: 10px; border-radius: 6px;">
        <div>入力テキスト ({text_len}文字): <strong>"{text}"</strong></div>
        <div style="margin-top: 4px;">参照音声: <code>{ref_wav}</code> | 感情/話者指示: <em>{caption}</em></div>
      </div>
    </header>

    {f'<div class="speedup-banner"><span>{speedup_text}</span><span style="font-size:12px; opacity:0.8;">Zero-Latency Inference</span></div>' if speedup_text else ''}

    <div class="summary-grid">
      {summary_cards_html}
    </div>

    <!-- 4 Charts Grid -->
    <div class="charts-grid">
      <div class="chart-box">
        <div class="chart-title"><span>⏱ 平均経過時間 (ウォーム測定)</span><span>単位: 秒 (低いほど高速)</span></div>
        <canvas id="timeChart"></canvas>
      </div>
      <div class="chart-box">
        <div class="chart-title"><span>⚡ RTF (リアルタイム係数)</span><span>1.0未満で実時間より高速</span></div>
        <canvas id="rtfChart"></canvas>
      </div>
      <div class="chart-box">
        <div class="chart-title"><span>💾 GPU VRAM ピーク推移 (各試行別)</span><span>単位: GB (水平推移でリークフリー)</span></div>
        <canvas id="vramChart"></canvas>
      </div>
      <div class="chart-box">
        <div class="chart-title"><span>📈 システム RAM ピーク推移</span><span>単位: GB</span></div>
        <canvas id="ramChart"></canvas>
      </div>
    </div>

    <!-- Audio Comparison Section -->
    <div class="audio-section">
      <div class="section-title">🎧 生成音声 A/B 比較プレイヤー & 品質メトリクス</div>
      <div class="audio-grid">
        {audio_cards_html}
      </div>
    </div>

    <!-- Detailed Results Table -->
    <div class="table-section">
      <div class="section-title">📋 試行別詳細データ</div>
      <table>
        <thead>
          <tr>
            <th>バックエンド</th>
            <th>試行</th>
            <th>状態</th>
            <th>経路</th>
            <th>経過時間</th>
            <th>音声長</th>
            <th>RTF</th>
            <th>Peak VRAM</th>
            <th>Peak RAM</th>
            <th>RMS音量</th>
            <th>無音率</th>
          </tr>
        </thead>
        <tbody>
          {table_rows_html}
        </tbody>
      </table>
    </div>
  </div>

  <script>
    const chartData = {json.dumps(chart_payload)};

    // Lightweight Canvas Bar Chart Renderer
    function renderBarChart(canvasId, labels, values, colors, unit, threshold) {{
      const cvs = document.getElementById(canvasId);
      if (!cvs) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = cvs.getBoundingClientRect();
      cvs.width = rect.width * dpr;
      cvs.height = rect.height * dpr;
      const ctx = cvs.getContext('2d');
      ctx.scale(dpr, dpr);

      const w = rect.width;
      const h = rect.height;
      const pad = {{ top: 25, bottom: 30, left: 45, right: 20 }};
      const chartW = w - pad.left - pad.right;
      const chartH = h - pad.top - pad.bottom;

      let maxVal = Math.max(...values, threshold || 0) * 1.25 || 1.0;
      ctx.clearRect(0, 0, w, h);

      // Grid lines
      ctx.strokeStyle = '#21262d';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {{
        const y = pad.top + (chartH / 4) * i;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(w - pad.right, y);
        ctx.stroke();

        ctx.fillStyle = '#8b949e';
        ctx.font = '10px monospace';
        ctx.textAlign = 'right';
        const v = (maxVal * (4 - i) / 4).toFixed(2);
        ctx.fillText(v, pad.left - 8, y + 3);
      }}

      // Threshold dashed line (e.g. 1.0 for RTF)
      if (threshold !== null && threshold !== undefined) {{
        const thY = pad.top + chartH - (threshold / maxVal) * chartH;
        ctx.strokeStyle = 'rgba(255, 107, 107, 0.7)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(pad.left, thY);
        ctx.lineTo(w - pad.right, thY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ff6b6b';
        ctx.textAlign = 'right';
        ctx.fillText(threshold + ' (等速)', w - pad.right, thY - 4);
      }}

      // Bars
      const barWidth = Math.min(50, chartW / (labels.length * 2.2));
      labels.forEach((label, idx) => {{
        const val = values[idx] || 0;
        const barH = (val / maxVal) * chartH;
        const x = pad.left + (chartW / labels.length) * idx + ((chartW / labels.length) - barWidth) / 2;
        const y = pad.top + (chartH - barH);

        ctx.fillStyle = colors[idx] || '#00f5d4';
        if (ctx.roundRect) {{
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barH, [4, 4, 0, 0]);
          ctx.fill();
        }} else {{
          ctx.fillRect(x, y, barWidth, barH);
        }}

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(val.toFixed(3) + unit, x + barWidth / 2, y - 6);

        ctx.fillStyle = '#8b949e';
        ctx.font = '11px sans-serif';
        ctx.fillText(label.toUpperCase(), x + barWidth / 2, h - 10);
      }});
    }}

    // Lightweight Line Chart for Run-by-Run Memory Tracking
    function renderLineChart(canvasId, metricKey, unit) {{
      const cvs = document.getElementById(canvasId);
      if (!cvs) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = cvs.getBoundingClientRect();
      cvs.width = rect.width * dpr;
      cvs.height = rect.height * dpr;
      const ctx = cvs.getContext('2d');
      ctx.scale(dpr, dpr);

      const w = rect.width;
      const h = rect.height;
      const pad = {{ top: 25, bottom: 30, left: 45, right: 20 }};
      const chartW = w - pad.left - pad.right;
      const chartH = h - pad.top - pad.bottom;

      let allVals = [];
      Object.keys(chartData.runs_by_backend).forEach(b => {{
        chartData.runs_by_backend[b].forEach(r => {{
          if (r[metricKey]) allVals.push(r[metricKey]);
        }});
      }});
      if (allVals.length === 0) allVals = [1.0];

      let maxVal = Math.max(...allVals) * 1.25 || 1.0;
      let minVal = Math.min(...allVals) * 0.8 || 0.0;
      if (maxVal === minVal) {{ maxVal += 1.0; }}

      ctx.clearRect(0, 0, w, h);

      // Grid lines
      ctx.strokeStyle = '#21262d';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {{
        const y = pad.top + (chartH / 4) * i;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(w - pad.right, y);
        ctx.stroke();

        ctx.fillStyle = '#8b949e';
        ctx.font = '10px monospace';
        ctx.textAlign = 'right';
        const v = (maxVal - ((maxVal - minVal) / 4) * i).toFixed(2);
        ctx.fillText(v, pad.left - 8, y + 3);
      }}

      const colors = {{ 'pytorch': '#e4f222', 'speech_cpp': '#00f5d4' }};
      Object.keys(chartData.runs_by_backend).forEach(b => {{
        const runs = chartData.runs_by_backend[b];
        if (!runs || runs.length === 0) return;

        const color = colors[b] || '#ffffff';
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();

        const xStep = runs.length > 1 ? chartW / (runs.length - 1) : chartW / 2;
        runs.forEach((r, idx) => {{
          const val = r[metricKey] || minVal;
          const x = runs.length > 1 ? pad.left + idx * xStep : pad.left + chartW / 2;
          const y = pad.top + chartH - ((val - minVal) / (maxVal - minVal)) * chartH;
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }});
        ctx.stroke();

        // Dots
        runs.forEach((r, idx) => {{
          const val = r[metricKey] || minVal;
          const x = runs.length > 1 ? pad.left + idx * xStep : pad.left + chartW / 2;
          const y = pad.top + chartH - ((val - minVal) / (maxVal - minVal)) * chartH;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#8b949e';
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('R' + r.run, x, h - 10);
        }});
      }});
    }}

    function renderAll() {{
      const colors = ['#e4f222', '#00f5d4'];
      renderBarChart('timeChart', chartData.backends, chartData.warm_avg, colors, 's', null);
      renderBarChart('rtfChart', chartData.backends, chartData.avg_rtf, colors, '', 1.0);
      renderLineChart('vramChart', 'peak_vram', 'GB');
      renderLineChart('ramChart', 'peak_ram', 'GB');
    }}

    window.addEventListener('DOMContentLoaded', renderAll);
    window.addEventListener('resize', renderAll);
  </script>
</body>
</html>"""

    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html_content)

    return html_path


def generate_full_suite_html(suite_data: Dict[str, Any], html_path: Path) -> Path:
    """Generate comprehensive executive master dashboard for full benchmark suite."""
    suite_id = suite_data.get("suite_id", "full_suite")
    ts = suite_data.get("timestamp", "")
    p1 = suite_data.get("phase1_standard", {})
    p2 = suite_data.get("phase2_scaling", [])
    p3 = suite_data.get("phase3_leak", {})
    p4 = suite_data.get("phase4_determinism", {})

    p1_by_backend = p1.get("results_by_backend", {})
    pt_p1 = p1_by_backend.get("pytorch", {}).get("summary", {})
    sp_p1 = p1_by_backend.get("speech_cpp", {}).get("summary", {})

    # Speedup ratio
    pt_warm = pt_p1.get("warm_avg_sec")
    sp_warm = sp_p1.get("warm_avg_sec")
    speedup_str = "N/A"
    if pt_warm and sp_warm and sp_warm > 0:
        speedup_str = f"{pt_warm / sp_warm:.2f}x"

    # Leak diagnosis
    p3_by_backend = p3.get("results_by_backend", {})
    sp_leak = p3_by_backend.get("speech_cpp", {}).get("summary", {}).get("leak_diagnosis", "LEAK_FREE")
    pt_leak = p3_by_backend.get("pytorch", {}).get("summary", {}).get("leak_diagnosis", "LEAK_FREE")
    leak_overall_badge = "完全リークフリー" if ("FREE" in sp_leak and "FREE" in pt_leak) else "メモリドリフト検出"

    # Determinism
    det_all_pass = all(v.get("deterministic_match") for v in p4.values()) if p4 else True
    det_badge = "完全再現性 (合格)" if det_all_pass else "再現性不一致あり"

    # Scaling table rows
    scaling_rows_html = ""
    for item in p2:
        cond = item.get("input_conditions", {})
        suite_lbl = item.get("suite_name", "").replace("Scale: ", "")
        t_len = cond.get("text_length", 0)
        res_by_b = item.get("results_by_backend", {})

        pt_s = res_by_b.get("pytorch", {}).get("summary", {})
        sp_s = res_by_b.get("speech_cpp", {}).get("summary", {})

        pt_time = f"{pt_s.get('warm_avg_sec', '-')}s" if pt_s.get("warm_avg_sec") else "-"
        sp_time = f"{sp_s.get('warm_avg_sec', '-')}s" if sp_s.get("warm_avg_sec") else "-"
        pt_cps = f"{pt_s.get('chars_per_sec', '-')} 文字/s" if pt_s.get("chars_per_sec") else "-"
        sp_cps = f"{sp_s.get('chars_per_sec', '-')} 文字/s" if sp_s.get("chars_per_sec") else "-"

        scaling_rows_html += f"""
        <tr>
          <td><strong>{suite_lbl}</strong> ({t_len}文字)</td>
          <td><span style="color:#e4f222; font-weight:700;">{pt_time}</span> ({pt_cps})</td>
          <td><span style="color:#00f5d4; font-weight:700;">{sp_time}</span> ({sp_cps})</td>
        </tr>
        """

    # Determinism cards
    det_cards_html = ""
    for b_name, d_info in p4.items():
        color = "#e4f222" if b_name == "pytorch" else "#00f5d4"
        matched = d_info.get("deterministic_match", False)
        status_lbl = '<span style="color:#3fb950; font-weight:700;">✓ 完全一致 (Deterministic)</span>' if matched else '<span style="color:#f85149; font-weight:700;">✗ ハッシュ不一致</span>'
        det_cards_html += f"""
        <div style="background:#0d1117; border:1px solid #30363d; border-radius:6px; padding:12px; margin-bottom:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <strong style="color:{color};">{b_name.upper()}</strong>
            {status_lbl}
          </div>
          <div style="font-size:11px; color:#8b949e; font-family:monospace;">
            Run 1 SHA256: {d_info.get('hash1', 'N/A')}<br>
            Run 2 SHA256: {d_info.get('hash2', 'N/A')}
          </div>
        </div>
        """

    html_content = f"""<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <title>Irodori-TTS 総合ベンチマークスイート ({suite_id})</title>
  <style>
    :root {{
      --bg: #0d1117;
      --card-bg: #161b22;
      --border: #30363d;
      --text: #e6edf3;
      --muted: #8b949e;
      --accent-pt: #e4f222;
      --accent-sp: #00f5d4;
      --success: #3fb950;
    }}
    * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }}
    body {{ background: var(--bg); color: var(--text); padding: 32px 20px; line-height: 1.5; }}
    .container {{ max-width: 1200px; margin: 0 auto; }}

    header {{ margin-bottom: 24px; padding-bottom: 20px; border-bottom: 1px solid var(--border); }}
    .header-top {{ display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px; }}
    h1 {{ font-size: 24px; font-weight: 700; }}
    .badge {{ display: inline-block; padding: 4px 10px; font-size: 12px; font-weight: 600; border-radius: 20px; background: rgba(0, 245, 212, 0.15); color: var(--accent-sp); border: 1px solid var(--accent-sp); }}
    .meta-line {{ font-size: 12px; color: var(--muted); margin-top: 6px; }}

    .hero-banner {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin: 20px 0 28px 0; }}
    .hero-card {{ background: var(--card-bg); border: 1px solid var(--border); border-radius: 8px; padding: 16px; text-align: center; }}
    .hero-label {{ font-size: 12px; color: var(--muted); }}
    .hero-val {{ font-size: 24px; font-weight: 800; margin-top: 4px; }}

    .section-card {{ background: var(--card-bg); border: 1px solid var(--border); border-radius: 8px; padding: 20px; margin-bottom: 24px; }}
    .sec-title {{ font-size: 16px; font-weight: 700; margin-bottom: 14px; display: flex; justify-content: space-between; }}

    table {{ width: 100%; border-collapse: collapse; font-size: 13px; }}
    th, td {{ padding: 10px 14px; text-align: left; border-bottom: 1px solid var(--border); }}
    th {{ color: var(--muted); font-weight: 600; }}
    tr:hover {{ background: rgba(255, 255, 255, 0.02); }}

    .grid-2 {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 16px; }}
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="header-top">
        <div>
          <h1>🌟 Irodori-TTS 全機能一括ベンチマークスイート (Executive Dashboard)</h1>
          <div class="meta-line">実行日時: <strong>{ts}</strong> | スイートID: <code>{suite_id}</code></div>
        </div>
        <span class="badge">FULL SUITE COMPLETE</span>
      </div>
    </header>

    <!-- Top Executive Highlights -->
    <div class="hero-banner">
      <div class="hero-card" style="border-top: 3px solid #00f5d4;">
        <div class="hero-label">speech.cpp 高速化倍率</div>
        <div class="hero-val" style="color: #00f5d4;">{speedup_str}</div>
      </div>
      <div class="hero-card" style="border-top: 3px solid #3fb950;">
        <div class="hero-label">連続稼働メモリリーク診断</div>
        <div class="hero-val" style="color: #3fb950; font-size: 18px; margin-top: 8px;">{leak_overall_badge}</div>
      </div>
      <div class="hero-card" style="border-top: 3px solid #58a6ff;">
        <div class="hero-label">乱数シード同一波形決定性</div>
        <div class="hero-val" style="color: #58a6ff; font-size: 18px; margin-top: 8px;">{det_badge}</div>
      </div>
      <div class="hero-card" style="border-top: 3px solid #e4f222;">
        <div class="hero-label">文字処理スループット (最高)</div>
        <div class="hero-val" style="color: #e4f222;">{sp_p1.get('chars_per_sec', 'N/A')} <span style="font-size:12px;">文字/s</span></div>
      </div>
    </div>

    <!-- Phase 1: Standard Benchmark Summary -->
    <div class="section-card">
      <div class="sec-title">
        <span>【Phase 1】標準性能ベンチマーク (通常文 40文字)</span>
        <a href="{p1.get('html_file', '#')}" style="font-size: 12px; color: #58a6ff; text-decoration: none;">▶ 詳細グラフ付きレポートを開く</a>
      </div>
      <table>
        <thead>
          <tr>
            <th>バックエンド</th>
            <th>ウォーム平均時間</th>
            <th>コールドスタート</th>
            <th>P50 / P90</th>
            <th>ジッター (±StdDev)</th>
            <th>RTF</th>
            <th>Peak VRAM</th>
            <th>Peak RAM</th>
            <th>無音率</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong style="color:#e4f222;">PYTORCH</strong></td>
            <td><strong>{pt_p1.get('warm_avg_sec', 'N/A')}s</strong></td>
            <td>{pt_p1.get('cold_start_sec', 'N/A')}s</td>
            <td>{pt_p1.get('median_elapsed_sec', 'N/A')}s / {pt_p1.get('p90_elapsed_sec', 'N/A')}s</td>
            <td>±{pt_p1.get('std_dev_sec', 'N/A')}s</td>
            <td>{pt_p1.get('avg_rtf', 'N/A')}</td>
            <td>{pt_p1.get('avg_peak_vram_gb', 'N/A')} GB</td>
            <td>{pt_p1.get('avg_peak_ram_gb', 'N/A')} GB</td>
            <td>{int((pt_p1.get('avg_silence_ratio') or 0)*100)}%</td>
          </tr>
          <tr>
            <td><strong style="color:#00f5d4;">SPEECH_CPP</strong></td>
            <td><strong>{sp_p1.get('warm_avg_sec', 'N/A')}s</strong></td>
            <td>{sp_p1.get('cold_start_sec', 'N/A')}s</td>
            <td>{sp_p1.get('median_elapsed_sec', 'N/A')}s / {sp_p1.get('p90_elapsed_sec', 'N/A')}s</td>
            <td>±{sp_p1.get('std_dev_sec', 'N/A')}s</td>
            <td>{sp_p1.get('avg_rtf', 'N/A')}</td>
            <td>{sp_p1.get('avg_peak_vram_gb', 'N/A')} GB</td>
            <td>{sp_p1.get('avg_peak_ram_gb', 'N/A')} GB</td>
            <td>{int((sp_p1.get('avg_silence_ratio') or 0)*100)}%</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Grid: Phase 2 Scaling & Phase 4 Determinism -->
    <div class="grid-2">
      <!-- Phase 2: Length Scaling -->
      <div class="section-card">
        <div class="sec-title"><span>【Phase 2】テキスト長別スケーリング特性</span></div>
        <table>
          <thead>
            <tr>
              <th>テキスト長区分</th>
              <th>PyTorch</th>
              <th>speech.cpp</th>
            </tr>
          </thead>
          <tbody>
            {scaling_rows_html}
          </tbody>
        </table>
      </div>

      <!-- Phase 4: Determinism -->
      <div class="section-card">
        <div class="sec-title"><span>【Phase 4】同一Seed決定性・再現性検証 (Seed=42)</span></div>
        {det_cards_html}
      </div>
    </div>

    <!-- Phase 3: Leak Test -->
    <div class="section-card">
      <div class="sec-title">
        <span>【Phase 3】連続稼働ストレステスト & メモリリーク検証 (連続測定)</span>
        <a href="{p3.get('html_file', '#')}" style="font-size: 12px; color: #58a6ff; text-decoration: none;">▶ メモリ推移グラフを開く</a>
      </div>
      <p style="font-size: 13px; color: var(--muted); margin-bottom: 12px;">
        多数回の連続音声生成において、GPU VRAM およびシステム RAM がリクエスト終了後に正常解放され、蓄積ドリフトが発生していないかを検証しました。
      </p>
      <table>
        <thead>
          <tr>
            <th>バックエンド</th>
            <th>測定回数</th>
            <th>VRAM 残留ドリフト率</th>
            <th>RAM 残留ドリフト率</th>
            <th>リーク診断結果</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong style="color:#e4f222;">PYTORCH</strong></td>
            <td>{p3_by_backend.get('pytorch', {}).get('summary', {}).get('total_runs', '-')} 回</td>
            <td>{p3_by_backend.get('pytorch', {}).get('summary', {}).get('vram_drift_mb_per_run', '0.0')} MB/run</td>
            <td>{p3_by_backend.get('pytorch', {}).get('summary', {}).get('ram_drift_mb_per_run', '0.0')} MB/run</td>
            <td><span style="color:#3fb950; font-weight:700;">{pt_leak}</span></td>
          </tr>
          <tr>
            <td><strong style="color:#00f5d4;">SPEECH_CPP</strong></td>
            <td>{p3_by_backend.get('speech_cpp', {}).get('summary', {}).get('total_runs', '-')} 回</td>
            <td>{p3_by_backend.get('speech_cpp', {}).get('summary', {}).get('vram_drift_mb_per_run', '0.0')} MB/run</td>
            <td>{p3_by_backend.get('speech_cpp', {}).get('summary', {}).get('ram_drift_mb_per_run', '0.0')} MB/run</td>
            <td><span style="color:#3fb950; font-weight:700;">{sp_leak}</span></td>
          </tr>
        </tbody>
      </table>
    </div>

  </div>
</body>
</html>"""

    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html_content)

    return html_path


# ==============================================================================
# 5. CLI Entrypoint
# ==============================================================================

def main():
    import webbrowser

    parser = argparse.ArgumentParser(
        description="Irodori-TTS PyTorch vs speech.cpp Enterprise Benchmark Runner"
    )
    parser.add_argument(
        "--backend",
        choices=["both", "pytorch", "speech_cpp"],
        default="both",
        help="Target backend to test (default: both)",
    )
    parser.add_argument(
        "--text",
        type=str,
        default="こんにちは！音声合成の比較テストです。自然な発音とイントネーションを評価します。",
        help="Text to synthesize",
    )
    parser.add_argument(
        "--ref-wav",
        type=str,
        default=None,
        help="Path to reference WAV file for voice cloning",
    )
    parser.add_argument(
        "--caption",
        type=str,
        default=None,
        help="Style/emotion caption instruction",
    )
    parser.add_argument(
        "--runs",
        type=int,
        default=3,
        help="Number of measured runs (default: 3)",
    )
    parser.add_argument(
        "--warmup",
        type=int,
        default=1,
        help="Number of warmup runs (default: 1)",
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default=None,
        help="Directory to save benchmark results and audio",
    )
    parser.add_argument(
        "--server-url",
        type=str,
        default="http://127.0.0.1:50021",
        help="URL of Irodori bridge server (default: 50021)",
    )
    parser.add_argument(
        "--no-auto-start",
        action="store_true",
        help="Do not auto-start bridge server if not running",
    )
    parser.add_argument(
        "--mock",
        action="store_true",
        help="Run in mock mode without live backend",
    )
    parser.add_argument(
        "--open",
        action="store_true",
        help="Open generated HTML report in browser automatically",
    )
    parser.add_argument(
        "--all",
        "--full-suite",
        dest="full_suite",
        action="store_true",
        help="Execute all benchmark phases in a single run (Standard, Scaling, Leak Stress, and Determinism)",
    )
    parser.add_argument(
        "--scale-test",
        action="store_true",
        help="Execute text length scaling benchmark (short, medium, long, super-long)",
    )
    parser.add_argument(
        "--leak-test",
        type=int,
        default=None,
        metavar="N",
        help="Execute repetitive memory leak stress test with N consecutive runs",
    )

    # PyTorch specific configs
    parser.add_argument(
        "--pytorch-precision",
        type=str,
        default="int8-convrot",
        help="PyTorch model precision (default: int8-convrot)",
    )
    parser.add_argument(
        "--pytorch-teacache",
        type=float,
        default=0.7,
        help="PyTorch TeaCache skip strength (default: 0.7)",
    )

    # speech.cpp specific configs
    parser.add_argument(
        "--speechcpp-binary",
        type=str,
        default="speech",
        help="speech.cpp binary path",
    )
    parser.add_argument(
        "--speechcpp-model",
        type=str,
        default="irodori-tts-mf",
        help="speech.cpp model name",
    )
    parser.add_argument(
        "--speechcpp-device",
        type=str,
        default="vulkan",
        choices=["vulkan", "cpu"],
        help="speech.cpp compute device (default: vulkan)",
    )

    args = parser.parse_args()

    backends = ["pytorch", "speech_cpp"] if args.backend == "both" else [args.backend]
    out_dir = Path(args.output_dir) if args.output_dir else (APP_DIR / "benchmark_results")

    runner = BackendBenchmarkRunner(
        server_url=args.server_url,
        output_dir=out_dir,
        mock_mode=args.mock,
    )

    configs = {
        "pytorch": {
            "model_precision": args.pytorch_precision,
            "tea_cache_strength": args.pytorch_teacache,
        },
        "speech_cpp": {
            "speech_cpp_binary": args.speechcpp_binary,
            "speech_cpp_model": args.speechcpp_model,
            "speech_cpp_device": args.speechcpp_device,
        },
    }

    with ManagedBackendServer(
        server_url=args.server_url,
        enabled=not args.no_auto_start,
        mock_mode=args.mock,
    ):
        if not runner.is_server_online():
            print(f"\n❌ エラー: サーバー ({args.server_url}) に接続できませんでした。")
            print("💡 アプリを起動するか、--no-auto-start を外して自動起動を有効にしてください。")
            sys.exit(1)

        if args.full_suite:
            suite_res = runner.run_full_suite(
                backends=backends,
                ref_wav=args.ref_wav,
                caption=args.caption,
                configs=configs,
                leak_runs=args.leak_test or 15,
            )
            if args.open and suite_res.get("html_file"):
                webbrowser.open(Path(suite_res["html_file"]).resolve().as_uri())
            return

        if args.scale_test:
            results_list = runner.run_scaling_benchmark(
                backends=backends,
                ref_wav=args.ref_wav,
                warmup_runs=args.warmup,
                measured_runs=args.runs,
                configs=configs,
            )
            if args.open and results_list and results_list[0].get("html_file"):
                webbrowser.open(Path(results_list[0]["html_file"]).resolve().as_uri())
            return

        runs_count = args.leak_test if args.leak_test is not None else args.runs
        suite_name = "Memory Leak Stress Test" if args.leak_test is not None else "Standard Benchmark"

        results = runner.run_benchmark(
            backends=backends,
            text=args.text,
            ref_wav=args.ref_wav,
            caption=args.caption,
            warmup_runs=args.warmup,
            measured_runs=runs_count,
            configs=configs,
            suite_name=suite_name,
        )

        if args.open and results.get("html_file"):
            html_p = Path(results["html_file"])
            if html_p.exists():
                webbrowser.open(html_p.resolve().as_uri())


if __name__ == "__main__":
    main()
