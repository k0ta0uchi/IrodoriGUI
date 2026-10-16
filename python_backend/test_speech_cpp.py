#!/usr/bin/env python3
"""
Unit tests for speech.cpp engine and backend capabilities.
Ensures capability matrix, parameter sanitization, error reporting, and engine lifecycle.
"""

import os
import sys
import threading
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

from capabilities import (
    BACKEND_FEATURES,
    PARAM_FEATURE_MAP,
    get_backend_capabilities_summary,
    get_feature_unsupported_reason,
    is_feature_supported,
    sanitize_params_for_backend,
)
from speech_cpp_engine import SpeechCppEngine, SpeechCppError
from speech_cpp_updater import (
    check_update,
    get_installed_version,
    DEFAULT_INSTALL_DIR,
)


class TestBackendCapabilities(unittest.TestCase):
    """Test inference backend capabilities and parameter filtering."""

    def test_pytorch_supports_all_features(self):
        for feature, supported in BACKEND_FEATURES["pytorch"].items():
            self.assertTrue(supported, f"PyTorch should support {feature}")
            self.assertTrue(is_feature_supported("pytorch", feature))
            self.assertIsNone(get_feature_unsupported_reason("pytorch", feature))

    def test_speech_cpp_feature_matrix(self):
        # Supported features in speech.cpp
        self.assertTrue(is_feature_supported("speech_cpp", "voice_synthesis"))
        self.assertTrue(is_feature_supported("speech_cpp", "ref_wav_clone"))
        self.assertTrue(is_feature_supported("speech_cpp", "prompt_caption"))
        self.assertTrue(is_feature_supported("speech_cpp", "speaker_embed"))
        self.assertTrue(is_feature_supported("speech_cpp", "pad_silence"))

        # Unsupported features in speech.cpp
        unsupported = [
            "lora_adapter",
            "convrot_int8",
            "tea_cache",
            "torch_compile",
            "advanced_cfg",
            "speaker_kv_cache",
            "precision_selection",
        ]
        for feat in unsupported:
            self.assertFalse(is_feature_supported("speech_cpp", feat), f"speech.cpp should not support {feat}")
            reason = get_feature_unsupported_reason("speech_cpp", feat)
            self.assertIsNotNone(reason)
            self.assertIn("speech.cpp", reason)

    def test_param_sanitization_pytorch(self):
        orig_params = {
            "text": "テスト音声",
            "num_steps": 20,
            "lora_adapter": "test_lora.safetensors",
            "tea_cache_strength": 0.7,
            "compile_model": True,
        }
        sanitized = sanitize_params_for_backend(orig_params, "pytorch")
        # In PyTorch, all parameters are kept intact
        self.assertEqual(sanitized["text"], "テスト音声")
        self.assertEqual(sanitized["lora_adapter"], "test_lora.safetensors")
        self.assertEqual(sanitized["tea_cache_strength"], 0.7)
        self.assertTrue(sanitized["compile_model"])

    def test_param_sanitization_speech_cpp(self):
        orig_params = {
            "text": "テスト音声",
            "caption": "落ち着いた声",
            "num_steps": 20,
            "lora_adapter": "test_lora.safetensors",
            "tea_cache_strength": 0.7,
            "compile_model": True,
            "compile_dynamic": True,
            "speaker_kv_scale": 1.5,
            "sway_coeff": -1.0,
        }
        sanitized = sanitize_params_for_backend(orig_params, "speech_cpp")
        # Supported params kept
        self.assertEqual(sanitized["text"], "テスト音声")
        self.assertEqual(sanitized["caption"], "落ち着いた声")
        self.assertEqual(sanitized["num_steps"], 20)

        # Unsupported params removed at boundary
        self.assertNotIn("lora_adapter", sanitized)
        self.assertNotIn("tea_cache_strength", sanitized)
        self.assertNotIn("compile_model", sanitized)
        self.assertNotIn("compile_dynamic", sanitized)
        self.assertNotIn("speaker_kv_scale", sanitized)
        self.assertNotIn("sway_coeff", sanitized)

        # Original dictionary must NOT be mutated
        self.assertIn("lora_adapter", orig_params)

    def test_capabilities_summary(self):
        summary = get_backend_capabilities_summary()
        self.assertIn("features", summary)
        self.assertIn("reasons", summary)
        self.assertIn("param_map", summary)
        self.assertIn("speech_cpp", summary["features"])
        self.assertIn("pytorch", summary["features"])


