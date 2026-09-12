import { describe, it, expect } from 'vitest';
import { applyDictionary, DictEntry } from '../src/utils/dictionary';

describe('dictionary - applyDictionary', () => {
  const mockDict: DictEntry[] = [
    { id: '1', word: 'YMM4', reading: 'ワイエムエムフォー', enabled: true },
    { id: '2', word: '草', reading: 'わら', enabled: true },
    { id: '3', word: '大草', reading: 'おおわら', enabled: true },
    { id: '4', word: '無効単語', reading: 'ムコウ', enabled: false },
  ];

  it('replaces words with their readings', () => {
    const text = 'YMM4で動画を作ったら本当に草が生えました。';
    const result = applyDictionary(text, mockDict);
    expect(result).toBe('ワイエムエムフォーで動画を作ったら本当にわらが生えました。');
  });

  it('prioritizes longer matches to prevent partial collisions', () => {
    const text = 'これは大草ですね。';
    const result = applyDictionary(text, mockDict);
    expect(result).toBe('これはおおわらですね。');
  });

  it('ignores disabled dictionary entries', () => {
    const text = '無効単語のテストです。';
    const result = applyDictionary(text, mockDict);
    expect(result).toBe('無効単語のテストです。');
  });

  it('handles empty text and empty dictionary', () => {
    expect(applyDictionary('', mockDict)).toBe('');
    expect(applyDictionary('テスト', [])).toBe('テスト');
  });
});
