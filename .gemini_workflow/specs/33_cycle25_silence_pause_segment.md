# サイクル25 仕様書: 無音・ポーズ（間）セグメント機能 (Silence & Pause Segment)

## 1. 概要・背景
台本制作やドラマ・ナレーション・掛け合い動画（YMM4など）の音声制作現場において、「セリフとセリフの間の沈黙（ポーズ、息を呑む間、思考の間合い）」は極めて重要です。
従来のTTSシステムでは、余白を作るために外部動画編集ソフト側で手動でクリップを離すか、無音のWAVを別途用意して並べる必要がありました。

本機能では、台本内の任意の位置にワンクリックで「無音・ポーズ（間）セグメント」を挿入でき、ブラウザ内のPure TypeScriptで指定秒数の完全無音WAV（24kHz 16-bit PCM RIFF WAV）を自動生成し、Data URLとしてセグメントに保持します。これにより、外部サーバーへのAPI通信なしに通しプレビュー再生や音声結合時に意図通りの自然な間合いを実現します。

---

## 2. 主な仕様と機能

### 2.1 無音WAVジェネレーター (`silenceWavGenerator.ts`)
- **サンプリングレート**: 24kHz (Irodori-TTS互換)
- **フォーマット**: 16-bit リニアPCM、モノラル、RIFF WAV
- **生成方式**:
  - `generateSilenceWav(durationSeconds, sampleRate)`: ArrayBufferを生成
  - `generateSilenceWavDataUrl(durationSeconds, sampleRate)`: `data:audio/wav;base64,...` 文字列を生成
- **パフォーマンス**: 完全クライアントサイド実行。ミリ秒未満で即時生成。

### 2.2 セグメントデータモデルの拡張 (`TextSegment`)
- `isSilence?: boolean`: 無音セグメントフラグ
- `silenceDuration?: number`: ポーズ秒数（デフォルト 0.5秒）

### 2.3 UI/UX統合 (`TTSView.tsx`)
- **行アクション「間を追加」ボタン**:
  - 各セグメント行アクションバーに「間を追加」ボタン（`<Clock size={12} />`）を配置。
  - ワンクリックで直下に0.5秒の無音セグメントを即座に挿入。
- **無音セグメント専用カードUI**:
  - `seg.isSilence` の場合、テキスト入力欄の代わりにミントカラーのダッシュ枠で囲まれた直感的なポーズコントロールカードを表示。
  - **長さ切り替えチップ**: `[0.2s]`, `[0.3s]`, `[0.5s]`, `[1.0s]`, `[1.5s]`, `[2.0s]`, `[3.0s]` をワンクリックで即座に変更可能。
  - 行ヘッダーに「⏸️ 無音 0.5 秒」バッジを表示。
- **ワークフロー自動最適化**:
  - 一括生成（`handleSynthesizeAll`）実行時、無音セグメントはTTSモデルに送らずスキップ（無駄なGPUリソース消費を防止）。
  - 通しプレビュー再生（`handlePlayAll`, `playSegmentAtSequenceIndex`）および個別試聴バー（`SegmentAudioBar`）は Data URL をサポートし、指定秒数だけ停止（再生）してシームレスに次の行へ遷移。

---

## 3. テストと検証
- `tests/silenceWavGenerator.test.ts`:
  - 正常系: 正しいWAVヘッダー（RIFF, WAVE, fmt , data）、サイズ計算、PCMゼロ値の検証
  - Data URL生成: Base64エンコードおよびプレフィックスの検証
  - 境界値: 0秒、極小秒数、秒数丸め
- 全38テストファイル・139テスト PASS
- TypeScript型チェック & Viteビルド 成功
