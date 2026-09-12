import { describe, it, expect } from 'vitest';
import {
  isSegmentCompleted,
  isSegmentPending,
  countSegmentStatuses,
  matchSegmentStatusFilter,
} from '../src/utils/segmentStatusFilter';
import { TextSegment } from '../src/types';

describe('segmentStatusFilter utility', () => {
  const segDone: TextSegment = {
    id: 's1',
    text: '完了セリフ',
    status: 'done',
    outputPath: '/path/out.wav',
  };

  const segIdle: TextSegment = {
    id: 's2',
    text: '未生成セリフ',
    status: 'idle',
  };

  const segError: TextSegment = {
    id: 's3',
    text: 'エラー行',
    status: 'error',
    error: '生成失敗',
  };

  const segments: TextSegment[] = [segDone, segIdle, segError];

  it('correctly checks completion status', () => {
    expect(isSegmentCompleted(segDone)).toBe(true);
    expect(isSegmentCompleted(segIdle)).toBe(false);
    expect(isSegmentCompleted(segError)).toBe(false);

    expect(isSegmentPending(segDone)).toBe(false);
    expect(isSegmentPending(segIdle)).toBe(true);
    expect(isSegmentPending(segError)).toBe(true);
  });

  it('counts statuses accurately', () => {
    const counts = countSegmentStatuses(segments);
    expect(counts.total).toBe(3);
    expect(counts.completed).toBe(1);
    expect(counts.pending).toBe(2);
  });

  it('matches filter mode', () => {
    expect(matchSegmentStatusFilter(segDone, 'completed')).toBe(true);
    expect(matchSegmentStatusFilter(segIdle, 'completed')).toBe(false);

    expect(matchSegmentStatusFilter(segDone, 'pending')).toBe(false);
    expect(matchSegmentStatusFilter(segIdle, 'pending')).toBe(true);

    expect(matchSegmentStatusFilter(segDone, 'all')).toBe(true);
    expect(matchSegmentStatusFilter(segIdle, 'all')).toBe(true);
  });
});
