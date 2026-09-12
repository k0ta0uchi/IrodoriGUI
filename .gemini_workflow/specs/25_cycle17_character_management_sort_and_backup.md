# サイクル17 仕様書: キャラクター管理のソート切替・統計サマリー & JSONバックアップ・復元

## 1. 概要と目的
本サイクルでは、VOICEVOX 互換話者・キャラクターを多数登録・運用するクリエイターに向けて、キャラクター管理画面（`CharactersView.tsx`）の検索性、一覧性、データ保護性を大幅に強化した。

1. **キャラクター一覧のマルチモードソート切替 (Character Multi-mode Sorting)**:
   - 「⭐ ピン留め優先（既定）」だけでなく、話者数の増加に応じた以下の並び順に即座に切り替え可能：
     - `⭐ ピン留め優先`: お気に入り話者を最上段に配置
     - `🔤 名前昇順`: 五十音・アルファベット順に整列
     - `🔢 話者ID順`: VOICEVOX 話者ID (`speaker_id`: 0, 1, 2...) 順に整列
     - `🎙️ 参照音声あり優先`: 参照音声（WAV）が設定されている完成度の高いキャラを優先表示
2. **リアルタイム統計サマリーメーター (Character Analytics Meter)**:
   - 画面上部ヘッダーに、登録話者総数、⭐ピン留め数、参照音声設定済数をリアルタイム集計表示。
   - 検索フィルター入力時には「(該当: N 人)」と動的に件数をフィードバック。
3. **キャラクター定義のJSON一括バックアップ＆復元 (JSON Backup & Restore)**:
   - 「📤 バックアップ」ボタン: 全キャラクターの名前、話者ID、参照音声パス、指示プロンプト、LoRA等の設定を `characters_backup_YYYY-MM-DD.json` としてエクスポート保存。
   - 「📥 復元」ボタン: バックアップしたJSONファイルを読み込み、既存のキャラクターリストへの「追加（マージ）」または「上書き」を選択して安全に復元。
   - PC移行時や環境再構築、キャラクタープリセットの配布・共有がワンクリックで完了。

---

## 2. 変更・追加ファイル一覧

| 種別 | ファイルパス | 役割 |
|---|---|---|
| 新規 | `src/utils/characterExportImport.ts` | キャラクターJSONエクスポート・パース・各種ソート・統計計算ユーティリティ |
| 新規 | `tests/characterExportImport.test.ts` | キャラクターJSONエクスポート・インポート、ソート4種、統計計算のユニットテスト (4 tests) |
| 変更 | `src/views/CharactersView.tsx` | ソートモード選択、統計サマリー表示、バックアップ/復元ボタンの追加とハンドラ実装 |

---

## 3. 詳細仕様

### 3.1 キャラクターバックアップ・データフォーマット (`characterExportImport.ts`)
```json
{
  "version": 1,
  "exportedAt": "2026-09-13T02:15:00.000Z",
  "count": 3,
  "characters": [
    {
      "id": "char_1",
      "speaker_id": 0,
      "speaker_uuid": "...",
      "name": "アリス",
      "ref_wavs": ["J:/Irodori-TTS/voices/alice.wav"],
      "speaker_embed": "",
      "lora_adapter": "",
      "caption": "明るく元気な声"
    }
  ]
}
```

### 3.2 復元時のマージ/上書きハンドリング
- ファイル選択後、`parseCharactersFromJson` でバリデーション。
- 既存キャラクターが存在する場合、確認ダイアログで「現在のリストに追加（OK）」または「上書き（キャンセル）」を選択可能。
- 追加モード時は ID 競合を回避し、`speaker_id` を自動採番して安全に追加。

### 3.3 ソートモード (`sortCharactersBy`)
- `pins`: ピン留めされたキャラクターを上位に、同グループ内は `speaker_id` 昇順。
- `name`: `localeCompare(..., 'ja')` による五十音・辞書順。
- `id`: `speaker_id` 昇順。
- `hasAudio`: `ref_wavs.length > 0` を上位に、同グループ内は `speaker_id` 昇順。

---

## 4. 検証結果
- Vitest ユニットテスト: 26ファイル 99テスト 全件合格 (`characterExportImport.test.ts` 含む)
- TypeScript 型チェック: `tsc --noEmit` エラーなし
- Vite ビルド: `npm run build` エラーなし (472 kB gzip: 124 kB)
- J:\Irodori-TTS クリーン状態維持確認済み
