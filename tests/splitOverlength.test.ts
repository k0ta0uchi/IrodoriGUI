import { describe, it, expect } from 'vitest';
import { splitOverlengthText, autoSplitOverlengthSegments } from '../src/utils/splitOverlength';
import { TextSegment } from '../src/types';

describe('splitOverlength', () => {
  it('returns original string if text is shorter than maxLen', () => {
    const text = '短いテキストです。';
    const result = splitOverlengthText(text, 250);
    expect(result).toEqual([text]);
  });

  it('splits at sentence boundaries (。) when text exceeds maxLen', () => {
    const s1 = '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。';
    const s2 = '何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。';
    const combined = s1 + s2;
    const maxLen = 35;

    const result = splitOverlengthText(combined, maxLen);
    expect(result.length).toBeGreaterThan(1);
    for (const chunk of result) {
      expect(chunk.length).toBeLessThanOrEqual(maxLen);
    }
  });

  it('autoSplitOverlengthSegments preserves speakerId and caption', () => {
    const longText = 'A'.repeat(300);
    const segments: TextSegment[] = [
      { id: 'seg1', text: '通常テキスト', speakerId: 1, caption: '元気', status: 'idle' },
      { id: 'seg2', text: longText, speakerId: 2, caption: '落ち着いて', status: 'idle' },
    ];

    const { updatedSegments, splitCount } = autoSplitOverlengthSegments(segments, 200);
    expect(splitCount).toBe(1);
    expect(updatedSegments.length).toBe(3); // seg1 + 2 parts for seg2
    expect(updatedSegments[0].id).toBe('seg1');
    expect(updatedSegments[1].speakerId).toBe(2);
    expect(updatedSegments[1].caption).toBe('落ち着いて');
    expect(updatedSegments[2].speakerId).toBe(2);
    expect(updatedSegments[2].caption).toBe('落ち着いて');
  });
});
