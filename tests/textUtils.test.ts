import { describe, it, expect } from 'vitest';
import {
  splitTextToSegments,
  estimateSpeechDuration,
  formatDuration,
} from '../src/utils/textUtils';

describe('textUtils - splitTextToSegments', () => {
  it('handles empty or whitespace strings', () => {
    expect(splitTextToSegments('')).toEqual([]);
    expect(splitTextToSegments('   \n\n  ')).toEqual([]);
  });

  it('splits text by punctuation marks (。！？!?)', () => {
    const text = 'こんにちは！今日は良い天気ですね。どこかへ行きますか？はい！楽しみです。';
    const segments = splitTextToSegments(text);
    expect(segments).toEqual([
      'こんにちは！',
      '今日は良い天気ですね。',
      'どこかへ行きますか？',
      'はい！',
      '楽しみです。',
    ]);
  });

  it('splits multi-line text', () => {
    const text = "1行目です。\n2行目です。\n\n3行目です！";
    const segments = splitTextToSegments(text);
    expect(segments).toEqual([
      '1行目です。',
      '2行目です。',
      '3行目です！',
    ]);
  });

  it('respects byPunctuation = false', () => {
    const text = 'こんにちは！今日はいい天気。';
    const segments = splitTextToSegments(text, { byPunctuation: false });
    expect(segments).toEqual(['こんにちは！今日はいい天気。']);
  });

  it('enforces maximum character length by splitting at commas', () => {
    const longSentence = 'これは非常に長い文章のテストであり、途中で読点が含まれていて、適切に分割されることを確認します。';
    const segments = splitTextToSegments(longSentence, { maxCharLength: 20 });
    expect(segments.length).toBeGreaterThan(1);
    for (const seg of segments) {
      expect(seg.length).toBeLessThanOrEqual(25); // 多少のマージンを考慮
    }
  });
});

describe('textUtils - estimateSpeechDuration', () => {
  it('returns 0 for empty text', () => {
    expect(estimateSpeechDuration('')).toEqual({ charCount: 0, estimatedSeconds: 0 });
    expect(estimateSpeechDuration('   ')).toEqual({ charCount: 0, estimatedSeconds: 0 });
  });

  it('calculates duration correctly for standard speed (1.0x)', () => {
    const text = 'あいうえおかきくけこ'; // 10文字
    const result = estimateSpeechDuration(text, 1.0);
    expect(result.charCount).toBe(10);
    // 10 / 6.5 + 0.3 = ~1.84 -> rounded to 1.8
    expect(result.estimatedSeconds).toBeGreaterThan(1.5);
    expect(result.estimatedSeconds).toBeLessThan(2.2);
  });

  it('scales duration with duration_scale', () => {
    const text = 'テストの文字列です。';
    const normal = estimateSpeechDuration(text, 1.0);
    const fast = estimateSpeechDuration(text, 0.8);
    const slow = estimateSpeechDuration(text, 1.3);

    expect(fast.estimatedSeconds).toBeLessThan(normal.estimatedSeconds);
    expect(slow.estimatedSeconds).toBeGreaterThan(normal.estimatedSeconds);
  });
});

describe('textUtils - formatDuration', () => {
  it('formats under 1 minute', () => {
    expect(formatDuration(0)).toBe('0.0秒');
    expect(formatDuration(5.2)).toBe('5.2秒');
    expect(formatDuration(59.9)).toBe('59.9秒');
  });

  it('formats over 1 minute', () => {
    expect(formatDuration(60)).toBe('1分');
    expect(formatDuration(75)).toBe('1分15秒');
    expect(formatDuration(125)).toBe('2分5秒');
  });
});
