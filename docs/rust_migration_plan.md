# 推論パイプライン / VOICEVOX 互換 API の Rust 移行 設計メモ兼実装指示書

- 作成日: 2026-10-14
- 位置づけ: リポジトリ直下 `prompt_for_opus.txt`（Rust 移行アーキテクチャの相談）への回答と、それに基づく実装指示
- 対象読者: 本移行を実装するエージェント（会話文脈なしで読まれる前提で記述）
- 前提コミット: `eceda4f`（作業ツリーに未コミット変更あり。行番号はずれている可能性があるため、**関数名を主として参照すること**）

---

## 進捗（2026-10-14 時点。最新の状況はここと §6 を正とする）

| ステップ | 状態 | PR |
|---|---|---|
| 0 計測基盤 / 1 Python のままの即効改善 | 完了 | #3 |
| 2 Axum を 50021 に立てて Python へ素通し | 完了 | #4 |
| 3 状態の正を Rust へ、VOICEVOX メタ系を Rust 実装 | 完了 | #5、修正 #7 |
| 4 speech.cpp 合成を Rust 実装 | 完了 | #6、修正 #7 / #8 |
| 5 周辺機能の Rust 移植と Python のワーカー化 | 完了（5a: D4 とアクセス制限 / 5b: WAV 編集 / 5c: 状態表示・更新機能 / 5d: Python の起動管理） | 5a〜5d |

- 最終目標「speech.cpp 選択時は Python を起動しない」は**達成**（2026-10-14 実機確認）。Python ワーカーは PyTorch 選択時だけ起動し、切り替えに合わせて起動・停止する。起動後は Rust がキャラクター・設定・デバッグ設定を送る。Python が必要な操作を Python 停止中に呼ぶと 503（PyTorch 専用操作は speech.cpp 選択中 409）。
- Python 側に残る、Rust に置き換え済みのハンドラー（WAV 編集、状態表示、更新機能など）は未削除。WAV 編集は `tools/wav_parity_fixtures.py` の比較元として使っている。
- 未決事項なし（D1〜D7 すべて決定済み）。§6 を参照。
- 既知の差異: speech.cpp の `/synthesis` は 48kHz のまま返す（PyTorch 版は `outputSamplingRate`、既定 24kHz に変換）。

---

## 0. 要約（最初に読むこと）

- 目標構成: **Rust (Tauri) が外部窓口（HTTP :50021）・状態の正（設定 / キャラクター）・プロセス管理を一元化**し、Python は「PyTorch 選択時のみ常駐するステートレス推論ワーカー」に縮小する。speech.cpp 選択時は Python を起動しない。
- ただし **speech.cpp 使用時の遅延の主因は Python 経由ではない**。参照音声付きキャラクターの合成が毎回 `speech tts` CLI の単発起動（＝モデル再ロード）に回っていることが主因と推定される。これは Python のままでも `serve --add-voice` で解消できる見込みであり、**最優先で着手する（ステップ1）**。
- Rust 移行の主な価値は「遅延」ではなく、(a) speech.cpp 時の不要な PyTorch 起動 / VRAM 占有の排除、(b) 状態の正の一本化による同期競合の解消、(c) プロセス管理の一段化。
- 移行は Strangler Fig 方式で段階的に行い、各ステップを単独で出荷可能にする。

---

## 1. 現状アーキテクチャ（検証済み事実）

```
UI (React)
 ├─ invoke() ──> Tauri/Rust (commands.rs) ──reqwest──> Python bridge :50021 ─┐
 └─ fetch('http://127.0.0.1:50021/...') ──────────────> Python bridge :50021 ─┤
外部アプリ (YMM4 / OneComme) ─ VOICEVOX API ─────────> Python bridge :50021 ─┤
mcp_server.py ─ IRODORI_BRIDGE_URL(:50021) ───────────> Python bridge :50021 ─┤
                                                                             │
  Python bridge (irodori_bridge_server.py, stdlib ThreadingMixIn HTTPServer) │
   ├─ PyTorch 推論（同一プロセス）                                           │
   └─ SpeechCppEngine (speech_cpp_engine.py)                                │
        ├─ 参照音声なし → 常駐 `speech serve` :50022 /v1/audio/speech        │
        └─ 参照音声あり → `speech tts ...` CLI を毎回単発起動                │
```

