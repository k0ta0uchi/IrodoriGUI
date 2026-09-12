import { describe, it, expect } from 'vitest';
import { estimateSpokenDuration } from '../src/utils/durationEstimator';

describe('durationEstimator', () => {
  it('returns 0 for empty string', () => {
    expect(estimateSpokenDuration('')).toBe(0);
    expect(estimateSpokenDuration('   \n  ')).toBe(0);
  });

  it('estimates duration reasonably for standard Japanese sentence', () => {
    const text = 'こんにちは、今日も一日お疲れ様でした。';
    const dur = estimateSpokenDuration(text, 1.0);
    // ~18 chars + 1 comma + 1 period = around 3.5s ~ 4.5s
    expect(dur).toBeGreaterThan(2.5);
    expect(dur).toBeLessThan(6.0);
  });

  it('scales duration correctly when durationScale changes', () => {
    const text = 'これは音声合成のテストです。';
    const normal = estimateSpokenDuration(text, 1.0);
    const slower = estimateSpokenDuration(text, 1.5);
    const faster = estimateSpokenDuration(text, 0.8);

    expect(slower).toBeGreaterThan(normal);
    expect(faster).toBeLessThan(normal);
  });

  it('adds extra time for pauses and punctuation', () => {
    const shortText = 'あ';
    const pausedText = 'あ……？';
    expect(estimateSpokenDuration(pausedText)).toBeGreaterThan(estimateSpokenDuration(shortText));
  });
});
