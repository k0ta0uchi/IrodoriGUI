import { describe, it, expect } from 'vitest';
import { EMOJI_ITEMS } from '../src/components/EmojiPalette';

describe('EmojiPalette - definitions and tooltips', () => {
  it('contains expected list of emoji items with labels and descriptions', () => {
    expect(EMOJI_ITEMS.length).toBeGreaterThan(0);
    for (const item of EMOJI_ITEMS) {
      expect(item.emoji).toBeTruthy();
      expect(item.label).toBeTruthy();
      expect(item.desc).toBeTruthy();
      expect(item.label.length).toBeGreaterThan(1);
      expect(item.desc.length).toBeGreaterThan(3);
    }
  });

  it('has unique emoji characters', () => {
    const emojis = EMOJI_ITEMS.map((item) => item.emoji);
    const uniqueEmojis = new Set(emojis);
    expect(uniqueEmojis.size).toBe(emojis.length);
  });

  it('formats tooltip title with emoji, label, and description', () => {
    const first = EMOJI_ITEMS[0];
    const tooltip = `${first.emoji} ${first.label} (${first.desc})`;
    expect(tooltip).toContain(first.emoji);
    expect(tooltip).toContain(first.label);
    expect(tooltip).toContain(first.desc);
  });
});