### 1.1 検証済みの事実

| # | 事実 | 根拠 |
|---|---|---|
| F1 | `SpeechCppEngine.synthesize()` は参照音声（`voice_wav`）が存在すると `use_server=True` でも `synthesize_via_cli()` に分岐する。サーバー経路では `voice` は常に `"none"` | `python_backend/speech_cpp_engine.py` `synthesize` / `synthesize_via_server` |
| F2 | VOICEVOX 経路（`handle_speech_cpp_voicevox_synthesis`）はキャラクターの `ref_wavs` / `speaker_embed` を `voice_wav` に渡すため、参照音声付きキャラは全リクエスト CLI 経路 | `irodori_bridge_server.py` `handle_speech_cpp_voicevox_synthesis` |
| F3 | `get_or_create_voice_file()` が参照 WAV 群から `.voice.gguf` を生成し `cache/speech_cpp_voices/voice_<hash>.gguf` にキャッシュする仕組みは既にある | `speech_cpp_engine.py` `get_or_create_voice_file` |
| F4 | `speech.exe serve --help` に以下がある: `--add-voice NAME=FILE  add a voice from a voice file or a WAVE file before the first request; repeatable`。リクエストオプションとして `--voice --seed --speed --duration-scale --steps --instructions --cfg-scale-text --cfg-scale-speaker --cfg-guidance-mode --cfg-min-t --cfg-max-t --truncation-factor --sway-coeff --rescale-k --rescale-sigma --speaker-uncond-mode` 等が列挙され、"each the C API's option of the same name" と記載 | `bin/speech_cpp/speech.exe serve --help`（2026-10-14 実行） |
| F5 | Rust は Python を**常に** `--preload --device auto --precision bf16 ...` 付きで起動する。バックエンド選択を見ていない | `src-tauri/src/python_manager.rs` `PythonServerState::start_server` |
| F6 | `irodori_bridge_server.py` はモジュール先頭付近で `import torch` / `import torchaudio` を無条件に行う | 同ファイル冒頭（約60行） |
| F7 | 設定とキャラクターの正は frontend の localStorage。変更のたびに `fetch` で `/api/sync_settings`・`/api/sync_characters` に push している。Python 側は `GLOBAL_SETTINGS` / `CHARACTERS_CACHE` のメモリキャッシュのみ | `src/App.tsx`（約205〜241行の useEffect 群）、`irodori_bridge_server.py` `do_POST` |
| F8 | 起動直後で同期が未到達の間に `/synthesis` が来ると `CHARACTERS_CACHE` が空。`target_char` が `None` でも処理は継続し、**参照音声なし（別の声）で黙って合成成功する**。これは §2 原則4「サイレントフォールバック禁止」に反する既存挙動 | F7 と `handle_voicevox_synthesis` / `handle_speech_cpp_voicevox_synthesis` の `target_char` 処理 |
| F13 | speech.cpp 経路（`handle_speech_cpp_generate` / `handle_speech_cpp_voicevox_synthesis`）は speech.cpp が返した WAV バイトを**無加工で**保存・返却する。文頭・文末無音パディングも VOICEVOX `speedScale`/`volumeScale` の反映も行っていない（`docs/inference_backends.md` の「無音パディング ○」の記述は実装と不一致）。`speedScale` → `duration_scale` 変換は PyTorch 側の `handle_voicevox_synthesis` にのみ存在 | 上記 2 関数 |
| F14 | `synthesize_via_server()` が送るのは `model / input / response_format / voice / instructions` のみ。`seed / speed / duration_scale` は CLI 経路（`synthesize_via_cli`）でしか渡されていない | `speech_cpp_engine.py` |
| F15 | speech serve のポートは `find_available_port(50022)` で 50022 から空きを自動探索する（50022 使用中なら 50023 以降を取りうる） | `speech_cpp_engine.py` `find_available_port`、コミット `490b1f3` |
| F9 | `App.tsx` は設定変更のたびに `invoke('preload_model', ...)` を呼ぶ（バックエンド種別を見ていない） | `src/App.tsx`（約249行の useEffect） |
| F10 | frontend に `http://127.0.0.1:50021` のハードコードが約25箇所（`/api/file`, `merge_wavs`, `trim_wav`, `normalize_wav`, `save_text_file`, `batch_export_audio`, `purge_vram`, `speech_cpp/download_update` 等） | `src/App.tsx`, `src/views/*.tsx` |
| F11 | `/speaker_info` の `resource_format=url` 分岐で Python コードから JS の `encodeURIComponent` を呼んでおり NameError → `except: pass` で握り潰され `voice_samples` が常に空 | `irodori_bridge_server.py` `do_GET` `/speaker_info` 分岐（約836行） |
| F12 | Cargo 依存に `tokio (full)`, `reqwest`, `serde_json`, `rusqlite` が既にある。Axum は未導入 | `src-tauri/Cargo.toml` |
| F16 | **[V1 検証済]** `speech serve --add-voice test_spk=...` で登録したボイス名は `/v1/models` の options.voice.choices に反映され、`/v1/audio/speech` の JSON `"voice": "test_spk"` で 0.64秒（RTF 0.12）で即座に合成可能 | `python_backend/verify_v1_v3.py` 実機実行ログ（2026-10-14） |
| F17 | **[V3 検証済]** `/v1/audio/speech` は snake_case のオプション群（`seed`, `speed`, `duration_scale`, `instructions`, `steps` 等）を直接受け付ける（`duration-scale` 等の kebab-case は 400 エラー）。`model` は `"Irodori-TTS-v4.1-Small-MF"` または省略可能 | 同上 |
| F18 | **[V4 検証済]** `speech info irodori-tts-mf` の出力より、本モデルが受け付けるオプションは `voice, language, seed, speed, seconds, duration_scale, steps, instructions, keep_tail, tail_window_size, tail_std_threshold, tail_mean_threshold` のみ。CFG関連（cfg_scale_text, cfg_scale_speaker等）はモデル定義で非対応 | `speech info irodori-tts-mf` 出力（2026-10-14） |

