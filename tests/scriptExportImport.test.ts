import { describe, it, expect } from 'vitest';
import {
  parseCsvOrTsvScript,
  formatSrtTime,
  generateSrtSubtitles,
} from '../src/utils/scriptExportImport';

describe('scriptExportImport - parseCsvOrTsvScript', () => {
  it('parses standard CSV with speaker, dialogue, caption', () => {
    const csv = `
ずんだもん,こんにちはなのだ！,元気に明るく
四国めたん,ごきげんよう。,落ち着いたお嬢様口調
`;
    const rows = parseCsvOrTsvScript(csv);
    expect(rows.length).toBe(2);
    expect(rows[0].speakerName).toBe('ずんだもん');
    expect(rows[0].text).toBe('こんにちはなのだ！');
    expect(rows[0].caption).toBe('元気に明るく');
  });

  it('skips header line automatically', () => {
    const csv = `
キャラ名,セリフ,演技指示
ずんだもん,テストです,
`;
    const rows = parseCsvOrTsvScript(csv);
    expect(rows.length).toBe(1);
    expect(rows[0].text).toBe('テストです');
  });

  it('parses single column dialogue', () => {
    const text = '1行目のセリフ\n2行目のセリフ';
    const rows = parseCsvOrTsvScript(text);
    expect(rows.length).toBe(2);
    expect(rows[0].text).toBe('1行目のセリフ');
  });
});

describe('scriptExportImport - generateSrtSubtitles', () => {
  it('formats SRT timestamp correctly', () => {
    expect(formatSrtTime(0)).toBe('00:00:00,000');
    expect(formatSrtTime(1.5)).toBe('00:00:01,500');
    expect(formatSrtTime(65.25)).toBe('00:01:05,250');
  });

  it('generates valid SRT subtitle blocks', () => {
    const segments = [
      { text: 'こんにちは！', durationSec: 2.0 },
      { text: '今日はいい天気ですね。', durationSec: 3.0 },
    ];
    const srt = generateSrtSubtitles(segments, 0.2);
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:02,000\nこんにちは！');
    expect(srt).toContain('2\n00:00:02,200 --> 00:00:05,200\n今日はいい天気ですね。');
  });
});
