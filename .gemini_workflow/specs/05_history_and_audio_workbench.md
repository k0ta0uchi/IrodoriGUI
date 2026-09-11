# 仕様書 05: 生成履歴・音声編集ワークベンチ (History & Audio Workbench)

## 1. 概要と設計思想

従来の生成履歴は、単に生成された WAV ファイルを一覧表示するだけのログ機能でした。  
本仕様では、動画制作（ゆっくり実況・YMM4・AviUtl）や同人音声・ゲーム制作における実用性を極限まで高めるため、**「音声制作・編集の司令塔（プロダクション・ハブ）」**へと全面刷新しました。

- **非破壊・テイク思想**: 音声トリミングやノーマライズなどの編集を行っても元データは破壊せず、新しいテイク（履歴）として安全に追加保存されます。
- **完全な設定復元**: 過去のあらゆるテイクから、当時の話速・CFG・シード値・プロンプト・テキストをワンクリックでエディタ画面に復元できます。
- **Midnight Precision Instrument 準拠**: Vanilla CSS と Canvas ビジュアライザを活用した、暗色基調の洗練されたUIを提供します。

---

## 2. 機能一覧と仕様詳細

### 2.1 再生・リスニング機能

| 機能名 | 説明 | 実装コンポーネント |
| :--- | :--- | :--- |
| **ミニ波形ビジュアライザ** | Web Audio API で音声データを解析し、Canvas 上に振幅ピーク波形をリアルタイム描画。クリック・ドラッグで任意の再生位置へシーク可能。 | `WaveformPlayer.tsx` |
| **変速再生** | 0.8x / 1.0x / 1.25x / 1.5x の 4 段階で再生速度を瞬時に切り替え。イントネーションや滑舌の高速チェック・スロー確認に対応。 | `WaveformPlayer.tsx` |
| **区間ループ再生** | `🔁` ボタンで音声を繰り返しループ再生。違和感のあるアクセントの確認に便利。 | `WaveformPlayer.tsx` |
| **A/B 比較リスニング** | 履歴から 2 つのテイクを選択して「🔀 A/B 聞き比べ」を起動。同一の再生位置（タイムスタンプ）を保ったまま、キーボードの `[A]` / `[B]` キーまたはボタンで瞬時に切り替えて聞き比べが可能。Spaceキーで再生/停止。気に入ったテイクを「こちらを採用」で即座にお気に入りマーク。 | `ABCompareModal.tsx` |

---

### 2.2 ダウンロード・外部連携機能

| 機能名 | 説明 | 関連コマンド / API |
| :--- | :--- | :--- |
| **一括エクスポート** | チェックボックスで複数選択したテイクを、指定したフォルダへ連番付き（例: `001_こんにちは.wav`）で一括出力。YMM4やDAWへの取り込みが容易。 | `batch_copy_files` (Rust) |
| **1本に結合して保存** | 複数選択した音声を、指定した無音時間（0ms〜1000ms、スライダー調整）を挟んで 1 つの連続した WAV ファイルに結合して書き出し。長文ナレーションや朗読の一発ファイル化に対応。 | `/api/merge_wavs` (Python) |
| **フォルダで表示** | Windows エクスプローラーを起動し、対象の WAV ファイルが選択された状態で保存先フォルダを開く。 | `show_in_folder` (Rust) |
| **単体保存** | ファイル名を自動生成（セリフ冒頭付き）して別名保存ダイアログを開く。 | `copy_audio_file` (Rust) |

---

### 2.3 部分編集・再生成機能

| 機能名 | 説明 | 関連コマンド / API |
| :--- | :--- | :--- |
| **視覚的波形トリミング** | 波形キャンバスを見ながら、開始イン点・終了アウト点をスライダーで微調整。選択区間のみを試聴でき、前後 15ms のクロスフェードをかけて新規テイクとして保存。 | `AudioTrimModal.tsx`<br>`/api/trim_wav` (Python) |
| **前後無音自動カット** | ボタン 1 つで音声の前後の不要な無音（-42dB 閾値）を自動検出し、タイトな音声に整形して新規テイクを作成。語頭の沈黙や語尾の余白をワンクリックで除去。 | `/api/trim_wav` (Python) |
| **音量ノーマライズ** | 最大ピークを -0.5dB に自動正規化。複数キャラクターやテイク間の音量ばらつきを均一化。 | `/api/normalize_wav` (Python) |
| **設定復元 (`⚙ この設定を呼び出す`)** | 履歴の `params_json` から、当時の話速（`duration_scale`）、話者CFG（`cfg_scale_speaker`）、滑舌CFG（`cfg_scale_text`）、推論ステップ（`num_steps`）、シード値（`seed`）、モデル設定を完全復元。VoiceDesign または TTS タブへ自動遷移し、テキスト・演技プロンプトもエディタへ注入。 | `App.tsx`<br>`handleRestoreFromHistory` |