### 1.2 要検証事項（推測。事実として扱わないこと）

| # | 内容 | 検証方法 | ステータス |
|---|---|---|---|
| V1 | `serve --add-voice spk_3=voice_xxx.gguf` で登録したボイス名を `/v1/audio/speech` の JSON `"voice": "spk_3"` に渡して合成できるか | 実際に serve を起動して curl で POST | **検証済み（F16: 成功）** |
| V2 | 実行中にボイスを追加 / 差し替えできる API があるか（ヘルプ文言 "before the first request" からは**不可＝変更時は再起動が必要**と読める） | `speech serve --help` の全文確認、`/v1/models` の応答確認、ソース確認 | 要再起動で確定 |
| V3 | `/v1/audio/speech` の JSON で `cfg_scale_speaker`, `seed`, `duration_scale`, `speed` 等のリクエストオプションをどのキー名で受け付けるか | `speech info <model>`、実リクエスト | **検証済み（F17: 完全な snake_case）** |
| V4 | `docs/inference_backends.md` の機能対応表で「×」になっている CFG 詳細・sway・truncation 等が実は speech.cpp で使えるか（F4 によれば一部使える可能性が高い） | `speech info irodori-tts-mf` | **検証済み（F18: 当該モデルは非対応）** |
| V5 | speech.cpp の C API の有無・安定性・ヘッダーの所在 | リポジトリ (nyosegawa/speech.cpp) 確認。※本計画では FFI は採用しない | 設計上 FFI 不採用 |
| V6 | **遅延の数値はすべて見積もり（未計測）**。localhost HTTP ホップ ≒ 数 ms、CLI 単発起動＋モデルロード ≒ 数百 ms〜数秒、という見立て | ステップ0で計測 | **検証済み（serve経由 0.64s vs CLI 2.25s+初期4.88s）** |

---

## 2. 目標アーキテクチャ

```
UI (React) ──invoke()/convertFileSrc──> Tauri/Rust
外部アプリ / mcp_server.py ──HTTP :50021──> Rust Axum サーバー（Tauri 内常駐）
                                             ├─ 状態の正: 設定 / キャラクター（Rust 管理, config.json or SQLite）
                                             ├─ VOICEVOX 互換エンドポイント（メタ系 + /synthesis）
                                             ├─ backend = speech_cpp:
                                             │     └─ SpeechCppSupervisor → `speech serve` :50022（--add-voice で全キャラ登録）
                                             └─ backend = pytorch:
                                                   └─ Python ワーカー :50030（内部専用, ステートレス, /api/generate 再利用）
```

