import { describe, it, expect } from 'vitest';
import {
  convertFullWidthToHalfWidth,
  cleanInvisibleCharacters,
  sanitizeScriptText,
  sanitizeAllSegments,
} from '../src/utils/textSanitizer';
import { TextSegment } from '../src/types';

describe('textSanitizer', () => {
  it('converts full-width alphanumeric to half-width correctly', () => {
    const full = 'ＴＥＳＴ１２３　ａｂｃ';
    const half = convertFullWidthToHalfWidth(full);
    expect(half).toBe('TEST123　abc');
  });

  it('removes invisible zero-width spaces and collapses excessive spaces', () => {
    const dirty = 'こんにちは\u200B、　　\uFEFF世界！   元気ですか？';
    const cleaned = cleanInvisibleCharacters(dirty);
    expect(cleaned).not.toContain('\u200B');
    expect(cleaned).not.toContain('\uFEFF');
    expect(cleaned).toContain('元気ですか？');
  });

  it('sanitizeScriptText combines full-width conversion and whitespace cleanup', () => {
    const raw = '  第１章：ＡＩの進化  \u200B ';
    const sanitized = sanitizeScriptText(raw);
    expect(sanitized).toBe('第1章：AIの進化');
  });

  it('sanitizeAllSegments processes segments and reports modified count', () => {
    const segments: TextSegment[] = [
      { id: '1', text: '通常テキスト', status: 'idle' },
      { id: '2', text: '第２話：テスト', status: 'idle' },
    ];
    const { updatedSegments, modifiedCount } = sanitizeAllSegments(segments);
    expect(modifiedCount).toBe(1);
    expect(updatedSegments[0].text).toBe('通常テキスト');
    expect(updatedSegments[1].text).toBe('第2話：テスト');
  });
});
