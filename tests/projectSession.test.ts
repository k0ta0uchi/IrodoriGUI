import { describe, it, expect } from 'vitest';
import { exportProjectSession, importProjectSession } from '../src/utils/projectSession';
import { TextSegment } from '../src/types';

describe('projectSession - export and import', () => {
  const sampleSegments: TextSegment[] = [
    { id: 'seg_1', text: 'こんにちは！', status: 'done', outputPath: 'outputs/test1.wav' },
    { id: 'seg_2', text: 'さようなら！', status: 'idle' },
  ];

  it('exports session as valid JSON with version and metadata', () => {
    const jsonStr = exportProjectSession(sampleSegments, '元気な少女', 'char_1', 'テスト動画第1話');
    expect(jsonStr).toContain('"version": "1.0"');
    expect(jsonStr).toContain('テスト動画第1話');
    expect(jsonStr).toContain('元気な少女');
    expect(jsonStr).toContain('char_1');
  });

  it('imports and correctly recovers segments and prompt', () => {
    const jsonStr = exportProjectSession(sampleSegments, '落ち着いた大人の女性', 'char_2', '動画セッション');
    const session = importProjectSession(jsonStr);

    expect(session).not.toBeNull();
    expect(session?.projectName).toBe('動画セッション');
    expect(session?.caption).toBe('落ち着いた大人の女性');
    expect(session?.selectedCharId).toBe('char_2');
    expect(session?.segments.length).toBe(2);
    expect(session?.segments[0].text).toBe('こんにちは！');
    expect(session?.segments[0].outputPath).toBe('outputs/test1.wav');
  });

  it('returns null for invalid JSON string', () => {
    expect(importProjectSession('')).toBeNull();
    expect(importProjectSession('invalid json string')).toBeNull();
    expect(importProjectSession('{}')).toBeNull();
  });
});
