#!/usr/bin/env python3
"""
Unified Test Runner for IrodoriGUI.
Executes frontend Vitest tests, backend Python tests and Rust (cargo) tests, generating an aggregated markdown report.
"""

import datetime
import os
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
REPORTS_DIR = ROOT_DIR / ".gemini_workflow" / "test_reports"


def run_cmd(cmd: list[str], cwd: Path) -> tuple[int, str, str]:
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        shell=(os.name == "nt"),
    )
    stdout, stderr = proc.communicate()
    return proc.returncode, stdout, stderr


def main():
    print("=" * 60)
    print("  IrodoriGUI Unified Test Suite Runner")
    print("=" * 60)

    results = []

    # 1. Frontend Tests (Vitest)
    print("\n[1/5] Running Frontend Vitest Suite...")
    code, out, err = run_cmd(["npx", "vitest", "run"], ROOT_DIR)
    passed = (code == 0)
    results.append({
        "name": "Frontend Vitest (textSplitter & textUtils)",
        "passed": passed,
        "exit_code": code,
        "output": out + ("\nSTDERR:\n" + err if err.strip() else ""),
    })
    print("  -> " + ("PASS" if passed else "FAIL"))

    # 2. Python MCP Server Suite
    print("\n[2/5] Running Python MCP Server Tests...")
    code, out, err = run_cmd([sys.executable, "python_backend/test_mcp.py"], ROOT_DIR)
    passed = (code == 0)
    results.append({
        "name": "Python MCP Server (JSON-RPC 2.0 stdio)",
        "passed": passed,
        "exit_code": code,
        "output": out + ("\nSTDERR:\n" + err if err.strip() else ""),
    })
    print("  -> " + ("PASS" if passed else "FAIL"))

    # 3. Python Backend API Suite
    print("\n[3/5] Running Python Backend API Tests...")
    code, out, err = run_cmd([sys.executable, "python_backend/test_backend_api.py"], ROOT_DIR)
    passed = (code == 0)
    results.append({
        "name": "Python Backend API & DB Handlers",
        "passed": passed,
        "exit_code": code,
        "output": out + ("\nSTDERR:\n" + err if err.strip() else ""),
    })
    print("  -> " + ("PASS" if passed else "FAIL"))

    # 4. Python speech.cpp Engine Suite
    print("\n[4/5] Running Python speech.cpp Engine Tests...")
    code, out, err = run_cmd([sys.executable, "python_backend/test_speech_cpp.py"], ROOT_DIR)
    passed = (code == 0)
    results.append({
        "name": "Python speech.cpp Engine & Voice Sync",
        "passed": passed,
        "exit_code": code,
        "output": out + ("\nSTDERR:\n" + err if err.strip() else ""),
    })
    print("  -> " + ("PASS" if passed else "FAIL"))

    # 5. Rust Suite (Tauri backend: VOICEVOX API, speech.cpp supervisor, state store)
    print("\n[5/5] Running Rust cargo Tests...")
    code, out, err = run_cmd(["cargo", "test", "--manifest-path", "src-tauri/Cargo.toml"], ROOT_DIR)
    passed = (code == 0)
    results.append({
        "name": "Rust cargo test (src-tauri)",
        "passed": passed,
        "exit_code": code,
        "output": out + ("\nSTDERR:\n" + err if err.strip() else ""),
    })
    print("  -> " + ("PASS" if passed else "FAIL"))

    # Summary Report
    all_passed = all(r["passed"] for r in results)
    now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    file_timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_file = REPORTS_DIR / f"test_run_{file_timestamp}.md"

    md_lines = [
        f"# IrodoriGUI Automated Test Report",
        f"- **Execution Time**: {now_str}",
        f"- **Overall Status**: {'✅ ALL TESTS PASSED' if all_passed else '❌ SOME TESTS FAILED'}",
        f"",
        f"## Suite Summary",
        f"| Test Suite | Result | Exit Code |",
        f"|---|---|---|",
    ]
    for r in results:
        status_icon = "✅ PASS" if r["passed"] else "❌ FAIL"
        md_lines.append(f"| {r['name']} | {status_icon} | {r['exit_code']} |")

    md_lines.append("\n## Detailed Execution Logs\n")
    for r in results:
        md_lines.append(f"### {r['name']}\n")
        md_lines.append("```text")
        md_lines.append(r["output"].strip())
        md_lines.append("```\n")

    report_content = "\n".join(md_lines)
    report_file.write_text(report_content, encoding="utf-8")

    print("\n" + "=" * 60)
    print(f"  Overall Status: {'ALL PASSED' if all_passed else 'FAILED'}")
    print(f"  Report saved to: {report_file}")
    print("=" * 60)

    if not all_passed:
        sys.exit(1)


if __name__ == "__main__":
    main()
