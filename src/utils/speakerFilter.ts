import { TextSegment } from '../types';

export type SpeakerFilterValue = 'all' | 'unassigned' | number;

export interface SpeakerCountInfo {
  all: number;
  unassigned: number;
  bySpeaker: Record<number, number>;
}

/**
 * 台本セグメント内の話者ごとの行数を集計します
 */
export function getSpeakerCountsInSegments(segments: TextSegment[]): SpeakerCountInfo {
  let unassigned = 0;
  const bySpeaker: Record<number, number> = {};

  for (const seg of segments) {
    if (seg.speakerId === undefined || seg.speakerId === null) {
      unassigned++;
    } else {
      bySpeaker[seg.speakerId] = (bySpeaker[seg.speakerId] || 0) + 1;
    }
  }

  return {
    all: segments.length,
    unassigned,
    bySpeaker,
  };
}

/**
 * セグメントが指定の話者フィルター条件に合致するか判定します
 */
export function isSegmentMatchingSpeaker(seg: TextSegment, filter: SpeakerFilterValue): boolean {
  if (filter === 'all') return true;
  if (filter === 'unassigned') {
    return seg.speakerId === undefined || seg.speakerId === null;
  }
  return seg.speakerId === filter;
}

/**
 * 話者フィルター条件に基づいてセグメントをフィルタリングします
 */
export function filterSegmentsBySpeaker(
  segments: TextSegment[],
  filter: SpeakerFilterValue
): TextSegment[] {
  if (filter === 'all') return segments;
  return segments.filter((seg) => isSegmentMatchingSpeaker(seg, filter));
}