class TestSpeechCppUpdater(unittest.TestCase):
    """Test speech.cpp updater and version detection."""

    def test_get_installed_version_nonexistent(self):
        is_inst, ver, path = get_installed_version(r"C:\non_existent_folder_abc\speech.exe")
        self.assertFalse(is_inst)
        self.assertIsNone(ver)
        self.assertIsNone(path)

    def test_get_installed_version_local_bin(self):
        local_exe = DEFAULT_INSTALL_DIR / "speech.exe"
        if local_exe.exists():
            is_inst, ver, path = get_installed_version(str(local_exe))
            self.assertTrue(is_inst)
            self.assertIsNotNone(ver)
            self.assertTrue(ver.startswith("v") or "installed" in ver)
            self.assertEqual(str(local_exe.resolve()), path)

    def test_check_update_structure(self):
        res = check_update()
        self.assertIn("status", res)
        self.assertIn("is_installed", res)
        self.assertIn("has_update", res)
        if res.get("status") == "ok":
            self.assertIn("latest_version", res)
            self.assertTrue(res["latest_version"].startswith("v"))
            self.assertIn("download_url", res)
            if res.get("download_url"):
                self.assertTrue(res["download_url"].endswith(".zip"))

    def test_bridge_server_settings_default_binary(self):
        from irodori_bridge_server import get_default_speech_cpp_binary, GLOBAL_SETTINGS
        default_bin = get_default_speech_cpp_binary()
        self.assertTrue(isinstance(default_bin, str))
        self.assertTrue(len(default_bin) > 0)
        self.assertEqual(GLOBAL_SETTINGS["speech_cpp_binary"], default_bin)



