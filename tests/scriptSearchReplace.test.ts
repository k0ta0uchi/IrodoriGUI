import { describe, it, expect } from 'vitest';
import { findQueryMatches, replaceQueryInSegments } from '../src/utils/scriptSearchReplace';
import { TextSegment } from '../src/types';

describe('scriptSearchReplace', () => {
  const sampleSegments: TextSegment[] = [
    { id: 'seg1', text: 'こんにちは、アリスです。よろしくお願いします。', status: 'done', outputPath: 'c:/a.wav' },
    { id: 'seg2', text: 'ボブです。アリス、今日もいい天気ですね。', status: 'idle' },
    { id: 'seg3', text: 'はい、とても気持ちの良い朝です。', status: 'idle' },
  ];

  it('finds query matches correctly across segments', () => {
    const matches = findQueryMatches(sampleSegments, 'アリス');
    expect(matches.length).toBe(2);
    expect(matches[0].segmentId).toBe('seg1');
    expect(matches[0].count).toBe(1);
    expect(matches[1].segmentId).toBe('seg2');
    expect(matches[1].count).toBe(1);
  });

  it('returns empty matches when query is not found or empty', () => {
    expect(findQueryMatches(sampleSegments, '')).toEqual([]);
    expect(findQueryMatches(sampleSegments, 'チャーリー')).toEqual([]);
  });

  it('replaces all occurrences in all segments', () => {
    const { updatedSegments, replaceCount } = replaceQueryInSegments(sampleSegments, 'アリス', 'アリシア');
    expect(replaceCount).toBe(2);
    expect(updatedSegments[0].text).toBe('こんにちは、アリシアです。よろしくお願いします。');
    expect(updatedSegments[0].status).toBe('idle'); // Status reset to idle because text changed
    expect(updatedSegments[1].text).toBe('ボブです。アリシア、今日もいい天気ですね。');
    expect(updatedSegments[2].text).toBe('はい、とても気持ちの良い朝です。');
  });

  it('replaces query in specific target segment only', () => {
    const { updatedSegments, replaceCount } = replaceQueryInSegments(sampleSegments, 'アリス', 'アリシア', 'seg1');
    expect(replaceCount).toBe(1);
    expect(updatedSegments[0].text).toBe('こんにちは、アリシアです。よろしくお願いします。');
    expect(updatedSegments[1].text).toBe('ボブです。アリス、今日もいい天気ですね。'); // Untouched
  });
});