※ 内部ポートは speech serve の自動探索範囲（50022〜）と衝突しないよう 50030 番台とし、さらにポート選定時に互いの使用ポートを除外すること（F15）。

### 設計原則
1. **外部インターフェースは一切変えない**: ポート 50021、`/xxx` と `/api/xxx` の両系統、レスポンス形式。
2. **状態の正は Rust のみ**。Python ワーカーはキャラクター・設定を保持せず、Rust が解決済みのパラメータ（参照 WAV パス、caption、CFG 値など）を毎回渡す。
3. **speech.cpp は別プロセスのまま**（常駐 serve）。FFI でインプロセス化しない（理由は §5）。
4. **サイレントフォールバック禁止**（既存方針）。speech.cpp が使えない場合は明確なエラーを返す。

---

## 3. 制約と非目標

### 制約（破ってはいけない）
- PyTorch 経路（LoRA, TeaCache, ConvRot INT8, speaker embedding 等）の機能・出力を壊さない。
- ポート 50021 と `/api/*`・`/*` 両系統を維持する（YMM4 / OneComme / `mcp_server.py` が依存）。
- バックエンド間の無断自動フォールバックをしない。
- 既存テスト（`python run_tests.py`、`npx vitest`、`python_backend/test_*.py`）を通し続ける。
- speech.exe 更新機構（コミット `1e7daa4` のファイルロック回避）を壊さない。

### 非目標（今回やらない）
- speech.cpp の FFI / DLL 組み込み。
- ビッグバン一括書き換え。
- PyTorch 推論ロジック自体の Rust 移植。

---

## 4. 実装ステップ

各ステップは単独でマージ・出荷可能にすること。各ステップ完了時に `python run_tests.py` と `cd src-tauri && cargo build` が通ることを共通の受け入れ条件とする。

### ステップ0: 計測基盤（遅延内訳の可視化）
- **目的**: 「Python ホップ」「CLI 起動＋モデルロード」「推論本体」の内訳を数値で把握し、以降の改善効果を証明する。
- **変更対象**: `tools/benchmark_backend.py`、必要なら `speech_cpp_engine.py` にタイミングログ追加。
- **受け入れ条件**: 参照音声あり / なし × speech.cpp の各条件で、TTFT と総時間、CLI 経路かサーバー経路かがレポートに出る。結果 JSON を `benchmark_results/` に保存。
- **確認方法**: `python tools/benchmark_backend.py --backend speech_cpp --ref-wav <wav> --runs 3`。

### ステップ1: Python のままの即効改善（最優先・最大効果）

#### 1-a. 常駐 serve へのボイス事前登録で CLI 経路を廃止
- **目的**: 参照音声付きキャラの合成を常駐サーバー経由にし、毎回のモデルロードをなくす。
- **前提**: **V1 かつ V3** を先に検証すること。V1 が NG ならこのサブステップは中止し、結果を本ドキュメントに追記する。V3 が NG（サーバー経路で seed / speed / duration_scale を渡せない）の場合は、それらが指定されたリクエストのみ CLI 経路に残す（F14 参照。黙って無視しない）。
- **方針**:
  - キャラクター同期（`/api/sync_characters`）時に、参照音声を持つ全キャラについて `get_or_create_voice_file()` で `.voice.gguf` を生成する。**生成はバックグラウンドスレッドで行い、HTTP 応答をブロックしない**（`sync_characters` は UI のキャラ編集のたびに呼ばれ、`speech voice` は GPU で最大 120 秒、CPU フォールバックで最大 180 秒かかりうる）。生成完了までは当該キャラは従来の CLI 経路を使う。
  - `synthesize_via_server()` に `seed / speed / duration_scale` 等のリクエストオプションを V3 で確認したキー名で追加する。
  - `SpeechCppEngine.start_server()` のコマンドに `--add-voice spk_<speaker_id>=<voice.gguf>` を全キャラ分付与。
  - 登録ボイス集合（speaker_id → gguf パス）のハッシュが**確定（全 gguf 生成完了）してから**、デバウンス（例: 1〜2 秒）して serve を 1 回再起動する。
  - `synthesize()` は登録済みボイスがあれば `synthesize_via_server(voice="spk_<id>")` を使う。未登録（gguf 生成失敗など）の場合のみ CLI 経路を残す。
  - 再起動にはモデル再ロードで数秒かかる。**再起動中に来たリクエストは起動完了まで待たせる（タイムアウト付き）**。待てない場合は 503 と明確なメッセージを返す。どちらにするかを実装時に決め、本ドキュメントに記録する。
