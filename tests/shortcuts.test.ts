import { describe, it, expect } from 'vitest';
import { SHORTCUT_CATEGORIES, getShortcutsByCategory } from '../src/utils/shortcuts';

describe('shortcuts utility', () => {
  it('defines standard shortcut categories', () => {
    expect(SHORTCUT_CATEGORIES.length).toBeGreaterThanOrEqual(3);
    expect(SHORTCUT_CATEGORIES.some((c) => c.name === '音声合成')).toBe(true);
    expect(SHORTCUT_CATEGORIES.some((c) => c.name === '台本編集')).toBe(true);
  });

  it('filters shortcuts by category', () => {
    const ttsShortcuts = getShortcutsByCategory('音声合成');
    expect(ttsShortcuts.length).toBeGreaterThanOrEqual(2);
    expect(ttsShortcuts.some((s) => s.keyCombo.includes('Ctrl + Enter'))).toBe(true);
  });
});
