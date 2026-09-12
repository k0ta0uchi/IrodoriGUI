# サイクル14 仕様書: 履歴統計サマリー・未お気に入り一括整理 & 履歴テキストエクスポート

## 1. 概要と目的
本サイクルでは、音声合成の反復試行によって肥大化しがちな「生成履歴（HistoryView）」の管理負荷を劇的に軽減し、テイク選別後のストレージ整理と外部連携を容易にする。

1. **履歴総再生時間・統計サマリーインジケーター (History Analytics & Duration Meter)**:
   - フィルターバーに、履歴全体の総再生時間（`MM:SS` または `HH:MM:SS`）および該当件数をリアルタイム表示。
   - 何分何秒分の音声テイクが生成・蓄積されているかを一目で把握可能。
2. **「🧹 未お気に入りを整理」ボツテイク一括クリーンアップ (Cleanup Unfavorited Takes)**:
   - テイクを聴き比べて良いテイクに⭐（お気に入り）を付けた後、⭐が付いていないテイクを一括で削除するクリーンアップボタンを新設。
   - 「⭐お気に入りの N 件を残し、それ以外の M 件のテイクを削除しますか？」と事前確認ダイアログを表示し、誤削除を防止しつつストレージを即座に最適化。
3. **「📋 リストをコピー」履歴セリフ＆話者リスト書き出し (History Summary Export)**:
   - 複数選択アクションバーに「リストをコピー」ボタンを配置。
   - 選択したテイク（または現在の検索・フィルター結果）の「番号・話者名・セリフ・音声秒数」をクリップボードにワンクリックでコピー可能。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/historyStats.ts` | 履歴総再生時間・お気に入り集計、未お気に入り抽出、テキストサマリー整形ユーティリティ |
| 新規 | `tests/historyStats.test.ts` | 履歴統計計算、クリーンアップ抽出、サマリーテキスト生成のユニットテスト (3 tests) |
| 変更 | `src/types.ts` | `GenerationRecord` に `duration_sec?: number` と `speaker_id?: number` を追加 |
| 変更 | `src/views/HistoryView.tsx` | 総再生時間サマリー表示、「未お気に入りを整理」ボタン、選択アクションバーの「リストをコピー」ボタン追加 |

---

## 3. 詳細仕様

### 3.1 履歴統計サマリー (`historyStats.ts`, `HistoryView.tsx`)
- `calculateHistoryStats(records: GenerationRecord[])`:
  - `totalCount`: 履歴総件数
  - `favoriteCount`: ⭐お気に入り件数
  - `ttsCount` / `voiceDesignCount`: モード別件数
  - `totalDurationSec`: 合計秒数（`duration_sec` または推定時間）
  - `formattedDuration`: `MM:SS` または `HH:MM:SS`
- フィルターバー右側に `総再生時間: 03:42 ｜ 該当: 15 件` のように明瞭表示。

### 3.2 未お気に入りの一括整理 (`handleCleanupUnfavorited`)
- `filterUnfavoritedRecords(history)` により `!r.is_favorite` のテイクを抽出。
- 未お気に入りテイクが存在しない場合はトーストで案内。
- 確認後、お気に入りテイクのみを保持して履歴ステートを更新。

### 3.3 履歴サマリーテキスト書き出し (`generateHistorySummaryText`)
- 選択テイク（または絞り込みテイク）を以下のように整形してクリップボードにコピー：
  ```text
  ⭐ 001. 【アリス】 今日はとてもいい天気ですね。 [3.2s]
  ⭐ 002. 【ボブ】 散歩にでも出かけましょうか。 [2.8s]
  ```

---

## 4. 検証結果
- Vitest ユニットテスト: 21ファイル 83テスト 全件合格 (`historyStats.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし（警告なし）
