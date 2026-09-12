# サイクル23 仕様書: ルビ・読み仮名記号整形 & 選択行への話速・音量一括適用

## 1. 概要と目的
本サイクルでは、小説・青空文庫・シナリオからのテキスト流し込み時に頻出する「ルビ記法（《》や（）など）」のTTS最適化処理と、複数選択したセリフ行に対する「話速倍率・音量微調整の一括設定」を実装した。

1. **ルビ・読み仮名記号整形ツール (Furigana / Ruby Cleaner & Stripper)**:
   - 小説やシナリオテキストには、青空文庫形式（`漢字《かんじ》`、`｜漢字《かんじ》`）や丸括弧・角括弧（`漢字（かんじ）`、`漢字[かんじ]`）などのルビ記法が多く含まれる。
   - そのままTTSに渡すと括弧の読み上げや発音の乱れが発生するため、台本ツールバーに「ルビ整形」ボタン（`<BookOpen>`）を新設。
   - 2つの整形モードに対応：
     - **通常クリック (keep_kanji)**: ルビ・読み仮名記号を除去して漢字表記を残す（例: `私（わたし）の名前` → `私の名前`）。
     - **Shift+クリック (keep_reading)**: 漢字を除去してルビ（読み仮名・ひらがな）に置き換える（例: `私（わたし）の名前` → `わたしのなまえ`）。
   - 複数行選択中は選択行のみを対象に、未選択時は台本全体を対象に安全に実行（Undo/Redo対応）。

2. **選択行への話速・音量一括設定 (Bulk Speed & Volume Controls for Selected Segments)**:
   - 複数行選択時のアクションバー（ミュート切替や一括削除の並び）に、話速（0.8x / 1.0x / 1.2x）および音量（80% / 100% / 120% / 150%）のクイック適用チップを追加。
   - 「ナレーションパートの行だけを一括で話速1.2xに設定する」「ヒソヒソ声・小声のセリフ行を一括で音量80%にする」といった演出調整がワンクリックで完了。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/rubyCleaner.ts` | 青空文庫形式・丸括弧・角括弧ルビの除去および読み仮名置換ユーティリティ |
| 新規 | `tests/rubyCleaner.test.ts` | 漢字維持、読み仮名置換、セグメント適用、選択行限定処理のユニットテスト (4 tests) |
| 新規 | `src/utils/batchParamApply.ts` | 選択セグメントに対する話速倍率（durationScale）および音量（volume）一括設定ユーティリティ |
| 新規 | `tests/batchParamApply.test.ts` | 話速一括設定、音量一括設定のユニットテスト (2 tests) |
| 変更 | `src/views/TTSView.tsx` | ツールバー「ルビ整形」ボタンの追加、選択行アクションバーへの話速・音量クイックチップ追加 |

---

## 3. 詳細仕様

### 3.1 ルビ整形 (`rubyCleaner.ts`, `TTSView.tsx`)
- 正規表現マッチング：
  - `AOZORA_RUBY_REGEX`: `｜?([一-龠々〆ヵヶ]+)《([^》]+)》`
  - `PAREN_RUBY_REGEX`: `([一-龠々〆ヵヶ]+)[（\(]([ぁ-んァ-ヶー]+)[）\)]`
  - `BRACKET_RUBY_REGEX`: `([一-龠々〆ヵヶ]+)[\[［]([ぁ-んァ-ヶー]+)[\]］]`
- `cleanRubyFromSegments(segments, mode, targetIds?)`:
  - 指定セグメントのテキストをクリーンアップし、変更があったセグメントは `status: 'idle'`、`outputPath: undefined` に更新。

### 3.2 選択行への話速・音量一括設定 (`batchParamApply.ts`, `TTSView.tsx`)
- `applyDurationScaleToSegments(segments, durationScale, targetIds?)`
- `applyVolumeToSegments(segments, volume, targetIds?)`
- 選択行がある場合にのみ選択アクションバーに表示され、クリック時に Undo スナップショットを自動保存。

---

## 4. 検証結果
- Vitest ユニットテスト: 36ファイル 133テスト 全件合格 (`rubyCleaner.test.ts`, `batchParamApply.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし (501 kB gzip: 131 kB)
- J:\Irodori-TTS クリーン状態維持確認済み