class TestSpeechCppEngine(unittest.TestCase):
    """Test SpeechCppEngine initialization and error handling."""

    def test_missing_binary_raises_informative_error(self):
        engine = SpeechCppEngine(binary_path="non_existent_binary_xyz_12345")
        with self.assertRaises(FileNotFoundError) as ctx:
            engine.resolve_binary()
        err_msg = str(ctx.exception)
        self.assertIn("speech.cpp バイナリが見つかりません", err_msg)
        self.assertIn("non_existent_binary_xyz_12345", err_msg)

    def test_engine_initial_state(self):
        engine = SpeechCppEngine(
            binary_path="speech",
            model_path="irodori-tts-mf",
            device="vulkan",
            port=8089,
        )
        self.assertFalse(engine.is_running())
        self.assertFalse(engine.check_health())
        engine.stop_server()
        self.assertFalse(engine.is_running())

    def test_cli_fallback_resolves_registered_voice_and_detects_unknown(self):
        """Review item 2: ensure fallback to CLI resolves voice name to gguf and refuses silent fallback."""
        from unittest.mock import patch, MagicMock

        engine = SpeechCppEngine(port=8089)
        test_gguf = str(Path(__file__).resolve())
        engine._registered_voices = {"spk_3": test_gguf}

        # 1. When server fails, CLI fallback must include --add-voice with resolved path
        engine.synthesize_via_server = MagicMock(side_effect=RuntimeError("Server crashed"))

        def mock_subprocess_run(cmd, *args, **kwargs):
            if "-o" in cmd:
                out_idx = cmd.index("-o") + 1
                Path(cmd[out_idx]).write_bytes(b"RIFF\x00\x00\x00\x00WAVEfmt dummy")
            mock_proc = MagicMock()
            mock_proc.returncode = 0
            mock_proc.stdout = "OK"
            mock_proc.stderr = ""
            return mock_proc

        with patch.object(engine, "resolve_binary", return_value="speech.exe"), \
             patch.object(engine, "get_or_create_voice_file", return_value=test_gguf), \
             patch("subprocess.run", side_effect=mock_subprocess_run) as mock_run:

            wav_bytes, elapsed = engine.synthesize(text="テスト", voice_wav="spk_3", use_server=True)
            self.assertTrue(wav_bytes.startswith(b"RIFF"))
            cmd_args = mock_run.call_args[0][0]
            self.assertIn("--add-voice", cmd_args)
            idx = cmd_args.index("--add-voice")
            self.assertIn(test_gguf, cmd_args[idx + 1])

        # 2. When voice is unknown and file does not exist, it must raise SpeechCppError (no silent fallback)
        with self.assertRaises(SpeechCppError) as ctx:
            engine.synthesize(text="テスト", voice_wav="non_existent_spk_xyz", use_server=False)
        self.assertIn("non_existent_spk_xyz", str(ctx.exception))

    def test_handle_speech_cpp_generate_unbound_local_regression(self):
        """Review item 1: ensure UI generate with ref_wavs does not trigger UnboundLocalError for target_char."""
        from unittest.mock import patch, MagicMock
        from irodori_bridge_server import IrodoriBridgeHandler, CHARACTERS_CACHE

        mock_handler = MagicMock()
        sent_response = {}
        def mock_send_json(status, data):
            sent_response["status"] = status
            sent_response["data"] = data
        mock_handler._send_json = mock_send_json

        mock_engine = MagicMock()
        mock_engine.synthesize.return_value = (b"RIFFdummydata", 0.12)
        mock_engine.last_run_stats = {"route": "server", "voice_prep_sec": 0.01, "backend_exec_sec": 0.11, "total_sec": 0.12}

        # Setup character in cache
        orig_cache = list(CHARACTERS_CACHE)
        CHARACTERS_CACHE.clear()
        CHARACTERS_CACHE.append({
            "id": "char_test_1",
            "speaker_id": 5,
            "name": "テストキャラ",
            "prompt": "元気な声",
            "ref_wavs": [str(Path(__file__).resolve())],
        })

        try:
            # UI sends ref_wavs directly AND character_id
            params = {
                "text": "UIからのテスト生成です",
                "ref_wavs": [str(Path(__file__).resolve())],
                "character_id": "char_test_1",
                "caption": "",
                "steps": 20,
            }

            with patch("irodori_bridge_server.get_speech_cpp_engine", return_value=mock_engine), \
                 patch("irodori_bridge_server.OUTPUT_DIR", Path(self._tmp_dir())):
                IrodoriBridgeHandler.handle_speech_cpp_generate(mock_handler, params)

            self.assertEqual(sent_response.get("status"), 200)
            self.assertEqual(sent_response["data"].get("status"), "success")
            mock_engine.synthesize.assert_called_once()
        finally:
            CHARACTERS_CACHE.clear()
            CHARACTERS_CACHE.extend(orig_cache)

    def test_handle_speech_cpp_generate_no_ref_does_not_substitute_first_character(self):
        """No character selected + no reference must not fall back to the first cached character."""
        from unittest.mock import patch, MagicMock
        from irodori_bridge_server import IrodoriBridgeHandler, CHARACTERS_CACHE

        mock_handler = MagicMock()
        sent_response = {}
        def mock_send_json(status, data):
            sent_response["status"] = status
        mock_handler._send_json = mock_send_json

        mock_engine = MagicMock()
        mock_engine.synthesize.return_value = (b"RIFFdummydata", 0.1)
        mock_engine.last_run_stats = {}
        mock_engine._registered_voices = {}

        orig_cache = list(CHARACTERS_CACHE)
        CHARACTERS_CACHE.clear()
        CHARACTERS_CACHE.append({
            "id": "char_first",
            "speaker_id": 0,
            "name": "先頭キャラ",
            "caption": "first-caption",
            "ref_wavs": [str(Path(__file__).resolve())],
        })

        try:
            # UI payload when no character is selected and no reference audio is set
            params = {"text": "参照なしで生成", "no_ref": True}
            with patch("irodori_bridge_server.get_speech_cpp_engine", return_value=mock_engine), \
                 patch("irodori_bridge_server.OUTPUT_DIR", Path(self._tmp_dir())):
                IrodoriBridgeHandler.handle_speech_cpp_generate(mock_handler, params)

            self.assertEqual(sent_response.get("status"), 200)
            kwargs = mock_engine.synthesize.call_args.kwargs
            self.assertIsNone(kwargs.get("voice_wav"))
            self.assertIsNone(kwargs.get("instructions"))
        finally:
            CHARACTERS_CACHE.clear()
            CHARACTERS_CACHE.extend(orig_cache)

    def test_get_engine_drops_voices_when_model_changes(self):
        """Voice gguf files are model-specific and must not be carried over to another model."""
        import speech_cpp_engine as sce

        orig_engine = sce._GLOBAL_SPEECH_ENGINE
        try:
            sce._GLOBAL_SPEECH_ENGINE = None
            engine_a = sce.get_speech_cpp_engine(binary_path="speech", model_path="model-a", device="cpu", port=8089)
            engine_a._registered_voices = {"spk_0": str(Path(__file__).resolve())}

            # Same model, different port: voices are carried over
            engine_a2 = sce.get_speech_cpp_engine(binary_path="speech", model_path="model-a", device="cpu", port=8090)
            self.assertIsNot(engine_a2, engine_a)
            self.assertIn("spk_0", engine_a2._registered_voices)

            # Different model: voices are dropped
            engine_b = sce.get_speech_cpp_engine(binary_path="speech", model_path="model-b", device="cpu", port=8090)
            self.assertEqual(engine_b._registered_voices, {})
        finally:
            sce._GLOBAL_SPEECH_ENGINE = orig_engine

    def test_voice_sync_unregisters_when_no_character_has_voice(self):
        """When no character has reference audio, an empty voice map must still be registered."""
        from unittest.mock import patch, MagicMock
        import irodori_bridge_server as bridge

        mock_engine = MagicMock()
        with patch.object(bridge, "get_speech_cpp_engine", return_value=mock_engine), \
             patch.dict(bridge.GLOBAL_SETTINGS, {"inference_backend": "speech_cpp"}):
            bridge.sync_speech_cpp_voices_async([{"id": "c1", "speaker_id": 1, "name": "参照なし", "ref_wavs": []}])
            self._join_voice_sync_workers()

        mock_engine.register_voices.assert_called_once()
        self.assertEqual(mock_engine.register_voices.call_args[0][0], {})

    def test_voice_sync_skipped_when_pytorch_backend_active(self):
        """While PyTorch is the active backend, voices must not be compiled and speech serve must not be touched."""
        from unittest.mock import patch, MagicMock
        import irodori_bridge_server as bridge

        mock_engine = MagicMock()
        mock_engine.get_or_create_voice_file.return_value = str(Path(__file__).resolve())
        with patch.object(bridge, "get_speech_cpp_engine", return_value=mock_engine), \
             patch.dict(bridge.GLOBAL_SETTINGS, {"inference_backend": "pytorch"}):
            bridge.sync_speech_cpp_voices_async([
                {"id": "c1", "speaker_id": 1, "name": "参照あり", "ref_wavs": [str(Path(__file__).resolve())]}
            ])
            self._join_voice_sync_workers()

        mock_engine.get_or_create_voice_file.assert_not_called()
        mock_engine.register_voices.assert_not_called()

    def test_voice_sync_skipped_when_rust_manages_speech_cpp(self):
        """Under the Tauri app the Rust supervisor compiles voices; Python must not compile them again."""
        from unittest.mock import patch, MagicMock
        import irodori_bridge_server as bridge

        mock_engine = MagicMock()
        with patch.object(bridge, "get_speech_cpp_engine", return_value=mock_engine), \
             patch.dict(bridge.GLOBAL_SETTINGS, {"inference_backend": "speech_cpp"}), \
             patch.dict(os.environ, {"IRODORI_RUST_MANAGES_SPEECH_CPP": "1"}):
            bridge.sync_speech_cpp_voices_async([
                {"id": "c1", "speaker_id": 1, "name": "参照あり", "ref_wavs": [str(Path(__file__).resolve())]}
            ])
            self._join_voice_sync_workers()

        mock_engine.get_or_create_voice_file.assert_not_called()
        mock_engine.register_voices.assert_not_called()

    def test_register_voices_does_not_start_stopped_server(self):
        """Registering voices must not launch speech serve when it is not already running."""
        from unittest.mock import patch

        engine = SpeechCppEngine(port=8089)
        with patch.object(engine, "start_server") as mock_start, \
             patch.object(engine, "stop_server") as mock_stop:
            engine.register_voices({"spk_0": __file__}, debounce_sec=0.01)
            engine._restart_timer.join(timeout=5.0)

        mock_start.assert_not_called()
        mock_stop.assert_not_called()
        self.assertIn("spk_0", engine._registered_voices)

    def _join_voice_sync_workers(self) -> None:
        for t in list(threading.enumerate()):
            if t.name.startswith("SpeechCppVoiceSyncWorker"):
                t.join(timeout=5.0)

    def _tmp_dir(self) -> str:
        import tempfile
        d = tempfile.mkdtemp(prefix="irodori_test_")
        self.addCleanup(lambda: __import__("shutil").rmtree(d, ignore_errors=True))
        return d

    def test_engine_register_voices_state(self):
        engine = SpeechCppEngine(port=8089)
        # Dummy voice paths
        dummy_voices = {"spk_0": __file__}
        engine.register_voices(dummy_voices, debounce_sec=60.0)
        self.assertIn("spk_0", engine._registered_voices)
        if engine._restart_timer:
            engine._restart_timer.cancel()

    def test_engine_synthesize_server_routing_when_voice_registered(self):
        engine = SpeechCppEngine(port=8089)
        engine._registered_voices = {"spk_0": str(Path(__file__).resolve())}
        
        # Mock synthesize_via_server
        mock_called = {}
        def _mock_synth_server(text, voice="none", **kwargs):
            mock_called["voice"] = voice
            mock_called["text"] = text
            engine.last_run_stats = {"route": "server", "voice_prep_sec": 0.0, "backend_exec_sec": 0.05, "total_sec": 0.05}
            return b"RIFFmock", 0.05

        engine.synthesize_via_server = _mock_synth_server
        wav_bytes, elapsed = engine.synthesize(text="テスト", voice_wav="spk_0", use_server=True)
        self.assertEqual(wav_bytes, b"RIFFmock")
        self.assertEqual(mock_called.get("voice"), "spk_0")
        self.assertEqual(engine.last_run_stats.get("route"), "server")

    def test_speaker_info_url_encoding(self):
        import urllib.parse
        sample_path = r"C:\Path\With Spaces\audio sample.wav"
        quoted = urllib.parse.quote(str(sample_path), safe="")
        self.assertIn("%20", quoted)
        self.assertIn("%5C", quoted)


