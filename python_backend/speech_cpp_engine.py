"""
speech_cpp_engine.py - Process manager and client for speech.cpp inference backend.
Supports running speech.cpp as a resident server (`speech serve`) or worker mode,
avoiding per-request process startup overhead.
"""

from __future__ import annotations

import io
import json
import os
import re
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


# ==============================================================================
# Text preprocessing: keep sentences together in one request
# (same as prepare_text() in src-tauri/src/speech_cpp.rs)
# ==============================================================================
#
# `speech serve` / `speech tts` speak an Irodori-TTS text of several sentences one sentence per
# request, so the voice and the reading drift from sentence to sentence. A request speaks at most
# 30 s, so the sentences are grouped into chunks that fit and the sentence ends inside a chunk are
# hidden from speech.cpp's splitter; speech.cpp still cuts between chunks with its sentence pause.

CHUNK_CHARS = 80.0
MIN_CHUNK_CHARS = 20
# A chunk shorter than this is spoken badly by Irodori-TTS-MF with a reference voice (the model
# predicts about twice its length and fills the rest with made-up words), so it is merged into a
# neighbour, up to MAX_CHUNK_CHARS (~24 s at a reference voice's ~0.24 s/char).
SMALL_CHUNK_CHARS = 25
MAX_CHUNK_CHARS = 100.0
# Not a sentence end to speech.cpp's splitter; the model's normalizer turns it back into 。 by NFKC
HIDDEN_SENTENCE_STOP = "︒"

_ENDS_ANYWHERE = set("。｡！？．")
_ENDS_BEFORE_SPACE = set(".!?")
_CLOSES = set("」』）】〕〉》］｝｣”’\"')]}")


def _is_end_or_close(c: str) -> bool:
    return c in _ENDS_ANYWHERE or c in _ENDS_BEFORE_SPACE or c in _CLOSES


def split_sentences(text: str) -> list[str]:
    """The sentences speech.cpp would speak as separate requests (a port of its cut_text)."""
    pieces: list[str] = []

    def add(piece: str) -> None:
        piece = piece.strip()
        if piece:
            pieces.append(piece)

    start = at = 0
    n = len(text)
    while at < n:
        c = text[at]
        end = None
        if c in "\r\n":
            end = at + 1
        elif c in _ENDS_ANYWHERE or c in _ENDS_BEFORE_SPACE:
            after = at
            anywhere = False
            while after < n and _is_end_or_close(text[after]):
                anywhere |= text[after] in _ENDS_ANYWHERE
                after += 1
            if anywhere or after == n or text[after].isspace():
                end = after
            else:
                at = after
                continue
        if end is not None:
            add(text[start:end])
            start = at = end
        else:
            at += 1
    add(text[start:])
    return pieces


_HIDE = str.maketrans({"！": "!", "？": "?", "．": ".", "。": HIDDEN_SENTENCE_STOP, "｡": HIDDEN_SENTENCE_STOP})


def _hide_sentence_end(sentence: str) -> str:
    """A sentence whose end no longer splits, every mark read the same by the model."""
    body = len(sentence)
    while body > 0 and _is_end_or_close(sentence[body - 1]):
        body -= 1
    tail = sentence[body:]
    out = sentence[:body] + tail.translate(_HIDE)
    if all(c in _CLOSES for c in tail) and not out.endswith(("、", "，", ",", "…")):
        # No end mark (a line break, or only a closing bracket)
        out += HIDDEN_SENTENCE_STOP
    return out


def _merge_small_chunks(chunks: list[list[str]], cap: int) -> None:
    """Merges each chunk under SMALL_CHUNK_CHARS into its shorter neighbour that it fits with."""
    size = lambda c: sum(len(s) for s in c)  # noqa: E731
    i = 0
    while i < len(chunks):
        n = size(chunks[i])
        if n >= SMALL_CHUNK_CHARS or len(chunks) == 1:
            i += 1
            continue
        prev = size(chunks[i - 1]) if i > 0 and size(chunks[i - 1]) + n <= cap else None
        nxt = size(chunks[i + 1]) if i + 1 < len(chunks) and size(chunks[i + 1]) + n <= cap else None
        if prev is None and nxt is None:
            i += 1
            continue
        small = chunks.pop(i)
        if prev is not None and (nxt is None or prev <= nxt):
            chunks[i - 1].extend(small)
            i -= 1
        else:
            chunks[i][:0] = small


