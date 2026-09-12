# サイクル18 仕様書: 指定行ジャンプ (Ctrl+G) & 文末句点（。）一括付与・除去

## 1. 概要と目的
本サイクルでは、数十〜数百行に及ぶ長大台本を扱う動画制作者・音声ドラマクリエイターに向けて、台本内の高速ナビゲーションと、音声合成の語尾イントネーションをワンクリックで整える2つの実用機能を実装した。

1. **指定行へジャンプ機能 (Go to Line Modal & Ctrl+G)**:
   - 行数が多くなった台本で、目的のセグメント行へ一瞬でスクロール＆フォーカス移動するモーダル。
   - `Ctrl+G` キー押下、または台本ツールバーの「行ジャンプ」ボタンで即座に呼び出し。
   - 行番号入力に加えて「先頭行 (1)」「中間行」「最終行 (N)」のクイックチップを配置。
2. **文末句点（。）スマート一括付与・除去機能 (Sentence-Ending Period Normalizer)**:
   - 日本語TTSにおいて、文末に句点「。」があるかないかは語尾のトーン（言い切りか、途中か）を左右する決定的な要素。
   - 外部テキストや字幕データから台本を取り込んだ際、末尾に「。」が抜けているセグメントすべてに一括で「。」を付与（「！」や「？」などの感情記号は保護）。
   - 逆に動画字幕用に末尾の「。」を取り除きたい場合、Shift+クリックで末尾の「。」のみを一括除去可能。
   - 台本ツールバーに「。句点」ボタンを新設。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/periodNormalizer.ts` | 文末句点（。）のスマート付与・除去ユーティリティ（感情記号・改行保護） |
| 新規 | `tests/periodNormalizer.test.ts` | 文末句点付与・除去、複数セグメント一括処理のユニットテスト (4 tests) |
| 新規 | `src/components/GotoLineModal.tsx` | 指定行ジャンプモーダル（行番号入力、先頭/中間/末尾クイックボタン） |
| 変更 | `src/utils/shortcuts.ts` | ショートカット一覧に `Ctrl + G`（指定行ジャンプ）を追加 |
| 変更 | `src/views/TTSView.tsx` | `GotoLineModal` のマウント、`Ctrl+G` リスナー、ツールバーへの「。句点」「行ジャンプ」ボタン追加 |

---

## 3. 詳細仕様

### 3.1 文末句点正規化 (`periodNormalizer.ts`)
- `addTrailingPeriod(text: string): string`:
  - テキスト末尾（空白・改行の前）が `[。！？!?…〜~]` で終わっていない場合のみ「。」を付与。
  - 末尾の改行文字（`\n`）は位置を崩さず維持。
- `removeTrailingPeriod(text: string): string`:
  - テキスト末尾が「。」の場合のみ除去。「！」や「？」など感嘆符・疑問符はそのまま維持。
- `addPeriodsToSegments(segments: TextSegment[])` / `removePeriodsFromSegments(segments: TextSegment[])`:
  - 全セグメントを一括処理し、変更があったセグメント数（`modifiedCount`）を返却。

### 3.2 行ジャンプモーダル (`GotoLineModal.tsx`, `TTSView.tsx`)
- キーボード操作:
  - `Ctrl+G`: モーダルを開く
  - `1〜N` 入力 + `Enter`: 対象行へジャンプしてフォーカス
  - `Esc`: モーダルを閉じる
- ジャンプ動作:
  - 対象セグメントの `activeSegmentId` を更新
  - `tts-seg-${target.id}` を取得し、`scrollIntoView({ behavior: 'smooth', block: 'center' })` でスムーズに中央へスクロール

---

## 4. 検証結果
- Vitest ユニットテスト: 27ファイル 103テスト 全件合格 (`periodNormalizer.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし (479 kB gzip: 126 kB)
- J:\Irodori-TTS クリーン状態維持確認済み
