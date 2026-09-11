# ドッキング型システムログトレイ仕様書 (Docked System Log Tray Specification)

本ドキュメントは、IrodoriGUI（Irodori-TTS Studio）における画面下部ドッキング型システムログトレイ（Docked System Log Tray）の設計・実装・操作仕様を定義します。

---

## 1. 背景と目的

### 従来の課題
1. **サイドバー領域の圧迫**: サイドバーナビゲーションに「システムログ」画面が配置されていたため、音声合成やキャラクター設定、履歴確認を行っている最中にログを確認するには画面全体を切り替える必要があり、作業フローが中断されていた。
2. **ログの視認性と追従性**: バックエンド（Python エンジンおよび Tauri 内部）の `print` 出力や標準エラー出力がフロントエンドにリアルタイムに届かず、モデル読み込みの進捗やエラー発生時の詳細トレースを確認するのが困難だった。

### 解決アプローチ
1. **全画面常駐型ボトムドック**: サイドバーから「ログ」タブを削除し、どの画面（音声合成、音声デザイン、キャラ管理、履歴、環境設定）にいても画面最下部に最小限の高さ（スリムバー 34px）で非表示／常駐。
2. **自由な高さ調整（ドラッグリサイズ）**: 上端バーをドラッグして 140px〜最大 75% 画面高まで直感的に高さ変更可能。設定値は `localStorage` に自動永続化。
3. **完全アンバッファド・リアルタイムストリーミング**: Python バックエンドの起動引数に `-u` を付与し、標準出力・標準エラー出力を Rust のバックグラウンドスレッドで 1 行ずつ即時パイプ読み取り。自動でログレベル（Info, Warn, Error, Debug）を正規表現・キーワード分類してフロントエンドに `backend-log` イベント配信。
4. **かゆいところに手が届くユーティリティ**:
   - 簡易全文インクリメンタル検索（フィルタリング）。
   - ログレベル別ピル切り替え（ALL, INFO, WARN, ERROR, DEBUG）。
   - 最新ログへの自動追従スクロールトグル。
   - クリップボードへのワンクリック全行コピー。
   - `.log` ファイルとしての即時ローカルダウンロード保存。
   - `Ctrl + \`` または `Ctrl + L` による瞬時開閉ショートカット。
   - 折りたたみ時にも最新ログプレビューおよび未読エラー・警告の視覚バッジ表示。

---

## 2. アーキテクチャとデータフロー

```mermaid
flowchart TD
    subgraph Python Backend
        PY[python irodori_bridge_server.py -u] -->|stdout / stderr| PIPE[Stdio::piped]
    end

    subgraph Tauri Core (Rust)
        PIPE -->|1 line stream| READER[spawn_log_stream_reader]
        READER -->|Regex / Pattern| CLASSIFIER[classify_log_level]
        CLASSIFIER -->|Format Entry| ENTRY[LogMessage Struct]
        ENTRY -->|Ring Buffer Latest 2000| LOG_BUFFER[Arc Mutex VecDeque]
        ENTRY -->|app.emit 'backend-log'| EMIT[Tauri Event System]
        CMD[get_backend_logs] -->|Initial fetch| LOG_BUFFER
    end

    subgraph Frontend (React / TypeScript)
        EMIT -->|listen 'backend-log'| TRAY_STORE[React State: logs]
        CMD -->|Mount init| TRAY_STORE
        TRAY_STORE --> DOCKED[DockedLogTray Component]
        DOCKED --> FILTER[Search & Level Filter]
        FILTER --> VIRTUAL_LIST[Scrollable Log Container]
    end
```

---

## 3. 機能要件と仕様詳細

### 3.1 画面下部ドックと開閉動作
- **常駐位置**: メインビュー領域（`.main-wrapper`）の最下部（`position: relative; width: 100%; flex-shrink: 0;`）。サイドバー（左側ナビゲーション & リソースモニター）を遮ることなく、メインコンテンツエリア直下にドッキング常駐。
- **最小化（スリムハンドル）状態**:
  - 高さ: 28px
  - 構成:
    - ターミナルアイコン（Terminal）＋「システムログ」タイトル
    - エラー未読数（🔴 赤丸バッジ）および警告数（🟡 黄丸バッジ）※発生時のみ表示
    - ショートカットキー表示（`Ctrl + \``）＋展開アイコン（ChevronUp）
    - ※非表示時はログテキストは一切非表示とし、作業を邪魔しないすっきりとしたクリッカブルハンドルとして機能。
  - クリック操作: バー全体のクリックで即座に展開（ホバー時ハイライト効果あり）。
