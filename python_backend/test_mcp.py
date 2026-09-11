#!/usr/bin/env python3
"""
Automated unit and integration tests for Irodori-TTS MCP Server.
Simulates JSON-RPC 2.0 stdio client and validates all tool schemas and dispatching.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

PYTHON_EXE = sys.executable
MCP_SERVER_SCRIPT = Path(__file__).resolve().parent / "mcp_server.py"


class TestIrodoriMCPServer(unittest.TestCase):
    def setUp(self) -> None:
        self.proc = subprocess.Popen(
            [PYTHON_EXE, str(MCP_SERVER_SCRIPT)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
        )

    def tearDown(self) -> None:
        if self.proc:
            try:
                if self.proc.stdin:
                    self.proc.stdin.close()
                if self.proc.stdout:
                    self.proc.stdout.close()
                if self.proc.stderr:
                    self.proc.stderr.close()
                self.proc.terminate()
                self.proc.wait(timeout=2)
            except Exception:
                pass

    def send_rpc(self, method: str, params: dict | None = None, req_id: int = 1) -> dict:
        req = {"jsonrpc": "2.0", "id": req_id, "method": method}
        if params is not None:
            req["params"] = params
        line = json.dumps(req) + "\n"
        self.proc.stdin.write(line)
        self.proc.stdin.flush()

        resp_line = self.proc.stdout.readline()
        self.assertTrue(resp_line, "Expected response line from MCP server")
        return json.loads(resp_line.strip())

    def test_initialize(self) -> None:
        resp = self.send_rpc("initialize", req_id=101)
        self.assertEqual(resp.get("jsonrpc"), "2.0")
        self.assertEqual(resp.get("id"), 101)
        result = resp.get("result", {})
        self.assertIn("serverInfo", result)
        self.assertEqual(result["serverInfo"]["name"], "irodori-tts-mcp")
        self.assertIn("capabilities", result)
        self.assertIn("tools", result["capabilities"])

    def test_tools_list(self) -> None:
        resp = self.send_rpc("tools/list", req_id=102)
        result = resp.get("result", {})
        tools = result.get("tools", [])
        self.assertGreaterEqual(len(tools), 10)

        tool_names = [t["name"] for t in tools]
        expected_tools = [
            "generate_speech",
            "get_server_status",
            "list_characters",
            "get_character",
            "save_character",
            "list_models",
            "preload_model",
            "list_history",
            "trim_audio",
            "merge_audios",
            "normalize_audio",
            "get_settings",
            "update_settings",
            "get_system_logs",
            "split_text",
        ]
        for exp in expected_tools:
            self.assertIn(exp, tool_names, f"Tool '{exp}' must be registered in tools/list")

        # Validate schemas
        for t in tools:
            self.assertIn("description", t)
            self.assertIn("inputSchema", t)
            self.assertEqual(t["inputSchema"]["type"], "object")

    def test_split_text_tool(self) -> None:
        resp = self.send_rpc(
            "tools/call",
            {
                "name": "split_text",
                "arguments": {
                    "text": "こんにちは！私はAIです。「これはセリフです……！」よろしくね。😊✨"
                }
            },
            req_id=103
        )
        result = resp.get("result", {})
        self.assertFalse(result.get("isError", False))
        content = result.get("content", [])
        self.assertEqual(len(content), 1)
        data = json.loads(content[0]["text"])
        self.assertIn("segments", data)
        self.assertGreaterEqual(len(data["segments"]), 2)

    def test_list_models_tool(self) -> None:
        resp = self.send_rpc(
            "tools/call",
            {"name": "list_models", "arguments": {}},
            req_id=104
        )
        result = resp.get("result", {})
        self.assertFalse(result.get("isError", False))
        data = json.loads(result["content"][0]["text"])
        self.assertTrue(data.get("success"))
        self.assertIn("models", data)
        self.assertIn("Irodori-TTS-v4.1-Small-int8-convrot.safetensors", data["models"])

    def test_resources_list_and_read(self) -> None:
        resp = self.send_rpc("resources/list", req_id=105)
        result = resp.get("result", {})
        resources = result.get("resources", [])
        self.assertGreaterEqual(len(resources), 1)
        uris = [r["uri"] for r in resources]
        self.assertIn("irodori://characters", uris)

    def test_unknown_tool_returns_error(self) -> None:
        resp = self.send_rpc(
            "tools/call",
            {"name": "non_existent_tool_123", "arguments": {}},
            req_id=106
        )
        self.assertIn("error", resp)
        self.assertEqual(resp["error"]["code"], -32601)


if __name__ == "__main__":
    unittest.main()
