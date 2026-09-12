# サイクル15 仕様書: 台本編集の Undo/Redo 履歴スタック & キーボードショートカット一覧ガイド

## 1. 概要と目的
本サイクルでは、台本編集作業の安心感と生産性を飛躍的に高める2大ワークフロー改善を実施した。

1. **台本編集 Undo/Redo 履歴スタック (Script History Stack)**:
   - 行の追加、削除、複製、挿入、並び替え（D&D）、長文自動分割、表記クリーンアップ、検索置換、クリップボード貼付展開などの台本構造変更操作をスナップショット記録（最大25世代保持）。
   - キーボードショートカット `Ctrl+Z`（元に戻す）および `Ctrl+Y` / `Ctrl+Shift+Z`（やり直す）に対応。
   - 台本ツールバーに「↩️ 戻す」「↪️ 進む」ボタンを新設し、現在の Undo/Redo 可否をリアルタイムでアクティブ表示。誤って初期化・削除した場合もワンキーで復元可能。
2. **キーボードショートカット一覧ガイドモーダル (Keyboard Shortcuts Guide Modal)**:
   - アプリケーション全体で利用可能なキーボード操作（生成・再生・行操作・履歴管理・ダイアログ操作など）を整理した Midnight Precision Instrument スタイルのガイドモーダル。
   - ヘッダーバーの「操作一覧」ボタン、またはアプリ内どこからでも `?` キー押下で瞬時に呼び出し・確認可能。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/historyStack.ts` | 汎用 Undo/Redo 履歴スタッククラス実装（スナップショット push, undo, redo, canUndo, canRedo, clear） |
| 新規 | `tests/historyStack.test.ts` | 履歴スタックの push, undo, redo, 境界条件、世代制限のユニットテスト (3 tests) |
| 新規 | `src/utils/shortcuts.ts` | キーボードショートカット定義リストとカテゴリ分類ユーティリティ |
| 新規 | `tests/shortcuts.test.ts` | ショートカット定義とカテゴリ検証ユニットテスト (2 tests) |
| 新規 | `src/components/ShortcutsModal.tsx` | Midnight Precision Style のキーボードショートカット案内モーダル |
| 変更 | `src/views/TTSView.tsx` | `HistoryStack` による台本スナップショット管理、ショートカットリスナー、ツールバー Undo/Redo ボタン |
| 変更 | `src/components/Header.tsx` | ヘッダー右上に「操作一覧」ボタン（`<Keyboard>`）の追加 |
| 変更 | `src/App.tsx` | `ShortcutsModal` のマウント、`?` キーリスナー、Header との接続 |

---

## 3. 詳細仕様

### 3.1 Undo/Redo 履歴スタック (`historyStack.ts`, `TTSView.tsx`)
- **クラス設計**:
  - `HistoryStack<T>`: 任意の不変スナップショット配列を管理。
  - `push(state: T)`: 現在位置より先の redo 履歴を破棄し、新規状態を追加。`maxSize`（既定 25）を超えた場合は最古の履歴をシフト。
  - `undo(): T | null`: 1世代前のスナップショットを返し、ポインタをデクリメント。
  - `redo(): T | null`: 1世代先のスナップショットを返し、ポインタをインクリメント。
  - `canUndo()` / `canRedo()`: 状態遷移可能フラグ。
- **適用操作**:
  - 台本行の追加 (`handleAddSegment`)
  - 台本行の削除 (`handleRemoveSegment`)
  - 台本行の複製 (`handleDuplicateSegment`)
  - 下に行挿入 (`handleInsertSegmentBelow`)
  - 上下移動 (`handleMoveSegmentUp`, `handleMoveSegmentDown`)
  - ドラッグ＆ドロップによる並び替え (`onDrop`)
  - 選択行の一括削除 (`handleDeleteSelectedSegments`)
  - 選択行の一括ミュート切替 (`handleToggleMuteSelectedSegments`)
  - 表記クリーンアップ (`handleCleanSegmentText`, `handleSanitizeScript`)
  - 話者一括割当 (`handleBulkSetSpeaker`)
  - 長文自動分割 (`handleAutoSplitSegment`, `handleAutoSplitOverlength`)
  - クリップボード貼付展開 (`handlePasteScriptFromClipboard`)
  - 台本一括検索置換 (`handleApplySearchReplace`)
  - 台本リセット (`handleClearAllSegments`)

### 3.2 ショートカット一覧ガイド (`ShortcutsModal.tsx`, `shortcuts.ts`)
- **分類カテゴリ**:
  - 音声生成・プレビュー (`Ctrl+Enter` でアクティブ行生成、`Ctrl+Shift+Enter` で全セグメント一括生成、`Space` で再生/停止)
  - 台本編集 (`Ctrl+Z` / `Ctrl+Y` で Undo/Redo、`Ctrl+Shift+V` クリップボード展開、`Ctrl+F` 検索置換)
  - 選択・操作 (`Shift+クリック` 範囲選択、`Alt+↑/↓` 行移動)
  - グローバル (`?` ショートカット一覧表示、`Esc` モーダルを閉じる)
- **デザイン**:
  - ダークネイビーの半透明ガラスモーダル（Midnight Precision Instrument）
  - キーバッジ表示（`<kbd>` スタイリング: 背景 `var(--color-slate)`, 文字 `var(--color-acid-lime)`, 微細なボーダー）

---

## 4. 検証結果
- Vitest ユニットテスト: 23ファイル 88テスト 全件合格 (`historyStack.test.ts`, `shortcuts.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし (462 kB gzip: 121 kB)
- J:\Irodori-TTS クリーン状態維持確認済み
