# サイクル19 仕様書: 話者一括置換 (配役変更) & セグメント結合 (マージ)

## 1. 概要と目的
本サイクルでは、長編動画・ボイスドラマ・同人ゲームなどの制作ワークフローにおいて頻繁に発生する「配役（キャスト）の変更」と「細切れになったセリフの結合」を直感的に解決する2つの実用機能を実装した。

1. **話者一括置換 (配役変更) 機能 (Script Bulk Speaker Swap)**:
   - 台本全体のセグメント、または特定話者に割り当てられたセリフを、別のキャラクターに一括で差し替えるモーダルダイアログ。
   - 「変換元の話者（現在割り当てられている話者および件数）」と「変換先の新しい話者」を選択し、ワンクリックで置換。
   - もちろん Undo/Redo スナップショットを記録するため、`Ctrl+Z` で直前の配役に戻すことも即座に可能。
2. **セグメント結合 (マージ) 機能 (Merge Adjacent Segments)**:
   - 「スマート自動分割」で細かく分けすぎたセリフや、前後の文を1つのセグメントに繋げ直したい場合に、隣接する下の行とテキストをスムーズに連結して1行にまとめる機能。
   - 各セグメント行のアクションボタン（複製・挿入・分割・削除の並び）に「結合」ボタン（`<Combine>`）を配置。
   - 結合された行は自動的にクリーンな空白で繋ぎ合わされ、下の行は安全に削除される。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/speakerSwap.ts` | 台本セグメント内の話者ID一括置換およびユニーク話者抽出ユーティリティ |
| 新規 | `tests/speakerSwap.test.ts` | 話者ID置換、デフォルト話者置換、ユニーク話者抽出のユニットテスト (3 tests) |
| 新規 | `src/utils/segmentMerge.ts` | 隣接するセグメント同士の安全なテキスト結合ユーティリティ |
| 新規 | `tests/segmentMerge.test.ts` | セグメント結合、末尾境界、空セグメント処理のユニットテスト (3 tests) |
| 新規 | `src/components/SpeakerSwapModal.tsx` | 配役変更（話者一括置換）モーダルコンポーネント |
| 変更 | `src/views/TTSView.tsx` | `SpeakerSwapModal` のマウント、ツールバー「話者置換」ボタン、各行「結合」ボタンの追加 |

---

## 3. 詳細仕様

### 3.1 話者一括置換 (`speakerSwap.ts`, `SpeakerSwapModal.tsx`)
- `getUniqueSpeakerIdsInScript(segments: TextSegment[])`:
  - 台本セグメントに登場するすべての話者ID（`undefined` を含む）を一意に抽出。
- `swapSpeakerInSegments(segments, fromId, toId)`:
  - `seg.speakerId === fromId` に一致する全セグメントを抽出し、`speakerId: toId` に書き換える。
  - 置換対象件数（`swappedCount`）を返却。

### 3.2 セグメント結合 (`segmentMerge.ts`, `TTSView.tsx`)
- `mergeAdjacentSegments(segments, index)`:
  - `index` 行のテキストと `index + 1` 行のテキストを連結。
  - 結合後のテキスト変更に伴い、`outputPath` はクリアされ、ステータスは `idle` にリセット。
  - `index + 1` 行をリストから除去。

---

## 4. 検証結果
- Vitest ユニットテスト: 29ファイル 109テスト 全件合格 (`speakerSwap.test.ts`, `segmentMerge.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし (486 kB gzip: 128 kB)
- J:\Irodori-TTS クリーン状態維持確認済み