def prepare_text(text: str, speed: Optional[float] = None, duration_scale: Optional[float] = None) -> str:
    """Rewrites text so speech.cpp speaks it in as few requests as fit, not one per sentence."""
    sentences = split_sentences(text)
    if len(sentences) <= 1:
        return text
    stretch = (duration_scale if duration_scale and duration_scale > 1.0 else 1.0) / (
        speed if speed and 0.0 < speed < 1.0 else 1.0
    )
    budget = max(int(CHUNK_CHARS / stretch), MIN_CHUNK_CHARS)
    cap = max(int(MAX_CHUNK_CHARS / stretch), budget)

    chunks: list[list[str]] = []
    length = 0
    for s in sentences:
        if chunks and length + len(s) <= budget:
            chunks[-1].append(s)
            length += len(s)
        else:
            chunks.append([s])
            length = len(s)
    _merge_small_chunks(chunks, cap)
    return "\n".join("".join(_hide_sentence_end(s) for s in chunk[:-1]) + chunk[-1] for chunk in chunks)


# ==============================================================================
# Sampling settings per model (same as SynthOptions::with_model_defaults in speech_cpp.rs)
# ==============================================================================

# Steps for the full Irodori-TTS (its own default is 40). 16 read the short test texts as cleanly
# as 40 by ASR, in 2.1 s instead of 4.8 s for a sentence (RTX, Vulkan, 2026-10-16).
FULL_MODEL_STEPS = 16
# The full model's own CFG defaults (`speech info irodori-tts`), the same as the PyTorch settings.
FULL_MODEL_CFG = {"cfg_scale_text": 3.0, "cfg_scale_speaker": 5.0, "cfg_scale_instructions": 3.0}


def model_profile(model: str) -> str:
    """'mf' (Irodori-TTS-MF, refuses CFG), 'full' (Irodori-TTS with CFG) or 'unknown'."""
    name = Path(str(model or "").strip()).name.lower().split(":")[0]
    if "irodori" not in name:
        return "unknown"
    return "mf" if "mf" in re.split(r"[^a-z0-9]+", name) else "full"


def sampling_options(model: str, steps: Optional[int] = None, cfg_scale_speaker: Optional[float] = None) -> Dict[str, Any]:
    """Steps and CFG for a request to `model`: the model's suitable defaults, an explicit value winning.
    CFG never reaches MF or an unknown model, which would refuse it (400)."""
    out: Dict[str, Any] = {}
    if steps is not None and int(steps) > 0:
        out["steps"] = int(steps)
    if model_profile(model) == "full":
        out.setdefault("steps", FULL_MODEL_STEPS)
        out.update(FULL_MODEL_CFG)
        if cfg_scale_speaker is not None and float(cfg_scale_speaker) >= 0:
            out["cfg_scale_speaker"] = float(cfg_scale_speaker)
    return out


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


# speech.exe keeps its models here, next to the PyTorch models (same as speech_model_dir() in
# src-tauri/src/speech_cpp.rs); SPEECH_MODEL_DIR replaces %LOCALAPPDATA%\speech.cpp\models.
SPEECH_MODEL_DIR = APP_DIR / "models" / "speech_cpp"


