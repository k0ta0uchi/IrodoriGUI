import { describe, it, expect } from 'vitest';
import { calculateScriptStats, formatDurationMinutesSeconds } from '../src/utils/scriptStats';
import { TextSegment } from '../src/types';

describe('scriptStats utility', () => {
  it('formats duration in MM:SS correctly', () => {
    expect(formatDurationMinutesSeconds(0)).toBe('00:00');
    expect(formatDurationMinutesSeconds(45)).toBe('00:45');
    expect(formatDurationMinutesSeconds(65)).toBe('01:05');
    expect(formatDurationMinutesSeconds(3665)).toBe('61:05');
  });

  it('calculates correct stats for empty segments', () => {
    const stats = calculateScriptStats([], 1.0);
    expect(stats.totalSegments).toBe(0);
    expect(stats.activeSegments).toBe(0);
    expect(stats.completedSegments).toBe(0);
    expect(stats.totalCharacters).toBe(0);
    expect(stats.totalEstimatedSeconds).toBe(0);
    expect(stats.formattedDuration).toBe('00:00');
    expect(stats.progressPercent).toBe(0);
  });

  it('calculates stats excluding skipped/muted segments', () => {
    const segments: TextSegment[] = [
      { id: '1', text: 'こんにちは世界', status: 'idle', outputPath: 'out1.wav' }, // 7 chars, done
      { id: '2', text: 'スキップされる行', status: 'idle', skipped: true }, // skipped
      { id: '3', text: '良いお天気ですね', status: 'idle' }, // 8 chars, not done
    ];

    const stats = calculateScriptStats(segments, 1.0);
    expect(stats.totalSegments).toBe(3);
    expect(stats.activeSegments).toBe(2);
    expect(stats.completedSegments).toBe(1);
    expect(stats.totalCharacters).toBe(15); // 7 + 8
    expect(stats.progressPercent).toBe(50); // 1 completed out of 2 active
    expect(stats.totalEstimatedSeconds).toBeGreaterThan(0);
  });

  it('adjusts estimated seconds based on speech duration scale', () => {
    const segments: TextSegment[] = [
      { id: '1', text: 'これはテストメッセージです。', status: 'idle' },
    ];

    const statsNormal = calculateScriptStats(segments, 1.0);
    const statsSlow = calculateScriptStats(segments, 1.3); // higher scale = longer speech
    const statsFast = calculateScriptStats(segments, 0.7); // lower scale = faster/shorter speech

    expect(statsSlow.totalEstimatedSeconds).toBeGreaterThan(statsNormal.totalEstimatedSeconds);
    expect(statsFast.totalEstimatedSeconds).toBeLessThan(statsNormal.totalEstimatedSeconds);
  });
});
