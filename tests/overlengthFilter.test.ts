import { describe, it, expect } from 'vitest';
import {
  isSegmentOverlength,
  countOverlengthSegments,
  getOverlengthSegmentsWithIndex,
  OVERLENGTH_WARNING_THRESHOLD,
} from '../src/utils/overlengthFilter';
import { TextSegment } from '../src/types';

describe('overlengthFilter utility', () => {
  const segShort: TextSegment = { id: 's1', text: 'こんにちは', status: 'idle' };
  const segLong200: TextSegment = { id: 's2', text: 'あ'.repeat(200), status: 'idle' };
  const segLong260: TextSegment = { id: 's3', text: 'い'.repeat(260), status: 'idle' };
  const segments: TextSegment[] = [segShort, segLong200, segLong260];

  it('correctly identifies overlength segments by threshold', () => {
    expect(isSegmentOverlength(segShort, 200)).toBe(false);
    expect(isSegmentOverlength(segLong200, 200)).toBe(true);
    expect(isSegmentOverlength(segLong260, 256)).toBe(true);
    expect(isSegmentOverlength(segLong200, 256)).toBe(false);
  });

  it('counts overlength segments', () => {
    expect(countOverlengthSegments(segments, 200)).toBe(2);
    expect(countOverlengthSegments(segments, 256)).toBe(1);
    expect(countOverlengthSegments([], 200)).toBe(0);
  });

  it('preserves original indices when filtering', () => {
    const filtered = getOverlengthSegmentsWithIndex(segments, 200);
    expect(filtered.length).toBe(2);
    expect(filtered[0].originalIndex).toBe(1);
    expect(filtered[0].segment.id).toBe('s2');
    expect(filtered[1].originalIndex).toBe(2);
    expect(filtered[1].segment.id).toBe('s3');
  });
});
