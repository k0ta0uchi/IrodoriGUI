import { TextSegment } from '../types';

export interface SearchMatch {
  segmentId: string;
  segmentIndex: number;
  count: number;
}

/**
 * Finds all occurrences of `query` in the segments array.
 */
export function findQueryMatches(segments: TextSegment[], query: string): SearchMatch[] {
  if (!query || query.trim() === '') return [];

  const matches: SearchMatch[] = [];
  const lowerQuery = query.toLowerCase();

  segments.forEach((seg, idx) => {
    let count = 0;
    let pos = 0;
    const textLower = seg.text.toLowerCase();
    while ((pos = textLower.indexOf(lowerQuery, pos)) !== -1) {
      count++;
      pos += lowerQuery.length;
    }

    if (count > 0) {
      matches.push({
        segmentId: seg.id,
        segmentIndex: idx,
        count,
      });
    }
  });

  return matches;
}

/**
 * Replaces occurrences of `query` with `replacement` in all or a specific segment.
 */
export function replaceQueryInSegments(
  segments: TextSegment[],
  query: string,
  replacement: string,
  targetSegmentId?: string
): { updatedSegments: TextSegment[]; replaceCount: number } {
  if (!query || query === replacement) {
    return { updatedSegments: [...segments], replaceCount: 0 };
  }

  let replaceCount = 0;

  const updatedSegments = segments.map((seg) => {
    if (targetSegmentId && seg.id !== targetSegmentId) {
      return seg;
    }

    if (!seg.text.includes(query)) {
      return seg;
    }

    // Count occurrences
    const occurrences = seg.text.split(query).length - 1;
    replaceCount += occurrences;

    const newText = seg.text.split(query).join(replacement);
    return {
      ...seg,
      text: newText,
      // Reset status to idle if modified and previously had audio
      status: occurrences > 0 && seg.outputPath ? ('idle' as const) : seg.status,
    };
  });

  return { updatedSegments, replaceCount };
}
