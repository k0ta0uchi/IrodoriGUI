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
                "ram_before_gb": mem_before["ram_used_gb"],
                "ram_after_gb": mem_after["ram_used_gb"],
                "vram_before_gb": mem_before["vram_used_gb"],
                "vram_after_gb": mem_after["vram_used_gb"],
                "error": None,
            }

        except Exception as exc:
            elapsed = time.perf_counter() - t_start
            mem_after = measure_memory_usage()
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
                "ram_before_gb": mem_before["ram_used_gb"],
                "ram_after_gb": mem_after["ram_used_gb"],
                "vram_before_gb": mem_before["vram_used_gb"],
                "vram_after_gb": mem_after["vram_used_gb"],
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
                    route_info = f" [{m_res['route'].upper()}]" if m_res.get("route") else ""
                    tb = m_res.get("timing_breakdown") or {}
                    breakdown_str = ""
                    if tb.get("backend_exec_sec") is not None:
                        breakdown_str = f" (推論: {tb['backend_exec_sec']:.2f}s, 前処理: {tb.get('voice_prep_sec', 0.0):.2f}s, Py: {tb.get('python_overhead_sec', 0.0):.3f}s)"
                    print(f" ✓ {m_res['elapsed_sec']:.2f}s{route_info}{breakdown_str} (音声: {m_res['audio_duration_sec']:.2f}s, {rtf_str})")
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

        # Export JSON, CSV, and HTML Report
        json_file = self.output_dir / f"{benchmark_id}.json"
        csv_file = self.output_dir / f"{benchmark_id}.csv"
        html_file = self.output_dir / f"{benchmark_id}.html"

        with open(json_file, "w", encoding="utf-8") as f:
            json.dump(results, f, ensure_ascii=False, indent=2)

        self._export_csv(results, csv_file)
        self._export_html(results, html_file)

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
        print(f"   HTML: {html_file} (グラフ付きレポート)")
        print(f"   音声: {self.audio_dir}")
        print(f"=======================================================\n")

        results["html_file"] = str(html_file)
        return results

    def _export_csv(self, results: Dict[str, Any], csv_path: Path) -> None:
        """Export tabular records to CSV format."""
        headers = [
            "benchmark_id",
            "timestamp",
            "backend",
            "run_index",
            "success",
            "route",
            "elapsed_sec",
            "backend_exec_sec",
            "voice_prep_sec",
            "python_overhead_sec",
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
                    tb = run.get("timing_breakdown") or {}
                    writer.writerow([
                        b_id,
                        ts,
                        b_name,
                        run.get("run_index", 1),
                        run.get("success", False),
                        run.get("route") or "",
                        run.get("elapsed_sec"),
                        tb.get("backend_exec_sec"),
                        tb.get("voice_prep_sec"),
                        tb.get("python_overhead_sec"),
                        run.get("audio_duration_sec"),
                        run.get("rtf"),
                        run.get("ttft_sec"),
                        run.get("ram_after_gb"),
                        run.get("vram_after_gb"),
                        run.get("audio_path"),
                        run.get("error") or "",
                    ])

    def _export_html(self, results: Dict[str, Any], html_path: Path) -> Path:
        """Export interactive HTML report with charts and audio comparison players."""
        return generate_html_report(results, html_path)


def generate_html_report(results: Dict[str, Any], html_path: Path) -> Path:
    """Generate self-contained, aesthetic HTML report with charts and audio playback."""
    b_id = results.get("benchmark_id", "benchmark")
    ts = results.get("timestamp", "")
    conditions = results.get("input_conditions", {})
    text = conditions.get("text", "")
    ref_wav = conditions.get("ref_wav") or "なし"
    caption = conditions.get("caption") or "なし"
    warmup_runs = conditions.get("warmup_runs", 1)
    measured_runs = conditions.get("measured_runs", 3)

    by_backend = results.get("results_by_backend", {})
    pt_summary = by_backend.get("pytorch", {}).get("summary", {})
    sp_summary = by_backend.get("speech_cpp", {}).get("summary", {})

    pt_avg = pt_summary.get("avg_elapsed_sec")
    sp_avg = sp_summary.get("avg_elapsed_sec")
    pt_rtf = pt_summary.get("avg_rtf")
    sp_rtf = sp_summary.get("avg_rtf")

    # Speedup ratio calculation
    speedup_text = ""
    if pt_avg and sp_avg and sp_avg > 0:
        ratio = pt_avg / sp_avg
        speedup_text = f"speech.cpp は PyTorch 比で約 {ratio:.2f}倍 高速です"
    elif pt_avg and not sp_avg:
        speedup_text = "PyTorch のみ測定完了"
    elif sp_avg and not pt_avg:
        speedup_text = "speech.cpp のみ測定完了"

    # Prepare data for charts in JSON
    chart_data = {
        "backends": list(by_backend.keys()),
        "avg_elapsed": [by_backend[b]["summary"].get("avg_elapsed_sec") or 0 for b in by_backend],
        "avg_rtf": [by_backend[b]["summary"].get("avg_rtf") or 0 for b in by_backend],
        "runs_by_backend": {
            b: [
                {
                    "run": r.get("run_index"),
                    "elapsed": r.get("elapsed_sec") or 0,
                    "rtf": r.get("rtf") or 0,
                    "ram": r.get("ram_after_gb") or 0,
                    "vram": r.get("vram_after_gb") or 0,
                }
                for r in by_backend[b].get("runs", [])
            ]
            for b in by_backend
        },
    }

    # Audio players HTML
    audio_cards_html = ""
    for b_name, b_data in by_backend.items():
        runs = b_data.get("runs", [])
        successful = [r for r in runs if r.get("success") and r.get("audio_path")]
        audio_src = ""
        dur_str = "N/A"
        rtf_str = "N/A"
        if successful:
            first_audio = Path(successful[0]["audio_path"])
            # Relative path from HTML file
            try:
                rel_path = os.path.relpath(first_audio, html_path.parent).replace("\\", "/")
            except Exception:
                rel_path = f"audio/{first_audio.name}"
            audio_src = rel_path
            dur_str = f"{successful[0].get('audio_duration_sec', 0):.2f}s"
            rtf_str = f"{successful[0].get('rtf', 0):.3f}" if successful[0].get("rtf") else "N/A"

        badge_color = "#e4f222" if b_name == "pytorch" else "#00f5d4"
        badge_bg = "rgba(228, 242, 34, 0.12)" if b_name == "pytorch" else "rgba(0, 245, 212, 0.12)"

        audio_cards_html += f"""
        <div class="audio-card">
          <div class="audio-header">
            <span class="backend-tag" style="background: {badge_bg}; color: {badge_color}; border-color: {badge_color};">
              {b_name.upper()}
            </span>
            <span class="audio-meta">音声長: <strong>{dur_str}</strong> | RTF: <strong>{rtf_str}</strong></span>
          </div>
          {f'<audio controls src="{audio_src}" preload="metadata" style="width: 100%; margin-top: 10px;"></audio>' if audio_src else '<div style="color:#8b949e; font-size:12px; margin-top:10px;">(生成音声なし)</div>'}
        </div>
        """

    # Table rows HTML
    table_rows_html = ""
    for b_name, b_data in by_backend.items():
        for r in b_data.get("runs", []):
            success = r.get("success", False)
            status_badge = '<span class="status-success">✓ 成功</span>' if success else '<span class="status-fail">✗ 失敗</span>'
            elapsed_fmt = f"{r.get('elapsed_sec'):.3f}s" if r.get("elapsed_sec") is not None else "-"
            dur_fmt = f"{r.get('audio_duration_sec'):.2f}s" if r.get("audio_duration_sec") else "-"
            rtf_fmt = f"{r.get('rtf'):.3f}" if r.get("rtf") is not None else "-"
            ttft_fmt = f"{r.get('ttft_sec'):.3f}s" if r.get("ttft_sec") is not None else "-"
            ram_fmt = f"{r.get('ram_after_gb')} GB" if r.get("ram_after_gb") is not None else "-"
            vram_fmt = f"{r.get('vram_after_gb')} GB" if r.get("vram_after_gb") is not None else "-"
            err_msg = r.get("error") or ""

            route_badge = f'<span class="badge" style="background: rgba(0,245,212,0.15); color: #00f5d4;">{r.get("route", "").upper()}</span>' if r.get("route") else '-'
            tb = r.get("timing_breakdown") or {}
            breakdown_note = ""
            if tb.get("backend_exec_sec") is not None:
                breakdown_note = f'<br><span style="font-size:10.5px; color:#8b949e;">推論:{tb["backend_exec_sec"]:.2f}s 準備:{tb.get("voice_prep_sec", 0.0):.2f}s Py:{tb.get("python_overhead_sec", 0.0):.3f}s</span>'

            table_rows_html += f"""
            <tr>
              <td><strong>{b_name}</strong></td>
              <td>Run #{r.get('run_index', 1)}</td>
              <td>{status_badge}</td>
              <td>{route_badge}</td>
              <td class="num">{elapsed_fmt}{breakdown_note}</td>
              <td class="num">{dur_fmt}</td>
              <td class="num highlight">{rtf_fmt}</td>
              <td class="num">{ttft_fmt}</td>
              <td class="num">{ram_fmt}</td>
              <td class="num">{vram_fmt}</td>
              <td style="color:#ff6b6b; font-size:11px;">{err_msg}</td>
            </tr>
            """

    html_content = f"""<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Irodori-TTS 推論バックエンド ベンチマークレポート ({b_id})</title>
  <style>
    :root {{
      --bg: #0a0d14;
      --card-bg: #121722;
      --card-border: rgba(255, 255, 255, 0.08);
      --text-main: #f0f3f6;
      --text-sub: #8b949e;
      --accent-pt: #e4f222;
      --accent-sp: #00f5d4;
      --accent-purple: #a855f7;
    }}
    * {{
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    }}
    body {{
      background-color: var(--bg);
      color: var(--text-main);
      padding: 30px 20px;
      line-height: 1.6;
    }}
    .container {{
      max-width: 1100px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }}
    .header {{
      background: linear-gradient(135deg, rgba(228, 242, 34, 0.06) 0%, rgba(0, 245, 212, 0.04) 100%);
      border: 1px solid var(--card-border);
      border-radius: 14px;
      padding: 24px 28px;
      position: relative;
    }}
    .title {{
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
      display: flex;
      align-items: center;
      gap: 10px;
      color: #fff;
    }}
    .meta-line {{
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      margin-top: 10px;
      font-size: 12px;
      color: var(--text-sub);
    }}
    .badge {{
      display: inline-block;
      padding: 3px 8px;
      border-radius: 6px;
      font-weight: 600;
      font-size: 11px;
    }}
    .speedup-banner {{
      margin-top: 14px;
      padding: 10px 16px;
      background: rgba(0, 245, 212, 0.12);
      border: 1px solid rgba(0, 245, 212, 0.3);
      border-radius: 8px;
      color: var(--accent-sp);
      font-size: 13.5px;
      font-weight: 600;
      display: inline-block;
    }}
    .grid-2 {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 18px;
    }}
    .card {{
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 20px;
      box-shadow: 0 4px 20px rgba(0,0,0,0.25);
    }}
    .card-title {{
      font-size: 14px;
      font-weight: 600;
      color: var(--text-main);
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }}
    .stat-val {{
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }}
    .stat-sub {{
      font-size: 11.5px;
      color: var(--text-sub);
      margin-top: 4px;
    }}
    .chart-container {{
      position: relative;
      width: 100%;
      height: 220px;
    }}
    canvas {{
      width: 100% !important;
      height: 100% !important;
    }}
    .audio-card {{
      background: rgba(255, 255, 255, 0.02);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 10px;
      padding: 14px;
      margin-bottom: 12px;
    }}
    .audio-header {{
      display: flex;
      justify-content: space-between;
      align-items: center;
    }}
    .backend-tag {{
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid;
    }}
    .audio-meta {{
      font-size: 11.5px;
      color: var(--text-sub);
    }}
    table {{
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      text-align: left;
    }}
    th {{
      background: rgba(255, 255, 255, 0.03);
      color: var(--text-sub);
      font-weight: 600;
      padding: 10px 12px;
      border-bottom: 1px solid var(--card-border);
    }}
    td {{
      padding: 10px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.04);
      color: var(--text-main);
    }}
    tr:hover td {{
      background: rgba(255, 255, 255, 0.02);
    }}
    td.num {{
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }}
    td.highlight {{
      color: var(--accent-sp);
      font-weight: 600;
    }}
    .status-success {{
      color: #4ade80;
      font-weight: 600;
    }}
    .status-fail {{
      color: #ff6b6b;
      font-weight: 600;
    }}
  </style>
</head>
<body>
  <div class="container">
    <!-- Header -->
    <div class="header">
      <div class="title">
        <span>🚀 Irodori-TTS 推論バックエンド 性能比較レポート</span>
      </div>
      <div class="meta-line">
        <span>ID: <strong>{b_id}</strong></span>
        <span>日時: <strong>{ts}</strong></span>
        <span>測定回数: <strong>{measured_runs} 回</strong> (ウォームアップ: {warmup_runs} 回)</span>
      </div>
      <div style="margin-top: 10px; font-size: 12px; color: var(--text-sub); background: rgba(0,0,0,0.25); padding: 8px 12px; border-radius: 6px;">
        💬 <strong>テストテキスト ({len(text)}文字):</strong> 「{text}」
      </div>
      {f'<div class="speedup-banner">⚡ {speedup_text}</div>' if speedup_text else ''}
    </div>

    <!-- Summary KPI Cards -->
    <div class="grid-2">
      <div class="card" style="border-top: 3px solid var(--accent-pt);">
        <div class="card-title">
          <span>🔥 PyTorch (公式推奨)</span>
          <span class="badge" style="background: rgba(228, 242, 34, 0.15); color: var(--accent-pt);">INT8 / TeaCache</span>
        </div>
        <div class="stat-val" style="color: var(--accent-pt);">{f"{pt_avg:.3f} 秒" if pt_avg else "N/A"}</div>
        <div class="stat-sub">平均経過時間 | RTF: <strong>{f"{pt_rtf:.3f}" if pt_rtf else "N/A"}</strong></div>
        <div style="font-size: 11px; color: var(--text-sub); margin-top: 8px;">
          成功: {pt_summary.get('successful_runs', 0)} / {pt_summary.get('total_runs', 0)} 回
        </div>
      </div>

      <div class="card" style="border-top: 3px solid var(--accent-sp);">
        <div class="card-title">
          <span>⚡ speech.cpp (C++ / Vulkan)</span>
          <span class="badge" style="background: rgba(0, 245, 212, 0.15); color: var(--accent-sp);">Native GGUF</span>
        </div>
        <div class="stat-val" style="color: var(--accent-sp);">{f"{sp_avg:.3f} 秒" if sp_avg else "N/A"}</div>
        <div class="stat-sub">平均経過時間 | RTF: <strong>{f"{sp_rtf:.3f}" if sp_rtf else "N/A"}</strong></div>
        <div style="font-size: 11px; color: var(--text-sub); margin-top: 8px;">
          成功: {sp_summary.get('successful_runs', 0)} / {sp_summary.get('total_runs', 0)} 回
        </div>
      </div>
    </div>

    <!-- Charts Section -->
    <div class="grid-2">
      <div class="card">
        <div class="card-title">⏱️ 平均所要時間 (秒) - より低い方が高速</div>
        <div class="chart-container">
          <canvas id="timeChart"></canvas>
        </div>
      </div>

      <div class="card">
        <div class="card-title">⚡ Real-Time Factor (RTF) - 1.0未満で等速以上</div>
        <div class="chart-container">
          <canvas id="rtfChart"></canvas>
        </div>
      </div>
    </div>

    <!-- Audio Player A/B Listening Comparison -->
    <div class="card">
      <div class="card-title">
        <span>🎧 生成音声 A/B 聴き比べ (音質・話者再現性の比較)</span>
        <span style="font-size: 11px; color: var(--text-sub);">同じ入力条件での生成結果</span>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px;">
        {audio_cards_html}
      </div>
    </div>

    <!-- Detailed Table -->
    <div class="card">
      <div class="card-title">📋 試行別詳細データ</div>
      <div style="overflow-x: auto;">
        <table>
          <thead>
            <tr>
              <th>バックエンド</th>
              <th>試行</th>
              <th>状態</th>
              <th>経路</th>
              <th>所要時間 (内訳)</th>
              <th>音声長</th>
              <th>RTF</th>
              <th>TTFT</th>
              <th>RAM</th>
              <th>VRAM</th>
              <th>エラー</th>
            </tr>
          </thead>
          <tbody>
            {table_rows_html}
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
    const data = {json.dumps(chart_data, ensure_ascii=False)};

    // Lightweight Vanilla Canvas Chart Renderers
    function drawBarChart(canvasId, labels, values, colors, unit, threshold) {{
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.scale(dpr, dpr);

      const w = rect.width;
      const h = rect.height;
      const padding = {{ top: 25, bottom: 35, left: 40, right: 20 }};
      const chartW = w - padding.left - padding.right;
      const chartH = h - padding.top - padding.bottom;

      ctx.clearRect(0, 0, w, h);

      const maxVal = Math.max(...values, threshold || 0) * 1.2 || 1;
      const barWidth = Math.min(60, chartW / (labels.length * 1.8));

      // Draw grid lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {{
        const y = padding.top + (chartH / 4) * i;
        ctx.beginPath();
        ctx.moveTo(padding.left, y);
        ctx.lineTo(w - padding.right, y);
        ctx.stroke();

        const val = ((maxVal / 4) * (4 - i)).toFixed(2);
        ctx.fillStyle = '#8b949e';
        ctx.font = '10px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(val, padding.left - 8, y + 3);
      }}

      // Draw threshold line if specified (e.g. RTF = 1.0)
      if (threshold && threshold <= maxVal) {{
        const thY = padding.top + chartH * (1 - threshold / maxVal);
        ctx.strokeStyle = 'rgba(255, 107, 107, 0.6)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(padding.left, thY);
        ctx.lineTo(w - padding.right, thY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255, 107, 107, 0.8)';
        ctx.textAlign = 'left';
        ctx.fillText('1.0 (等速)', w - padding.right - 50, thY - 4);
      }}

      // Draw bars
      labels.forEach((label, i) => {{
        const val = values[i] || 0;
        const barH = (val / maxVal) * chartH;
        const x = padding.left + (chartW / labels.length) * i + ((chartW / labels.length) - barWidth) / 2;
        const y = padding.top + (chartH - barH);

        // Bar fill
        ctx.fillStyle = colors[i] || '#00f5d4';
        ctx.beginPath();
        if (ctx.roundRect) {{
          ctx.roundRect(x, y, barWidth, barH, [4, 4, 0, 0]);
        }} else {{
          ctx.rect(x, y, barWidth, barH);
        }}
        ctx.fill();

        // Value text
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(val.toFixed(3) + unit, x + barWidth / 2, y - 6);

        // Label text
        ctx.fillStyle = '#8b949e';
        ctx.font = '11px sans-serif';
        ctx.fillText(label.toUpperCase(), x + barWidth / 2, h - 12);
      }});
    }}

    window.addEventListener('DOMContentLoaded', () => {{
      const colors = ['#e4f222', '#00f5d4'];
      drawBarChart('timeChart', data.backends, data.avg_elapsed, colors, 's', null);
      drawBarChart('rtfChart', data.backends, data.avg_rtf, colors, '', 1.0);
    }});

    window.addEventListener('resize', () => {{
      const colors = ['#e4f222', '#00f5d4'];
      drawBarChart('timeChart', data.backends, data.avg_elapsed, colors, 's', null);
      drawBarChart('rtfChart', data.backends, data.avg_rtf, colors, '', 1.0);
    }});
  </script>
</body>
</html>"""

    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html_content)

    return html_path


