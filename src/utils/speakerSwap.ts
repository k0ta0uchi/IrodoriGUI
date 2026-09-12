import { TextSegment } from '../types';

/**
 * Get list of distinct speaker IDs currently assigned in the script segments
 */
export function getUniqueSpeakerIdsInScript(segments: TextSegment[]): (number | undefined)[] {
  const seen = new Set<string>();
  const result: (number | undefined)[] = [];

  for (const seg of segments) {
    const key = seg.speakerId !== undefined ? String(seg.speakerId) : '__undefined__';
    if (!seen.has(key)) {
      seen.add(key);
      result.push(seg.speakerId);
    }
  }

  return result;
}

/**
 * Replace all occurrences of a speaker with another speaker in segments.
 * Supports undefined (unassigned/default speaker) as from/to.
 */
export function swapSpeakerInSegments(
  segments: TextSegment[],
  fromSpeakerId: number | undefined,
  toSpeakerId: number | undefined
): { updatedSegments: TextSegment[]; swappedCount: number } {
  let swappedCount = 0;

  const updatedSegments = segments.map((seg) => {
    const isMatch = seg.speakerId === fromSpeakerId;
    if (isMatch) {
      swappedCount++;
      return {
        ...seg,
        speakerId: toSpeakerId,
      };
    }
    return seg;
  });

  return { updatedSegments, swappedCount };
}