- **変更対象**: `python_backend/speech_cpp_engine.py`（`start_server`, `synthesize`, 新規: ボイス登録管理）、`python_backend/irodori_bridge_server.py`（`/api/sync_characters`, `handle_speech_cpp_voicevox_synthesis`, `handle_speech_cpp_generate`）。
- **受け入れ条件**:
  - 参照音声付きキャラで 2 回目以降の合成が CLI を起動しない（ログで確認）。
  - ステップ0の計測で参照音声ありの総時間が有意に短縮。
  - キャラ追加・参照音声変更後、新しい声で合成される。
  - 同一 seed で同一出力になり、speed / duration_scale が反映される（サーバー経路・CLI 経路とも）。
  - キャラ編集中も `/api/sync_characters` の応答が即時（ボイス生成を待たない）。
- **確認方法**: `python python_backend/test_speech_cpp.py`（必要に応じテスト追加）、ベンチマーク再計測、YMM4 等からの手動 `/synthesis`。

#### 1-b. speech.cpp 選択時に PyTorch を preload しない
- **目的**: speech.cpp 選択時の起動時間短縮と VRAM 競合の解消。
- **未決事項（D1）**: Python 起動時点では選択中バックエンドが分からない（正は localStorage、sync は起動後に届く）。以下のどちらかを選ぶ:
  - **案A（推奨）**: `AppConfig`（`src-tauri/src/python_manager.rs`、`%APPDATA%/irodori-gui/config.json`）に `inference_backend` を追加・永続化し、Rust が起動引数（`--preload` の有無）を決める。ステップ3の「状態の正を Rust へ」の先取りになる。
  - 案B: Python 側で preload を遅延させ、最初の `/api/sync_settings` 受信後にバックエンドを見て判断。
- **追加対応**: `src/App.tsx` の `invoke('preload_model', ...)` を呼ぶ useEffect を `params.inference_backend === 'pytorch'` の場合に限定。
- **任意**: `import torch` を遅延 import 化（影響範囲が広いので、効果計測の上で判断）。
- **受け入れ条件**: speech.cpp 選択状態でアプリ起動 → PyTorch モデルが VRAM にロードされない（ログに "Preloading model" が出ない）。pytorch 選択時は従来通り preload される。

#### 1-c. 既存バグ修正（F11）
- `/speaker_info` の `resource_format=url` 分岐で `encodeURIComponent` → `urllib.parse.quote(str(p), safe="")` に置換。
- 受け入れ条件: `GET /speaker_info?speaker_uuid=...&resource_format=url` で `voice_samples` に URL が入る。

### ステップ2: Axum を 50021 に立て、全リクエストを Python へ素通し（挙動変更ゼロ）
- **目的**: 窓口を Rust に移す足場を作る。
- **方針**:
  - `src-tauri/Cargo.toml` に `axum`（tokio 既存）を追加。`tauri::async_runtime::spawn` で Axum を起動。
  - Python は内部ポート（例: 50030、`127.0.0.1` のみ bind。speech serve の探索範囲と衝突させない、F15）で起動するよう `python_manager.rs` を変更。
  - Axum は fallback ハンドラで全パス・全メソッド・クエリ・ボディ・ヘッダーを Python に転送（`reqwest` で実装可）。レスポンスのステータス / ヘッダー / ボディもそのまま返す。CORS ヘッダーを保持。
  - `mcp_server.py` は `IRODORI_BRIDGE_URL` 既定 50021 のままで動くことを確認。
  - frontend の `http://127.0.0.1:50021` 直書きを 1 箇所（例: `src/utils/backendUrl.ts`）に集約。
  - ポートのクリーンアップ処理（`kill_processes_on_port` 等）が新しいポート構成で正しく動くよう修正。