class TestInternalWorkerGuard(unittest.TestCase):
    """As Rust's internal worker, the bridge refuses web pages reaching its port directly (D4)."""

    def _check(self, headers, internal=True):
        from unittest.mock import patch, MagicMock
        from irodori_bridge_server import IrodoriBridgeHandler

        handler = MagicMock()
        handler.headers = headers
        handler.command, handler.path = "POST", "/api/merge_wavs"
        env = {"IRODORI_INTERNAL_WORKER": "1"} if internal else {}
        with patch.dict(os.environ, env, clear=False):
            if not internal:
                os.environ.pop("IRODORI_INTERNAL_WORKER", None)
            rejected = IrodoriBridgeHandler._reject_untrusted_caller(handler)
        return rejected, handler._send_json

    def test_rust_requests_pass(self):
        rejected, send = self._check({"Host": "127.0.0.1:50030"})
        self.assertFalse(rejected)
        send.assert_not_called()

    def test_requests_with_origin_are_rejected(self):
        rejected, send = self._check({"Host": "127.0.0.1:50030", "Origin": "https://evil.example"})
        self.assertTrue(rejected)
        self.assertEqual(send.call_args.args[0], 403)

    def test_rebound_host_is_rejected(self):
        rejected, _ = self._check({"Host": "evil.example:50030"})
        self.assertTrue(rejected)

    def test_standalone_bridge_keeps_legacy_behaviour(self):
        rejected, _ = self._check({"Host": "127.0.0.1:50021", "Origin": "https://onecomme.example"}, internal=False)
        self.assertFalse(rejected)


