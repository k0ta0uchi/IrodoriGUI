import { TextSegment } from '../types';

/**
 * Applies a durationScale override to selected segments (or all segments if targetIds is empty).
 */
export function applyDurationScaleToSegments(
  segments: TextSegment[],
  durationScale: number,
  targetIds?: Set<string>
): { updatedSegments: TextSegment[]; modifiedCount: number } {
  let modifiedCount = 0;

  const updatedSegments = segments.map((seg) => {
    if (targetIds && targetIds.size > 0 && !targetIds.has(seg.id)) {
      return seg;
    }
    if (seg.durationScale !== durationScale) {
      modifiedCount++;
      return {
        ...seg,
        durationScale,
      };
    }
    return seg;
  });

  return { updatedSegments, modifiedCount };
}

/**
 * Applies a volume override to selected segments (or all segments if targetIds is empty).
 */
export function applyVolumeToSegments(
  segments: TextSegment[],
  volume: number,
  targetIds?: Set<string>
): { updatedSegments: TextSegment[]; modifiedCount: number } {
  let modifiedCount = 0;

  const updatedSegments = segments.map((seg) => {
    if (targetIds && targetIds.size > 0 && !targetIds.has(seg.id)) {
      return seg;
    }
    if (seg.volume !== volume) {
      modifiedCount++;
      return {
        ...seg,
        volume,
      };
    }
    return seg;
  });

  return { updatedSegments, modifiedCount };
}