---

### 2.4 グループ化・整理・テイク管理

| 機能名 | 説明 | 実装 |
| :--- | :--- | :--- |
| **テイク自動スタック表示** | 同一のセリフテキストから複数回生成されたテイクを自動で 1 つのカードに束ねて表示（例: `「こんにちは」 (3 テイク)`）。リストが散らからず、採用テイクの選定がスムーズ。 | `HistoryView.tsx`<br>`viewMode === 'stacked'` |
| **⭐ お気に入りピン留め** | 各カードの星アイコンでワンクリック切り替え。SQLite データベースの `is_favorite` カラムに即座に永続化。 | `toggle_generation_favorite` (Rust SQLite) |
| **リアルタイム全文検索** | セリフテキスト、演技プロンプト、履歴IDをインクリメンタル検索。 | `HistoryView.tsx` |
| **種別フィルター** | [すべて] / [⭐ お気に入りのみ] / [🎙️ TTS] / [🎭 VoiceDesign] のピルボタンで瞬時に絞り込み。 | `HistoryView.tsx` |

---

### 2.5 Irodori 独自連携

| 機能名 | 説明 |
| :--- | :--- |
| **参照音声への登録** | 生成された音声が非常に高品質・好みの声色だった場合、ボタン 1 つで既存キャラクターの `ref_wavs` に追加、または新規キャラクターとして登録し、今後の音声合成のボイスクローン元として再利用。 |

---

## 3. バックエンド API 仕様

### `POST /api/trim_wav`
指定した WAV ファイルの指定区間スライス、または無音自動検出カットを行います。
- **リクエスト JSON**:
  ```json
  {
    "path": "C:\\path\\to\\input.wav",
    "start_sec": 0.5,
    "end_sec": 3.2,
    "auto_trim_silence": false,
    "threshold_db": -42.0,
    "fade_ms": 15,
    "output_path": "C:\\path\\to\\trimmed.wav" // 省略可
  }
  ```
- **レスポンス JSON**:
  ```json
  {
    "status": "success",
    "output_path": "C:\\path\\to\\trimmed.wav",
    "duration_sec": 2.7
  }
  ```

### `POST /api/normalize_wav`
指定した WAV ファイルのピーク音量を目標レベルへ正規化します。
- **リクエスト JSON**:
  ```json
  {
    "path": "C:\\path\\to\\input.wav",
    "target_db": -0.5,
    "output_path": "C:\\path\\to\\normalized.wav" // 省略可
  }
  ```
- **レスポンス JSON**:
  ```json
  {
    "status": "success",
    "output_path": "C:\\path\\to\\normalized.wav",
    "target_db": -0.5
  }
  ```

### `POST /api/merge_wavs`
複数の WAV ファイルを指定した無音フレーム間隔で結合します。
- **リクエスト JSON**:
  ```json
  {
    "paths": ["C:\\path\\to\\1.wav", "C:\\path\\to\\2.wav"],
    "silence_ms": 200,
    "output_path": "C:\\path\\to\\merged.wav" // 省略可
  }
  ```
- **レスポンス JSON**:
  ```json
  {
    "status": "success",
    "output_path": "C:\\path\\to\\merged.wav"
  }
  ```

---

## 4. データベース定義 (`history.db`)

SQLite テーブル `generations`:
```sql
CREATE TABLE IF NOT EXISTS generations (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    text TEXT NOT NULL,
    caption TEXT,
    mode TEXT NOT NULL,
    path TEXT NOT NULL,
    params_json TEXT NOT NULL DEFAULT '',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    tags TEXT NOT NULL DEFAULT ''
);
```
※ 既存のデータベースに対しては起動時に自動マイグレーション (`ALTER TABLE`) が実行され、データ損失なく安全に移行されます。
