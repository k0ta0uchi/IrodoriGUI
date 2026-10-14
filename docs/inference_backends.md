# Irodori-TTS 推論バックエンド切り替え & ベンチマークガイド

IrodoriGUI では、公式の **PyTorch バックエンド** に加え、C++ / Vulkan ネイティブ推論エンジンである **speech.cpp** をサポートしています。  
設定画面からワンクリックで切り替えることができ、用途やマシン環境に応じた最適な推論環境を選択できます。

---

## 1. 推論バックエンドの概要

| バックエンド | 概要 | 特徴・メリット |
| :--- | :--- | :--- |
| **PyTorch**<br>*(既定 / 標準)* | Python + PyTorch + CUDA による公式フル機能バックエンド | - **全機能サポート**: LoRA アダプター、TeaCache 高速化、ConvRot INT8 量子化、話者埋め込みベクトルに完全対応<br>- **高音質・精密制御**: 細密な CFG ガイダンスや sway 制御 |
| **speech.cpp**<br>*(高速推論)* | C++ / Vulkan / CPU による軽量・超高速ネイティブエンジン | - **超高速・低遅延**: プロセス常駐サーバー（OpenAI API互換）により瞬時に合成開始<br>- **低メモリ・Vulkan GPU**: 軽量な GGUF 量子化モデルで動作 |

---

## 2. 機能対応表 (Capability Matrix)

IrodoriGUI はバックエンド境界および UI 上で共通の Capability マトリクスを管理しています。  
**speech.cpp 選択中は未対応機能の UI が無効化されますが、設定値はそのまま保持され、PyTorch に戻した際に即座に復元されます。**

| 機能・パラメータ | PyTorch | speech.cpp | 備考・speech.cpp での動作 |
| :--- | :---: | :---: | :--- |
| **基本音声合成 (Text-to-Speech)** | ○ | ○ | 完全互換 |
| **参照音声クローン (WAV)** | ○ | ○ | `--add-voice` による音声クローニングに対応 |
| **指示プロンプト / キャプション** | ○ | ○ | `--instructions` による声質・感情指示に対応 |
| **話者埋め込みベクトル (.safetensors)** | ○ | × | speech.cpp では WAV 参照音声を使用（値は保持） |
| **LoRA アダプター動的適用** | ○ | × | speech.cpp は現在 LoRA 未対応（値は保持） |
| **ConvRot INT8 量子化** | ○ | × | speech.cpp は GGUF 形式の量子化モデルを使用 |
| **TeaCache 高速化** | ○ | × | speech.cpp は C++ ネイティブ実装のため非対応 |
| **Torch Compile (JIT)** | ○ | × | C++ ネイティブ実行のため不要 |
| **詳細 CFG スケジュール** | ○ | × | speech.cpp は標準 CFG スケールのみ対応 |
| **話者 KV キャッシュ制御** | ○ | × | speech.cpp 内部キャッシュで自動管理 |
| **精度選択 (FP32/BF16/INT8)** | ○ | × | 読み込む GGUF モデルファイルに依存 |
| **文頭・文末無音パディング** | ○ | ○ | 生成後の WAV 境界で自動適用 |
| **VOICEVOX Engine 互換 API** | ○ | ○ | ブリッジサーバーが背後でルーティング（YMM4 等もそのまま動作） |

---

## 3. speech.cpp のセットアップ手順

### (1) speech.cpp バイナリの入手
1. [speech.cpp リポジトリ (GitHub)](https://github.com/nyosegawa/speech.cpp) の Releases ページから Windows 用バイナリ（`speech.exe`）をダウンロードします。
2. 任意のフォルダ（例: `C:\Tools\speech.exe` やプロジェクトの `bin\speech.exe`）に配置するか、システム環境変数 `PATH` の通ったフォルダに配置します。

### (2) GGUF モデルの入手
speech.cpp で使用する GGUF 形式の Irodori モデル（例: `irodori-tts-mf` や `irodori-tts`）をダウンロードします。
- `irodori-tts-mf` (Irodori-TTS v4.1-Small-MF-GGUF)
- `irodori-tts` (Irodori-TTS v4.1-Small-GGUF)

### (3) IrodoriGUI での設定
1. IrodoriGUI の **設定 (Settings)** 画面を開きます。
2. **推論バックエンド (Inference Engine)** で **`speech.cpp (C++ / Vulkan)`** を選択します。
3. 展開される設定カードで以下を指定します:
   - **実行ファイルパス**: `speech.exe` のフルパス（または PATH にある場合は `speech`）
   - **モデル種別 / GGUF パス**: `irodori-tts-mf` またはダウンロードしたモデルのパス
   - **実行デバイス**: `vulkan` (GPU 推奨) または `cpu`
   - **常駐サーバーポート**: `8080` (デフォルト)
4. 設定は自動保存され、次回起動時も維持されます。

> [!NOTE]
> speech.cpp バイナリが存在しない場合や起動に失敗した場合は、原因が分かる明確なエラーメッセージが表示されます。無断で別バックエンドへ自動フォールバックすることはありません。

---

## 4. ベンチマークツール (tools/benchmark_backend.py)

同一の入力条件（テキスト、参照音声 WAV、プロンプト指示）で、PyTorch と speech.cpp の性能を客観的に比較測定できます。

### 測定指標
- **初回音声までの時間 (TTFT)**: 処理開始から初回レスポンスを受信するまでの時間
- **合成全体の経過時間 (Elapsed Time)**: 音声生成が完了するまでの総所要時間
- **生成音声の長さ (Duration) & RTF (Real-Time Factor)**: `経過時間 / 音声長`（1.0 未満であれば実時間より高速に生成）
- **RAM / VRAM 使用量**: 合成前後のメモリ使用量
- **生成音声の保存**: 同じテキスト・話者条件で生成された WAV を保存し、人間の耳で音質・話者類似度を聴き比べ可能

### 実行方法

#### 両バックエンドの比較実行 (既定: 3回測定 + 1回ウォームアップ)
```bash
python tools/benchmark_backend.py \
  --backend both \
  --text "こんにちは！音声合成の比較テストです。自然な発音とイントネーションを評価します。" \
  --ref-wav "C:/Path/To/reference.wav" \
  --runs 3 \
  --warmup 1 \
  --open
```

#### PyTorch のみ測定 (TeaCache や INT8 の設定を指定)
```bash
python tools/benchmark_backend.py \
  --backend pytorch \
  --pytorch-precision int8-convrot \
  --pytorch-teacache 0.7 \
  --runs 5 \
  --open
```

#### speech.cpp のみ測定 (Vulkan デバイス)
```bash
python tools/benchmark_backend.py \
  --backend speech_cpp \
  --speechcpp-binary "C:/Tools/speech.exe" \
  --speechcpp-device vulkan \
  --runs 5 \
  --open
```

#### 既存の JSON 結果から HTML レポートを再生成して開く
```bash
python tools/benchmark_backend.py --html-from "benchmark_results/bench_xxxx.json" --open
```

### 結果の保存先
- **HTML グラフ付きレポート**: `benchmark_results/bench_<timestamp>.html`  
  *ブラウザで直接開いて、所要時間・RTF・メモリ使用量のインタラクティブグラフや各バックエンドの生成音声 A/B 聴き比べプレイヤーを利用できます。*
- **JSON 詳細データ**: `benchmark_results/bench_<timestamp>.json`
- **CSV 表形式データ**: `benchmark_results/bench_<timestamp>.csv`
- **生成音声ファイル**: `benchmark_results/audio/bench_<timestamp>_<backend>_run<N>.wav`
