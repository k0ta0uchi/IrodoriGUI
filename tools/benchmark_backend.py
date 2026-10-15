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
- Self-contained HTML reports (share card + inline SVG charts + full run tables, see benchmark_report.py), CSV, and JSON outputs.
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
from typing import Any, Callable, Dict, List, Optional, Tuple

try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

APP_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP_DIR / "python_backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from benchmark_report import generate_full_suite_html, generate_html_report  # noqa: E402
from process_memory import EngineMemorySampler, find_listening_pid  # noqa: E402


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


def collect_system_info() -> Dict[str, Optional[str]]:
    """GPU / CPU / RAM / OS names shown on the report (best effort, never raises)."""
    import platform

    info: Dict[str, Optional[str]] = {
        "gpu": None,
        "gpu_memory": None,
        "cpu": None,
        "ram": None,
        "os": None,
        "python": platform.python_version(),
    }
    try:
        flags = 0x08000000 if sys.platform == "win32" else 0
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            creationflags=flags,
            timeout=3,
            text=True,
        )
        name, mem_mb = [x.strip() for x in out.strip().splitlines()[0].split(",")[:2]]
        info["gpu"] = name.replace("NVIDIA ", "")
        info["gpu_memory"] = f"{float(mem_mb) / 1024:.0f} GB"
    except Exception:
        pass
    try:
        if sys.platform == "win32":
            import winreg

            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
                info["cpu"] = str(winreg.QueryValueEx(key, "ProcessorNameString")[0]).strip()
        else:
            info["cpu"] = platform.processor() or None
    except Exception:
        info["cpu"] = platform.processor() or None
    try:
        import ctypes

        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("sAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        stat = MEMORYSTATUSEX()
        stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
            info["ram"] = f"{stat.ullTotalPhys / (1024 ** 3):.0f} GB"
    except Exception:
        pass
    try:
        if sys.platform == "win32":
            build = int(platform.version().split(".")[-1])
            info["os"] = f"Windows {'11' if build >= 22000 else platform.release()}"
        else:
            info["os"] = f"{platform.system()} {platform.release()}"
    except Exception:
        info["os"] = platform.system() or None
    return info


class LiveMemoryTracker:
    """
    Background sampling tracker that records memory usage every 50-80ms during synthesis.
    Captures: baseline, peak, peak delta, post-run residual, drift, and time-series samples.
    """

    def __init__(
        self,
        interval_sec: float = 0.06,
        measure: Optional[Callable[[], Dict[str, Optional[float]]]] = None,
        scope: str = "system",
    ):
        self.interval = interval_sec
        # Returns {"ram_used_gb", "vram_used_gb", optional "private_gb"}
        self.measure = measure or measure_memory_usage
        self.scope = scope
        self.peak_private_gb: Optional[float] = None
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self.samples: List[Dict[str, float]] = []
        self.baseline: Dict[str, Optional[float]] = {}
        self.peak_ram_gb: Optional[float] = None
        self.peak_vram_gb: Optional[float] = None
        self.t0: float = 0.0

    def start(self):
        self.baseline = self.measure()
        self.samples = []
        self.peak_private_gb = self.baseline.get("private_gb")
        self.t0 = time.perf_counter()
        self.peak_ram_gb = self.baseline.get("ram_used_gb")
        self.peak_vram_gb = self.baseline.get("vram_used_gb")

        self._stop_event.clear()
        self._thread = threading.Thread(target=self._poll_loop, daemon=True)
        self._thread.start()

    def _poll_loop(self):
        while not self._stop_event.is_set():
            now = time.perf_counter() - self.t0
            mem = self.measure()
            ram = mem.get("ram_used_gb")
            vram = mem.get("vram_used_gb")
            private = mem.get("private_gb")
            if private is not None and (self.peak_private_gb is None or private > self.peak_private_gb):
                self.peak_private_gb = private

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

        residual = self.measure()
        b_ram = self.baseline.get("ram_used_gb")
        b_vram = self.baseline.get("vram_used_gb")
        r_ram = residual.get("ram_used_gb")
        r_vram = residual.get("vram_used_gb")

        ram_delta = round(self.peak_ram_gb - b_ram, 3) if (self.peak_ram_gb is not None and b_ram is not None) else None
        vram_delta = round(self.peak_vram_gb - b_vram, 3) if (self.peak_vram_gb is not None and b_vram is not None) else None

        ram_drift = round(r_ram - b_ram, 3) if (r_ram is not None and b_ram is not None) else None
        vram_drift = round(r_vram - b_vram, 3) if (r_vram is not None and b_vram is not None) else None

        return {
            "mem_scope": self.scope,
            "baseline_private_gb": self.baseline.get("private_gb"),
            "peak_private_gb": self.peak_private_gb,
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
            "avg_peak_private_gb": None,
            "avg_vram_delta_gb": None,
            "avg_ram_delta_gb": None,
            "mem_scope": None,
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

    def avg_of(field: str) -> Optional[float]:
        vals = [r["mem_profile"][field] for r in successful if (r.get("mem_profile") or {}).get(field) is not None]
        return round(sum(vals) / len(vals), 3) if vals else None

    # "process": only the engine's own processes; "system": whole PC (fallback, includes other apps)
    scopes = {(r.get("mem_profile") or {}).get("mem_scope", "system") for r in successful}
    mem_scope = scopes.pop() if len(scopes) == 1 else "system"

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
        "avg_peak_private_gb": avg_of("peak_private_gb"),
        "avg_vram_delta_gb": avg_of("vram_delta_gb"),
        "avg_ram_delta_gb": avg_of("ram_delta_gb"),
        "mem_scope": mem_scope,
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
        log_dir: Optional[Path] = None,
    ) -> None:
        self.server_url = server_url.rstrip("/")
        self.enabled = enabled
        self.mock_mode = mock_mode
        self.process: Optional[subprocess.Popen] = None
        self.was_already_running = False
        self.log_dir = log_dir or (APP_DIR / "benchmark_results")
        self.log_path: Optional[Path] = None
        self._log_file: Optional[Any] = None

    def is_managed_process_dead(self) -> bool:
        """True when this tool started the server and that process has exited."""
        return self.process is not None and self.process.poll() is not None

    def log_tail(self, max_lines: int = 30) -> str:
        if not self.log_path or not self.log_path.exists():
            return ""
        try:
            lines = self.log_path.read_text(encoding="utf-8", errors="replace").splitlines()
            return "\n".join(lines[-max_lines:])
        except Exception:
            return ""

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

        # The server logs every request. Its output must go to a file: an undrained PIPE
        # fills up after a few syntheses and then blocks the server (every later request times out).
        self.log_dir.mkdir(parents=True, exist_ok=True)
        self.log_path = self.log_dir / f"server_{datetime.now().strftime('%Y%m%d_%H%M%S')}.log"
        self._log_file = open(self.log_path, "w", encoding="utf-8", errors="replace")
        print(f"  📝 サーバーログ: {self.log_path}")

        self.process = subprocess.Popen(
            cmd,
            cwd=str(APP_DIR),
            stdin=subprocess.DEVNULL,
            stdout=self._log_file,
            stderr=subprocess.STDOUT,
            env=env,
            creationflags=flags,
        )

        t_start = time.time()
        ready = False
        print("  ⏳ サーバーの起動とモデル初期化を待機中", end="", flush=True)
        while time.time() - t_start < 45.0:
            if self.process.poll() is not None:
                print(" ✗")
                self._close_log()
                raise RuntimeError(f"バックエンドサーバーの起動プロセスが終了しました ({self.log_path}):\n{self.log_tail()}")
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
            if sys.platform == "win32":
                # /T also stops the speech.cpp `speech serve` child the server spawned
                subprocess.run(
                    ["taskkill", "/T", "/F", "/PID", str(self.process.pid)],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=0x08000000,
                )
            try:
                self.process.terminate()
                self.process.wait(timeout=5.0)
            except Exception:
                try:
                    self.process.kill()
                except Exception:
                    pass
        self.process = None
        self._close_log()

    def _close_log(self) -> None:
        if self._log_file:
            try:
                self._log_file.close()
            except Exception:
                pass
            self._log_file = None

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        if self.process and not self.was_already_running:
            print("\n🧹 自動起動したバックエンドサーバーを停止しています...", end="", flush=True)
            self._terminate_process()
            print(" ✓ 停止完了")


# ==============================================================================
# 4. Benchmark Runner Core
# ==============================================================================

class ServerDiedError(RuntimeError):
    """The auto-started backend server exited mid-benchmark."""


# Consecutive failed requests after which the remaining runs of a backend are skipped
MAX_CONSECUTIVE_FAILURES = 2
REQUEST_TIMEOUT_SEC = 120.0


def skipped_run(reason: str) -> Dict[str, Any]:
    return {
        "success": False,
        "skipped": True,
        "ttft_sec": None,
        "elapsed_sec": 0.0,
        "audio_duration_sec": 0.0,
        "rtf": None,
        "sample_rate": None,
        "audio_path": None,
        "mem_profile": {},
        "audio_quality": {"rms_dbfs": None, "peak_amplitude": None, "is_clipped": False, "silence_ratio": None},
        "error": reason,
    }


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
        # Set by main() when this tool started the server itself
        self.server_guard: Optional[ManagedBackendServer] = None
        # Per-engine process memory (see attach_memory_sampler); None -> PC-wide fallback
        self.memory_sampler: Optional[EngineMemorySampler] = None

    def attach_memory_sampler(self, root_pid: Optional[int]) -> str:
        """Measure only the server's own processes. Returns the scope actually used."""
        if self.mock_mode or root_pid is None:
            self.memory_sampler = None
            return self.memory_scope()
        sampler = EngineMemorySampler(root_pid)
        self.memory_sampler = sampler if sampler.available else None
        return self.memory_scope()

    def memory_scope(self) -> str:
        return "process" if self.memory_sampler is not None else "system"

    def new_memory_tracker(self, backend: str) -> LiveMemoryTracker:
        sampler = self.memory_sampler
        if sampler is None:
            return LiveMemoryTracker(interval_sec=0.05)

        def measure() -> Dict[str, Optional[float]]:
            engine = sampler.sample().get(backend) or {}
            return {
                "ram_used_gb": engine.get("ram_gb"),
                "vram_used_gb": engine.get("vram_gb"),
                "private_gb": engine.get("private_gb"),
            }

        return LiveMemoryTracker(interval_sec=0.05, measure=measure, scope="process")

    def system_info(self) -> Dict[str, Optional[str]]:
        if not hasattr(self, "_system_info"):
            self._system_info = collect_system_info()
        return self._system_info

    def ensure_server_alive(self) -> None:
        """Abort at once if the server this tool started has died (instead of timing out run after run)."""
        guard = self.server_guard
        if guard is not None and guard.is_managed_process_dead():
            raise ServerDiedError(
                f"自動起動したバックエンドサーバーが終了しました。ログ: {guard.log_path}\n{guard.log_tail()}"
            )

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
        self.ensure_server_alive()
        tracker = self.new_memory_tracker(backend)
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
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SEC) as resp:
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
            "system_info": self.system_info(),
            "mem_scope": self.memory_scope(),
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
            consecutive_failures = 0
            give_up_reason: Optional[str] = None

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
                consecutive_failures = 0 if w_res["success"] else consecutive_failures + 1
                if consecutive_failures >= MAX_CONSECUTIVE_FAILURES:
                    give_up_reason = f"連続 {consecutive_failures} 回失敗したためスキップ (最後のエラー: {w_res['error']})"
                    break

            # 2. Measured runs
            for m in range(measured_runs):
                if give_up_reason:
                    skipped = skipped_run(give_up_reason)
                    skipped["run_index"] = m + 1
                    backend_records.append(skipped)
                    continue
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
                    vram_str = f"VRAM: {mem.get('peak_vram_gb', 0.0):.2f}GB" if mem.get("peak_vram_gb") is not None else ""
                    ram_str = f"RAM: {mem.get('peak_ram_gb', 0.0):.2f}GB" if mem.get("peak_ram_gb") is not None else ""
                    mem_info = f" | {vram_str}, {ram_str}" if (vram_str or ram_str) else ""

                    print(f" ✓ {m_res['elapsed_sec']:.2f}s{route_info}{breakdown_str} (音声: {m_res['audio_duration_sec']:.2f}s, {rtf_str}{mem_info})")
                else:
                    print(f" ✗ エラー: {m_res['error']}")

                consecutive_failures = 0 if m_res["success"] else consecutive_failures + 1
                if consecutive_failures >= MAX_CONSECUTIVE_FAILURES and not give_up_reason:
                    give_up_reason = f"連続 {consecutive_failures} 回失敗したためスキップ (最後のエラー: {m_res['error']})"

            if give_up_reason:
                print(f"  ⏭ {backend.upper()} の残りの試行をスキップしました: {give_up_reason}")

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
                scope_str = "エンジンのプロセスのみ" if summ.get("mem_scope") == "process" else "PC 全体"
                print(f"   メモリ使用量: VRAM {summ.get('avg_peak_vram_gb', 'N/A')} GB, RAM {summ.get('avg_peak_ram_gb', 'N/A')} GB ({scope_str}のピーク)")
                print(f"   合成中の増加: VRAM {summ.get('avg_vram_delta_gb', 'N/A')} GB, RAM {summ.get('avg_ram_delta_gb', 'N/A')} GB")
                v_drift = f"{summ['vram_drift_mb_per_run']:+.1f} MB/run" if summ.get('vram_drift_mb_per_run') is not None else "N/A"
                r_drift = f"{summ['ram_drift_mb_per_run']:+.1f} MB/run" if summ.get('ram_drift_mb_per_run') is not None else "N/A"
                print(f"   メモリ推移:   残留ドリフト VRAM {v_drift} / RAM {r_drift} -> 判定: [{summ['leak_diagnosis']}]")
            else:
                print(f"   結果: 全試行失敗")

        print(f"\n📁 出力レポートファイル:")
        print(f"   HTML: {html_file} (シェア用カード・グラフ・全試行の一覧付き)")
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
            # Files from an earlier run would otherwise compare equal when both requests fail
            for stale in (path1, path2):
                stale.unlink(missing_ok=True)

            print(f"  🎲 {backend.upper()} (Seed=42) 試行 1...", end="", flush=True)
            r1 = self.run_synthesis_request(
                backend=backend,
                text=text,
                ref_wav=ref_wav,
                config_override=cfg,
                save_audio_path=path1,
            )
            print(f" {'✓' if r1['success'] else '✗ ' + str(r1['error'])} ({r1['elapsed_sec']:.2f}s)")

            print(f"  🎲 {backend.upper()} (Seed=42) 試行 2...", end="", flush=True)
            r2 = self.run_synthesis_request(
                backend=backend,
                text=text,
                ref_wav=ref_wav,
                config_override=cfg,
                save_audio_path=path2,
            )
            print(f" {'✓' if r2['success'] else '✗ ' + str(r2['error'])} ({r2['elapsed_sec']:.2f}s)")

            both_ok = bool(r1.get("success") and r2.get("success"))
            match = False
            hash1 = None
            hash2 = None
            if both_ok and path1.exists() and path2.exists():
                b1 = path1.read_bytes()
                b2 = path2.read_bytes()
                hash1 = hashlib.sha256(b1).hexdigest()[:16]
                hash2 = hashlib.sha256(b2).hexdigest()[:16]
                match = (b1 == b2)

            det_results[backend] = {
                "seed": 42,
                "tested": both_ok,
                "deterministic_match": match,
                "hash1": hash1,
                "hash2": hash2,
                "r1_elapsed_sec": r1.get("elapsed_sec"),
                "r2_elapsed_sec": r2.get("elapsed_sec"),
            }
            if not both_ok:
                status_text = "判定不能 (合成に失敗)"
            else:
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
            "system_info": self.system_info(),
            "mem_scope": self.memory_scope(),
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
        default=None,
        help="speech.cpp binary path (default: the server's setting, normally bin/speech_cpp/speech.exe)",
    )
    parser.add_argument(
        "--speechcpp-model",
        type=str,
        default=None,
        help="speech.cpp model name (default: the server's setting)",
    )
    parser.add_argument(
        "--speechcpp-device",
        type=str,
        default="vulkan",
        choices=["vulkan", "cpu"],
        help="speech.cpp compute device (default: vulkan)",
    )
    parser.add_argument(
        "--speechcpp-steps",
        type=int,
        default=None,
        help="speech.cpp sampler steps (e.g. 20, default: model default)",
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
            key: value
            for key, value in {
                "speech_cpp_binary": args.speechcpp_binary,
                "speech_cpp_model": args.speechcpp_model,
                "speech_cpp_device": args.speechcpp_device,
                "steps": args.speechcpp_steps,
            }.items()
            if value is not None
        },
    }

    with ManagedBackendServer(
        server_url=args.server_url,
        enabled=not args.no_auto_start,
        mock_mode=args.mock,
        log_dir=out_dir,
    ) as server:
        runner.server_guard = server
        if not runner.is_server_online():
            print(f"\n❌ エラー: サーバー ({args.server_url}) に接続できませんでした。")
            print("💡 アプリを起動するか、--no-auto-start を外して自動起動を有効にしてください。")
            sys.exit(1)

        if not args.mock:
            if server.process is not None:
                root_pid: Optional[int] = server.process.pid
            else:
                parsed = urllib.parse.urlparse(args.server_url)
                is_local = (parsed.hostname or "") in ("127.0.0.1", "localhost", "::1")
                root_pid = find_listening_pid(parsed.port or 50021) if is_local else None
            if runner.attach_memory_sampler(root_pid) == "process":
                print(f"🧠 メモリ計測: エンジンのプロセスだけを計測します (サーバー PID {root_pid})")
            else:
                print("🧠 メモリ計測: プロセス単位で計測できないため、PC 全体の使用量で代用します")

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
    try:
        main()
    except ServerDiedError as exc:
        print(f"\n❌ {exc}")
        sys.exit(1)
