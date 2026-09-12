import { describe, it, expect } from 'vitest';
import {
  calculateHistoryStats,
  filterUnfavoritedRecords,
  generateHistorySummaryText,
} from '../src/utils/historyStats';
import { GenerationRecord, Character } from '../src/types';

describe('historyStats utility', () => {
  const dummyRecords: GenerationRecord[] = [
    {
      id: 'rec_1',
      path: 'path1.wav',
      timestamp: '2026-09-13T01:00:00Z',
      mode: 'tts',
      text: 'こんにちは世界',
      params_json: JSON.stringify({ speaker_id: 0 }),
      duration_sec: 2.5,
      is_favorite: true,
      speaker_id: 0,
    },
    {
      id: 'rec_2',
      path: 'path2.wav',
      timestamp: '2026-09-13T01:05:00Z',
      mode: 'tts',
      text: 'テストメッセージです',
      params_json: JSON.stringify({ speaker_id: 1 }),
      duration_sec: 3.5,
      is_favorite: false,
      speaker_id: 1,
    },
  ];

  it('calculates history statistics correctly', () => {
    const stats = calculateHistoryStats(dummyRecords);
    expect(stats.totalCount).toBe(2);
    expect(stats.favoriteCount).toBe(1);
    expect(stats.ttsCount).toBe(2);
    expect(stats.totalDurationSec).toBe(6.0);
    expect(stats.formattedDuration).toBe('00:06');
  });

  it('filters out unfavorited records correctly', () => {
    const unfavorited = filterUnfavoritedRecords(dummyRecords);
    expect(unfavorited.length).toBe(1);
    expect(unfavorited[0].id).toBe('rec_2');
  });

  it('generates history summary text for export', () => {
    const chars: Character[] = [
      { id: 'c1', speaker_id: 0, speaker_uuid: 'u1', name: 'アリス', ref_wavs: [] },
      { id: 'c2', speaker_id: 1, speaker_uuid: 'u2', name: 'ボブ', ref_wavs: [] },
    ];

    const summary = generateHistorySummaryText(dummyRecords, chars);
    expect(summary).toContain('【アリス】');
    expect(summary).toContain('こんにちは世界');
    expect(summary).toContain('【ボブ】');
    expect(summary).toContain('テストメッセージです');
  });
});
