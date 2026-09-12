import { describe, it, expect } from 'vitest';
import {
  getSpeakerCountsInSegments,
  isSegmentMatchingSpeaker,
  filterSegmentsBySpeaker,
  SpeakerFilterValue,
} from '../src/utils/speakerFilter';
import { TextSegment } from '../src/types';

describe('speakerFilter - script speaker filtering utility', () => {
  const sampleSegments: TextSegment[] = [
    { id: '1', text: 'セリフ1', speakerId: 0 },
    { id: '2', text: 'セリフ2', speakerId: 1 },
    { id: '3', text: 'セリフ3', speakerId: 0 },
    { id: '4', text: 'セリフ4' }, // unassigned
    { id: '5', text: 'セリフ5', speakerId: 2 },
    { id: '6', text: 'セリフ6' }, // unassigned
  ];

  it('correctly aggregates speaker counts across segments', () => {
    const stats = getSpeakerCountsInSegments(sampleSegments);
    expect(stats.all).toBe(6);
    expect(stats.unassigned).toBe(2);
    expect(stats.bySpeaker[0]).toBe(2);
    expect(stats.bySpeaker[1]).toBe(1);
    expect(stats.bySpeaker[2]).toBe(1);
    expect(stats.bySpeaker[99]).toBeUndefined();
  });

  it('evaluates whether a segment matches speaker filter', () => {
    expect(isSegmentMatchingSpeaker(sampleSegments[0], 'all')).toBe(true);
    expect(isSegmentMatchingSpeaker(sampleSegments[0], 0)).toBe(true);
    expect(isSegmentMatchingSpeaker(sampleSegments[0], 1)).toBe(false);
    expect(isSegmentMatchingSpeaker(sampleSegments[0], 'unassigned')).toBe(false);

    expect(isSegmentMatchingSpeaker(sampleSegments[3], 'all')).toBe(true);
    expect(isSegmentMatchingSpeaker(sampleSegments[3], 'unassigned')).toBe(true);
    expect(isSegmentMatchingSpeaker(sampleSegments[3], 0)).toBe(false);
  });

  it('filters segments list according to filter', () => {
    expect(filterSegmentsBySpeaker(sampleSegments, 'all')).toHaveLength(6);
    expect(filterSegmentsBySpeaker(sampleSegments, 0).map((s) => s.id)).toEqual(['1', '3']);
    expect(filterSegmentsBySpeaker(sampleSegments, 1).map((s) => s.id)).toEqual(['2']);
    expect(filterSegmentsBySpeaker(sampleSegments, 'unassigned').map((s) => s.id)).toEqual(['4', '6']);
    expect(filterSegmentsBySpeaker(sampleSegments, 99)).toEqual([]);
  });
});