def resolve_speech_cpp_env() -> Dict[str, str]:
    """Environment for speech.exe: the models in the app's models/speech_cpp folder."""
    env = os.environ.copy()
    try:
        SPEECH_MODEL_DIR.mkdir(parents=True, exist_ok=True)
    except OSError as e:
        print(f"[SpeechCppEngine] Cannot create model folder {SPEECH_MODEL_DIR}: {e}", file=sys.stderr, flush=True)
    env["SPEECH_MODEL_DIR"] = str(SPEECH_MODEL_DIR)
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
        self.requested_port = port
        self.port = port
        self.process: Optional[subprocess.Popen] = None
        self._lock = threading.Lock()
        self._is_ready = False
        self._last_error: Optional[str] = None
        self._loaded_model_id: Optional[str] = None
        self._registered_voices: Dict[str, str] = {}  # voice_name -> wav_path
        self._restart_timer: Optional[threading.Timer] = None
        self._voice_compile_locks: Dict[str, threading.Lock] = {}
        self._compile_lock_mutex = threading.Lock()
        self.last_run_stats: Dict[str, Any] = {}

    def _get_compile_lock(self, voice_hash: str) -> threading.Lock:
        with self._compile_lock_mutex:
            if voice_hash not in self._voice_compile_locks:
                self._voice_compile_locks[voice_hash] = threading.Lock()
            return self._voice_compile_locks[voice_hash]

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

            # Attach pre-registered voices for resident zero-latency synthesis
            for v_name, v_path in self._registered_voices.items():
                if v_path and os.path.exists(v_path):
                    cmd.extend(["--add-voice", f"{v_name}={v_path}"])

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

    def register_voices(self, voices: Dict[str, str], debounce_sec: float = 1.0) -> None:
        """
        Register voices (name -> .voice.gguf or WAV file path) and trigger a debounced server restart
        if there are changes to the registered voice set.
        """
        valid_voices = {k: str(Path(v).resolve()) for k, v in voices.items() if v and os.path.exists(v)}
        if valid_voices == self._registered_voices:
            return  # No change

        with self._lock:
            self._registered_voices = valid_voices
            if self._restart_timer:
                try:
                    self._restart_timer.cancel()
                except Exception:
                    pass

            def _do_restart():
                # Only restart a running server; a stopped server picks up the voices on its next start_server()
                if not self.is_running():
                    print(f"[SpeechCppEngine] speech serve is not running; {len(self._registered_voices)} voice(s) will be attached on next start.", flush=True)
                    return
                print(f"[SpeechCppEngine] Restarting speech serve with {len(self._registered_voices)} registered voice(s): {list(self._registered_voices.keys())}", flush=True)
                try:
                    self.stop_server()
                    self.start_server(timeout_sec=60.0)
                    print(f"[SpeechCppEngine] speech serve restart complete. Registered voices are ready.", flush=True)
                except Exception as err:
                    print(f"[SpeechCppEngine] Error restarting speech serve: {err}", file=sys.stderr, flush=True)

            self._restart_timer = threading.Timer(debounce_sec, _do_restart)
            self._restart_timer.daemon = True
            self._restart_timer.start()

    def synthesize_via_server(
        self,
        text: str,
        voice: str = "none",
        instructions: Optional[str] = None,
        duration_scale: Optional[float] = None,
        speed: Optional[float] = None,
        seed: Optional[int] = None,
        sampling: Optional[Dict[str, Any]] = None,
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
        payload: Dict[str, Any] = {
            "input": text,
            "response_format": output_format,
            "voice": voice if voice else "none",
        }
        if self._loaded_model_id:
            payload["model"] = self._loaded_model_id
        if instructions and str(instructions).strip():
            payload["instructions"] = str(instructions).strip()
        if seed is not None and int(seed) >= 0:
            payload["seed"] = int(seed)
        if speed is not None and float(speed) > 0:
            payload["speed"] = float(speed)
        if duration_scale is not None and float(duration_scale) > 0:
            payload["duration_scale"] = float(duration_scale)
        payload.update(sampling or {})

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
                self.last_run_stats = {
                    "route": "server",
                    "voice_prep_sec": 0.0,
                    "backend_exec_sec": round(elapsed, 4),
                    "total_sec": round(elapsed, 4),
                }
                return audio_bytes, elapsed
        except urllib.error.HTTPError as http_err:
            err_body = http_err.read().decode("utf-8", errors="replace")
            raise SpeechCppError(f"speech.cpp サーバー HTTP エラー {http_err.code}: {err_body}") from http_err
        except Exception as exc:
            raise SpeechCppError(f"speech.cpp への合成リクエストに失敗しました: {exc}") from exc

    def prepare_reference_audio(self, wav_path: str, max_seconds: float = 60.0) -> str:
        """
        Ensure reference WAV is within speech.cpp 120s limit.
        If longer than max_seconds, slices to a cache file.
        """
        if not os.path.exists(wav_path):
            return wav_path
        if wav_path.lower().endswith((".safetensors", ".gguf")):
            return wav_path

        try:
            with wave.open(wav_path, "rb") as wf:
                framerate = wf.getframerate()
                nframes = wf.getnframes()
                duration = nframes / float(framerate) if framerate > 0 else 0
                if duration <= max_seconds:
                    return wav_path

                cache_dir = APP_DIR / "cache" / "speech_cpp_refs"
                cache_dir.mkdir(parents=True, exist_ok=True)
                stem = Path(wav_path).stem
                sliced_path = cache_dir / f"{stem}_sliced_{int(max_seconds)}s.wav"

                # Check if sliced file already exists and is up to date
                src_mtime = os.path.getmtime(wav_path)
                if sliced_path.exists() and os.path.getmtime(sliced_path) >= src_mtime:
                    return str(sliced_path.resolve())

                num_frames = int(framerate * max_seconds)
                frames = wf.readframes(num_frames)
                params = wf.getparams()

                with wave.open(str(sliced_path), "wb") as out_wf:
                    out_wf.setnchannels(params.nchannels)
                    out_wf.setsampwidth(params.sampwidth)
                    out_wf.setframerate(params.framerate)
                    out_wf.writeframes(frames)

                print(f"[speech.cpp engine] Sliced reference WAV '{stem}' from {duration:.1f}s to {max_seconds:.1f}s for stability.", flush=True)
                return str(sliced_path.resolve())
        except Exception as e:
            print(f"[speech.cpp engine] Warning: could not inspect/slice WAV '{wav_path}': {e}", flush=True)
            return wav_path

    def get_or_create_voice_file(self, ref_inputs: list[str]) -> Optional[str]:
        """
        Generate or reuse a compiled GGUF voice file from reference WAVs or .speaker.safetensors.
        Using compiled .voice.gguf avoids repeating DACVAE audio encoding on every inference request.
        """
        if not ref_inputs:
            return None

        valid_refs: list[str] = []
        for r in ref_inputs:
            if not r or not os.path.exists(r):
                continue
            prepared = self.prepare_reference_audio(r)
            if os.path.exists(prepared):
                valid_refs.append(prepared)

        if not valid_refs:
            return None

        # If already a .gguf voice file, return as is
        if len(valid_refs) == 1 and valid_refs[0].lower().endswith(".gguf"):
            return valid_refs[0]

        # Compute deterministic cache hash
        import hashlib
        hasher = hashlib.sha256()
        hasher.update(self.model_path.encode("utf-8"))
        for p in valid_refs:
            hasher.update(str(p).encode("utf-8"))
            try:
                stat = os.stat(p)
                hasher.update(f"{stat.st_mtime}_{stat.st_size}".encode("utf-8"))
            except Exception:
                pass
        voice_hash = hasher.hexdigest()[:20]

        cache_dir = APP_DIR / "cache" / "speech_cpp_voices"
        cache_dir.mkdir(parents=True, exist_ok=True)
        cached_voice_path = cache_dir / f"voice_{voice_hash}.gguf"

        # Acquire hash-specific compile lock to prevent concurrent redundant voice compilation
        with self._get_compile_lock(voice_hash):
            if cached_voice_path.exists() and cached_voice_path.stat().st_size > 1000:
                return str(cached_voice_path.resolve())

            # Compile voice file via `speech voice MODEL inputs... OUT.gguf`
            binary = self.resolve_binary()
            env = resolve_speech_cpp_env()
            import uuid
            unique_suffix = f"{os.getpid()}_{uuid.uuid4().hex[:8]}"
            tmp_voice_path = cache_dir / f"voice_{voice_hash}_tmp_{unique_suffix}.gguf"

            cmd = [binary, "voice", self.model_path]
            cmd.extend(valid_refs)
            cmd.append(str(tmp_voice_path))
            if self.device != "cpu":
                cmd.extend(["--device", "gpu"])
            else:
                cmd.extend(["--device", "cpu"])

            t0 = time.time()
            print(f"[speech.cpp engine] Compiling voice profile for {len(valid_refs)} reference(s)...", flush=True)
            try:
                res = subprocess.run(
                    cmd,
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    timeout=120.0,
                    creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
                )
                if res.returncode != 0 and self.device != "cpu":
                    # Fallback to CPU if GPU voice encoding failed
                    print(f"[speech.cpp engine] GPU voice creation failed, falling back to CPU: {res.stderr.strip()}", flush=True)
                    cmd_cpu = [binary, "voice", self.model_path] + valid_refs + [str(tmp_voice_path), "--device", "cpu"]
                    res = subprocess.run(
                        cmd_cpu,
                        env=env,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        text=True,
                        timeout=180.0,
                        creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
                    )

                if res.returncode == 0 and tmp_voice_path.exists():
                    if cached_voice_path.exists():
                        try:
                            cached_voice_path.unlink()
                        except Exception:
                            pass
                    try:
                        tmp_voice_path.replace(cached_voice_path)
                    except Exception:
                        import shutil
                        shutil.copyfile(tmp_voice_path, cached_voice_path)
                        try:
                            tmp_voice_path.unlink()
                        except Exception:
                            pass
                    print(f"[speech.cpp engine] Compiled and cached voice profile in {time.time() - t0:.2f}s -> {cached_voice_path.name}", flush=True)
                    return str(cached_voice_path.resolve())
                else:
                    print(f"[speech.cpp engine] Warning: 'speech voice' failed (code {res.returncode}): {res.stderr.strip()}. Falling back to direct WAV reference.", flush=True)
                    return valid_refs[0]
            except Exception as err:
                print(f"[speech.cpp engine] Warning: Voice compilation error: {err}. Falling back to direct WAV reference.", flush=True)
                return valid_refs[0]
            finally:
                if tmp_voice_path.exists():
                    try:
                        tmp_voice_path.unlink()
                    except Exception:
                        pass

    def synthesize_via_cli(
        self,
        text: str,
        voice_wav: Optional[str | list[str]] = None,
        instructions: Optional[str] = None,
        prompt: Optional[str] = None,
        duration_scale: Optional[float] = None,
        speed: Optional[float] = None,
        cfg_scale_speaker: Optional[float] = None,
        seed: Optional[int] = None,
        sampling: Optional[Dict[str, Any]] = None,
        output_wav_path: Optional[str] = None,
        timeout_sec: float = 60.0,
    ) -> Tuple[bytes, float]:
        """
        Synthesize speech via one-shot CLI invocation (`speech tts ...`).
        Supports reference audio WAVs, speaker.safetensors, voice.gguf, and prompt steering.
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

        # Resolve reference audio conditioning
        t_prep_start = time.time()
        ref_list: list[str] = []

        # Check if voice_wav is a registered voice name like "spk_0"
        if isinstance(voice_wav, str) and voice_wav in self._registered_voices:
            resolved_path = self._registered_voices[voice_wav]
            if resolved_path and os.path.exists(resolved_path):
                ref_list = [resolved_path]
            else:
                raise SpeechCppError(f"登録ボイス '{voice_wav}' の音声ファイルが見つかりません: {resolved_path}")
        elif isinstance(voice_wav, list):
            ref_list = [v for v in voice_wav if v and os.path.exists(v)]
            if voice_wav and not ref_list:
                raise SpeechCppError(f"指定された参照音声ファイルが存在しません: {voice_wav}")
        elif isinstance(voice_wav, str) and voice_wav.strip() and voice_wav != "none":
            if os.path.exists(voice_wav.strip()):
                ref_list = [voice_wav.strip()]
            else:
                raise SpeechCppError(f"指定された参照音声ファイルが存在しません: '{voice_wav}'")

        if ref_list:
            voice_file = self.get_or_create_voice_file(ref_list)
            if voice_file and os.path.exists(voice_file):
                cmd.extend(["--add-voice", f"voice_ref={voice_file}", "--voice", "voice_ref"])
            else:
                # Direct fallback
                first_ref = self.prepare_reference_audio(ref_list[0])
                cmd.extend(["--add-voice", f"voice_ref={first_ref}", "--voice", "voice_ref"])
        voice_prep_sec = time.time() - t_prep_start

        if instructions and str(instructions).strip():
            cmd.extend(["--instructions", str(instructions).strip()])
        if duration_scale is not None and float(duration_scale) > 0:
            cmd.extend(["--duration-scale", str(float(duration_scale))])
        if speed is not None and float(speed) > 0:
            cmd.extend(["--speed", str(float(speed))])
        if seed is not None and int(seed) >= 0:
            cmd.extend(["--seed", str(int(seed))])
        for key, value in (sampling or {}).items():
            cmd.extend(["--" + key.replace("_", "-"), str(value)])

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
            elapsed_cli = time.time() - t0
            total_elapsed = voice_prep_sec + elapsed_cli
            if res.returncode != 0:
                raise SpeechCppError(
                    f"speech.cpp CLI 実行が失敗しました (code {res.returncode}):\n{res.stderr.strip()}"
                )

            with open(tmp_output, "rb") as f:
                wav_bytes = f.read()

            self.last_run_stats = {
                "route": "cli",
                "voice_prep_sec": round(voice_prep_sec, 4),
                "backend_exec_sec": round(elapsed_cli, 4),
                "total_sec": round(total_elapsed, 4),
            }
            return wav_bytes, total_elapsed
        finally:
            if created_tmp and tmp_output and os.path.exists(tmp_output):
                try:
                    os.remove(tmp_output)
                except Exception:
                    pass

    def synthesize(
        self,
        text: str,
        voice_wav: Optional[str | list[str]] = None,
        instructions: Optional[str] = None,
        prompt: Optional[str] = None,
        duration_scale: Optional[float] = None,
        speed: Optional[float] = None,
        cfg_scale_speaker: Optional[float] = None,
        seed: Optional[int] = None,
        steps: Optional[int] = None,
        output_format: str = "wav",
        use_server: bool = True,
        timeout_sec: float = 60.0,
    ) -> Tuple[bytes, float]:
        """
        Synthesize speech using resident server (for unconditioned voice or pre-registered voices)
        or CLI mode (for unregistered on-the-fly reference WAVs).
        """
        text = prepare_text(text, speed, duration_scale)
        sampling = sampling_options(self.model_path, steps, cfg_scale_speaker)
        matched_voice_name: Optional[str] = None
        prep_sec = 0.0

        if voice_wav:
            # Case 1: directly provided registered voice name like "spk_0" or "none"
            if isinstance(voice_wav, str) and (voice_wav in self._registered_voices or voice_wav == "none"):
                matched_voice_name = voice_wav
            else:
                # Case 2: reference WAV list or path
                t_prep_0 = time.time()
                ref_list: list[str] = []
                if isinstance(voice_wav, list):
                    ref_list = [v for v in voice_wav if v and os.path.exists(v)]
                elif isinstance(voice_wav, str) and voice_wav.strip() and os.path.exists(voice_wav.strip()):
                    ref_list = [voice_wav.strip()]

                if ref_list:
                    compiled_voice = self.get_or_create_voice_file(ref_list)
                    prep_sec = time.time() - t_prep_0
                    if compiled_voice:
                        compiled_norm = str(Path(compiled_voice).resolve())
                        for v_name, v_path in self._registered_voices.items():
                            if str(Path(v_path).resolve()) == compiled_norm:
                                matched_voice_name = v_name
                                break
        else:
            matched_voice_name = "none"

        # If resident server is requested and voice is registered (or unconditioned), use resident server
        if use_server and matched_voice_name is not None:
            try:
                audio_bytes, elapsed = self.synthesize_via_server(
                    text=text,
                    voice=matched_voice_name,
                    instructions=instructions,
                    duration_scale=duration_scale,
                    speed=speed,
                    seed=seed,
                    sampling=sampling,
                    output_format=output_format,
                    timeout_sec=timeout_sec,
                )
                if prep_sec > 0:
                    self.last_run_stats["voice_prep_sec"] = round(prep_sec, 4)
                    self.last_run_stats["total_sec"] = round(elapsed + prep_sec, 4)
                return audio_bytes, elapsed + prep_sec
            except Exception as srv_err:
                print(f"[SpeechCppEngine] Resident server synthesis failed ({srv_err}), falling back to CLI...", file=sys.stderr, flush=True)
                # Resolve voice_wav to real file path if it was a registered voice name
                cli_voice = voice_wav
                if isinstance(cli_voice, str) and cli_voice in self._registered_voices:
                    cli_voice = self._registered_voices[cli_voice]
                return self.synthesize_via_cli(
                    text=text,
                    voice_wav=cli_voice,
                    instructions=instructions,
                    prompt=prompt,
                    duration_scale=duration_scale,
                    speed=speed,
                    cfg_scale_speaker=cfg_scale_speaker,
                    seed=seed,
                    sampling=sampling,
                    timeout_sec=timeout_sec,
                )
        else:
            # Voice is not yet registered on resident server; synthesize via CLI
            cli_voice = voice_wav
            if isinstance(cli_voice, str) and cli_voice in self._registered_voices:
                cli_voice = self._registered_voices[cli_voice]
            return self.synthesize_via_cli(
                text=text,
                voice_wav=cli_voice,
                instructions=instructions,
                prompt=prompt,
                duration_scale=duration_scale,
                speed=speed,
                cfg_scale_speaker=cfg_scale_speaker,
                seed=seed,
                sampling=sampling,
                timeout_sec=timeout_sec,
            )


# Global singleton speech.cpp engine
_GLOBAL_SPEECH_ENGINE: Optional[SpeechCppEngine] = None
_ENGINE_LOCK = threading.Lock()


def get_speech_cpp_engine(
    binary_path: str = "speech",
    model_path: str = "irodori-tts-mf",
    device: str = "vulkan",
    port: int = 50022,
) -> SpeechCppEngine:
    """Get or initialize global SpeechCppEngine instance."""
    global _GLOBAL_SPEECH_ENGINE
    with _ENGINE_LOCK:
        if (
            _GLOBAL_SPEECH_ENGINE is None
            or _GLOBAL_SPEECH_ENGINE.binary_path != binary_path
            or _GLOBAL_SPEECH_ENGINE.model_path != model_path
            or _GLOBAL_SPEECH_ENGINE.device != device
            or _GLOBAL_SPEECH_ENGINE.requested_port != port
        ):
            preserved_voices: Dict[str, str] = {}
            if _GLOBAL_SPEECH_ENGINE is not None:
                # Voice gguf files are compiled per model; carry them over only when the model is unchanged
                if _GLOBAL_SPEECH_ENGINE.model_path == model_path:
                    preserved_voices = dict(_GLOBAL_SPEECH_ENGINE._registered_voices)
                _GLOBAL_SPEECH_ENGINE.stop_server()
            _GLOBAL_SPEECH_ENGINE = SpeechCppEngine(
                binary_path=binary_path,
                model_path=model_path,
                device=device,
                port=port,
            )
            if preserved_voices:
                _GLOBAL_SPEECH_ENGINE._registered_voices = preserved_voices
        return _GLOBAL_SPEECH_ENGINE
