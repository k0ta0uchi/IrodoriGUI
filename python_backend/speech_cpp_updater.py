"""
speech_cpp_updater.py - Automated updater and downloader for speech.cpp Windows binary.
Fetches latest release from GitHub (nyosegawa/speech.cpp), extracts speech.exe,
and notifies users about updates.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

APP_DIR = Path(__file__).resolve().parent.parent
DEFAULT_INSTALL_DIR = APP_DIR / "bin" / "speech_cpp"
GITHUB_API_URL = "https://api.github.com/repos/nyosegawa/speech.cpp/releases/latest"
USER_AGENT = "IrodoriGUI-Updater/1.0"


def get_installed_version(binary_path: Optional[str] = None) -> Tuple[bool, Optional[str], Optional[str]]:
    """
    Check if speech.exe is installed and retrieve its version string.
    Returns: (is_installed, version_str, resolved_path)
    """
    resolved_path: Optional[str] = None

    if binary_path:
        # Check absolute path
        if os.path.isabs(binary_path):
            if os.path.isfile(binary_path):
                resolved_path = str(Path(binary_path).resolve())
            else:
                return False, None, None
        elif shutil.which(binary_path):
            resolved_path = shutil.which(binary_path)
        elif binary_path not in ("speech", "speech.exe"):
            # Explicit filename or relative path given
            if os.path.isfile(binary_path):
                resolved_path = str(Path(binary_path).resolve())
            else:
                return False, None, None

    if not resolved_path:
        # Check standard default install locations
        candidates = [
            DEFAULT_INSTALL_DIR / "speech.exe",
            DEFAULT_INSTALL_DIR / "speech",
            APP_DIR / "bin" / "speech.exe",
            Path.cwd() / "bin" / "speech_cpp" / "speech.exe",
            Path.cwd() / "bin" / "speech.exe",
            Path.cwd() / "speech.exe",
            Path(r"C:\speech.cpp\speech.exe"),
        ]
        which_speech = shutil.which("speech")
        if which_speech:
            candidates.insert(0, Path(which_speech))

        for cand in candidates:
            if cand.exists() and cand.is_file():
                resolved_path = str(cand.resolve())
                break

    if not resolved_path:
        return False, None, None

    # Probe version by executing `speech --version` or `speech -v`
    try:
        res = subprocess.run(
            [resolved_path, "--version"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=5.0,
            creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
        )
        output = (res.stdout + " " + res.stderr).strip()
        # Look for version pattern like v0.8.6 or 0.8.6
        match = re.search(r"v?(\d+\.\d+\.\d+)", output)
        if match:
            return True, f"v{match.group(1)}", resolved_path
        return True, "installed (unknown version)", resolved_path
    except Exception:
        # Binary exists but failed to execute or timeout
        return True, "installed", resolved_path


def check_update(current_binary: Optional[str] = None) -> Dict[str, Any]:
    """
    Check GitHub Releases for the latest speech.cpp release and compare with installed version.
    """
    is_installed, installed_ver, resolved_path = get_installed_version(current_binary)

    req = urllib.request.Request(
        GITHUB_API_URL,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/vnd.github.v3+json",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return {
            "status": "error",
            "error": f"GitHub Releases の取得に失敗しました: {exc}",
            "is_installed": is_installed,
            "installed_version": installed_ver,
            "installed_binary": resolved_path,
            "has_update": False,
        }

    tag_name = data.get("tag_name", "")
    published_at = data.get("published_at", "")
    release_notes = data.get("body", "")

    # Find Windows 64-bit Vulkan asset
    assets = data.get("assets", [])
    windows_asset = None
    for a in assets:
        name = a.get("name", "").lower()
        if "windows" in name and "vulkan" in name and name.endswith(".zip"):
            windows_asset = a
            break

    # Fallback to any windows zip
    if not windows_asset:
        for a in assets:
            name = a.get("name", "").lower()
            if "windows" in name and name.endswith(".zip"):
                windows_asset = a
                break

    download_url = windows_asset.get("browser_download_url") if windows_asset else None
    asset_name = windows_asset.get("name") if windows_asset else None
    asset_size = windows_asset.get("size") if windows_asset else 0

    # Determine if update is available
    has_update = False
    if not is_installed:
        has_update = True
    elif installed_ver and tag_name:
        # Clean versions for comparison (e.g., "v0.8.6" -> (0, 8, 6))
        def parse_v(v_str: str) -> Tuple[int, ...]:
            digits = re.findall(r"\d+", v_str)
            return tuple(int(d) for d in digits) if digits else (0,)

        inst_tuple = parse_v(installed_ver)
        latest_tuple = parse_v(tag_name)
        has_update = latest_tuple > inst_tuple
    else:
        has_update = True

    return {
        "status": "ok",
        "is_installed": is_installed,
        "installed_version": installed_ver,
        "installed_binary": resolved_path,
        "latest_version": tag_name,
        "has_update": has_update,
        "published_at": published_at,
        "asset_name": asset_name,
        "asset_size_mb": round(asset_size / (1024 * 1024), 2) if asset_size else None,
        "download_url": download_url,
        "release_notes": release_notes[:500] if release_notes else "",
    }


def download_and_install_speech_cpp(
    download_url: Optional[str] = None,
    target_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Download the speech.cpp Windows release zip from GitHub, extract speech.exe into target_dir,
    and verify the installation.
    """
    dest_dir = target_dir or DEFAULT_INSTALL_DIR
    dest_dir.mkdir(parents=True, exist_ok=True)

    # If download_url not supplied, check latest update to find it
    if not download_url:
        check_res = check_update()
        if check_res.get("status") != "ok" or not check_res.get("download_url"):
            raise RuntimeError(f"最新版のダウンロードURLが取得できませんでした: {check_res.get('error')}")
        download_url = check_res["download_url"]

    # Download to temporary file
    tmp_fd, tmp_zip_path = tempfile.mkstemp(suffix=".zip", prefix="speech_cpp_download_")
    os.close(tmp_fd)

    try:
        print(f"[SpeechCppUpdater] Downloading from: {download_url}", flush=True)
        req = urllib.request.Request(download_url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=120.0) as resp, open(tmp_zip_path, "wb") as out_f:
            shutil.copyfileobj(resp, out_f)

        print(f"[SpeechCppUpdater] Extracting zip to: {dest_dir}", flush=True)
        with zipfile.ZipFile(tmp_zip_path, "r") as zip_ref:
            # Extract all files safely
            zip_ref.extractall(dest_dir)

        # Locate speech.exe within dest_dir or its subfolders
        located_exe: Optional[Path] = None
        for cand in dest_dir.rglob("speech.exe"):
            if cand.is_file():
                located_exe = cand
                break

        if not located_exe:
            # Try without .exe for non-windows compatibility
            for cand in dest_dir.rglob("speech"):
                if cand.is_file():
                    located_exe = cand
                    break

        if not located_exe:
            raise FileNotFoundError(f"展開されたZIPアーカイブ内に speech.exe が見つかりませんでした。")

        # If it was in a subfolder, move/copy speech.exe directly to dest_dir
        final_exe_path = dest_dir / "speech.exe"
        if located_exe.resolve() != final_exe_path.resolve():
            shutil.copyfile(located_exe, final_exe_path)

        # Verify installed version
        is_inst, ver, res_path = get_installed_version(str(final_exe_path))
        print(f"[SpeechCppUpdater] Successfully installed speech.cpp: {final_exe_path} ({ver})", flush=True)

        return {
            "status": "success",
            "binary_path": str(final_exe_path.resolve()),
            "version": ver or "latest",
            "installed_at": str(final_exe_path.parent.resolve()),
        }

    finally:
        if os.path.exists(tmp_zip_path):
            try:
                os.remove(tmp_zip_path)
            except Exception:
                pass


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else "check"
    if action == "check":
        print(json.dumps(check_update(), ensure_ascii=False, indent=2))
    elif action == "install":
        print(json.dumps(download_and_install_speech_cpp(), ensure_ascii=False, indent=2))