- **受け入れ条件**: 既存の全機能（UI 生成、履歴、WAV 編集、VOICEVOX API、MCP）が変更前と同一挙動。
- **確認方法**: `python run_tests.py`、`python python_backend/test_backend_api.py`、`python python_backend/test_mcp.py`、YMM4 から手動確認。

### ステップ3: 状態の正を Rust へ移し、VOICEVOX メタ系を Rust 実装
- **目的**: 設定・キャラクターの二重管理と起動直後の同期競合（F8）を解消。
- **方針**:
  - 設定・キャラクターを Rust が永続化（`config.json` 拡張 or 既存 SQLite `history_db.rs` に倣う）。frontend は Tauri コマンドで読み書き。既存 localStorage データは初回起動時に Rust 側へ移行（マイグレーション）し、以後 localStorage は正としない。
  - Rust で実装: `/version`, `/core_versions`, `/is_initialized_speaker`, `/engine_manifest`, `/speakers`, `/singers`, `/presets`, `/speaker_info`, `/audio_query`（`/api/` 付きも）。
  - **ゴールデンテスト**: 移行前に Python の各レスポンスを JSON で記録し、Rust 実装と差分比較するテストを用意（`test_backend_api.py` を土台に）。
- **互換性要件（必ず再現）**:
  - `Access-Control-Allow-Origin/Headers/Methods: *`
  - 未知の speaker_id → 先頭キャラにフォールバック。キャラ 0 件時は現状「参照音声なしで黙って成功」（F8）だが、状態の正を Rust に移せば起動直後の 0 件状態は解消されるため、真に 0 件の場合は明確なエラーを返す方向で D5 として決定する
  - `speaker_uuid` 未設定時は `uuid5(NAMESPACE_DNS, "irodori-spk-{id}")`
  - `/version` は `"0.14.0"`、`default_sampling_rate` 24000
  - `/audio_query` の応答形（`accent_phrases: []`, 各 Scale 既定値, `kana`/`text`, `outputSamplingRate: 24000`）
- **受け入れ条件**: ゴールデンテストが一致。Python 側の `/api/sync_characters` / `/api/sync_settings` は Rust からの内部呼び出しのみになる（PyTorch ワーカー用、ステップ4以降で不要化）。

### ステップ4: speech.cpp 合成を Rust 実装（Python 非経由化）
- **目的**: speech.cpp 選択時の `/synthesis` と `/api/generate` を Rust だけで完結。
- **移植対象**（`speech_cpp_engine.py` から）:
  - `SpeechCppSupervisor`: serve の起動 / 停止 / ヘルスチェック（`/health`, `/v1/models`）/ 空きポート選択 / stdout・stderr の drain（パイプ詰まり防止）/ モデル保存先の指定（`SPEECH_MODEL_DIR` = `models/speech_cpp`）。
  - **既存挙動の移植（出力を変えない）**:
    - ボイス登録と再起動（ステップ1-a のロジック）、voice gguf のハッシュキャッシュ、参照 WAV の 60 秒スライス（`prepare_reference_audio`）。
    - 出力 WAV の保存（UI 生成: `OUTPUT_DIR/irodori_<ts>_speechcpp_cand1.wav`、VOICEVOX: `OUTPUT_DIR/voicevox_synth_speechcpp_<ts>.wav` + `LAST_API_WAV_PATH` へのコピー）、`/api/generate` の応答 JSON 形式。
    - 空テキスト時の既定文（UI 生成: `"こんにちは！音声合成のテストです。"`、VOICEVOX: `"こんにちは"`）。
    - `character_id` / `speaker_id` / `speaker` によるキャラ解決、caption のキャラからの補完。
  - **新規挙動（出力が変わる。移植とは別コミットにし、ユーザー承認を得る）**:
    - 文頭・文末無音パディング（`pad_start_ms` / `pad_end_ms`）の speech.cpp 経路への適用（F13。現状未実装）。
    - VOICEVOX `speedScale` → `duration_scale = 1 / max(0.2, speedScale)`、`volumeScale` の speech.cpp 経路への反映（F13。現状未実装）。
