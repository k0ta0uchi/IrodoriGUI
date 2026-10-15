#!/usr/bin/env python3
"""
Unit tests for the backend benchmark runner (tools/benchmark_backend.py).
Tests mock runs, metric recording, error capture, and JSON/CSV outputs.
"""

import csv
import json
import shutil
import tempfile
import os
import unittest
from unittest import mock
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent
import sys
sys.path.insert(0, str(APP_DIR / "tools"))
from benchmark_backend import (
    MAX_CONSECUTIVE_FAILURES,
    BackendBenchmarkRunner,
    ManagedBackendServer,
    ServerDiedError,
    analyze_wav_file,
    measure_memory_usage,
)
from benchmark_report import generate_full_suite_html, generate_html_report
from process_memory import engine_of, vram_by_pid


class TestBackendBenchmark(unittest.TestCase):
    """Test benchmark runner pipeline and data formatting."""

    def setUp(self):
        self.test_dir = Path(tempfile.mkdtemp(prefix="test_bench_"))

    def tearDown(self):
        if self.test_dir.exists():
            shutil.rmtree(self.test_dir, ignore_errors=True)

    def test_analyze_wav_file(self):
        dur, sr, ch = analyze_wav_file("non_existent_file.wav")
        self.assertEqual(dur, 0.0)
        self.assertEqual(sr, 0)
        self.assertEqual(ch, 0)

    def test_measure_memory_usage(self):
        mem = measure_memory_usage()
        self.assertIn("ram_used_gb", mem)
        self.assertIn("vram_used_gb", mem)

    def test_mock_benchmark_execution_and_exports(self):
        runner = BackendBenchmarkRunner(
            server_url="http://127.0.0.1:50021",
            output_dir=self.test_dir,
            mock_mode=True,
        )

        results = runner.run_benchmark(
            backends=["pytorch", "speech_cpp"],
            text="テスト用テキストです。",
            warmup_runs=1,
            measured_runs=2,
            configs={
                "pytorch": {"model_precision": "int8-convrot"},
                "speech_cpp": {"speech_cpp_device": "vulkan"},
            },
        )

        # Check results structure
        self.assertIn("benchmark_id", results)
        self.assertIn("results_by_backend", results)
        self.assertIn("pytorch", results["results_by_backend"])
        self.assertIn("speech_cpp", results["results_by_backend"])

        pt_data = results["results_by_backend"]["pytorch"]
        self.assertEqual(pt_data["summary"]["successful_runs"], 2)
        self.assertGreater(pt_data["summary"]["avg_elapsed_sec"], 0)
        self.assertGreater(pt_data["summary"]["avg_audio_duration_sec"], 0)

        # Verify exported files exist
        json_files = list(self.test_dir.glob("*.json"))
        csv_files = list(self.test_dir.glob("*.csv"))
        html_files = list(self.test_dir.glob("*.html"))
        audio_files = list((self.test_dir / "audio").glob("*.wav"))

        self.assertEqual(len(json_files), 1)
        self.assertEqual(len(csv_files), 1)
        self.assertEqual(len(html_files), 1)
        self.assertGreaterEqual(len(audio_files), 4)  # 2 warmups + 4 measured runs

        # Verify HTML: share card, inline SVG charts, run table, no external scripts
        html_content = html_files[0].read_text(encoding="utf-8")
        self.assertIn('id="share-card"', html_content)
        self.assertIn('viewBox="0 0 1200 675"', html_content)
        self.assertIn('class="chart"', html_content)
        self.assertIn("全試行の記録", html_content)
        self.assertNotIn("<script src=", html_content)

        # Verify CSV contents
        with open(csv_files[0], "r", encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            rows = list(reader)
            self.assertEqual(len(rows), 4)  # 2 runs * 2 backends
            for row in rows:
                self.assertIn(row["backend"], ("pytorch", "speech_cpp"))
                self.assertEqual(row["success"], "True")
                self.assertIsNotNone(row["rtf"])

    def test_error_handling_in_benchmark_records(self):
        runner = BackendBenchmarkRunner(
            server_url="http://127.0.0.1:99999",  # Invalid port
            output_dir=self.test_dir,
            mock_mode=False,
        )

        # Run synthesis against non-existent server
        res = runner.run_synthesis_request(
            backend="speech_cpp",
            text="テスト",
        )
        self.assertFalse(res["success"])
        self.assertIsNotNone(res["error"])
        self.assertIsNone(res["rtf"])
        self.assertIsNone(res["audio_path"])


class FailingRunner(BackendBenchmarkRunner):
    """Every request fails, like a hung or unreachable server."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.requests = 0

    def run_synthesis_request(self, backend, text, ref_wav=None, caption=None, config_override=None, save_audio_path=None):
        self.requests += 1
        return {
            "success": False, "ttft_sec": None, "elapsed_sec": 0.01, "audio_duration_sec": 0.0, "rtf": None,
            "sample_rate": None, "audio_path": None, "mem_profile": {},
            "audio_quality": {"rms_dbfs": None, "peak_amplitude": None, "is_clipped": False, "silence_ratio": None},
            "error": "timed out",
        }


class TestFailFastAndReports(unittest.TestCase):
    def setUp(self):
        self.test_dir = Path(tempfile.mkdtemp(prefix="test_bench_"))

    def tearDown(self):
        shutil.rmtree(self.test_dir, ignore_errors=True)

    def test_backend_is_skipped_after_consecutive_failures(self):
        runner = FailingRunner(output_dir=self.test_dir, mock_mode=False)
        results = runner.run_benchmark(backends=["pytorch", "speech_cpp"], text="テスト", warmup_runs=1, measured_runs=5)
        # Each backend stops after the failure budget instead of timing out 6 times
        self.assertEqual(runner.requests, 2 * MAX_CONSECUTIVE_FAILURES)
        runs = results["results_by_backend"]["pytorch"]["runs"]
        self.assertEqual(len(runs), 5)
        self.assertTrue(all(r.get("skipped") for r in runs[1:]))
        self.assertEqual(results["results_by_backend"]["pytorch"]["summary"]["successful_runs"], 0)
        # The report renders even when every run failed
        html_content = Path(results["html_file"]).read_text(encoding="utf-8")
        self.assertIn("すべての試行が失敗しました", html_content)

    def test_determinism_ignores_stale_files_when_synthesis_fails(self):
        runner = FailingRunner(output_dir=self.test_dir, mock_mode=False)
        for n in (1, 2):
            (runner.audio_dir / f"det_pytorch_run{n}.wav").write_bytes(b"same old bytes")
        det = runner.run_determinism_test(backends=["pytorch"])
        self.assertFalse(det["pytorch"]["tested"])
        self.assertFalse(det["pytorch"]["deterministic_match"])

    def test_dead_managed_server_aborts_immediately(self):
        runner = BackendBenchmarkRunner(output_dir=self.test_dir, mock_mode=False)
        guard = ManagedBackendServer(log_dir=self.test_dir)

        class Exited:
            pid = 0

            def poll(self):
                return 1

        guard.process = Exited()
        runner.server_guard = guard
        with self.assertRaises(ServerDiedError):
            runner.run_synthesis_request(backend="pytorch", text="テスト")

    def test_managed_server_output_goes_to_a_log_file(self):
        # An undrained PIPE blocked the server after a few requests; output must go to a file
        port = 50000 + (os.getpid() % 900) + 60
        script = self.test_dir / "python_backend" / "irodori_bridge_server.py"
        script.parent.mkdir(parents=True)
        script.write_text(
            "import sys, time\n"
            "for i in range(20000): print('log line', i, 'x' * 100)\n"
            "sys.stdout.flush()\n"
            "time.sleep(30)\n",
            encoding="utf-8",
        )
        import benchmark_backend

        original_app_dir = benchmark_backend.APP_DIR
        benchmark_backend.APP_DIR = self.test_dir
        guard = ManagedBackendServer(server_url=f"http://127.0.0.1:{port}", log_dir=self.test_dir)
        guard.find_backend_python = staticmethod(lambda: sys.executable)
        try:
            with self.assertRaises(TimeoutError):
                with mock.patch.object(benchmark_backend.time, "time", side_effect=fake_clock()):
                    guard.__enter__()
        finally:
            benchmark_backend.APP_DIR = original_app_dir
            guard._terminate_process()
        self.assertIsNotNone(guard.log_path)
        self.assertIn("log line 0", guard.log_path.read_text(encoding="utf-8"))

    def test_report_renderers_handle_empty_and_partial_data(self):
        single = {
            "benchmark_id": "b",
            "timestamp": "2026-10-15T12:00:00",
            "input_conditions": {"text": "テスト", "text_length": 3},
            "results_by_backend": {
                "pytorch": {"summary": {"warm_avg_sec": 2.0, "avg_rtf": 0.25, "successful_runs": 1, "total_runs": 1},
                            "runs": [{"success": True, "run_index": 1, "elapsed_sec": 2.0, "rtf": 0.25}]},
                "speech_cpp": {"summary": {"warm_avg_sec": 1.0, "avg_rtf": 0.1, "successful_runs": 1, "total_runs": 1},
                               "runs": [{"success": True, "run_index": 1, "elapsed_sec": 1.0, "rtf": 0.1}]},
            },
        }
        out = generate_html_report(single, self.test_dir / "single.html").read_text(encoding="utf-8")
        self.assertIn("×2.00", out)
        self.assertIn("speech.cpp は PyTorch より 2.00 倍速い", out)

        suite = generate_full_suite_html({"suite_id": "s", "phase1_standard": {}, "phase2_scaling": [], "phase3_leak": {},
                                          "phase4_determinism": {}}, self.test_dir / "suite.html")
        self.assertIn("share-card", suite.read_text(encoding="utf-8"))


class StubSampler:
    """Per-engine memory as the real EngineMemorySampler reports it."""

    def __init__(self):
        self.calls = 0

    def sample(self, read_vram=True):
        self.calls += 1
        grow = 0.5 if self.calls > 1 else 0.0  # the engine allocates during synthesis
        return {
            "pytorch": {"ram_gb": 4.0 + grow, "private_gb": 9.0, "vram_gb": 2.0 + grow, "processes": 2.0},
            "speech_cpp": {"ram_gb": 0.1, "private_gb": 2.2, "vram_gb": 2.1, "processes": 1.0},
        }


class TestProcessMemory(unittest.TestCase):
    def setUp(self):
        self.test_dir = Path(tempfile.mkdtemp(prefix="test_bench_"))

    def tearDown(self):
        shutil.rmtree(self.test_dir, ignore_errors=True)

    def test_vram_counter_instances_are_summed_per_pid(self):
        values = {
            "pid_100_luid_0x0_0x1_phys_0": 2 * 1024 ** 3,
            "pid_100_luid_0x0_0x2_phys_0": 1024 ** 3,
            "pid_200_luid_0x0_0x1_phys_0": 5,
            "_Total": 99,
        }
        self.assertEqual(vram_by_pid(values), {100: 3 * 1024 ** 3, 200: 5})

    def test_engine_is_attributed_by_process_name(self):
        self.assertEqual(engine_of("python.exe"), "pytorch")
        self.assertEqual(engine_of("Speech.exe"), "speech_cpp")
        self.assertIsNone(engine_of("irodori-gui.exe"))

    def test_tracker_uses_only_the_requested_engine(self):
        runner = BackendBenchmarkRunner(output_dir=self.test_dir, mock_mode=False)
        runner.memory_sampler = StubSampler()
        self.assertEqual(runner.memory_scope(), "process")
        tracker = runner.new_memory_tracker("speech_cpp")
        tracker.start()
        profile = tracker.stop()
        self.assertEqual(profile["mem_scope"], "process")
        self.assertEqual(profile["peak_vram_gb"], 2.1)  # speech.exe only, not PyTorch's 2.0+
        self.assertEqual(profile["peak_private_gb"], 2.2)

        runner.memory_sampler = StubSampler()
        tracker = runner.new_memory_tracker("pytorch")
        tracker.start()
        profile = tracker.stop()
        self.assertEqual(profile["baseline_vram_gb"], 2.0)
        self.assertEqual(profile["peak_vram_gb"], 2.5)
        self.assertEqual(profile["vram_delta_gb"], 0.5)

    def test_report_labels_follow_the_measurement_scope(self):
        def single(scope):
            mem = {"mem_scope": scope} if scope else {}
            summary = {"warm_avg_sec": 1.0, "avg_rtf": 0.1, "successful_runs": 1, "total_runs": 1,
                       "avg_peak_vram_gb": 2.1, "mem_scope": scope}
            return {
                "benchmark_id": "b", "timestamp": "2026-10-15T12:00:00",
                "input_conditions": {"text": "テスト", "text_length": 3},
                "results_by_backend": {"speech_cpp": {"summary": summary, "runs": [{"success": True, "run_index": 1, "mem_profile": mem}]}},
            }

        per_process = generate_html_report(single("process"), self.test_dir / "p.html").read_text(encoding="utf-8")
        self.assertIn("VRAM 使用量 (ピーク・エンジンのみ)", per_process)
        self.assertNotIn("PC 全体の使用量です", per_process)
        # Old JSON without a scope still renders, labelled as PC-wide
        legacy = generate_html_report(single(None), self.test_dir / "l.html").read_text(encoding="utf-8")
        self.assertIn("VRAM 使用量 (ピーク・PC 全体)", legacy)


def fake_clock():
    """time.time() values that end the 45 s startup wait after a few polls."""
    t = 0.0
    while True:
        yield t
        t += 15.0


if __name__ == "__main__":
    unittest.main()
