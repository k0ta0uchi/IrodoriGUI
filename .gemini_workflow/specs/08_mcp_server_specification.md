# Irodori-TTS MCP サーバー標準搭載仕様書 (Model Context Protocol Specification)

本ドキュメントは、IrodoriGUI（Irodori-TTS Studio）に標準搭載された **MCP（Model Context Protocol）サーバー** のアーキテクチャ、提供ツール仕様、クライアント設定手順、および連携運用ガイドを定義します。

---

## 1. 概要と目的

### 目的
Claude Desktop、Google Antigravity、Cursor、Cline、Windsurf、Open WebUI などの **外部AIエージェント** から、Irodori-TTS のあらゆる機能（音声合成、声質・演技プロンプト指定、キャラクター登録・管理、モデルプリロード、履歴検索、音声結合・トリミング等）を標準プロトコル（MCP）経由で直接操作・自動実行できるようにします。

### 設計方針
1. **ゼロ外部依存 (Zero Dependency)**:
   - Python 標準ライブラリ（`json`, `sys`, `urllib`, `sqlite3`, `pathlib`）のみで動作。
   - 外部 pip パッケージ（`mcp` SDK 等）を別途インストールする必要がなく、どのような Python 環境でも即座に稼働します。
2. **stdio トランスポート & JSON-RPC 2.0 完全準拠**:
   - MCP 2024-11-05 仕様に準拠。
   - `initialize`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, `prompts/list` をフルサポート。
3. **安全・シームレスな内部ブリッジ連携**:
   - Irodori-TTS ブリッジサーバー（http://127.0.0.1:50021）と通信し、GPU VRAM/メモリ状態やモデルキャッシュと完全に連動。

---

## 2. クライアント設定手順 (Client Configuration)

### 2.1 Claude Desktop 設定
`%APPDATA%\Claude\claude_desktop_config.json` に以下を追記します：

```json
{
  "mcpServers": {
    "irodori-tts": {
      "command": "python",
      "args": [
        "C:\\Workspace\\IrodoriGUI\\python_backend\\mcp_server.py"
      ],
      "env": {
        "PYTHONIOENCODING": "utf-8"
      }
    }
  }
}
```
※ Irodori-TTS の専用仮想環境（venv）の Python を直接指定する場合：
```json
{
  "mcpServers": {
    "irodori-tts": {
      "command": "J:\\Irodori-TTS\\venv\\Scripts\\python.exe",
      "args": [
        "C:\\Workspace\\IrodoriGUI\\python_backend\\mcp_server.py"
      ]
    }
  }
}
```

### 2.2 Antigravity / Cline / Cursor 設定
MCP サーバー設定ファイル（`mcp.json` 等）に以下を登録します：

```json
{
  "mcpServers": {
    "irodori-tts": {
      "command": "python",
      "args": ["C:/Workspace/IrodoriGUI/python_backend/mcp_server.py"]
    }
  }
}
```

---

## 3. 提供ツール一覧 (Tools Specification)

| ツール名 | 説明 | 主要引数 | 戻り値 |
|---|---|---|---|
| `generate_speech` | テキストから音声を合成。演技指示や話者、参照音声クローン、話速に対応。 | `text` (必須), `caption`, `speaker_id`, `ref_wavs`, `duration_scale`, `num_steps`, `cfg_scale_text`, `cfg_scale_caption` | 生成されたWAVパス、メタデータ |
| `get_server_status` | エンジン稼働状態、GPU VRAM、CPU RAM、デバイス情報を取得。 | なし | 稼働ステータス、メモリ使用率 |
| `list_characters` | 登録キャラクター一覧（ID、名前、参照音声、演技プロンプト）を取得。 | なし | キャラクター配列 |
| `get_character` | 指定キャラクターの詳細を取得。 | `identifier` (名前またはID) | キャラクター詳細 |
| `save_character` | キャラクターを新規作成または更新。 | `name`, `caption`, `speaker_id`, `ref_wavs`, `lora_adapter` | 保存結果 |
| `list_models` | 使用可能なモデルチェックポイント一覧を取得。 | なし | safetensorsファイル名一覧 |
| `preload_model` | モデルのプリロード、計算デバイス（cuda/cpu）、精度（int8-convrot/bf16等）を動的切替。 | `checkpoint`, `model_device`, `model_precision` | 切替結果 |
| `list_history` | SQLite履歴から過去の生成レコードを検索・取得。 | `limit`, `query`, `favorites_only` | 履歴レコード配列 |
| `trim_audio` | 音声ファイルを指定秒数（start_sec〜end_sec）でトリミング。 | `input_path`, `output_path`, `start_sec`, `end_sec` | 出力WAVパス |
| `merge_audios` | 複数のWAV音声を無音ギャップを挟んで1つのWAVに結合。 | `paths`, `output_path`, `silence_sec` | 結合後WAVパス |
| `normalize_audio` | 音声の音量を放送基準（-16.0dB）に正規化。 | `input_path`, `output_path`, `target_db` | 処理後WAVパス |
| `get_settings` | 現在の推論ハイパーパラメータ一覧を取得。 | なし | パラメータ辞書 |
| `update_settings` | 推論パラメータを動的に変更。 | `num_steps`, `cfg_scale_text`, `cfg_scale_caption`, `duration_scale`, `trim_tail` | 更新結果 |
| `get_system_logs` | システムログ・推論ログを取得。 | `level` (all, error, warn, info, debug) | ログステータス |
| `split_text` | 長文を自然な発話セグメント（感情・文末・括弧・絵文字考慮）に分割。 | `text` | セグメント文字列配列 |

---

## 4. プロンプトとリソース (Prompts & Resources)

### リソース
- `irodori://characters`: キャラクタープリセット一覧（JSON）。
- `irodori://system-stats`: リアルタイムシステム稼働統計（GPU VRAM、RAM使用量）。

### 組み込みプロンプト
- `acting_narration`: 感情や口調（`style`: calm, emotional, energetic, cool）を指定して自然な台詞音声を合成するためのエージェント向け指示テンプレート。

---

## 5. 自動テスト

`python_backend/test_mcp.py` に包括的な自動テストスイートが整備されています：
```bash
python python_backend/test_mcp.py
```
- JSON-RPC 2.0 stdio プロトコルネゴシエーション検証
- ツールリストスキーマ整合性テスト
- テキスト分割ツール（`split_text`）の実行テスト
- モデル一覧取得（`list_models`）テスト
- リソース一覧・取得テスト
- 未知のメソッドに対するエラーハンドリングテスト（`-32601`）
