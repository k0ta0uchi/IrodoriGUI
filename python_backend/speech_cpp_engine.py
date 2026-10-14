"""
speech_cpp_engine.py - Process manager and client for speech.cpp inference backend.
Supports running speech.cpp as a resident server (`speech serve`) or worker mode,
avoiding per-request process startup overhead.
"""

from __future__ import annotations

import io
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from pathlib import Path
from typing import Any, Dict, Optional, Tuple


APP_DIR = Path(__file__).resolve().parent.parent


def find_available_port(preferred_port: int) -> int:
    """
    Check if preferred_port is available. If occupied, find an alternate free port.
    """
    candidates = [preferred_port, 50022, 8089, 8090, 8091, 8092, 8085]
    for p in candidates:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    # Let OS assign any free port as ultimate fallback
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def resolve_speech_cpp_env() -> Dict[str, str]:
    """
    Construct safe execution environment for speech.cpp.
    Redirects LOCALAPPDATA to a drive with ample free space if C: drive is low on storage.
    """
    env = os.environ.copy()
    if sys.platform != "win32":
        return env

    # Check for existing models on other drives first
    for drive in ["E:\\", "J:\\", "D:\\"]:
        cand = Path(drive) / "speech_cpp_cache"
        if (cand / "speech.cpp" / "models").exists():
            env["LOCALAPPDATA"] = str(cand.resolve())
            return env

    # Check C: drive free space (GB)
    try:
        c_usage = shutil.disk_usage("C:\\")
        c_free_gb = c_usage.free / (1024**3)
        if c_free_gb < 4.0:
            best_drive = None
            max_free = 0
            for d in ["E:\\", "J:\\", "D:\\"]:
                if os.path.exists(d):
                    try:
                        u = shutil.disk_usage(d)
                        if u.free > max_free:
                            max_free = u.free
                            best_drive = d
                    except Exception:
                        pass
            if best_drive and (max_free / (1024**3)) >= 3.0:
                target_cache = Path(best_drive) / "speech_cpp_cache"
                target_cache.mkdir(parents=True, exist_ok=True)
                env["LOCALAPPDATA"] = str(target_cache.resolve())
    except Exception:
        pass

    return env


class SpeechCppError(RuntimeError):
    """Exception raised for errors in the speech.cpp engine."""
    pass


