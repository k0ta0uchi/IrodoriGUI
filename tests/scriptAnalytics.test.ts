import { describe, it, expect } from 'vitest';
import {
  calculateScriptAnalytics,
  generateScriptAnalyticsReport,
} from '../src/utils/scriptAnalytics';
import { TextSegment, Character } from '../src/types';

describe('scriptAnalytics utility', () => {
  const characters: Character[] = [
    {
      id: 'c1',
      speaker_id: 1,
      speaker_uuid: 'uuid-1',
      name: 'ずんだもん',
      ref_wavs: [],
    },
    {
      id: 'c2',
      speaker_id: 2,
      speaker_uuid: 'uuid-2',
      name: '四国めたん',
      ref_wavs: [],
    },
  ];

  const segments: TextSegment[] = [
    {
      id: 's1',
      text: 'こんにちは、ずんだもんなのだ！',
      speakerId: 1,
      status: 'done',
      outputPath: '/path/1.wav',
    },
    {
      id: 's2',
      text: 'ごきげんよう、めたんですわ。',
      speakerId: 2,
      status: 'done',
      outputPath: '/path/2.wav',
    },
    {
      id: 's3',
      text: '今日はとても良いお天気なのだ！',
      speakerId: 1,
      status: 'idle',
    },
  ];

  it('calculates accurate script analytics and speaker allocations', () => {
    const analytics = calculateScriptAnalytics(segments, characters, 1.0);

    expect(analytics.totalSegments).toBe(3);
    expect(analytics.completedSegments).toBe(2);
    expect(analytics.completionPercentage).toBe(67);
    expect(analytics.speakerAllocations.length).toBe(2);

    const zundamon = analytics.speakerAllocations.find((s) => s.speakerId === 1);
    expect(zundamon).toBeDefined();
    expect(zundamon?.speakerName).toBe('ずんだもん');
    expect(zundamon?.lineCount).toBe(2);
    expect(zundamon?.completedCount).toBe(1);

    const metan = analytics.speakerAllocations.find((s) => s.speakerId === 2);
    expect(metan).toBeDefined();
    expect(metan?.speakerName).toBe('四国めたん');
    expect(metan?.lineCount).toBe(1);
    expect(metan?.completedCount).toBe(1);
  });

  it('handles empty segments list gracefully', () => {
    const analytics = calculateScriptAnalytics([], characters);
    expect(analytics.totalSegments).toBe(0);
    expect(analytics.totalCharacters).toBe(0);
    expect(analytics.speakerAllocations).toEqual([]);
  });

  it('generates markdown report correctly', () => {
    const analytics = calculateScriptAnalytics(segments, characters, 1.0);
    const report = generateScriptAnalyticsReport(analytics);

    expect(report).toContain('# 台本アナリティクス & 配役構成レポート');
    expect(report).toContain('ずんだもん');
    expect(report).toContain('四国めたん');
    expect(report).toContain('総セグメント数: 3 行');
  });
});