class TestSpeechCppModelProfile(unittest.TestCase):
    """Same cases as the ModelProfile tests in src-tauri/src/speech_cpp.rs."""

    def test_profile_tells_mf_from_the_full_model(self):
        from speech_cpp_engine import model_profile
        for m in ["irodori-tts-mf", "irodori-tts-mf:q8_0", r"C:\models\Irodori-TTS-866M-MF-v4.1-F16.gguf"]:
            self.assertEqual(model_profile(m), "mf", m)
        for m in ["irodori-tts", "irodori-tts-large", r"C:\models\Irodori-TTS-859M-v4.1-F16.gguf"]:
            self.assertEqual(model_profile(m), "full", m)
        self.assertEqual(model_profile("qwen3-tts-0.6b"), "unknown")

    def test_full_model_gets_steps_and_cfg_but_mf_never_gets_cfg(self):
        from speech_cpp_engine import FULL_MODEL_STEPS, sampling_options
        self.assertEqual(
            sampling_options("irodori-tts"),
            {"steps": FULL_MODEL_STEPS, "cfg_scale_text": 3.0, "cfg_scale_speaker": 5.0, "cfg_scale_instructions": 3.0},
        )
        self.assertEqual(sampling_options("irodori-tts", steps=30, cfg_scale_speaker=4.0)["steps"], 30)
        self.assertEqual(sampling_options("irodori-tts", cfg_scale_speaker=4.0)["cfg_scale_speaker"], 4.0)
        self.assertEqual(sampling_options("irodori-tts-mf"), {})
        self.assertEqual(sampling_options("irodori-tts-mf", steps=8, cfg_scale_speaker=5.0), {"steps": 8})
        self.assertEqual(sampling_options("my-model.gguf", cfg_scale_speaker=5.0), {})

    def test_cli_passes_sampling_as_kebab_flags(self):
        from unittest.mock import patch, MagicMock
        import speech_cpp_engine as sce
        engine = sce.SpeechCppEngine(binary_path="speech", model_path="irodori-tts")
        captured = {}

        def fake_run(cmd, **kwargs):
            captured["cmd"] = cmd
            Path(cmd[cmd.index("-o") + 1]).write_bytes(b"RIFF")
            return MagicMock(returncode=0, stdout="", stderr="")

        with patch.object(engine, "resolve_binary", return_value="speech"), patch("subprocess.run", side_effect=fake_run):
            try:
                engine.synthesize_via_cli("テスト", sampling=sce.sampling_options("irodori-tts"))
            except Exception:
                pass
        cmd = captured.get("cmd", [])
        self.assertIn("--steps", cmd)
        self.assertEqual(cmd[cmd.index("--cfg-scale-instructions") + 1], "3.0")
        self.assertEqual(cmd[-1], "テスト")


