import { describe, it, expect } from 'vitest';
import {
  getUniqueSpeakerIdsInScript,
  swapSpeakerInSegments,
} from '../src/utils/speakerSwap';
import { TextSegment } from '../src/types';

describe('speakerSwap utility', () => {
  const mockSegments: TextSegment[] = [
    { id: '1', text: 'セリフ1', speakerId: 0, status: 'idle' },
    { id: '2', text: 'セリフ2', speakerId: 1, status: 'idle' },
    { id: '3', text: 'セリフ3', speakerId: 0, status: 'idle' },
    { id: '4', text: 'セリフ4', speakerId: undefined, status: 'idle' },
  ];

  it('extracts unique speaker IDs correctly', () => {
    const ids = getUniqueSpeakerIdsInScript(mockSegments);
    expect(ids).toEqual([0, 1, undefined]);
  });

  it('swaps speaker IDs and counts correctly', () => {
    const { updatedSegments, swappedCount } = swapSpeakerInSegments(mockSegments, 0, 2);
    expect(swappedCount).toBe(2);
    expect(updatedSegments[0].speakerId).toBe(2);
    expect(updatedSegments[1].speakerId).toBe(1);
    expect(updatedSegments[2].speakerId).toBe(2);
    expect(updatedSegments[3].speakerId).toBeUndefined();
  });

  it('swaps undefined (default) speaker to specific speaker', () => {
    const { updatedSegments, swappedCount } = swapSpeakerInSegments(mockSegments, undefined, 5);
    expect(swappedCount).toBe(1);
    expect(updatedSegments[3].speakerId).toBe(5);
  });
});
