# サイクル21 仕様書: 設定変更差分ハイライト・個別リセット & 長文行フィルタートグル

## 1. 概要と目的
本サイクルでは、音声合成の微調整を重ねるクリエイターが「どのパラメータを初期値から変更したか」を一目で把握してワンクリックで個別復元できるUI/UX改善と、長文台本における文字数超過リスクをピンポイントで確認・対処できるフィルタリング機能を実装した。

1. **設定パラメータ変更差分ハイライト＆個別ワンクリック初期化 (Parameter Diff Highlight & Per-Field Reset)**:
   - 音声合成モデルの推論パラメータ（CFGスケール、推論ステップ、話速、無音パディング、ノイズ抑制、TeaCache等）は多岐にわたり、試行錯誤の過程で初期推奨値から変更した箇所が分からなくなりやすい。
   - 各スライダーや入力欄の横に、初期推奨値と異なる値になっている場合に `● 初期値: XX に戻す` ボタンを Signal Teal でスマートに表示。
   - クリックするとその項目のみをピンポイントで初期推奨値に復元可能（全リセットする必要がない）。
   - 設定画面上部ヘッダーにも「● N項目変更中」サマリーバッジを表示し、全体のカスタマイズ状況を直感的に把握可能。

2. **長文行（過長セグメント）フィルタートグル (Overlength Script Filter)**:
   - Irodori-TTS のテキスト長上限（256文字）や推奨上限（200文字）に近いセグメントが存在する場合、台本ツールバーに「長文絞込 (N件)」トグルボタンを表示。
   - クリックすると、200文字以上の長文セグメントのみが瞬時に絞り込み表示され、元の行番号（「第○行」）を維持したままピンポイントで確認・手動編集・自動分割が可能。
   - 絞り込み表示中は上部に警告バナーと「すべての行を表示」リンクが表示され、いつでも即座に通常台本表示へ復帰可能。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/paramsDiff.ts` | 設定パラメータ変更検知、差分項目抽出、個別リセット、初期値フォーマットユーティリティ |
| 新規 | `tests/paramsDiff.test.ts` | パラメータ変更判定、個別リセット、ツールチップ表示のユニットテスト (4 tests) |
| 新規 | `src/utils/overlengthFilter.ts` | 200文字以上/256文字超過セグメントの判定、件数カウント、行番号維持フィルタリングユーティリティ |
| 新規 | `tests/overlengthFilter.test.ts` | 閾値判定、件数カウント、元インデックス保持のユニットテスト (3 tests) |
| 変更 | `src/views/SettingsView.tsx` | 設定上部変更数バッジ、各スライダー横のワンクリック個別初期化ボタン |
| 変更 | `src/views/TTSView.tsx` | ツールバー長文絞り込みボタン、台本リストの長文フィルタリング描画、フィルター案内バー |

---

## 3. 詳細仕様

### 3.1 設定変更検知・個別初期化 (`paramsDiff.ts`, `SettingsView.tsx`)
- `isParamModified(key, currentParams, defaultParams)`:
  - 対象パラメータが初期推奨値から変更されているかを厳密に判定。
- `getModifiedParamKeys(currentParams, defaultParams)`:
  - `text`, `caption`, `prompt` を除外した設定パラメータのうち、変更されているキーの一覧を返却。
- `resetSingleParam(currentParams, key, defaultParams)`:
  - 対象キーのみを初期値で上書きした新しい `GenerationParams` を生成して返却。
- `renderParamResetBadge(key)`:
  - 変更がある場合のみ、`<RotateCcw size={9} /> 初期値: {defVal}` ボタンをレンダリング。

### 3.2 長文フィルタートグル (`overlengthFilter.ts`, `TTSView.tsx`)
- `isSegmentOverlength(segment, threshold = 200)`:
  - セグメントの文字数が警告閾値以上かを判定。
- ツールバーボタン:
  - `overlengthWarningCount > 0` の場合にのみ「長文絞込 (N)」ボタンが出現。
  - トグルON時は Acid Lime 背景でアクティブ表示。
- 台本表示:
  - `filterOverlengthOnly` 有効時、`!isSegmentOverlength(seg, 200)` の行をスキップしてレンダリング。
  - 元の `idx`（行番号）がそのまま維持されるため、他の編集操作や音声生成と完全に連動。

---

## 4. 検証結果
- Vitest ユニットテスト: 32ファイル 120テスト 全件合格 (`paramsDiff.test.ts`, `overlengthFilter.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし (494 kB gzip: 129 kB)
- J:\Irodori-TTS クリーン状態維持確認済み
