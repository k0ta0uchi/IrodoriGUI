import { TextSegment } from '../types';

export type SegmentStatusFilterMode = 'all' | 'completed' | 'pending';

/**
 * Checks if a segment has successfully generated audio
 */
export function isSegmentCompleted(segment: TextSegment): boolean {
  return Boolean(segment.outputPath && segment.status === 'done');
}

/**
 * Checks if a segment is pending generation (not completed or errored/idle)
 */
export function isSegmentPending(segment: TextSegment): boolean {
  return !isSegmentCompleted(segment);
}

/**
 * Counts segment completion statuses
 */
export function countSegmentStatuses(segments: TextSegment[]): {
  total: number;
  completed: number;
  pending: number;
} {
  const total = segments.length;
  let completed = 0;
  for (const seg of segments) {
    if (isSegmentCompleted(seg)) {
      completed++;
    }
  }
  return {
    total,
    completed,
    pending: total - completed,
  };
}

/**
 * Checks if a segment matches the status filter mode
 */
export function matchSegmentStatusFilter(
  segment: TextSegment,
  mode: SegmentStatusFilterMode
): boolean {
  switch (mode) {
    case 'completed':
      return isSegmentCompleted(segment);
    case 'pending':
      return isSegmentPending(segment);
    case 'all':
    default:
      return true;
  }
}
