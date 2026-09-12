import { describe, it, expect } from 'vitest';
import { filterHistoryRecords } from '../src/utils/historyFilters';
import { GenerationRecord } from '../src/types';

describe('historyFilters', () => {
  const dummyRecords: GenerationRecord[] = [
    {
      id: '1',
      timestamp: '2026-09-13 01:00:00',
      text: 'こんにちは、世界！',
      caption: '明るい少女の声',
      mode: 'tts',
      path: '/path/1.wav',
      params_json: JSON.stringify({ speaker_id: 1 }),
      is_favorite: true,
    },
    {
      id: '2',
      timestamp: '2026-09-13 01:05:00',
      text: 'さようなら、また明日。',
      caption: '落ち着いた大人の声',
      mode: 'tts',
      path: '/path/2.wav',
      params_json: JSON.stringify({ speaker_id: 2 }),
      is_favorite: false,
    },
    {
      id: '3',
      timestamp: '2026-09-13 01:10:00',
      text: 'おはようございます。',
      mode: 'tts',
      path: '/path/3.wav',
      params_json: JSON.stringify({ speaker_id: 1 }),
      is_favorite: false,
    },
  ];

  it('filters by query text or caption', () => {
    const res1 = filterHistoryRecords(dummyRecords, '世界');
    expect(res1.length).toBe(1);
    expect(res1[0].id).toBe('1');

    const res2 = filterHistoryRecords(dummyRecords, '大人の声');
    expect(res2.length).toBe(1);
    expect(res2[0].id).toBe('2');
  });

  it('filters by speakerId', () => {
    const res = filterHistoryRecords(dummyRecords, '', '1');
    expect(res.length).toBe(2);
    expect(res.map((r) => r.id)).toEqual(['1', '3']);
  });

  it('filters by favorites only', () => {
    const res = filterHistoryRecords(dummyRecords, '', '', true);
    expect(res.length).toBe(1);
    expect(res[0].id).toBe('1');
  });

  it('combines multiple filter conditions', () => {
    const res = filterHistoryRecords(dummyRecords, 'おはよう', '1', false);
    expect(res.length).toBe(1);
    expect(res[0].id).toBe('3');
  });
});