- **ルーティング**: backend = `speech_cpp` なら Rust 内で完結、`pytorch` なら Python ワーカー（:50030 の `/api/generate` 等）に**解決済みパラメータ**で委譲。
- **受け入れ条件**: speech.cpp 選択時、UI 生成と VOICEVOX `/synthesis` の合成が Python を経由せずに成功する（`/api/file` 等の周辺機能はステップ5まで Python に残るため、Python プロセスの停止はステップ5の条件とする）。確認は `src-tauri/src/voicevox.rs` の `real_binary_tests`（`SPEECH_EXE` / `SPEECH_REF_WAV` / `SPEECH_REF_WAV2` を指定して `cargo test -- --ignored`）で行う。「既存挙動の移植」部分の出力 WAV はステップ3以前と同等（長さ・サンプルレート）。「新規挙動」は別途、適用前後の差分を報告する。
- **確認方法**: ベンチマーク、YMM4 手動、Rust 側の単体テスト（`cargo test`）を追加。

### ステップ5: 周辺機能の Rust 移植と Python のワーカー化完了
- **移植対象**:
  - `/api/file` → Tauri `convertFileSrc` + asset protocol（任意パス読み出しの HTTP エンドポイントはセキュリティ上も廃止が望ましい。外部互換で必要なら許可ディレクトリ制限付きで Rust 実装）。
  - `merge_wavs` / `trim_wav` / `normalize_wav` → `hound` crate。
  - `save_text_file` / `batch_export_audio` → Tauri コマンド（`batch_copy_files` 既存）。
  - `system_stats` / `devices` → `commands.rs` の既存 RAM/VRAM 取得を活用。
  - speech.cpp updater（`check_update` / `download_update`）→ `reqwest` + `zip`。ファイルロック回避ロジックを維持。
- **Python ワーカーのライフサイクル**: backend = pytorch 選択時に起動・常駐、speech_cpp へ切替時に停止（モデルロードに数十秒かかるため「リクエスト時オンデマンド起動」は採用しない）。
- **受け入れ条件**: speech.cpp 選択時に Python プロセスが一切存在しない状態で全機能が動作。pytorch 選択時は従来機能がすべて動作。

---

## 5. 技術選定と根拠

| 項目 | 採用 | 根拠 |
|---|---|---|
| HTTP サーバー | **Axum** | tokio / reqwest が既存依存で追加コスト小。非同期のため長時間推論中も `/speakers` 等が詰まらない。`tiny_http` / `rouille` は同期型でスレッドを占有し不向き |
| speech.cpp 呼び出し | **常駐 serve（別プロセス）＋ localhost HTTP** | (1) Vulkan / GGML のクラッシュが UI を巻き込まない (2) DLL はロード中ロックされ `1e7daa4` の更新機構と衝突 (3) localhost ホップは ms オーダーで推論時間に対し誤差 (4) ビルド / ABI 追従コスト回避。FFI はストリーミング等が必要になった時点で再検討 |
| Python ワーカー通信 | **既存 `/api/generate` を内部ポートで再利用** | 新プロトコル（stdio / gRPC）を作らず最小リスク |
| WAV 処理 | `hound` | 純 Rust、16bit PCM の読み書き・連結・トリムに十分 |

---

## 6. 未決事項（実装者またはユーザーが決定し、本ドキュメントに追記すること）

