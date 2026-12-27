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

  it('splits a line too long for one segment at its sentence ends', () => {
    const longLine = '「' + 'あいうえおかきくけこさしすせそ。'.repeat(8) + '」';
    const segs = parseClipboardTextToSegments(`短い行です。\n${longLine}`);
    expect(segs[0].text).toBe('短い行です。');
    expect(segs.length).toBeGreaterThan(2);
    expect(segs.slice(1).map((s) => s.text).join('')).toBe(longLine);
  });

  it('keeps multiple sentences on the same line together when multiline text is pasted', () => {
    const text = `[gentle]でしょ？明日もお仕事だよ。\n[cheerful]おはよう！今日も頑張ろうね。`;
    const segs = parseClipboardTextToSegments(text);
    expect(segs.map((s) => s.text)).toEqual([
      '[gentle]でしょ？明日もお仕事だよ。',
      '[cheerful]おはよう！今日も頑張ろうね。',
    ]);
  });
});
