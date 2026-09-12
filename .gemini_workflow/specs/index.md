# IrodoriGUI 配布版リファクタリング仕様書一覧 (Index)

本ディレクトリ（`.gemini_workflow/specs/`）は、**IrodoriGUI（Irodori-TTS Studio）の一般配布に向けた各種機能・UI・設定・文言の包括的仕様書**を管理します。

---

## 📑 仕様書ドキュメント構成

| ファイル | タイトル | 主な内容 |
|---|---|---|
| [01_distribution_and_environment.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/01_distribution_and_environment.md) | **配布環境 & ポータビリティ仕様** | パスハードコードの排除、実行フォルダ相対自動検出、環境設定ガイダンス、フォールバック機構 |
| [02_tutorial_and_guides.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/02_tutorial_and_guides.md) | **チュートリアル & 外部連携ガイド仕様** | ステップ別初回ガイドツアー（モーダル/スライド）、VOICEVOX互換（YMM4・わんコメ）クイックガイド |
| [03_ui_navigation_and_copywriting.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/03_ui_navigation_and_copywriting.md) | **ナビゲーション & 文言シンプル化仕様** | サイドバー名称刷新、各画面のUI文言整理、専門用語の平易化、UIレイアウト見直し |
| [04_settings_and_parameters.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/04_settings_and_parameters.md) | **設定画面 & パラメータ構造仕様** | 基本設定と詳細設定（アコーディオン）の分離、モデルクイック切替、プリセット管理 |
| [05_history_and_audio_workbench.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/05_history_and_audio_workbench.md) | **生成履歴・音声編集ワークベンチ仕様** | 波形ビジュアライザ、A/B比較、一括エクスポート、結合、波形トリミング、設定復元、テイクスタック |
| [06_docked_system_log.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/06_docked_system_log.md) | **ドッキング型システムログトレイ仕様** | 常駐下部ドック、ドラッグリサイズ、リアルタイムストリーミング、自動レベル色分け、検索・コピー・保存 |
| [07_prompt_history.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/07_prompt_history.md) | **指示プロンプト履歴管理仕様** | 声質・演技プロンプトの自動保存、ドロップダウン復元、手動保存、個別削除、上限管理 |
| [08_mcp_server_specification.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/08_mcp_server_specification.md) | **MCP サーバー標準搭載仕様** | AIエージェント（Claude, Antigravity等）向け全機能操作MCP、stdio JSON-RPC、設定ガイド |
| [09_cycle1_workflow_innovations.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/09_cycle1_workflow_innovations.md) | **サイクル1 ワークフロー刷新・実用拡張仕様** | ショートカット、非同期トースト、スティッキーフッター、辞書、スマート無音パディング、プロジェクト保存、SRT字幕、MCP一括演出 |
| [10_cycle2_editing_and_character_enhancements.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/10_cycle2_editing_and_character_enhancements.md) | **サイクル2 台本編集・キャラクター管理・音響最適化仕様** | セグメント複製・行挿入、話者一括割当、キャラ複製・検索、オーディオノーマライズ、リズム整形 |
| [11_cycle3_settings_backup_and_progress_monitoring.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/11_cycle3_settings_backup_and_progress_monitoring.md) | **サイクル3 設定バックアップ・メモリ解放・進捗モニタリング仕様** | 設定JSON保存・読込、GPUメモリ解放、台本一括クリア、一括生成進捗モニタ、お気に入りトグル |
| [12_cycle4_batch_export_and_fine_control.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/12_cycle4_batch_export_and_fine_control.md) | **サイクル4 連番一括エクスポート・精密操作仕様** | 連番WAV一括出力、台本リスト自動生成、セグメントスキップ(Mute)、クイック話速切替 |
| [13_cycle5_dnd_reorder_and_retake.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/13_cycle5_dnd_reorder_and_retake.md) | **サイクル5 D&D並び替え・話者バッジ・別テイク生成仕様** | セグメントD&D並び替え、話者バッジ、別テイク(新シード)生成、行追従スクロール |
| [14_cycle6_history_integration_and_duration_estimation.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/14_cycle6_history_integration_and_duration_estimation.md) | **サイクル6 話速連動再生時間予測・履歴テキストコピー・台本追加仕様** | 話速連動の推定時間、履歴セリフ即座コピー、履歴から台本への行追加 |
| [15_cycle7_search_replace_and_smart_split.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/15_cycle7_search_replace_and_smart_split.md) | **サイクル7 台本一括検索置換・長文自動分割・再生速度切替仕様** | 台本一括検索・置換モーダル、256文字超過のスマート自動分割、再生速度(1.0x-2.0x)切替 |
| [16_cycle8_text_sanitizer_batch_selection_and_pinned_characters.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/16_cycle8_text_sanitizer_batch_selection_and_pinned_characters.md) | **サイクル8 台本表記ゆれ正規化・複数行一括操作・お気に入り話者ピン留め仕様** | 全角英数半角化・不要空白除去、選択行の一括削除＆ミュート切替、話者ピン留め(⭐) |
| [17_cycle9_history_search_filter_and_batch_append.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/17_cycle9_history_search_filter_and_batch_append.md) | **サイクル9 履歴話者絞り込み・複数テイク一括台本追加仕様** | 履歴の話者別絞り込みフィルター、選択テイクの台本一括追加 |
| [18_cycle10_quick_presets_and_script_clipboard.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/18_cycle10_quick_presets_and_script_clipboard.md) | **サイクル10 パラメータクイックプリセット・台本クリップボードエクスポート・スマート個別ダウンロード仕様** | 会話/ナレーション/感情強調プリセット＆上書き保存、台本テキスト(プレーン/話者付)コピー、スマート連番ファイル名保存 |
| [19_cycle11_script_stats_and_continuous_playback.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/19_cycle11_script_stats_and_continuous_playback.md) | **サイクル11 台本統計・推定完成尺インジケーター & 通しプレビュー連続再生仕様** | 全文文字数・推定完成尺(MM:SS)・生成完了率のリアルタイム表示、台本上から順次再生する通し試聴・自動追従 |
| [20_cycle12_segment_individual_acting_and_speed.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/20_cycle12_segment_individual_acting_and_speed.md) | **サイクル12 セグメント個別演技指示・感情クイックチップ・個別話速微調整仕様** | セリフ単位の感情アコーディオン、喜怒哀楽囁き叫びクイックチップ、行ごとの話速スケール微調整 |
| [21_cycle13_characters_audio_preview_and_clipboard_import.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/21_cycle13_characters_audio_preview_and_clipboard_import.md) | **サイクル13 キャラクター参照音声プレビュー・台本作成連携 & クリップボード即座台本インポート仕様** | 参照WAVのワンクリック試聴、キャラから台本への直通連携、クリップボードからの即座台本展開 |
| [22_cycle14_history_analytics_cleanup_and_export.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/22_cycle14_history_analytics_cleanup_and_export.md) | **サイクル14 履歴統計サマリー・未お気に入り一括整理 & 履歴テキストエクスポート仕様** | 履歴総再生時間・件数メーター、未お気に入りテイク一括整理、履歴セリフ・話者リストのコピー書き出し |
| [23_cycle15_undo_redo_and_shortcuts_guide.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/23_cycle15_undo_redo_and_shortcuts_guide.md) | **サイクル15 台本編集の Undo/Redo 履歴スタック & キーボードショートカット一覧ガイド仕様** | 台本操作(追加/削除/D&D/分割/置換等)のUndo/Redo(Ctrl+Z/Ctrl+Y)、操作一覧モーダル(?) |
| [24_cycle16_auto_save_draft_and_punctuation_assist.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/24_cycle16_auto_save_draft_and_punctuation_assist.md) | **サイクル16 台本自動下書き保存（オートセーブ＆復元） & 読点アシスト（息継ぎ・ブレス挿入）仕様** | 台本自動下書き保存/復元(debounce)、読点自動補正(息継ぎ)、文字数・上限超過警告バッジ |
| [25_cycle17_character_management_sort_and_backup.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/25_cycle17_character_management_sort_and_backup.md) | **サイクル17 キャラクター管理のソート切替・統計サマリー & JSONバックアップ・復元仕様** | キャラ一覧ソート(⭐/名前/ID/音声有無)、統計サマリー、JSONバックアップ・復元 |
| [26_cycle18_goto_line_and_period_normalizer.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/26_cycle18_goto_line_and_period_normalizer.md) | **サイクル18 指定行ジャンプ (Ctrl+G) & 文末句点（。）一括付与・除去仕様** | 行ジャンプモーダル(Ctrl+G)、文末句点スマート付与・除去(Shift+クリック) |
| [27_cycle19_speaker_swap_and_segment_merge.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/27_cycle19_speaker_swap_and_segment_merge.md) | **サイクル19 話者一括置換 (配役変更) & セグメント結合 (マージ)仕様** | 話者一括置換モーダル、下の行とのテキスト結合マージ(Combine) |
| [28_cycle20_quote_normalizer_and_segment_volume.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/28_cycle20_quote_normalizer_and_segment_volume.md) | **サイクル20 セリフ括弧（「」）一括整形 & セグメント音量微調整倍率仕様** | かぎ括弧一括除去・付与(「」括弧ボタン)、各セグメントの音量倍率(50%-150%)オーバーライド |
| [29_cycle21_params_diff_and_overlength_filter.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/29_cycle21_params_diff_and_overlength_filter.md) | **サイクル21 設定変更差分ハイライト・個別リセット & 長文行フィルタートグル仕様** | 設定項目別初期値復元ボタン、変更中パラメータ数バッジ、200文字以上セグメントの絞り込み表示 |
| [30_cycle22_history_sort_and_segment_status_filter.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/30_cycle22_history_sort_and_segment_status_filter.md) | **サイクル22 履歴多角並び替え（ソート） & 台本生成状況フィルター仕様** | 履歴の最新順/作成順/尺長短/文字数ソート、台本「全行/完了/未生成」クイックフィルター |
| [31_cycle23_ruby_cleaner_and_batch_param_apply.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/31_cycle23_ruby_cleaner_and_batch_param_apply.md) | **サイクル23 ルビ・読み仮名記号整形 & 選択行への話速・音量一括適用仕様** | 青空文庫/括弧ルビ除去・読み置換(ルビ整形)、選択行への話速・音量一括クイックチップ |
| [32_cycle24_script_analytics_modal.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/32_cycle24_script_analytics_modal.md) | **サイクル24 台本アナリティクス & 配役構成モーダル仕様** | キャラクター別セリフ比率スタックバー、配役別文字数/推定尺/完了率、Markdownレポートコピー |
| [33_cycle25_silence_pause_segment.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/33_cycle25_silence_pause_segment.md) | **サイクル25 無音・ポーズ（間）セグメント機能仕様** | セリフ間への沈黙・ポーズ挿入、Pure TS 24kHz無音WAV生成、秒数クイック切替、プレビュー・結合シームレス対応 |
| [34_cycle26_script_speaker_filter.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/34_cycle26_script_speaker_filter.md) | **サイクル26 台本における話者別絞り込みフィルター仕様** | 台本内の登場話者を自動集計、話者別クイックチップ、特定キャラクターのセリフ抽出＆一括操作連動 |
| [35_cycle27_audio_player_loop_and_audition.md](file:///C:/Workspace/IrodoriGUI/.gemini_workflow/specs/35_cycle27_audio_player_loop_and_audition.md) | **サイクル27 音声プレイヤー ループ再生 & 精密検聴機能仕様** | ワンクリック・ループ再生トグル、0.75xスロー検聴を含む統一再生速度サイクル、全プレイヤー連携 |

---

## 🎨 デザイン規範 (Design Aesthetics: Midnight Precision Instrument)

すべてのUIコンポーネントは `DESIGN.md` の Linear Style デザイン原則に厳格に準拠します：

- **カラーパレット階層**:
  - `Void` (`#08090a`): 最背面キャンバス
  - `Carbon` (`#0f1011`): サイドバー、ベースコンテナ
  - `Obsidian` (`#161718`): カード、入力サーフェス、パネル
  - `Graphite` (`#23252a`): 精密境界線（1px Hairline）
  - `Acid Lime` (`#e4f222`): メインCTA、音声合成実行、重要なフォーカス
  - `Signal Teal` (`#00f5d4`): アニメモデル、セカンダリアクセント
  - `Paper` (`#ffffff`): ヘッドライン、高コントラスト文字
  - `Mist` (`#d0d6e0`): メイン本文、通常テキスト
  - `Fog` (`#8a8f98`): サブテキスト、ラベル
- **タイポグラフィ**:
  - システムフォント（Inter, Segoe UI）、モノスペースフォント（JetBrains Mono）による計器感
- **インタラクション**:
  - 120ms〜200ms のマイクロアニメーション、ホバーフィードバック、プレースホルダー画像の禁止