| # | 内容 | 推奨 | 決定ステータス |
|---|---|---|---|
| D1 | Python 起動時のバックエンド判定方法（ステップ1-b） | 案A: `AppConfig` に `inference_backend` を永続化し Rust が起動引数を決定 | **【決定】案A 採用**（Rust の `AppConfig` に保存し、`set_inference_backend` コマンドで同期。speech.cpp 選択時は `--preload` を付与せず起動） |
| D2 | serve 再起動中のリクエスト扱い（待機 or 503） | タイムアウト付き待機（例: 60 秒）、超過で 503 + 明確なメッセージ | **【決定】タイムアウト付き待機（60秒）採用**（再起動完了まで待機し、60秒超過時に 503 と分かりやすいメッセージを返却）。ステップ4の Rust 実装（`SpeechCppSupervisor::ensure_running`）で実装済み。Python 版（ステップ1）はサーバー失敗時に同じボイスのまま CLI で継続する |
| D3 | 状態の永続化先（`config.json` 拡張 or SQLite） | キャラクター数が多くなる想定なら SQLite、そうでなければ `config.json` | **【決定】JSON ファイル**（ステップ3で実装済み）。`%APPDATA%/irodori-gui/characters.json` と `settings.json` を `StateStore`（`src-tauri/src/state_store.rs`）が管理する。キャラクターの未定義フィールド（`lora_adapter` 等）も保持する。frontend は起動時に Rust から読み込み、localStorage とキャラクター単位で統合する（`src/utils/characterStoreMerge.ts`） |
| D4 | `/api/file` を外部互換のために残すか | UI は asset protocol に移行し、HTTP 版は許可ディレクトリ制限付きで残す | **【決定】推奨どおり**（2026-10-14 ユーザー判断）。UI のファイル読み込みは Tauri asset protocol（`getFileUrl` = `convertFileSrc`、scope `**`）。HTTP `/api/file` は Rust 実装で出力フォルダ内のファイルのみ返す（それ以外は 403）。`save_text_file` / `batch_export_audio` は Tauri コマンドに移し HTTP では 410。VOICEVOX 以外の `/api/*` は、`Host` がループバック以外、または `Origin` がアプリ以外なら 403（`src-tauri/src/local_api.rs`）。VOICEVOX ルートは従来どおり全オリジンに公開。Python は内部ワーカーとして起動された場合（`IRODORI_INTERNAL_WORKER=1`）、`Origin` 付き・非ループバック `Host` のリクエストを拒否し、Rust は転送時に `Origin` / `Referer` を除去する。`/speaker_info?resource_format=url` の URL は `/speaker_voice_sample`（登録済み参照音声のみ）と `/speaker_image` に変更 |
| D5 | キャラクター 0 件 / 該当なし時の VOICEVOX 合成の挙動（現状: 参照音声なしで黙って成功、F8） | 0 件時は明確なエラー、該当なし時は先頭キャラへフォールバック（現行互換） | **【決定】推奨どおり**（2026-10-14 ユーザー判断）。0 件時は両バックエンドとも `/synthesis` が 400 と `{"status":"error","error":...}` を返し、Python へは転送しない。該当なし時は先頭キャラへフォールバック（`synthesis_handler`） |
| D6 | speech.cpp 経路への無音パディング・speedScale/volumeScale 反映（F13）を導入するか | 導入する。ただし移植とは別コミットにして差分を明示 | **【決定】導入する**（2026-10-14 ユーザー判断）。`/api/generate` は `pad_start_ms`/`pad_end_ms` をリクエスト → 設定 → 既定値 50/150 の順で適用、VOICEVOX `/synthesis` は設定の値と `volumeScale`（乗算後クリップ）を適用し、`speedScale` は `duration_scale = 1 / max(0.2, speedScale)` に換算（`speed` には渡さない）。出力は PCM16 モノラル。`pre`/`postPhonemeLength` は PyTorch 版同様に未使用。**残る差異**: speech.cpp の `/synthesis` は 48kHz のまま返す（PyTorch 版は `outputSamplingRate`、既定 24kHz に変換する）。実測: 既定値で出力が +0.200 秒（48kHz で 9,600 サンプル）長くなる |
| D7 | PyTorch 選択中もボイス（`.voice.gguf`）を事前コンパイルしておくか | — | **【決定】しない**（2026-10-14 ユーザー判断）。ボイス同期は `inference_backend == "speech_cpp"` のときだけ実行し、speech.cpp への切替時・モデル変更時に開始する。`register_voices` は起動中の serve だけを再起動し、停止中なら次回起動時に登録ボイスを付与する |

---

## 7. 実装エージェントへの作業指示

1. 着手前に作業ツリーの未コミット変更の扱いをユーザーに確認すること（勝手にコミット・破棄しない）。
2. **ステップ0 → 1 の順に着手**し、ステップ1-a の前に必ず V1 と V3 を検証する。検証結果（成功 / 失敗、実際のリクエスト JSON 形式）を §1.2 に追記する。
3. 推測（§1.2）を事実として扱わない。検証したら「検証済み」に移す。
4. 各ステップは別ブランチ / 別コミットで行い、コミットメッセージは既存の慣例（`fix:` / `feat:` + 日本語説明）に合わせる。
5. 各ステップ完了時に §4 の受け入れ条件と確認方法をすべて実行し、結果（失敗含む）をそのまま報告する。
6. §3 の制約に抵触しそうな場合は実装を止めてユーザーに相談する。
7. 機能対応表（`docs/inference_backends.md`）は V4 の検証後に更新する。