class TestSpeechCppTextPreparation(unittest.TestCase):
    """Same cases as the prepare_text tests in src-tauri/src/speech_cpp.rs."""

    def test_split_sentences_follows_speech_cpp_rules(self):
        from speech_cpp_engine import split_sentences
        self.assertEqual(split_sentences("こんにちは。元気？うん！"), ["こんにちは。", "元気？", "うん！"])
        self.assertEqual(split_sentences("円周率は3.14です。"), ["円周率は3.14です。"])
        self.assertEqual(split_sentences("「えっ？本当？」と言った。"), ["「えっ？", "本当？」", "と言った。"])
        self.assertEqual(split_sentences("Hi! How are you?"), ["Hi!", "How are you?"])
        self.assertEqual(split_sentences("一行目\n二行目"), ["一行目", "二行目"])

    def test_single_sentence_is_unchanged(self):
        from speech_cpp_engine import prepare_text
        for t in ["こんにちは。", "円周率は3.14です", "  前後に空白。 "]:
            self.assertEqual(prepare_text(t), t)

    def test_short_sentences_become_one_request(self):
        import unicodedata
        from speech_cpp_engine import prepare_text, split_sentences

        def model_reads(t):
            # speech.cpp's Irodori-TTS text normalizer: ！？ → !?, then NFKC
            return unicodedata.normalize("NFKC", t.replace("！", "!").replace("？", "?"))

        cases = {
            "こんにちは。今日はいい天気ですね！散歩に行きませんか？": "こんにちは︒今日はいい天気ですね!散歩に行きませんか？",
            "「えっ？本当？」と言った。\n次の行": "「えっ?本当?」と言った︒次の行",
            "そうなの...。うん．はい。": "そうなの...︒うん.はい。",
        }
        for text, expected in cases.items():
            out = prepare_text(text)
            self.assertEqual(out, expected)
            self.assertEqual(len(split_sentences(out)), 1)
            self.assertEqual(model_reads(out), model_reads(text.replace("\n", "")))

    def test_chunks_stay_within_the_request_limit(self):
        from speech_cpp_engine import CHUNK_CHARS, prepare_text, split_sentences
        text = "これは長さを確かめるための文章です。" * 12
        out = prepare_text(text)
        chunks = split_sentences(out)
        self.assertGreaterEqual(len(chunks), 3)
        self.assertTrue(all(len(c) <= CHUNK_CHARS for c in chunks))
        self.assertEqual(out.replace("\n", "").replace("︒", "。"), text)
        slow = len(split_sentences(prepare_text(text, duration_scale=2.0)))
        self.assertGreater(slow, len(chunks))
        self.assertEqual(len(split_sentences(prepare_text(text, speed=0.5))), slow)

    def test_short_tail_is_merged_into_the_previous_chunk(self):
        from speech_cpp_engine import prepare_text, split_sentences
        first = "あ" * 84 + "。"
        out = prepare_text(first + "この模型をごらんなさい。」")
        self.assertEqual(len(split_sentences(out)), 1, out)

        chunks = split_sentences(prepare_text("はい。" + "い" * 70 + "。" + "う" * 70 + "。"))
        self.assertEqual(len(chunks), 2, chunks)
        self.assertTrue(chunks[0].startswith("はい︒"))

        full = "え" * 99 + "。"
        self.assertEqual(len(split_sentences(prepare_text(full + "短い。" + full))), 3)

    def test_overlong_sentence_is_left_to_speech_cpp(self):
        from speech_cpp_engine import prepare_text, split_sentences
        long = "あ" * 150 + "。"
        self.assertEqual(split_sentences(prepare_text(f"短い。{long}短い。")), ["短い。", long, "短い。"])


if __name__ == "__main__":
    unittest.main()