- **展開状態**:
  - 設定された高さ（デフォルト 240px、140px〜画面高 75% までドラッグ調整可能）で展開。
  - ヘッダーツールバー:
    - レベル別フィルターピル（ALL, INFO, WARN, ERROR, DEBUG）。各ピルに該当ログ件数をバッジ表示。
    - 簡易インクリメンタル検索入力ボックス（Xボタンで即座にクリア可能）。
    - ツールボタン群:
      - 「自動スクロール」有効/無効トグル（新規ログ受信時に最下部へ自動スクロール）。
      - 「コピー」ボタン（表示中のログを改行区切りテキストでクリップボードへコピー、トースト表示）。
      - 「保存」ボタン（`irodori_system_log_YYYY-MM-DD_HH-mm-ss.log` 形式でダウンロード）。
      - 「クリア」ボタン（ログ履歴を消去）。
      - 「最小化」ボタン（ChevronDown / X）。

### 3.2 ドラッグリサイズ
- **トリガー領域**: トレイの最上端 5px の境界ボーダー領域（`cursor: ns-resize`）。
- **ドラッグ中**:
  - ユーザーのマウスドラッグ量に応じてリアルタイムに高さを追従。
  - 最小高さ: `140px`
  - 最大高さ: `Math.floor(window.innerHeight * 0.75)`
  - マウスアップ時に `localStorage`（キー: `irodori_log_tray_height`）へ保存。次回復帰時も同じ高さを復元。

### 3.3 キーボードショートカット
- **`Ctrl + \`` (バッククォート) または `Ctrl + L`**:
  - どの画面にいても、キーボード操作でログトレイを即座に開閉可能。
  - テキスト入力中（`<input>` や `<textarea>` フォーカス時）は暴発しないよう配慮。

### 3.4 ログレベル分類と視覚スタイル

Rust 側（`classify_log_level`）およびフロントエンド側で以下の基準で自動分類：

| レベル | 判定パターン例 | スタイル（Dark Modern Instrument） |
|---|---|---|
| **ERROR** | `[ERROR]`, `error:`, `exception`, `traceback`, `failed`, `cuda error`, `oom` | 背景: `rgba(248, 81, 73, 0.08)`, 境界: `rgba(248, 81, 73, 0.25)`, 文字: `#f85149` |
| **WARN** | `[WARN]`, `warning:`, `deprecated`, `fallback`, `slow` | 背景: `rgba(210, 153, 34, 0.08)`, 境界: `rgba(210, 153, 34, 0.25)`, 文字: `#d29922` |
| **DEBUG** | `[DEBUG]`, `debug:`, `device:`, `step:`, `cached`, `preload:` | 背景: `rgba(138, 143, 152, 0.05)`, 境界: `transparent`, 文字: `#8a8f98` |
| **INFO** | その他の標準出力、起動メッセージ、推論完了など | 背景: `rgba(88, 166, 255, 0.05)`, 境界: `rgba(88, 166, 255, 0.15)`, 文字: `#58a6ff` |
| **SUCCESS** | `成功`, `完了`, `success`, `ready` | 背景: `rgba(63, 185, 80, 0.08)`, 境界: `rgba(63, 185, 80, 0.25)`, 文字: `#3fb950` |

---

## 4. UI/UX 整理とクリーンアップ

1. **サイドバーナビゲーション**:
   - 「システムログ」項目を削除。サイドバーは「音声合成 (TTS)」「音声デザイン (Voice Design)」「キャラクター (Characters)」「生成履歴 (History)」「環境設定 (Settings)」の主要 5 ナビゲーションに特化し、シンプルで迷いのない構成に刷新。
2. **メイン画面コンテンツエリアとの共存**:
   - `main-wrapper`（垂直 flex レイアウト）内の最下部に配置することで、折りたたみ時（34px）も展開時（ドラッグ調整時）も、上の `content-area`（`flex: 1`）が自然に伸縮し、メインコンテンツが隠れたり横幅が潰れたりすることのない堅牢なレイアウトを実現。
3. **過剰な装飾の排除**:
   - フォントには高密度で視認性の高い `JetBrains Mono, SF Mono, Menlo, monospace` を採用。
   - 1 行ごとのタイムスタンプ・レベルバッジ・本文を整然と整列させ、長いログでも視線移動の負荷を最小化。

---

## 5. 永続化とリセット

- `irodori_log_tray_height`: ユーザーが調整したドックの高さを保持。
- `irodori_log_tray_expanded`: ドックが開いているか閉じているかの状態を保持。
- アプリ再起動時も前回の状態（開いていたか、高さはどうだったか）がそのまま復元されるため、開発者・高度なユーザーは常に開いた状態で作業でき、一般ユーザーは閉じたまま快適に利用できる柔軟性を提供。
