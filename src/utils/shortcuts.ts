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
    ],
  },
  {
    name: '台本編集',
    items: [
      { keyCombo: 'Ctrl + Z', description: '直前の台本操作を元に戻す (Undo)' },
      { keyCombo: 'Ctrl + Y / Ctrl + Shift + Z', description: '元に戻した操作をやり直す (Redo)' },
      { keyCombo: 'Ctrl + G', description: '指定した行番号へ素早くジャンプ' },
      { keyCombo: 'Shift + クリック (台本コピー)', description: '【話者名】付きダイアログ形式でコピー' },
    ],
  },
  {
    name: 'ナビゲーション & ヘルプ',
    items: [
      { keyCombo: '?', description: 'このキーボードショートカット一覧を表示' },
      { keyCombo: 'Esc', description: 'モーダルやダイアログを閉じる' },
    ],
  },
];

export function getShortcutsByCategory(categoryName: string): ShortcutItem[] {
  const category = SHORTCUT_CATEGORIES.find((c) => c.name === categoryName);
  return category ? category.items : [];
}
