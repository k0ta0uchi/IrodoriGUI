import { describe, it, expect } from 'vitest';
import { splitTextIntoSegments } from '../src/utils/textSplitter';

describe('textSplitter - splitTextIntoSegments', () => {
  it('handles empty strings', () => {
    expect(splitTextIntoSegments('')).toEqual([]);
    expect(splitTextIntoSegments('   ')).toEqual([]);
  });

  it('splits dialogue and narration appropriately', () => {
    const text = '「……一体、何の目的で……？」と彼女は尋ねた。';
    const result = splitTextIntoSegments(text);
    expect(result).toEqual([
      '「……一体、何の目的で……？」',
      'と彼女は尋ねた。'
    ]);
  });

  it('preserves trailing emoji with preceding sentence', () => {
    const text = 'こんにちは！😊✨今日も頑張ろう！💪';
    const result = splitTextIntoSegments(text);
    expect(result).toEqual([
      'こんにちは！😊✨',
      '今日も頑張ろう！💪'
    ]);
  });

  it('splits by newlines while preserving formatting', () => {
    const text = "第一幕のはじまりです。\n\n第二幕に進みます。";
    const result = splitTextIntoSegments(text);
    expect(result).toEqual([
      '第一幕のはじまりです。',
      '第二幕に進みます。'
    ]);
  });
});
