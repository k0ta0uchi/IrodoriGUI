import { describe, it, expect } from 'vitest';
import {
  applyDurationScaleToSegments,
  applyVolumeToSegments,
} from '../src/utils/batchParamApply';
import { TextSegment } from '../src/types';

describe('batchParamApply utility', () => {
  const segments: TextSegment[] = [
    { id: '1', text: 'セリフ1', durationScale: 1.0, volume: 1.0 },
    { id: '2', text: 'セリフ2', durationScale: 1.0, volume: 1.0 },
  ];

  it('bulk applies durationScale to target segments', () => {
    const { updatedSegments, modifiedCount } = applyDurationScaleToSegments(
      segments,
      1.2,
      new Set(['1'])
    );
    expect(modifiedCount).toBe(1);
    expect(updatedSegments[0].durationScale).toBe(1.2);
    expect(updatedSegments[1].durationScale).toBe(1.0);
  });

  it('bulk applies volume to target segments', () => {
    const { updatedSegments, modifiedCount } = applyVolumeToSegments(
      segments,
      1.5,
      new Set(['1', '2'])
    );
    expect(modifiedCount).toBe(2);
    expect(updatedSegments[0].volume).toBe(1.5);
    expect(updatedSegments[1].volume).toBe(1.5);
  });
});
