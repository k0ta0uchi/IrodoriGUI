export interface ShortcutItem {
  keyCombo: string;
  description: string;
}

export interface ShortcutCategory {
  name: string;
  items: ShortcutItem[];
}

export const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  {
    name: '音声合成',
    items: [
      { keyCombo: 'Ctrl + Enter', description: '現在のセグメント音声を単体生成' },
      { keyCombo: 'Ctrl + Shift + Enter', description: '台本全セグメントを一括生成' },
      { keyCombo: '生成と再生を停止 (⏹)', description: '一括生成中の生成ループと自動再生を即座に停止' },
      { keyCombo: 'フッター音量バー / 🔊', description: '自動再生・順番再生・各行プレイヤーの音量を調整・ミュート' },
    ],
  },
  {
    name: '台本編集',
    items: [
      { keyCombo: 'Ctrl + V (入力欄)', description: '複数行を行単位で展開（80文字超のみ分割・v5 タグ保護）' },
      { keyCombo: '右クリック (入力欄)', description: 'テキスト操作・辞書登録などのコンテキストメニューを表示' },
      { keyCombo: 'Ctrl + Z', description: '直前の台本操作を元に戻す (Undo)' },
      { keyCombo: 'Ctrl + Y / Ctrl + Shift + Z', description: '元に戻した操作をやり直す (Redo)' },
      { keyCombo: 'Ctrl + G', description: '指定した行番号へ素早くジャンプ' },
      { keyCombo: 'Shift + クリック (台本コピー)', description: '【話者名】付きダイアログ形式でコピー' },
    ],
  },
  {
    name: 'ナビゲーション & 表示',
    items: [
      { keyCombo: 'Ctrl + ` / Ctrl + L', description: '下部のシステムログトレイを開閉' },
      { keyCombo: 'ヘッダー ☀/🌙', description: 'ライトモード・ダークモードを切り替え' },
      { keyCombo: '?', description: 'この操作・ショートカット一覧を表示' },
      { keyCombo: 'Esc', description: 'モーダルやメニューを閉じる' },
    ],
  },
];

export function getShortcutsByCategory(categoryName: string): ShortcutItem[] {
  const category = SHORTCUT_CATEGORIES.find((c) => c.name === categoryName);
  return category ? category.items : [];
}