def main():
    import webbrowser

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
    parser.add_argument("--open", action="store_true", help="Open generated HTML report in browser automatically")
    parser.add_argument("--html-from", type=str, default=None, help="Generate HTML report directly from an existing benchmark JSON file")

    # PyTorch specific configs
    parser.add_argument("--pytorch-precision", type=str, default="int8-convrot", help="PyTorch model precision")
    parser.add_argument("--pytorch-teacache", type=float, default=0.7, help="PyTorch TeaCache skip strength")

    # speech.cpp specific configs
    parser.add_argument("--speechcpp-binary", type=str, default="speech", help="speech.cpp binary path")
    parser.add_argument("--speechcpp-model", type=str, default="irodori-tts-mf", help="speech.cpp model name")
    parser.add_argument("--speechcpp-device", type=str, default="vulkan", choices=["vulkan", "cpu"], help="speech.cpp compute device")

    args = parser.parse_args()

    # If user wants to re-generate HTML from previous JSON
    if args.html_from:
        json_path = Path(args.html_from)
        if not json_path.exists():
            print(f"エラー: 指定された JSON ファイルが存在しません: {json_path}", file=sys.stderr)
            sys.exit(1)
        with open(json_path, "r", encoding="utf-8") as f:
            results_data = json.load(f)
        out_html = json_path.with_suffix(".html")
        generate_html_report(results_data, out_html)
        print(f"✓ HTML レポートを生成しました: {out_html}")
        if args.open:
            webbrowser.open(out_html.resolve().as_uri())
        return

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

    results = runner.run_benchmark(
        backends=backends,
        text=args.text,
        ref_wav=args.ref_wav,
        caption=args.caption,
        warmup_runs=args.warmup,
        measured_runs=args.runs,
        configs=configs,
    )

    if args.open and results.get("html_file"):
        html_p = Path(results["html_file"])
        if html_p.exists():
            webbrowser.open(html_p.resolve().as_uri())


if __name__ == "__main__":
    main()
