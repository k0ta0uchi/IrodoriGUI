# 🎨 IrodoriGUI (Irodori-TTS Studio)

<div align="center">

**Ultra High-Speed, Premium Desktop Studio & Multi-Threaded VOICEVOX Compatible Engine for [Irodori-TTS](https://github.com/Aratako/Irodori-TTS)**

[English](#-english) | [日本語](#-日本語)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=flat-square)](LICENSE)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-blue.svg?style=flat-square&logo=tauri)](https://tauri.app/)
[![React 18](https://img.shields.io/badge/React-18-61dafb.svg?style=flat-square&logo=react)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-3178c6.svg?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![PyTorch](https://img.shields.io/badge/PyTorch-2.0+-ee4c2c.svg?style=flat-square&logo=pytorch)](https://pytorch.org/)
[![VOICEVOX API](https://img.shields.io/badge/VOICEVOX%20API-Port%2050021-purple.svg?style=flat-square)](http://127.0.0.1:50021)

</div>

---

## 🌐 English

### Overview
**IrodoriGUI** is a modern, ultra-fast desktop GUI application and multi-threaded background inference server designed for **[Irodori-TTS](https://github.com/Aratako/Irodori-TTS)** (Japanese Zero-Shot / Text-to-Speech RFDiT model created by Chihiro Arata).

It combines a rich, dark-themed **Tauri v2 + React 18** frontend with a high-performance **Rust & Python bridge backend**. It also features a fully compliant **VOICEVOX Engine API server (Port 50021)**, allowing direct integration with live streaming tools like **OneCome (わんコメ)**, **Yukkuri Movie Maker 4 (YMM4)**, and **AivisSpeech**.

---

### ✨ Key Features

- ⚡ **ConvRot (W8A8 INT8) Tensor Core Acceleration**:
  - Outlier-flattening Hadamard rotation matrix transformation ($X_{rot} = X \cdot H, W_{rot} = W \cdot H^T$) coupled with PyTorch `torch._int_mm` INT8 Tensor Core matrix multiplication.
  - Generates speech in **~0.8s** with **72.7% reduced model weight size** while maintaining near-lossless floating-point quality (>99.98% cosine similarity).
- 🔄 **Dual Inference Backends (PyTorch & speech.cpp)**:
  - Toggle seamlessly between the standard PyTorch backend (supporting LoRA, ConvRot INT8, TeaCache, and speaker embeddings) and the native **[speech.cpp](https://github.com/nyosegawa/speech.cpp)** engine (C++ / Vulkan GGUF ultra-fast inference).
  - Automatically preserves parameter states and disables unsupported features with capability tooltips.
- ⏱️ **A/B Benchmark & Listening Comparison Suite**:
  - Built-in benchmark tool (`tools/benchmark_backend.py`) to record TTFT, total elapsed time, RTF, RAM/VRAM, and export audio files for listening evaluations.
- 🍵 **TeaCache Acceleration**:
  - Integrated Timestep Embedding Aware Cache for Diffusion Transformers, eliminating redundant compute in later sampling steps with zero quality degradation.
- 🛡️ **Zero-Memory-Leak Architecture**:
  - Complete `torch.inference_mode()` encapsulation with pre-transposed zero-fragmentation contiguous GPU buffers and instant tensor purging after every synthesis.
  - Long streaming sessions maintain **flat VRAM usage (~1.27 GB)** with zero memory growth.
- 🎙️ **Full VOICEVOX Engine API Compatibility (Port `50021`)**:
  - Out-of-the-box support for `/speakers`, `/speaker_info`, `/audio_query`, `/synthesis`, `/version`, `/presets`, and `/is_initialized_speaker`.
  - Outputs strict **16-bit Signed Integer PCM RIFF WAV format (Mono, 24kHz / 48kHz)** for 100% compatibility with OneCome, Electron, and video editing suites.
- 🎭 **Voice Design & Character Management**:
  - Easily manage reference audio prompts, speaker embeddings (`.safetensors`), and LoRA adapters with customizable presets.
- 📊 **Real-time System Stats**:
  - Live RAM and NVIDIA GPU VRAM monitor gauges with auto-refreshing polling.
- 🚀 **Zero-Flash Startup Experience**:
  - Native instant dark-themed splash screen eliminating white flashes on application launch.

---

### 🏗️ Architecture

```mermaid
graph TD
    Client["OneCome / YMM4 / Stream Tool"] -->|"HTTP /synthesis (Port 50021)"| BridgeServer
    Frontend["Tauri v2 Frontend (React 18 + TS)"] -->|"Tauri IPC Command"| RustBackend["Rust Core (src-tauri)"]
    RustBackend -->|"HTTP /api/generate"| BridgeServer["Python Bridge Server (Port 50021)"]
    BridgeServer -->|"Zero-Leak Inference"| Engine["Irodori-TTS Engine"]
    Engine -->|"W8A8 Tensor Core"| ConvRot["ConvRot Int8 Linear Layer"]
    Engine -->|"Semantic Codec"| DACVAE["Semantic-DACVAE 32dim (48kHz)"]
```

---

### 📦 Prerequisites

- **OS**: Windows 10 / 11 (64-bit)
- **GPU**: NVIDIA GPU with CUDA support (RTX 20/30/40 series recommended)
- **Node.js**: v18.0.0 or higher
- **Rust**: 1.75.0 or higher (`rustup`)
- **Irodori-TTS Repository**: Cloned with Python 3.10/3.11 virtual environment configured (e.g. at `J:\Irodori-TTS`)

---

### 🚀 Getting Started

#### 1. Clone & Install Dependencies

```bash
git clone https://github.com/k0ta0uchi/IrodoriGUI.git
cd IrodoriGUI

# Install frontend dependencies
npm install
```

#### 2. Run in Development Mode

```bash
npm run tauri dev
```

#### 3. Build Production Executable

```bash
npm run tauri build
```
The standalone installer and `.exe` will be generated in `src-tauri/target/release/`.

---

### 🛠️ Standalone Model Converter (`convert_to_convrot.py`)

Convert any standard `Irodori-TTS-v4-*.safetensors` model to ConvRot INT8 format:

```bash
python tools/convert_to_convrot.py "path/to/Irodori-TTS-v4-Small.safetensors" -o "models/Irodori-TTS-v4-Small-int8-convrot.safetensors"
```

---

### 📄 License & Acknowledgments

- **IrodoriGUI**: [MIT License](LICENSE) (Copyright (c) 2026 k0ta0uchi)
- **Irodori-TTS**: [MIT License](https://github.com/Aratako/Irodori-TTS/blob/main/LICENSE) (Copyright (c) 2026 Chihiro Arata)
- **Model Weights**: Please refer to the [Irodori-TTS-v4-Small Model Card](https://huggingface.co/Aratako/Irodori-TTS-v4-Small) for model licensing terms.

Special thanks to [Chihiro Arata (@Aratako)](https://github.com/Aratako) for creating the wonderful [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) model!

---

## 🗾 日本語

### 概要
**IrodoriGUI** は、新田智大（Chihiro Arata）氏が開発した日本語Zero-Shot音声合成モデル **[Irodori-TTS](https://github.com/Aratako/Irodori-TTS)** のための最新鋭・超高速デスクトップGUIスタジオ＆マルチスレッド推論サーバーです。

洗練されたダークテーマの **Tauri v2 + React 18** フロントエンドと、堅牢な **Rust & Python ブリッジバックエンド** で構成されています。さらに、**VOICEVOX Engine 互換 API サーバー（ポート 50021）** を内蔵しており、**わんコメ (OneCome)** や **ゆっくりMovieMaker4 (YMM4)**、**AivisSpeech** などの配信・動画制作ツールから直接音声合成エンジンとして呼び出すことができます。

---

### ✨ 主な機能

- ⚡ **ConvRot (W8A8 INT8) Tensor Core 爆速推論**:
  - アダマール回転変換（Hadamard Matrix Rotation）により活性値の外れ値ピークを均一化し、PyTorch の `torch._int_mm` INT8 Tensor Core 演算を活用。
  - 浮動小数点同等の音質（コサイン類似度 >99.98%）を維持したまま、**モデルサイズを 72.7% 削減 (173 MB)** し、**約0.8秒での超高速合成** を実現。
- 🔄 **PyTorch / speech.cpp 推論バックエンド切り替え**:
  - 設定画面から公式 **PyTorch**（LoRA・ConvRot INT8・TeaCache・話者埋め込み対応）と、**[speech.cpp](https://github.com/nyosegawa/speech.cpp)**（C++ / Vulkan ネイティブ GGUF 推論エンジン）を即時切り替え可能。
  - speech.cpp 選択中は未対応機能が無効化されますが、設定値は完全に保持され、PyTorch に戻せば即座に復元されます。
- ⏱️ **A/B 比較ベンチマークツール**:
  - 同一テキスト・同一参照音声条件で両バックエンドを測定し、TTFT・総時間・RTF・RAM/VRAM 使用量を JSON/CSV 保存。生成された音声を直接聴き比べ可能です（[詳細ドキュメント](docs/inference_backends.md)）。
- 🍵 **TeaCache 高速化**:
  - Diffusion Transformer の時系列特徴量の差分を検知し、後半の不要なステップ計算をスキップして品質を落とさずに推論速度をブースト。
- 🛡️ **ゼロ・メモリリーク設計**:
  - `torch.inference_mode()` での完全カプセル化と、事前転置済み GPU 固定バッファ、推論完了直後の自動 VRAM パージ（ガベージコレクション）を実装。
  - 長時間の配信や連続読み上げでも **VRAM 使用量が約 1.27 GB のまま一定（リーク 0MB）** で安定稼働。
- 🎙️ **VOICEVOX Engine 互換 API（ポート 50021）**:
  - `/speakers`, `/speaker_info`, `/audio_query`, `/synthesis` などの主要エンドポイントに完全対応。
  - 音声は厳格な **16-bit 符号付き整数 PCM RIFF WAV 形式 (Mono, 24kHz / 48kHz)** で出力され、Electron や各種動画編集ソフトで 100% 確実に再生可能。
- 🎭 **ボイスデザイン & キャラクター管理**:
  - 参照音声（Prompt WAV）、話者埋め込み（Speaker Embedding）、LoRA アダプターをキャラクターごとにプリセット保存・切り替え可能。
- 📊 **リアルタイム・システムリソースモニター**:
  - RAM および NVIDIA GPU VRAM の使用量・空き容量・使用率をリアルタイムにゲージ表示。
- 🚀 **白画面ゼロの即時ダークスプラッシュ起動**:
  - 起動時の白飛び（White Flash）を完全排除したネイティブ CSS スプラッシュスクリーンを搭載。

---

### 🏗️ アーキテクチャ構成

- **Frontend**: Tauri v2, React 18, TypeScript, Vite, Vanilla CSS (Dark Glassmorphism)
- **Desktop Runtime**: Rust (tauri core, reqwest, nvml-wrapper, rusqlite)
- **Python Server**: Multi-threaded HTTP Server, PyTorch, Torchaudio, Safetensors
- **Optimization**: ConvRot W8A8 Tensor Core GEMM, Fast Hadamard Transform, TeaCache

---

### 📦 必要要件

- **OS**: Windows 10 / 11 (64-bit)
- **GPU**: NVIDIA GPU（CUDA 対応、RTX 20/30/40 シリーズ推奨）
- **Node.js**: v18.0.0 以上
- **Rust**: 1.75.0 以上 (`rustup`)
- **Irodori-TTS 本体**: Python 3.10/3.11 仮想環境がセットアップされたフォルダ（例: `J:\Irodori-TTS`）

---

### 🚀 セットアップと実行

#### 1. 依存関係のインストール

```bash
git clone https://github.com/k0ta0uchi/IrodoriGUI.git
cd IrodoriGUI

# フロントエンド依存関係のインストール
npm install
```

#### 2. 開発モードでの起動

```bash
npm run tauri dev
```

#### 3. プロダクションビルド（インストーラー生成）

```bash
npm run tauri build
```
ビルド完了後、`src-tauri/target/release/` にスタンドアロン実行ファイル（`.exe`）およびインストーラーが生成されます。

---

### 🛠️ モデル変換ツール (`convert_to_convrot.py`)

通常の `Irodori-TTS-v4-*.safetensors` を ConvRot INT8 形式に変換するには以下のコマンドを実行します：

```bash
python tools/convert_to_convrot.py "path/to/Irodori-TTS-v4-Small.safetensors" -o "models/Irodori-TTS-v4-Small-int8-convrot.safetensors"
```

---

### 📡 VOICEVOX API 連携設定例 (わんコメ / OneCome)

1. IrodoriGUI を起動します（ポート `50021` で自動起動）。
2. わんコメの「設定」→「音声」を開きます。
3. 音声エンジンに **「VOICEVOX」** を選択し、アドレスに `http://127.0.0.1:50021` を指定します。
4. キャラクター一覧から設定した話者を選択すると、配信コメントがリアルタイムに Irodori-TTS の高品質な声で読み上げられます。

---

### 📄 ライセンス & 謝辞

- **IrodoriGUI**: [MIT License](LICENSE) (Copyright (c) 2026 k0ta0uchi)
- **Irodori-TTS**: [MIT License](https://github.com/Aratako/Irodori-TTS/blob/main/LICENSE) (Copyright (c) 2026 Chihiro Arata)
- **モデル重み**: モデルライセンスについては [HuggingFace Irodori-TTS-v4-Small モデルカード](https://huggingface.co/Aratako/Irodori-TTS-v4-Small) をご参照ください。

素晴らしい音声合成モデル [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) を開発・公開された新田智大（[Chihiro Arata / @Aratako](https://github.com/Aratako)）氏に深く感謝申し上げます。
