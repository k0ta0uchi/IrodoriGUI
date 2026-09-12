import { describe, it, expect } from 'vitest';
import {
  addTrailingPeriod,
  removeTrailingPeriod,
  addPeriodsToSegments,
  removePeriodsFromSegments,
} from '../src/utils/periodNormalizer';
import { TextSegment } from '../src/types';

describe('periodNormalizer utility', () => {
  it('adds trailing period when missing', () => {
    expect(addTrailingPeriod('こんにちは')).toBe('こんにちは。');
    expect(addTrailingPeriod('今日はいい天気ですね')).toBe('今日はいい天気ですね。');
    expect(addTrailingPeriod('改行あり\n')).toBe('改行あり。\n');
  });

  it('does not add trailing period if punctuation already exists', () => {
    expect(addTrailingPeriod('こんにちは。')).toBe('こんにちは。');
    expect(addTrailingPeriod('元気ですか？')).toBe('元気ですか？');
    expect(addTrailingPeriod('やったー！')).toBe('やったー！');
    expect(addTrailingPeriod('あの…')).toBe('あの…');
    expect(addTrailingPeriod('')).toBe('');
  });

  it('removes trailing period safely', () => {
    expect(removeTrailingPeriod('こんにちは。')).toBe('こんにちは');
    expect(removeTrailingPeriod('改行あり。\n')).toBe('改行あり\n');
    expect(removeTrailingPeriod('元気ですか？')).toBe('元気ですか？'); // keep ?
    expect(removeTrailingPeriod('やったー！')).toBe('やったー！'); // keep !
  });

  it('processes segment arrays correctly', () => {
    const segments: TextSegment[] = [
      { id: '1', text: 'おはよう', status: 'idle' },
      { id: '2', text: 'こんにちは！', status: 'idle' },
      { id: '3', text: 'こんばんは。', status: 'idle' },
    ];

    // Add periods
    const added = addPeriodsToSegments(segments);
    expect(added.modifiedCount).toBe(1);
    expect(added.updatedSegments[0].text).toBe('おはよう。');
    expect(added.updatedSegments[1].text).toBe('こんにちは！');
    expect(added.updatedSegments[2].text).toBe('こんばんは。');

    // Remove periods
    const removed = removePeriodsFromSegments(added.updatedSegments);
    expect(removed.modifiedCount).toBe(2);
    expect(removed.updatedSegments[0].text).toBe('おはよう');
    expect(removed.updatedSegments[1].text).toBe('こんにちは！');
    expect(removed.updatedSegments[2].text).toBe('こんばんは');
  });
});
