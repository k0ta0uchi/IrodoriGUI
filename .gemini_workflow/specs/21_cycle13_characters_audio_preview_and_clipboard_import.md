# サイクル13 仕様書: キャラクター参照音声プレビュー・台本作成連携 & クリップボード即座台本インポート

## 1. 概要と目的
本サイクルでは、ユーザーが制作の起点とする「キャラクター選択・音声確認」から「台本入力」への導線を極限までスムーズにする。

1. **キャラクター参照音声（WAV）のワンクリック試聴プレビュー (Reference Audio Instant Preview)**:
   - キャラクター管理画面（`CharactersView`）に登録されている各参照WAVファイルの行頭に、ミニマルな再生/停止ボタン（▶️ / ⏹️）を設置。
   - エクスプローラーを開くことなく、GUI上でキャラクターの元音声をその場で確認可能。
2. **「🎙️ 台本を作成」ワンクリック連携 (Character Quick Script Launch)**:
   - 各キャラクターカードのヘッダーに「🎙️ 台本を作成」ボタンを新設。
   - クリックすると自動的に台本作成画面（`TTSView`）へ切り替わり、そのキャラクターおよび参照音声・指示プロンプトがアクティブに選択された状態になる。
3. **クリップボードからの即座台本インポート＆自動展開 (Clipboard Script Quick Import)**:
   - 台本ツールバーに「📋 貼付展開」ボタンを配置。
   - メモ帳やブラウザでコピーした台本テキストを、ファイル保存することなく1クリックでセグメントへ自動分解展開（複数行は行単位、長文は句点文境界で自動展開）。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/clipboardImport.ts` | クリップボード文字列のパース・行/文単位セグメント展開ユーティリティ |
| 新規 | `tests/clipboardImport.test.ts` | クリップボード展開のユニットテスト (4 tests) |
| 変更 | `src/views/CharactersView.tsx` | 参照WAVの再生/停止プレビュープレイヤー、非表示オーディオ要素、「台本を作成」ボタン追加 |
| 変更 | `src/views/TTSView.tsx` | `targetCharacterId` 自動選択連携、台本ツールバーへの「📋 貼付展開」ボタン追加 |
| 変更 | `src/App.tsx` | `CharactersView` の「台本を作成」から `TTSView` への遷移・話者連携配線 |

---

## 3. 詳細仕様

### 3.1 クリップボード即座台本展開 (`clipboardImport.ts`, `TTSView.tsx`)
- `navigator.clipboard.readText()` によりクリップボードテキストを取得。
- `parseClipboardTextToSegments(rawText)`:
  - 複数行テキストの場合: 改行でセグメント化（空行は自動除外）。
  - 単一行の長文テキストの場合: 句点（`。！？`）境界で自然な文章単位に自動分割。
- 現在の台本が空行1行だけの場合はその場に展開。既存セグメントがある場合は末尾へ追加。

### 3.2 参照音声のプレビュープレイヤー (`CharactersView.tsx`)
- 各参照WAVアイテム行に `20px` の丸型プレビューボタン（`Play` / `Square`）。
- 再生中は枠線が `Acid Lime` にハイライト。
- 別の参照WAVを再生した場合は前回の音声を自動停止し、新音声をスムーズに再生。再生終了時に自動リセット。

### 3.3 キャラクターからの台本作成連携 (`App.tsx`, `CharactersView.tsx`, `TTSView.tsx`)
- キャラクターカードの「🎙️ 台本を作成」をクリック。
- `App.tsx` の `handleSelectCharacterForTTS(charId)` が呼び出され、`activeTab` を `'tts'` に切り替え、`targetCharacterId` を伝達。
- `TTSView` 側で即座にその話者をロードし、参照音声や指示文書が展開される。

---

## 4. 検証結果
- Vitest ユニットテスト: 20ファイル 80テスト 全件合格 (`clipboardImport.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし（警告なし）
