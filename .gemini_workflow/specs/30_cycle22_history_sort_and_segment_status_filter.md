# サイクル22 仕様書: 履歴多角並び替え（ソート） & 台本生成状況フィルター

## 1. 概要と目的
本サイクルでは、音声制作・収録セッションの規模が大きくなるにつれて蓄積する大量のテイク・セグメントを効率的にハンドリングするための2つの実用機能を実装した。

1. **生成履歴の多角並び替え（ソート）機能 (History Multi-Criteria Sort)**:
   - 長時間の制作で数十〜数百件に及ぶ生成履歴において、ベストテイクや特定尺の音声を素早く見つけるためのソートドロップダウンを新設。
   - 選択可能な並び順：
     - **最新順**（デフォルト: 新しいテイクから順に表示）
     - **作成順 (古い順)**（初期に生成したオリジナルテイクを振り返る）
     - **尺が長い順**（長尺のナレーションや決めセリフを優先確認）
     - **尺が短い順**（短尺の相槌やリアクションボイスを素早く抽出）
     - **文字数が多い順**（長文セリフのテイクを抽出）
     - **文字数が少ない順**（短いセリフのテイクを抽出）
   - テキスト検索、話者フィルター、お気に入りフィルター、リスト表示/スタック表示のすべてと完全に連動。

2. **台本生成状況フィルター (Script Generation Status Filter: 全行 / 完了 / 未生成)**:
   - 台本が数十行に及ぶプロジェクトで、「どの行が既に生成済みで、どの行がまだ未生成・エラーなのか」をワンクリックで切り替え表示できるボタングループをツールバーに配置。
   - フィルターモード：
     - **全行 (N件)**: すべての行を表示。
     - **完了 (N件)**: 音声が正常に生成完了しているセグメントのみを表示。
     - **未生成 (N件)**: まだ音声が生成されていないセグメント、またはエラー行のみを表示。
   - 元の行番号（「第○行」）がそのまま維持されるため、未生成行だけを絞り込んで順番に生成したり、完了行だけを俯瞰して通し再生・個別調整することが劇的に容易化。
   - 完了・未生成が0件の場合には親切なステータスメッセージを表示。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/historySort.ts` | 履歴レコードの多角ソート（日時昇降順、尺昇降順、文字数昇降順）ユーティリティ |
| 新規 | `tests/historySort.test.ts` | 最新順、古い順、尺長短順、文字数順のユニットテスト (4 tests) |
| 新規 | `src/utils/segmentStatusFilter.ts` | 台本セグメントの生成完了・未生成判定、件数カウント、フィルタリングユーティリティ |
| 新規 | `tests/segmentStatusFilter.test.ts` | 完了・未生成判定、件数集計、フィルター合致のユニットテスト (3 tests) |
| 変更 | `src/views/HistoryView.tsx` | コントロールバーにソート順選択ドロップダウン（`HISTORY_SORT_OPTIONS`）を追加、`filteredRecords` にソート適用 |
| 変更 | `src/views/TTSView.tsx` | ツールバーに「全行 / 完了 / 未生成」ボタングループを追加、セグメントリストにフィルタリング描画適用 |

---

## 3. 詳細仕様

### 3.1 履歴ソート (`historySort.ts`, `HistoryView.tsx`)
- `sortHistoryRecords(records, sortOption)`:
  - `HistorySortOption`: `'newest' | 'oldest' | 'duration_desc' | 'duration_asc' | 'length_desc' | 'length_asc'`
  - 配列を非破壊（クローン）でソートして返却。
- `HistoryView`:
  - `sortOption` ステートにより、テキスト検索・話者フィルター適用後の `result` を即座にソート。

### 3.2 台本生成状況フィルター (`segmentStatusFilter.ts`, `TTSView.tsx`)
- `isSegmentCompleted(seg)`: `Boolean(seg.outputPath && seg.status === 'done')`
- `isSegmentPending(seg)`: `!isSegmentCompleted(seg)`
- `countSegmentStatuses(segments)`: `{ total, completed, pending }`
- `TTSView`:
  - `statusFilterMode` ステート（`'all' | 'completed' | 'pending'`）
  - 各ボタンに現在の件数をリアルタイム表示（例: `完了 (12)`, `未生成 (3)`）
  - フィルター適用時もセグメントの元インデックス `idx` は変化しないため、行番号・生成・削除・アコーディオン等の整合性を完全保証。

---

## 4. 検証結果
- Vitest ユニットテスト: 34ファイル 127テスト 全件合格 (`historySort.test.ts`, `segmentStatusFilter.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし (498 kB gzip: 130 kB)
- J:\Irodori-TTS クリーン状態維持確認済み
