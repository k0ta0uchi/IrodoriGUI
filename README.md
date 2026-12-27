# 🎨 IrodoriGUI (Irodori-TTS Studio)

<div align="center">

**Ultra-Fast Native Desktop Studio & VOICEVOX-Compatible Engine for [Irodori-TTS](https://github.com/Aratako/Irodori-TTS), Powered by [speech.cpp](https://github.com/nyosegawa/speech.cpp)**

[English](#-english) | [日本語](#-日本語)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=flat-square)](LICENSE)
[![Version: v0.2.3](https://img.shields.io/badge/Release-v0.2.3-00f5d4.svg?style=flat-square)](https://github.com/k0ta0uchi/IrodoriGUI/releases/tag/v0.2.3)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-blue.svg?style=flat-square&logo=tauri)](https://tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-Native%20Backend-orange.svg?style=flat-square&logo=rust)](https://www.rust-lang.org/)
[![React 18](https://img.shields.io/badge/React-18-61dafb.svg?style=flat-square&logo=react)](https://reactjs.org/)
[![speech.cpp](https://img.shields.io/badge/Engine-speech.cpp%20v0.16.0-blueviolet.svg?style=flat-square)](https://github.com/nyosegawa/speech.cpp)
[![VOICEVOX API](https://img.shields.io/badge/VOICEVOX%20API-Port%2050021-purple.svg?style=flat-square)](http://127.0.0.1:50021)

</div>

---

## 🌐 English

### Overview
**IrodoriGUI** is a modern, zero-Python desktop GUI studio and local VOICEVOX-compatible TTS server built for **[Irodori-TTS](https://github.com/Aratako/Irodori-TTS)** (created by Chihiro Arata).

Since **v0.2.0 / v0.2.1**, the application runs **entirely on Rust + [`speech.cpp`](https://github.com/nyosegawa/speech.cpp)** (Vulkan GPU / CPU GGUF inference). **No Python environment, PyTorch, or original Irodori-TTS repository installation is required.** Both the `speech.cpp` binary and GGUF models can be downloaded automatically.

It also embeds a **VOICEVOX Engine-compatible HTTP API server (`http://127.0.0.1:50021`)**, enabling seamless integration with streaming and video-editing tools such as **OneCome (わんコメ)**, **Yukkuri Movie Maker 4 (YMM4)**, and **AivisSpeech**, plus a native **MCP server (`irodori_mcp.exe`)** for AI agents.

---

### ✨ Key Features

- 🚀 **Zero-Python Native Runtime (`Rust` + `speech.cpp` Vulkan / CPU)**:
  - Runs standalone with just `speech.cpp` (`speech.exe` / `speech.dll`), which can be fetched and updated in one click from the in-app Settings view.
  - Selecting any catalog model automatically downloads and SHA-256 verifies the GGUF weights from Hugging Face into `%LOCALAPPDATA%\speech.cpp\models\`.
- ⚡ **High-Speed Inference Optimizations (`v0.2.1`)**:
  - **Eager Start**: Automatically launches `speech serve` in the background at app startup (eliminating first-synthesis wait time) and safely restarts when switching models.
  - **Automatic Reference Audio Optimization**: Trims leading silence and caps reference recordings to **8 seconds** by default (configurable 3–60s) before compiling `.voice.gguf` caches for faster TTFA and higher RTFx.
  - **Quantized Models & 2–4 Step Tuning**: Full support for `irodori-tts-v5-mf` in `Q8_0`, `Q6_K`, `Q5_K`, and `Q4_K` with adjustable 2–4 MeanFlow steps right from the GUI.
  - **Ultra-Short Utterance Fallback**: Preemptively sets a safe `0.6s` fixed length for 1–4 spoken-character inputs (avoiding HTTP 400 round-trips) and automatically retries any `< 0.5s` `out_of_range` errors.
- 🎭 **Irodori-TTS v5 & Studio Script Editing**:
  - **v5 Tag Protection**: Supports `[gentle, reassuring]`, `[pause]`, `<soft>...</soft>`, `<whisper>...</whisper>`, `<emphasis>...</emphasis>`, etc. Pasting (`Ctrl+V`) tagged lines preserves scopes and avoids splitting tags into separate segments.
  - **Continuing Speech & Voice Caption**: Supports v5 `original_audio` / `original_text` continuation, paragraph-level synthesis (up to 60s), and `voice_caption` (on `irodori-tts-v5`).
  - **Instant Batch Stop**: Stopping batch synthesis immediately halts both remaining generation and queued/playing audio.
  - **Master Playback Volume Bar**: Footer slider (0–100%) with mute toggle controlling auto-preview, sequential playback, and per-line players in real time.
  - **Dictionary, Batch Export & History**: Pronunciation dictionary, numbered/merged WAV export, and SQLite generation history.
- 🎙️ **VOICEVOX Engine-Compatible API (Port `50021`)**:
  - Supports `/speakers`, `/speaker_info`, `/audio_query`, `/synthesis`, `/version`, `/presets`, `/is_initialized_speaker`, and `/api/*` endpoints.
  - Outputs strict **16-bit Signed Integer PCM RIFF WAV** for full compatibility with OneCome and YMM4.
- 🤖 **Included Rust CLI Tools**:
  - **`irodori_mcp.exe`**: Native Model Context Protocol (MCP) server for controlling IrodoriGUI from AI assistants.
  - **`irodori_bench.exe`**: Native benchmark CLI measuring latency, RTF, throughput, and RAM/VRAM usage, exporting JSON/CSV/HTML reports.

---

### 🧠 Supported Models

| Catalog ID | Model / Quantization | Steps | Key Capabilities |
|---|---|---:|---|
| `irodori-tts-v5-mf` | Irodori-TTS v5 Small MF (`Q8_0`, 1.65 GB) | 2–4 (default 4) | Fastest v5, tags, continuing speech, up to 60s |
| `irodori-tts-v5-mf:q6_k` | Irodori-TTS v5 Small MF (`Q6_K`, 1.39 GB) | 2–4 (default 4) | Lightweight v5-MF |
| `irodori-tts-v5-mf:q5_k` | Irodori-TTS v5 Small MF (`Q5_K`, 1.24 GB) | 2–4 (default 4) | Fast & compact v5-MF |
| `irodori-tts-v5-mf:q4_k` | Irodori-TTS v5 Small MF (`Q4_K`, 1.11 GB) | 2–4 (default 4) | Lowest VRAM & fastest v5-MF |
| `irodori-tts-v5` | Irodori-TTS v5 Small (`Q8_0`, 1.66 GB) | 40 (CFG) | Highest v5 quality, tags, `voice_caption`, continuing speech |
| `irodori-tts-mf` | Irodori-TTS v4.1 Small MF (`F16`, 1.92 GB) | 4 (fixed) | Fast v4.1 MeanFlow |
| `irodori-tts` | Irodori-TTS v4.1 Small (`F16`, 1.91 GB) | 16 (CFG) | Standard v4.1 with CFG tuning |
| `irodori-tts-large` | Irodori-TTS v4 Large (`Q8_0`, 3.88 GB) | 16 (CFG) | High-capacity v4 model (custom / catalog) |
| Custom | Any `NAME[:type]` or local `.gguf` path | Auto | Direct custom GGUF loading |

---

### 🏗️ Architecture

```mermaid
graph TD
    Client["OneCome / YMM4 / MCP Client"] -->|"HTTP /synthesis or /api/*"| AxumServer
    Frontend["Tauri v2 Frontend (React 18 + TS)"] -->|"Tauri IPC"| RustCore["Rust Backend (src-tauri)"]
    RustCore --> AxumServer["Axum API Server (Port 50021)"]
    RustCore -->|"Eager Start / Voice Sync"| Supervisor["SpeechCppSupervisor"]
    Supervisor -->|"HTTP /v1/audio/speech (Port 50022)"| SpeechServe["speech.cpp (speech serve · Vulkan/CPU)"]
    Supervisor -->|"Compile .voice.gguf (8s Opt)"| SpeechCLI["speech.cpp (speech voice)"]
```

---

### 🚀 Quick Start

#### For Users (Windows 10 / 11 64-bit)
1. Download the latest installer (`IrodoriGUI_0.2.3_x64-setup.exe` or `.msi`) or standalone binary from **[GitHub Releases](https://github.com/k0ta0uchi/IrodoriGUI/releases)**.
2. Launch **IrodoriGUI**.
3. Open **Settings** and click **Check / Download Update** for `speech.cpp` if `speech.exe` is not yet installed.
4. Choose your preferred model (e.g. `irodori-tts-v5-mf` or `:q4_k`) — GGUF weights download automatically on first use.

#### For Developers
- **Prerequisites**: Windows 10/11 (64-bit), Node.js v18+, Rust 1.75+, Vulkan-capable GPU recommended (CPU mode also supported).

```bash
git clone https://github.com/k0ta0uchi/IrodoriGUI.git
cd IrodoriGUI

# Install frontend dependencies
npm install

# Run in development mode
npm run tauri dev

# Run all tests (Vitest + Cargo)
npm run test:all

# Build production executables & installers
npm run tauri build
```

---

### 📄 License & Acknowledgments

- **IrodoriGUI**: [MIT License](LICENSE) (Copyright (c) 2026 k0ta0uchi)
- **Irodori-TTS**: [MIT License](https://github.com/Aratako/Irodori-TTS/blob/main/LICENSE) (Copyright (c) 2026 Chihiro Arata)
- **speech.cpp**: [MIT License](https://github.com/nyosegawa/speech.cpp) (by nyosegawa)

Special thanks to [Chihiro Arata (@Aratako)](https://github.com/Aratako) for creating [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) and [nyosegawa](https://github.com/nyosegawa) for [speech.cpp](https://github.com/nyosegawa/speech.cpp)!

---

## 🗾 日本語

### 概要
**IrodoriGUI** は、新田智大（Chihiro Arata）氏が開発した日本語音声合成モデル **[Irodori-TTS](https://github.com/Aratako/Irodori-TTS)** のための、完全ネイティブ構成・超高速デスクトップスタジオ＆ローカル音声合成サーバーです。

**v0.2.0 / v0.2.1** 以降は **Rust + [`speech.cpp`](https://github.com/nyosegawa/speech.cpp)**（Vulkan GPU / CPU 推論）だけで完結して動作するため、**Python 環境や PyTorch、元の Irodori-TTS リポジトリの導入は一切不要** です。`speech.cpp` バイナリもモデル（GGUF）もアプリから自動取得できます。

さらに **VOICEVOX Engine 互換 API サーバー（ポート `50021`）** を内蔵しており、**わんコメ (OneCome)** や **ゆっくりMovieMaker4 (YMM4)** などの外部ツールから音声エンジンとして直接利用できるほか、AI エージェント向けの **Rust 製 MCP サーバー (`irodori_mcp.exe`)** も同梱しています。

---

### ✨ 主な機能

- 🚀 **Python / PyTorch 不要の完全ネイティブ動作 (`Rust` + `speech.cpp`)**:
  - `speech.cpp`（`speech.exe` / `speech.dll`）のみで動作し、バイナリ自体も設定画面からワンクリックで自動ダウンロード・アップデートできます。
  - カタログからモデルを選ぶだけで、初回起動／合成時に Hugging Face から GGUF モデルが自動ダウンロード＆SHA-256 検証され、`%LOCALAPPDATA%\speech.cpp\models\` にキャッシュされます。
- ⚡ **Irodori-TTS v5-Small-MF 対応 & 推論高速化 (`v0.2.1`)**:
  - **Eager Start（事前起動）**: アプリ起動時にバックグラウンドで `speech serve` を事前起動し、初回生成時のロード待ちを解消。モデル切替時も安全に自動再起動します。
  - **参照音声長の自動最適化**: 参照音声の先頭無音をスキップし、既定 **8 秒**（3〜60秒で調整可能）に自動トリミングして `.voice.gguf` をキャッシュすることで、TTFA と RTFx を最適化します。
  - **軽量量子化モデル & 2〜4 ステップ調整**: `irodori-tts-v5-mf` の `Q8_0` に加え `Q6_K` / `Q5_K` / `Q4_K` を選択でき、GUI 上で推論ステップ数（2〜4 ステップ）や各種 CFG / Sway スライダーを調整できます。
  - **極短文フォールバック最適化**: 1〜4 文字の極短文は事前に `0.6s` 固定長で送信して HTTP 400 往復を回避し、その他の `< 0.5s` エラーも自動で固定長リトライします。
- 🎭 **Irodori-TTS v5 表現 & 台本スタジオ機能**:
  - **v5 タグ保護**: `[gentle, reassuring]`・`[pause]` などの自由タグや `<soft>...</soft>`・`<whisper>...</whisper>` などのスコープタグに対応。`Ctrl+V` で入力欄に直接貼り付けてもタグだけ分離されたり途中で分割されたりしません。
  - **継続発話・声質説明・段落一括合成**: v5 系の継続発話（Continuing speech）、最大 60 秒までの段落一括生成、`voice_caption`（`irodori-tts-v5`）に対応。
  - **一括生成の即時停止**: 「生成と再生を停止」ボタン（または自動再生停止ボタン）で、一括生成ループと音声再生を両方即座に停止します。
  - **マスター再生音量調整バー**: フッターにミュート切替付きの音量スライダー（0〜100%）を搭載し、自動再生・順番に再生・各行プレイヤーの音量をリアルタイムに調整できます。
  - **読み替え辞書・一括書き出し・履歴管理**: 単語読み替え辞書、連番 WAV / 結合 WAV 書き出し、SQLite による生成履歴保存に対応。
- 🎙️ **VOICEVOX Engine 互換 API（ポート `50021`）**:
  - `/speakers`, `/speaker_info`, `/audio_query`, `/synthesis`, `/version`, `/presets`, `/is_initialized_speaker` 等に対応。
  - 厳格な **16-bit 符号付き整数 PCM RIFF WAV** を出力し、配信ツールや動画編集ソフトで確実に再生できます。
- 🤖 **付属 Rust CLI ツール**:
  - **`irodori_mcp.exe`**: Claude Desktop や各種 AI クライアントから IrodoriGUI を操作できるネイティブ MCP サーバー。
  - **`irodori_bench.exe`**: レイテンシ・RTF・スループット・RAM/VRAM 使用量を計測し JSON / CSV / HTML レポートを出力するベンチマーク CLI。

---

### 🧠 対応モデル一覧

| モデル指定 ID | モデル / 量子化 | ステップ数 | 特徴 |
|---|---|---:|---|
| `irodori-tts-v5-mf` | Irodori-TTS v5 Small MF (`Q8_0`, 1.65 GB) | 2〜4（既定 4） | v5 標準高速版・タグ/継続発話/最大60秒対応 |
| `irodori-tts-v5-mf:q6_k` | Irodori-TTS v5 Small MF (`Q6_K`, 1.39 GB) | 2〜4（既定 4） | 軽量バランス型 v5-MF |
| `irodori-tts-v5-mf:q5_k` | Irodori-TTS v5 Small MF (`Q5_K`, 1.24 GB) | 2〜4（既定 4） | 高速・省メモリ型 v5-MF |
| `irodori-tts-v5-mf:q4_k` | Irodori-TTS v5 Small MF (`Q4_K`, 1.11 GB) | 2〜4（既定 4） | 最軽量・省 VRAM 型 v5-MF |
| `irodori-tts-v5` | Irodori-TTS v5 Small (`Q8_0`, 1.66 GB) | 40 (CFG あり) | v5 最高品質・タグ/`voice_caption`/継続発話対応 |
| `irodori-tts-mf` | Irodori-TTS v4.1 Small MF (`F16`, 1.92 GB) | 4（固定） | v4.1 高速 MeanFlow 版 |
| `irodori-tts` | Irodori-TTS v4.1 Small (`F16`, 1.91 GB) | 16 (CFG あり) | v4.1 通常版（CFG 調整可） |
| `irodori-tts-large` | Irodori-TTS v4 Large (`Q8_0`, 3.88 GB) | 16 (CFG あり) | v4 大規模モデル（カスタム欄等から指定） |
| カスタム指定 | 任意の `NAME[:type]` または `.gguf` パス | 自動判定 | ローカル GGUF ファイルの直接読み込み |

---

### 🚀 クイックスタート

#### 一般ユーザー向け（Windows 10 / 11 64-bit）
1. **[GitHub Releases](https://github.com/k0ta0uchi/IrodoriGUI/releases)** からインストーラー（`IrodoriGUI_0.2.3_x64-setup.exe` / `.msi`）または実行ファイルをダウンロードします。
2. **IrodoriGUI** を起動します。
3. `speech.exe` が未導入の場合は、**設定** タブの「アップデート確認 / ダウンロード」から `speech.cpp` を取得します。
4. 使いたいモデル（例: `irodori-tts-v5-mf` や `:q4_k`）を選択して音声合成を実行すると、初回のみモデルが自動ダウンロードされます。

#### 開発者向け（ソースからビルド・テスト）
- **必要要件**: Windows 10 / 11 (64-bit)、Node.js v18 以上、Rust 1.75 以上（Vulkan 対応 GPU 推奨、CPU モードも動作可）

```bash
git clone https://github.com/k0ta0uchi/IrodoriGUI.git
cd IrodoriGUI

# フロントエンド依存関係のインストール
npm install

# 開発モードで起動
npm run tauri dev

# 全テスト実行 (Vitest + Cargo)
npm run test:all

# プロダクションビルド（exe / インストーラー生成）
npm run tauri build
```

---

### 📡 VOICEVOX API 連携設定例 (わんコメ / OneCome)

1. IrodoriGUI を起動します（ポート `50021` で自動待受）。
2. わんコメの「設定」→「音声」を開きます。
3. 音声エンジンに **「VOICEVOX」** を選択し、アドレスに `http://127.0.0.1:50021` を指定します。
4. 登録したキャラクターを選択すると、配信コメントがリアルタイムに Irodori-TTS の声で読み上げられます。

---

### 📄 ライセンス & 謝辞

- **IrodoriGUI**: [MIT License](LICENSE) (Copyright (c) 2026 k0ta0uchi)
- **Irodori-TTS**: [MIT License](https://github.com/Aratako/Irodori-TTS/blob/main/LICENSE) (Copyright (c) 2026 Chihiro Arata)
- **speech.cpp**: [MIT License](https://github.com/nyosegawa/speech.cpp) (by nyosegawa)

素晴らしい音声合成モデル [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) を開発・公開された新田智大（[Chihiro Arata / @Aratako](https://github.com/Aratako)）氏、および高速な C++/Vulkan 推論エンジン [speech.cpp](https://github.com/nyosegawa/speech.cpp) を開発された [nyosegawa](https://github.com/nyosegawa) 氏に深く感謝申し上げます。
