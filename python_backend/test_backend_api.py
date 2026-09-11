#!/usr/bin/env python3
"""
Automated unit tests for Irodori-TTS backend databases, utility endpoints, and API logic.
Does not require GPU or external model weights.
"""

import json
import os
import sys
import unittest
import urllib.request
import urllib.error
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent

sys.path.insert(0, str(BACKEND_DIR))
import mcp_server


class TestBackendDatabase(unittest.TestCase):
    """Test SQLite database schemas and integrity for characters and history."""

    def test_characters_tool_handler(self):
        result = mcp_server.tool_list_characters({})
        self.assertIsInstance(result, dict)
        self.assertTrue(result.get("success", False))
        self.assertIn("characters", result)
        self.assertIsInstance(result["characters"], list)

    def test_system_logs_handler(self):
        logs_data = mcp_server.tool_get_system_logs({"level": "info"})
        self.assertIsInstance(logs_data, dict)
        self.assertTrue(logs_data.get("success", False))
        self.assertIn("level_requested", logs_data)

    def test_split_text_backend_logic(self):
        text = "おはようございます！今日も一日頑張りましょう。それでは、また後で！"
        result = mcp_server.tool_split_text({"text": text})
        self.assertIsInstance(result, dict)
        self.assertIn("segments", result)
        segments = result["segments"]
        self.assertIsInstance(segments, list)
        self.assertGreaterEqual(len(segments), 2)


class TestFastAPIServerEndpoints(unittest.TestCase):
    """Test live FastAPI server endpoints on port 50021 if running."""

    SERVER_URL = "http://127.0.0.1:50021"

    def is_server_running(self) -> bool:
        try:
            req = urllib.request.Request(f"{self.SERVER_URL}/version")
            with urllib.request.urlopen(req, timeout=1.5) as resp:
                return resp.status == 200
        except Exception:
            return False

    def test_version_endpoint(self):
        if not self.is_server_running():
            self.skipTest("FastAPI server (127.0.0.1:50021) is not running; skipping live test")
        req = urllib.request.Request(f"{self.SERVER_URL}/version")
        with urllib.request.urlopen(req, timeout=2) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertIsInstance(data, str)

    def test_speakers_endpoint(self):
        if not self.is_server_running():
            self.skipTest("FastAPI server is not running; skipping live test")
        req = urllib.request.Request(f"{self.SERVER_URL}/speakers")
        with urllib.request.urlopen(req, timeout=2) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertIsInstance(data, list)


if __name__ == "__main__":
    unittest.main()
