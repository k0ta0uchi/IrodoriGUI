import { TextSegment } from '../types';

export interface FilteredSegmentItem {
  segment: TextSegment;
  originalIndex: number;
}

export const OVERLENGTH_WARNING_THRESHOLD = 200;
export const OVERLENGTH_MAX_LIMIT = 256;

/**
 * Checks if a segment exceeds the warning or max limit threshold
 */
export function isSegmentOverlength(
  segment: TextSegment,
  threshold: number = OVERLENGTH_WARNING_THRESHOLD
): boolean {
  return (segment.text || '').length >= threshold;
}

/**
 * Counts how many segments exceed the threshold
 */
export function countOverlengthSegments(
  segments: TextSegment[],
  threshold: number = OVERLENGTH_WARNING_THRESHOLD
): number {
  return segments.filter((s) => isSegmentOverlength(s, threshold)).length;
}

/**
 * Returns filtered list of overlength segments with their original 0-based indices preserved
 */
export function getOverlengthSegmentsWithIndex(
  segments: TextSegment[],
  threshold: number = OVERLENGTH_WARNING_THRESHOLD
): FilteredSegmentItem[] {
  const result: FilteredSegmentItem[] = [];
  for (let i = 0; i < segments.length; i++) {
    if (isSegmentOverlength(segments[i], threshold)) {
      result.push({
        segment: segments[i],
        originalIndex: i,
      });
    }
  }
  return result;
}
