import { describe, it, expect } from 'vitest';
import { cleanScriptText } from '../src/utils/textCleaner';
import { assistPunctuation } from '../src/utils/punctuationAssist';
import { addTrailingPeriod, removeTrailingPeriod } from '../src/utils/periodNormalizer';
import { stripOuterQuotes, wrapWithQuotes } from '../src/utils/quoteNormalizer';
import { cleanRubyFromText } from '../src/utils/rubyCleaner';

describe('TextContextMenu - Text Transformation Logic', () => {
  it('cleans script text (full-width numbers, extra spaces)', () => {
    const raw = '　こんにちは！１２３　テスト　';
    const cleaned = cleanScriptText(raw);
    expect(cleaned).toBe('こんにちは！123 テスト');
  });

  it('toggles trailing periods correctly', () => {
    const withoutPeriod = 'これは音声合成のテストです';
    const withPeriod = addTrailingPeriod(withoutPeriod);
    expect(withPeriod).toBe('これは音声合成のテストです。');

    const removed = removeTrailingPeriod(withPeriod);
    expect(removed).toBe('これは音声合成のテストです');
  });

  it('toggles Japanese quotes correctly', () => {
    const plain = 'こんにちは';
    const quoted = wrapWithQuotes(plain);
    expect(quoted).toBe('「こんにちは」');

    const unquoted = stripOuterQuotes(quoted);
    expect(unquoted).toBe('こんにちは');
  });

  it('handles furigana / ruby transformation for speech naturalness', () => {
    const rubyText = '彩《いろどり》のテスト';
    const reading = cleanRubyFromText(rubyText, 'keep_reading');
    expect(reading).toBe('いろどりのテスト');

    const kanji = cleanRubyFromText(rubyText, 'keep_kanji');
    expect(kanji).toBe('彩のテスト');
  });

  it('calculates screen boundary clamping properly', () => {
    const windowWidth = 1920;
    const windowHeight = 1080;
    const menuWidth = 260;
    const menuHeight = 420;
    const padding = 12;

    // Normal position
    const clamp = (x: number, y: number) => {
      let nextX = x;
      let nextY = y;
      if (nextX + menuWidth > windowWidth - padding) {
        nextX = Math.max(padding, windowWidth - menuWidth - padding);
      }
      if (nextY + menuHeight > windowHeight - padding) {
        nextY = Math.max(padding, windowHeight - menuHeight - padding);
      }
      return { x: nextX, y: nextY };
    };

    const normal = clamp(100, 200);
    expect(normal.x).toBe(100);
    expect(normal.y).toBe(200);

    // Overflow right/bottom
    const overflow = clamp(1900, 1050);
    expect(overflow.x).toBe(1920 - 260 - 12);
    expect(overflow.y).toBe(1080 - 420 - 12);
  });
});