class SpeechCppEngine:
    """
    Manages the lifecycle and inference execution of a speech.cpp process.
    """

    def __init__(
        self,
        binary_path: str = "speech",
        model_path: str = "irodori-tts-mf",
        device: str = "vulkan",
        port: int = 8080,
    ) -> None:
        self.binary_path = binary_path
        self.model_path = model_path
        self.device = device
        self.port = port
        self.process: Optional[subprocess.Popen] = None
        self._lock = threading.Lock()
        self._is_ready = False
        self._last_error: Optional[str] = None
        self._loaded_model_id: Optional[str] = None
        self._registered_voices: Dict[str, str] = {}  # voice_name -> wav_path

    def resolve_binary(self) -> str:
        """Resolve executable path for speech.cpp."""
        if os.path.isabs(self.binary_path):
            if os.path.isfile(self.binary_path):
                return self.binary_path
            raise FileNotFoundError(
                f"speech.cpp バイナリが見つかりません ('{self.binary_path}')。\n"
                "指定されたフルパスにファイルが存在しません。"
            )
        
        # Check PATH
        which_path = shutil.which(self.binary_path)
        if which_path:
            return which_path

        # Check common local locations only for default/generic binary name
        if self.binary_path in ("speech", "speech.exe", ""):
            cwd = Path.cwd()
            for cand in [
                APP_DIR / "bin" / "speech_cpp" / "speech.exe",
                APP_DIR / "bin" / "speech_cpp" / "speech",
                APP_DIR / "bin" / "speech.exe",
                cwd / "bin" / "speech_cpp" / "speech.exe",
                cwd / "bin" / "speech.exe",
                cwd / "bin" / "speech",
                cwd / "speech.exe",
                cwd / "speech",
                Path(r"C:\speech.cpp\speech.exe"),
            ]:
                if cand.exists() and cand.is_file():
                    return str(cand.resolve())

        raise FileNotFoundError(
            f"speech.cpp バイナリが見つかりません ('{self.binary_path}')。\n"
            "設定画面で speech.exe のフルパスを指定するか、環境変数 PATH に配置してください。"
        )

    def is_running(self) -> bool:
        """Check if speech.cpp resident server is active and responsive."""
        if not self.process:
            return False
        if self.process.poll() is not None:
            return False
        return self._is_ready

    def check_health(self) -> bool:
        """Probe the server endpoint to verify it is responsive."""
        for endpoint in ["/health", "/v1/models"]:
            try:
                url = f"http://127.0.0.1:{self.port}{endpoint}"
                req = urllib.request.Request(url, method="GET")
                with urllib.request.urlopen(req, timeout=1.0) as resp:
                    if resp.status in (200, 204):
                        return True
            except Exception:
                continue
        return False

    def start_server(self, timeout_sec: float = 60.0) -> None:
        """
        Start speech.cpp in resident server mode (`speech serve`).
        """
        with self._lock:
            if self.is_running():
                return

            self.stop_server()
            binary = self.resolve_binary()
            env = resolve_speech_cpp_env()

            # Check and resolve port conflict
            actual_port = find_available_port(self.port)
            if actual_port != self.port:
                print(f"[SpeechCppEngine] ポート {self.port} は占有されていたため、空きポート {actual_port} に自動切り替えました。", flush=True)
                self.port = actual_port

            # Build command arguments for speech serve
            # speech serve <model> --port <port>
            cmd = [binary, "serve", self.model_path, "--port", str(self.port)]
            if self.device == "cpu":
                cmd.extend(["--device", "cpu"])

            self._last_error = None
            log_buffer: list[str] = []

            try:
                self.process = subprocess.Popen(
                    cmd,
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    bufsize=1,
                    creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
                )
            except Exception as exc:
                self._last_error = f"speech.cpp プロセスの起動に失敗しました: {exc}"
                raise SpeechCppError(self._last_error) from exc

            # Drain stdout and stderr in background threads to avoid OS pipe deadlock
            def _drain(pipe):
                try:
                    for line in iter(pipe.readline, ""):
                        if not line:
                            break
                        log_buffer.append(line)
                        if len(log_buffer) > 200:
                            log_buffer.pop(0)
                except Exception:
                    pass

            if self.process.stdout:
                threading.Thread(target=_drain, args=(self.process.stdout,), daemon=True).start()
            if self.process.stderr:
                threading.Thread(target=_drain, args=(self.process.stderr,), daemon=True).start()

            # Wait for server to become responsive
            start_time = time.time()
            while time.time() - start_time < timeout_sec:
                if self.process.poll() is not None:
                    # Process died early
                    time.sleep(0.2)
                    recent_logs = "".join(log_buffer[-30:]).strip()
                    self._last_error = (
                        f"speech.cpp プロセスが異常終了しました (code {self.process.returncode}):\n{recent_logs}"
                    )
                    self.stop_server()
                    raise SpeechCppError(self._last_error)

                if self.check_health():
                    self._is_ready = True
                    # Query loaded model ID
                    try:
                        url = f"http://127.0.0.1:{self.port}/v1/models"
                        req = urllib.request.Request(url, method="GET")
                        with urllib.request.urlopen(req, timeout=3.0) as resp:
                            models_data = json.loads(resp.read().decode("utf-8"))
                            if models_data.get("data") and len(models_data["data"]) > 0:
                                self._loaded_model_id = models_data["data"][0].get("id")
                    except Exception:
                        pass
                    return

                time.sleep(0.3)

            # Timeout expired
            recent_logs = "".join(log_buffer[-30:]).strip()
            self.stop_server()
            self._last_error = (
                f"speech.cpp サーバーの起動待機がタイムアウトしました ({timeout_sec}秒)。\n[最新ログ]:\n{recent_logs}"
            )
            raise SpeechCppError(self._last_error)

    def stop_server(self) -> None:
        """Stop running speech.cpp process."""
        self._is_ready = False
        if self.process:
            try:
                self.process.terminate()
                self.process.wait(timeout=2.0)
            except Exception:
                try:
                    self.process.kill()
                except Exception:
                    pass
            self.process = None

    def synthesize_via_server(
        self,
        text: str,
        voice_wav: Optional[str] = None,
        instructions: Optional[str] = None,
        output_format: str = "wav",
        timeout_sec: float = 60.0,
    ) -> Tuple[bytes, float]:
        """
        Synthesize speech using the resident speech serve endpoint.
        Returns: (wav_bytes, elapsed_seconds)
        """
        if not self.is_running():
            self.start_server(timeout_sec=60.0)

        url = f"http://127.0.0.1:{self.port}/v1/audio/speech"
        model_name = self._loaded_model_id or self.model_path
        payload: Dict[str, Any] = {
            "model": model_name,
            "input": text,
            "response_format": output_format,
            "voice": voice_wav if (voice_wav and os.path.exists(voice_wav)) else "none",
        }
        if instructions:
            payload["instructions"] = instructions

        data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
                audio_bytes = resp.read()
                elapsed = time.time() - t0
                return audio_bytes, elapsed
        except urllib.error.HTTPError as http_err:
            err_body = http_err.read().decode("utf-8", errors="replace")
            raise SpeechCppError(f"speech.cpp サーバー HTTP エラー {http_err.code}: {err_body}") from http_err
        except Exception as exc:
            raise SpeechCppError(f"speech.cpp への合成リクエストに失敗しました: {exc}") from exc

    def synthesize_via_cli(
        self,
        text: str,
        voice_wav: Optional[str] = None,
        instructions: Optional[str] = None,
        output_wav_path: Optional[str] = None,
        timeout_sec: float = 60.0,
    ) -> Tuple[bytes, float]:
        """
        Synthesize speech via one-shot CLI invocation (`speech tts ...`).
        Useful for standalone benchmark runs or fallback when server mode is not desired.
        """
        binary = self.resolve_binary()
        env = resolve_speech_cpp_env()
        tmp_output = output_wav_path
        created_tmp = False
        if not tmp_output:
            import tempfile
            tmp_fd, tmp_output = tempfile.mkstemp(suffix=".wav")
            os.close(tmp_fd)
            created_tmp = True

        cmd = [binary, "tts", self.model_path, "-o", tmp_output]
        if voice_wav and os.path.exists(voice_wav):
            cmd.extend(["--add-voice", f"ref={voice_wav}", "--voice", "ref"])
        if instructions:
            cmd.extend(["--instructions", instructions])
        if self.device == "cpu":
            cmd.extend(["--device", "cpu"])
        cmd.append(text)

        t0 = time.time()
        try:
            res = subprocess.run(
                cmd,
                env=env,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=timeout_sec,
                creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
            )
            elapsed = time.time() - t0
            if res.returncode != 0:
                raise SpeechCppError(
                    f"speech.cpp CLI 実行が失敗しました (code {res.returncode}):\n{res.stderr.strip()}"
                )

            with open(tmp_output, "rb") as f:
                wav_bytes = f.read()

            return wav_bytes, elapsed
        finally:
            if created_tmp and tmp_output and os.path.exists(tmp_output):
                try:
                    os.remove(tmp_output)
                except Exception:
                    pass

    def synthesize(
        self,
        text: str,
        voice_wav: Optional[str] = None,
        instructions: Optional[str] = None,
        output_format: str = "wav",
        use_server: bool = True,
        timeout_sec: float = 60.0,
    ) -> Tuple[bytes, float]:
        """
        Synthesize speech using resident server (default) or CLI mode.
        When a custom reference WAV file is provided, CLI mode (--add-voice) is used
        because speech.cpp resident server expects pre-registered voice names.
        """
        has_custom_ref_wav = bool(voice_wav and os.path.exists(voice_wav))
        if use_server and not has_custom_ref_wav:
            try:
                return self.synthesize_via_server(
                    text=text,
                    voice_wav=None,
                    instructions=instructions,
                    output_format=output_format,
                    timeout_sec=timeout_sec,
                )
            except Exception as srv_err:
                # If resident server cannot start or failed, raise clear error
                raise SpeechCppError(f"speech.cpp 推論エラー: {srv_err}") from srv_err
        else:
            return self.synthesize_via_cli(
                text=text,
                voice_wav=voice_wav,
                instructions=instructions,
                timeout_sec=timeout_sec,
            )


# Global singleton speech.cpp engine
_GLOBAL_SPEECH_ENGINE: Optional[SpeechCppEngine] = None
_ENGINE_LOCK = threading.Lock()


def get_speech_cpp_engine(
    binary_path: str = "speech",
    model_path: str = "irodori-tts-mf",
    device: str = "vulkan",
    port: int = 8080,
) -> SpeechCppEngine:
    """Get or initialize global SpeechCppEngine instance."""
    global _GLOBAL_SPEECH_ENGINE
    with _ENGINE_LOCK:
        if (
            _GLOBAL_SPEECH_ENGINE is None
            or _GLOBAL_SPEECH_ENGINE.binary_path != binary_path
            or _GLOBAL_SPEECH_ENGINE.model_path != model_path
            or _GLOBAL_SPEECH_ENGINE.device != device
            or _GLOBAL_SPEECH_ENGINE.port != port
        ):
            if _GLOBAL_SPEECH_ENGINE is not None:
                _GLOBAL_SPEECH_ENGINE.stop_server()
            _GLOBAL_SPEECH_ENGINE = SpeechCppEngine(
                binary_path=binary_path,
                model_path=model_path,
                device=device,
                port=port,
            )
        return _GLOBAL_SPEECH_ENGINE
