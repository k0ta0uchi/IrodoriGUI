import { describe, it, expect } from 'vitest';
import { cleanRubyFromText, cleanRubyFromSegments } from '../src/utils/rubyCleaner';
import { TextSegment } from '../src/types';

describe('rubyCleaner utility', () => {
  it('cleans furigana keeping kanji', () => {
    expect(cleanRubyFromText('私（わたし）の名前（なまえ）は田中（たなか）です。', 'keep_kanji')).toBe(
      '私の名前は田中です。'
    );
    expect(cleanRubyFromText('此処(ここ)は青空《あおぞら》文庫［ぶんこ］です。', 'keep_kanji')).toBe(
      '此処は青空文庫です。'
    );
  });

  it('cleans furigana replacing with reading', () => {
    expect(cleanRubyFromText('私（わたし）の名前（なまえ）は田中（たなか）です。', 'keep_reading')).toBe(
      'わたしのなまえはたなかです。'
    );
    expect(cleanRubyFromText('此処(ここ)は青空《あおぞら》文庫［ぶんこ］です。', 'keep_reading')).toBe(
      'ここはあおぞらぶんこです。'
    );
  });

  it('cleans ruby from segments and updates status', () => {
    const segments: TextSegment[] = [
      { id: '1', text: '明日（あした）天気（てんき）になあれ', status: 'done', outputPath: '/path/1.wav' },
      { id: '2', text: 'こんにちは世界', status: 'done', outputPath: '/path/2.wav' },
    ];

    const { updatedSegments, modifiedCount } = cleanRubyFromSegments(segments, 'keep_kanji');
    expect(modifiedCount).toBe(1);
    expect(updatedSegments[0].text).toBe('明日天気になあれ');
    expect(updatedSegments[0].outputPath).toBeUndefined();
    expect(updatedSegments[0].status).toBe('idle');
    expect(updatedSegments[1].text).toBe('こんにちは世界');
    expect(updatedSegments[1].outputPath).toBe('/path/2.wav');
  });

  it('respects targetIds filter', () => {
    const segments: TextSegment[] = [
      { id: '1', text: '林檎（りんご）' },
      { id: '2', text: '蜜柑（みかん）' },
    ];

    const { updatedSegments, modifiedCount } = cleanRubyFromSegments(
      segments,
      'keep_kanji',
      new Set(['2'])
    );
    expect(modifiedCount).toBe(1);
    expect(updatedSegments[0].text).toBe('林檎（りんご）');
    expect(updatedSegments[1].text).toBe('蜜柑');
  });
});
