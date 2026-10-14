#!/usr/bin/env python3
"""
Unit tests for the backend benchmark runner (tools/benchmark_backend.py).
Tests mock runs, metric recording, error capture, and JSON/CSV outputs.
"""

import csv
import json
import shutil
import tempfile
import unittest
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent
import sys
sys.path.insert(0, str(APP_DIR / "tools"))
from benchmark_backend import BackendBenchmarkRunner, analyze_wav_file, measure_memory_usage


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

        # Verify HTML content contains chart canvas
        html_content = html_files[0].read_text(encoding="utf-8")
        self.assertIn("timeChart", html_content)
        self.assertIn("rtfChart", html_content)
        self.assertIn("Irodori-TTS 推論バックエンド", html_content)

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


if __name__ == "__main__":
    unittest.main()
