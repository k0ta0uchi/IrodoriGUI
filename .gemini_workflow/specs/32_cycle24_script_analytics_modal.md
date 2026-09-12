# サイクル24 仕様書: 台本アナリティクス & 配役構成モーダル (Script Analytics Modal)

## 1. 概要と目的
本サイクルでは、ボイスドラマ、動画制作（YMM4/ゆっくり・劇場動画）、ノベルゲーム制作においてクリエイターが「台本全体の文字数・推定完成尺」「各キャラクターのセリフ配分比率（発話バランス）」「生成完了進捗」を一目で把握し、台本バランス調整や制作進行管理を劇的に効率化するアナリティクス機能を実装した。

1. **台本アナリティクス & 配役構成モーダル (`ScriptAnalyticsModal.tsx`)**:
   - 台本ツールバーに「📊 台本分析」ボタンを新設。
   - クリックすると、洗練された計器デザイン（Linear Precision Style）の統計モーダルが展開：
     - **主要指標カード**: 総文字数、推定完成尺（分秒）、生成完了率（% / 完了行数）、1行平均文字数（最長・最短）。
     - **キャラクター別セリフ比率スタックバー**: 文字数比率に応じた鮮やかなマルチカラーの積み上げバーグラフと凡例。
     - **配役別詳細内訳**: 各キャラクターの行数、文字数、全体比率（%）、推定尺、生成済件数をリスト形式で表示。
     - **Markdownレポートコピー機能**: ワンクリックで配役構成テーブル付きのマークダウンレポートをクリップボードにコピー可能。
   - 通しプレビューや録音現場でのディレクション・進捗確認に最適。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/scriptAnalytics.ts` | キャラクター別セリフ集計、発話比率、推定尺、Markdownレポート生成ユーティリティ |
| 新規 | `tests/scriptAnalytics.test.ts` | 配役別集計、空セグメント処理、Markdownレポート生成のユニットテスト (3 tests) |
| 新規 | `src/components/ScriptAnalyticsModal.tsx` | 台本アナリティクス・配役構成可視化モーダルコンポーネント |
| 変更 | `src/views/TTSView.tsx` | ツールバー「台本分析」ボタンの追加、`ScriptAnalyticsModal` のマウント |

---

## 3. 詳細仕様

### 3.1 アナリティクス集計ユーティリティ (`scriptAnalytics.ts`)
- `calculateScriptAnalytics(segments, characters, durationScale)`:
  - `SpeakerAllocation`:
    - `speakerId`, `speakerName`, `lineCount`, `charCount`, `charPercentage`, `estimatedDurationSec`, `completedCount`
  - `ScriptAnalyticsSummary`:
    - `totalSegments`, `totalCharacters`, `totalEstimatedDurationSec`, `averageCharsPerLine`, `maxLineChars`, `minLineChars`, `completedSegments`, `completionPercentage`, `speakerAllocations`
- `generateScriptAnalyticsReport(analytics)`:
  - 全体統計およびMarkdownテーブル形式の配役一覧を出力。

### 3.2 モーダルUI (`ScriptAnalyticsModal.tsx`)
- 背景: 暗色ブラーオーバーレイ (`rgba(0,0,0,0.75)`, `backdropFilter: blur(4px)`)
- カラーパレット:
  - `Signal Teal`, `Acid Lime`, `Lavender Purple`, `Electric Blue`, `Amber`, `Pink`, `Emerald` をローテーション配分
- レポートコピー: コピー完了時にトースト表示 (`✓ レポートをコピーしました`)

---

## 4. 検証結果
- Vitest ユニットテスト: 37ファイル 136テスト 全件合格 (`scriptAnalytics.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし (514 kB gzip: 133 kB)
- J:\Irodori-TTS クリーン状態維持確認済み
