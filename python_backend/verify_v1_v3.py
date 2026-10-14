import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
import urllib.error
from pathlib import Path

try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

APP_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP_DIR / "python_backend"))
from speech_cpp_engine import resolve_speech_cpp_env

SPEECH_EXE = str(APP_DIR / "bin" / "speech_cpp" / "speech.exe")
VOICE_GGUF = str(APP_DIR / "cache" / "speech_cpp_voices" / "voice_21b4e253d6a9eab66c77.gguf")
PORT = 50028

print(f"=== speech.exe V1 & V3 Verification ===")
print(f"Binary: {SPEECH_EXE}")
print(f"Voice GGUF: {VOICE_GGUF}")

cmd = [
    SPEECH_EXE, "serve", "irodori-tts-mf",
    "--port", str(PORT),
    "--add-voice", f"test_spk={VOICE_GGUF}",
    "--device", "vulkan",
]
print(f"Launching: {' '.join(cmd)}")

env = resolve_speech_cpp_env()
proc = subprocess.Popen(
    cmd,
    env=env,
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
    text=True,
    bufsize=1,
    creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
)

server_logs = []
def _drain(pipe, label):
    for line in iter(pipe.readline, ""):
        if not line:
            break
        server_logs.append(f"[{label}] {line.strip()}")
        print(f"[{label}] {line.strip()}")

threading.Thread(target=_drain, args=(proc.stdout, "STDOUT"), daemon=True).start()
threading.Thread(target=_drain, args=(proc.stderr, "STDERR"), daemon=True).start()

try:
    # 1. Health check (wait up to 45s for model load)
    health_url = f"http://127.0.0.1:{PORT}/health"
    print(f"Checking health: {health_url}")
    is_ready = False
    for _ in range(45):
        if proc.poll() is not None:
            print(f"Process exited early with return code: {proc.returncode}")
            break
        try:
            with urllib.request.urlopen(health_url, timeout=1.0) as resp:
                if resp.status == 200:
                    print("[PASS] Server is healthy")
                    is_ready = True
                    break
        except Exception:
            time.sleep(1)

    if not is_ready:
        print("[FAIL] Server failed to respond to /health")
        sys.exit(1)

    # 2. Query /v1/models
    models_url = f"http://127.0.0.1:{PORT}/v1/models"
    try:
        with urllib.request.urlopen(models_url, timeout=2.0) as resp:
            models_data = json.loads(resp.read().decode("utf-8"))
            print(f"[PASS] /v1/models response:\n{json.dumps(models_data, indent=2, ensure_ascii=False)}")
    except Exception as e:
        print(f"[WARN] on /v1/models: {e}")

    # 3. Test V1: synthesize with "voice": "test_spk"
    speech_url = f"http://127.0.0.1:{PORT}/v1/audio/speech"
    print(f"\n--- Testing V1: voice='test_spk' ---")
    payload_v1 = {
        "model": "irodori-tts-mf",
        "input": "こんにちは、テスト音声です。",
        "voice": "test_spk",
        "response_format": "wav"
    }
    req = urllib.request.Request(
        speech_url,
        data=json.dumps(payload_v1).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=30.0) as resp:
            audio = resp.read()
            elapsed = time.time() - t0
            print(f"[PASS V1] SUCCESS! Received {len(audio)} bytes of audio in {elapsed:.2f}s")
    except urllib.error.HTTPError as he:
        print(f"[FAIL V1] HTTPError {he.code}: {he.read().decode('utf-8', errors='replace')}")
    except Exception as e:
        print(f"[FAIL V1] Failed: {e}")

    # 4. Test V3: parameter key formats in /v1/audio/speech
    print(f"\n--- Testing V3: seed, speed, duration_scale, instructions ---")
    test_params = [
        ("snake_case duration_scale", {
            "model": "irodori-tts-mf",
            "input": "テストです。",
            "voice": "test_spk",
            "seed": 42,
            "speed": 1.1,
            "duration_scale": 1.0,
            "instructions": "元気よく",
            "response_format": "wav"
        }),
        ("kebab-case duration-scale", {
            "model": "irodori-tts-mf",
            "input": "テストです。",
            "voice": "test_spk",
            "seed": 42,
            "speed": 1.1,
            "duration-scale": 1.0,
            "instructions": "元気よく",
            "response_format": "wav"
        }),
    ]

    for name, payload in test_params:
        print(f"Testing {name}...")
        req = urllib.request.Request(
            speech_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST"
        )
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=30.0) as resp:
                audio = resp.read()
                elapsed = time.time() - t0
                print(f"  [PASS V3] {name} SUCCESS! audio={len(audio)} bytes in {elapsed:.2f}s")
        except urllib.error.HTTPError as he:
            err_body = he.read().decode('utf-8', errors='replace')
            print(f"  [FAIL V3] {name} HTTPError {he.code}: {err_body}")
        except Exception as e:
            print(f"  [FAIL V3] {name} Failed: {e}")

finally:
    print("Terminating test server...")
    proc.terminate()
    try:
        proc.wait(timeout=3)
    except Exception:
        proc.kill()
    print("Verification script finished.")
