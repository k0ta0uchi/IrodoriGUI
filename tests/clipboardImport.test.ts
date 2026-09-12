import { describe, it, expect } from 'vitest';
import { parseClipboardTextToSegments } from '../src/utils/clipboardImport';

describe('clipboardImport utility', () => {
  it('parses multiline clipboard text into segments', () => {
    const text = `第一行のセリフです。
第二行のセリフです。
第三行のセリフです。`;

    const segments = parseClipboardTextToSegments(text);
    expect(segments.length).toBe(3);
    expect(segments[0].text).toBe('第一行のセリフです。');
    expect(segments[1].text).toBe('第二行のセリフです。');
    expect(segments[2].text).toBe('第三行のセリフです。');
    expect(segments[0].status).toBe('idle');
  });

  it('filters out empty lines and whitespace', () => {
    const text = `
    
    こんにちは世界。
    
    お元気ですか？
    
    `;

    const segments = parseClipboardTextToSegments(text);
    expect(segments.length).toBe(2);
    expect(segments[0].text).toBe('こんにちは世界。');
    expect(segments[1].text).toBe('お元気ですか？');
  });

  it('handles dialogue script with speaker headers if present', () => {
    const text = `【アリス】今日はとてもいい天気ですね。
【ボブ】そうだね、散歩に行こうか。`;

    const segments = parseClipboardTextToSegments(text);
    expect(segments.length).toBe(2);
    expect(segments[0].text).toBe('【アリス】今日はとてもいい天気ですね。');
    expect(segments[1].text).toBe('【ボブ】そうだね、散歩に行こうか。');
  });

  it('returns empty array on empty or whitespace clipboard content', () => {
    expect(parseClipboardTextToSegments('')).toEqual([]);
    expect(parseClipboardTextToSegments('   \n  \t  ')).toEqual([]);
  });
});
