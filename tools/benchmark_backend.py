#!/usr/bin/env python3
"""
benchmark_backend.py - Benchmark tool comparing PyTorch and speech.cpp inference backends.
Measures TTFT, elapsed time, audio duration, RTF (Real-Time Factor), RAM/VRAM usage,
and saves audio files for A/B quality and speaker similarity listening comparisons.
Outputs results in JSON and CSV formats.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import sys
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


def measure_memory_usage() -> Dict[str, Optional[float]]:
    """Capture current RAM and GPU VRAM usage in Gigabytes."""
    ram_gb = None
    vram_gb = None

    try:
        import psutil
        mem = psutil.virtual_memory()
        ram_gb = round(mem.used / (1024**3), 3)
    except Exception:
        pass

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


class BackendBenchmarkRunner:
    """Orchestrates benchmark runs across PyTorch and speech.cpp engines."""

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
        """Execute a single synthesis pass and record metrics."""
        t_start = time.perf_counter()
        mem_before = measure_memory_usage()

        if self.mock_mode:
            # Mock pass for unit testing
            time.sleep(0.05 if backend == "speech_cpp" else 0.1)
            elapsed = time.perf_counter() - t_start
            mem_after = measure_memory_usage()
            mock_duration = 3.2
            rtf = round(elapsed / mock_duration, 4)

            # Generate minimal dummy WAV
            if save_audio_path:
                with wave.open(str(save_audio_path), "wb") as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(24000)
                    w.writeframes(b"\x00\x00" * int(24000 * mock_duration))

            return {
                "success": True,
                "ttft_sec": round(elapsed * 0.4, 4),
                "elapsed_sec": round(elapsed, 4),
                "audio_duration_sec": mock_duration,
                "rtf": rtf,
                "sample_rate": 24000,
                "audio_path": str(save_audio_path) if save_audio_path else None,
                "ram_before_gb": mem_before["ram_used_gb"],
                "ram_after_gb": mem_after["ram_used_gb"],
                "vram_before_gb": mem_before["vram_used_gb"],
                "vram_after_gb": mem_after["vram_used_gb"],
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

            mem_after = measure_memory_usage()

            if data.get("status") != "success" or not data.get("output_paths"):
                raise RuntimeError(data.get("error", "Unknown server error"))

            generated_path = Path(data["output_paths"][0])
            audio_duration, sr, _ = analyze_wav_file(generated_path)
            rtf = round(elapsed / audio_duration, 4) if audio_duration > 0 else None

            # Copy to benchmark audio folder for permanent reference
            saved_dest = None
            if save_audio_path and generated_path.exists():
                import shutil
                shutil.copyfile(generated_path, save_audio_path)
                saved_dest = str(save_audio_path)
            elif generated_path.exists():
                saved_dest = str(generated_path)

            return {
                "success": True,
                "ttft_sec": round(ttft, 4) if ttft else None,
                "elapsed_sec": round(elapsed, 4),
                "audio_duration_sec": audio_duration,
                "rtf": rtf,
                "sample_rate": sr,
                "audio_path": saved_dest,
                "ram_before_gb": mem_before["ram_used_gb"],
                "ram_after_gb": mem_after["ram_used_gb"],
                "vram_before_gb": mem_before["vram_used_gb"],
                "vram_after_gb": mem_after["vram_used_gb"],
                "error": None,
            }

        except Exception as exc:
            elapsed = time.perf_counter() - t_start
            mem_after = measure_memory_usage()
            return {
                "success": False,
                "ttft_sec": None,
                "elapsed_sec": round(elapsed, 4),
                "audio_duration_sec": 0.0,
                "rtf": None,
                "sample_rate": None,
                "audio_path": None,
                "ram_before_gb": mem_before["ram_used_gb"],
                "ram_after_gb": mem_after["ram_used_gb"],
                "vram_before_gb": mem_before["vram_used_gb"],
                "vram_after_gb": mem_after["vram_used_gb"],
                "error": str(exc),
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
    ) -> Dict[str, Any]:
        """Execute full benchmark suite across requested backends."""
        timestamp_str = datetime.now().strftime("%Y%m%d_%H%M%S")
        benchmark_id = f"bench_{timestamp_str}"
        configs = configs or {}

        results: Dict[str, Any] = {
            "benchmark_id": benchmark_id,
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

        print(f"\n=======================================================")
        print(f"🚀 Irodori-TTS 推論バックエンド比較ベンチマーク ({benchmark_id})")
        print(f"=======================================================")
        print(f"入力テキスト: '{text[:40]}...' ({len(text)} 文字)")
        print(f"参照音声: {ref_wav or 'なし'}")
        print(f"ウォームアップ: {warmup_runs}回, 測定回数: {measured_runs}回\n")

        for backend in backends:
            backend_cfg = configs.get(backend, {})
            print(f"--- [バックエンド: {backend}] ---")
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
                    print(f" ✓ {m_res['elapsed_sec']:.2f}s (音声: {m_res['audio_duration_sec']:.2f}s, {rtf_str})")
                else:
                    print(f" ✗ エラー: {m_res['error']}")

            # Calculate statistics for successful runs
            successful_runs = [r for r in backend_records if r["success"]]
            if successful_runs:
                avg_elapsed = round(sum(r["elapsed_sec"] for r in successful_runs) / len(successful_runs), 4)
                valid_rtfs = [r["rtf"] for r in successful_runs if r["rtf"] is not None]
                avg_rtf = round(sum(valid_rtfs) / len(valid_rtfs), 4) if valid_rtfs else None
                avg_audio_dur = round(sum(r["audio_duration_sec"] for r in successful_runs) / len(successful_runs), 3)
            else:
                avg_elapsed = None
                avg_rtf = None
                avg_audio_dur = None

            results["results_by_backend"][backend] = {
                "config": backend_cfg,
                "summary": {
                    "total_runs": measured_runs,
                    "successful_runs": len(successful_runs),
                    "failed_runs": measured_runs - len(successful_runs),
                    "avg_elapsed_sec": avg_elapsed,
                    "avg_rtf": avg_rtf,
                    "avg_audio_duration_sec": avg_audio_dur,
                },
                "runs": backend_records,
            }

        # Export JSON and CSV
        json_file = self.output_dir / f"{benchmark_id}.json"
        csv_file = self.output_dir / f"{benchmark_id}.csv"

        with open(json_file, "w", encoding="utf-8") as f:
            json.dump(results, f, ensure_ascii=False, indent=2)

        self._export_csv(results, csv_file)

        print(f"\n=======================================================")
        print(f"📊 ベンチマーク結果サマリー")
        print(f"=======================================================")
        for b_name, b_data in results["results_by_backend"].items():
            summ = b_data["summary"]
            print(f"▶ バックエンド: {b_name.upper()}")
            print(f"   成功回数: {summ['successful_runs']}/{summ['total_runs']}")
            if summ["avg_elapsed_sec"] is not None:
                print(f"   平均経過時間: {summ['avg_elapsed_sec']:.2f} 秒")
                print(f"   平均音声長:   {summ['avg_audio_duration_sec']:.2f} 秒")
                print(f"   平均 RTF:     {summ['avg_rtf']:.3f} (1.0未満で等速以上)")
            else:
                print(f"   平均経過時間: N/A (全試行失敗)")

        print(f"\n📁 結果保存先:")
        print(f"   JSON: {json_file}")
        print(f"   CSV:  {csv_file}")
        print(f"   音声: {self.audio_dir}")
        print(f"=======================================================\n")

        return results

    def _export_csv(self, results: Dict[str, Any], csv_path: Path) -> None:
        """Export tabular records to CSV format."""
        headers = [
            "benchmark_id",
            "timestamp",
            "backend",
            "run_index",
            "success",
            "elapsed_sec",
            "audio_duration_sec",
            "rtf",
            "ttft_sec",
            "ram_used_gb",
            "vram_used_gb",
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
                    writer.writerow([
                        b_id,
                        ts,
                        b_name,
                        run.get("run_index", 1),
                        run.get("success", False),
                        run.get("elapsed_sec"),
                        run.get("audio_duration_sec"),
                        run.get("rtf"),
                        run.get("ttft_sec"),
                        run.get("ram_after_gb"),
                        run.get("vram_after_gb"),
                        run.get("audio_path"),
                        run.get("error") or "",
                    ])


def main():
    parser = argparse.ArgumentParser(description="Irodori-TTS PyTorch vs speech.cpp Benchmark Runner")
    parser.add_argument("--backend", choices=["both", "pytorch", "speech_cpp"], default="both", help="Target backend to test")
    parser.add_argument("--text", type=str, default="こんにちは！音声合成の比較テストです。自然な発音とイントネーションを評価します。", help="Text to synthesize")
    parser.add_argument("--ref-wav", type=str, default=None, help="Path to reference WAV file for speaker cloning")
    parser.add_argument("--caption", type=str, default=None, help="Style/emotion caption instruction")
    parser.add_argument("--runs", type=int, default=3, help="Number of measured runs (default: 3)")
    parser.add_argument("--warmup", type=int, default=1, help="Number of warmup runs (default: 1)")
    parser.add_argument("--output-dir", type=str, default=None, help="Directory to save benchmark results and audio")
    parser.add_argument("--server-url", type=str, default="http://127.0.0.1:50021", help="URL of Irodori bridge server")
    parser.add_argument("--mock", action="store_true", help="Run in mock mode without live backend")

    # PyTorch specific configs
    parser.add_argument("--pytorch-precision", type=str, default="int8-convrot", help="PyTorch model precision")
    parser.add_argument("--pytorch-teacache", type=float, default=0.7, help="PyTorch TeaCache skip strength")

    # speech.cpp specific configs
    parser.add_argument("--speechcpp-binary", type=str, default="speech", help="speech.cpp binary path")
    parser.add_argument("--speechcpp-model", type=str, default="irodori-tts-mf", help="speech.cpp model name")
    parser.add_argument("--speechcpp-device", type=str, default="vulkan", choices=["vulkan", "cpu"], help="speech.cpp compute device")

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

    runner.run_benchmark(
        backends=backends,
        text=args.text,
        ref_wav=args.ref_wav,
        caption=args.caption,
        warmup_runs=args.warmup,
        measured_runs=args.runs,
        configs=configs,
    )


if __name__ == "__main__":
    main()
