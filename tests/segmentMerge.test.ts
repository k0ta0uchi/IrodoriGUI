import { describe, it, expect } from 'vitest';
import { mergeAdjacentSegments } from '../src/utils/segmentMerge';
import { TextSegment } from '../src/types';

describe('segmentMerge utility', () => {
  const mockSegments: TextSegment[] = [
    { id: '1', text: '前編のセリフです。', speakerId: 1, status: 'completed', outputPath: 'a.wav' },
    { id: '2', text: '後編のセリフです。', speakerId: 1, status: 'completed', outputPath: 'b.wav' },
    { id: '3', text: '3行目のセリフです。', speakerId: 2, status: 'idle' },
  ];

  it('merges adjacent segments cleanly', () => {
    const { updatedSegments, success } = mergeAdjacentSegments(mockSegments, 0);
    expect(success).toBe(true);
    expect(updatedSegments).toHaveLength(2);
    expect(updatedSegments[0].id).toBe('1');
    expect(updatedSegments[0].text).toBe('前編のセリフです。 後編のセリフです。');
    expect(updatedSegments[0].outputPath).toBeUndefined(); // reset
    expect(updatedSegments[0].status).toBe('idle');
    expect(updatedSegments[1].id).toBe('3');
  });

  it('returns false when trying to merge last segment', () => {
    const { updatedSegments, success } = mergeAdjacentSegments(mockSegments, 2);
    expect(success).toBe(false);
    expect(updatedSegments).toHaveLength(3);
  });

  it('handles empty segments gracefully', () => {
    const segs: TextSegment[] = [
      { id: '1', text: '', status: 'idle' },
      { id: '2', text: '内容あり', status: 'idle' },
    ];
    const { updatedSegments, success } = mergeAdjacentSegments(segs, 0);
    expect(success).toBe(true);
    expect(updatedSegments[0].text).toBe('内容あり');
  });
});
