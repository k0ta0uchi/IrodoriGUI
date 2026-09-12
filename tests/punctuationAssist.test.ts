import { describe, it, expect } from 'vitest';
import {
  assistPunctuation,
  assistSegmentsPunctuation,
} from '../src/utils/punctuationAssist';
import { TextSegment } from '../src/types';

describe('punctuationAssist - breath and phrasing optimization', () => {
  it('returns short text unchanged', () => {
    const res = assistPunctuation('こんにちは！');
    expect(res.text).toBe('こんにちは！');
    expect(res.insertedCount).toBe(0);
  });

  it('inserts commas at conjunctions in long phrases', () => {
    const input = '今日は天気がとてもいいですから散歩に出かけたいと思います。';
    const res = assistPunctuation(input, 10);
    expect(res.text).toContain('ですから、散歩');
    expect(res.insertedCount).toBeGreaterThan(0);
  });

  it('inserts commas at conditional points in long phrases', () => {
    const input = 'もし明日雨が降ったら予定を変更して家で映画を見ましょう。';
    const res = assistPunctuation(input, 10);
    expect(res.text).toContain('降ったら、予定');
    expect(res.insertedCount).toBeGreaterThan(0);
  });

  it('processes multiple segments correctly', () => {
    const segments: TextSegment[] = [
      { id: '1', text: '短文です', status: 'idle' },
      { id: '2', text: '今日は天気がとてもいいですから散歩に出かけたいと思います。', status: 'idle' },
    ];

    const result = assistSegmentsPunctuation(segments, 10);
    expect(result.modifiedCount).toBe(1);
    expect(result.totalInserted).toBeGreaterThan(0);
    expect(result.updatedSegments[0].text).toBe('短文です');
    expect(result.updatedSegments[1].text).toContain('、');
  });
});
