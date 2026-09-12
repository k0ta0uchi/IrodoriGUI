import { describe, it, expect } from 'vitest';
import { sortHistoryRecords, HISTORY_SORT_OPTIONS } from '../src/utils/historySort';
import { GenerationRecord } from '../src/types';

describe('historySort utility', () => {
  const records: GenerationRecord[] = [
    {
      id: 'rec-1',
      text: '短い文',
      path: '/path/1.wav',
      duration_sec: 1.5,
      timestamp: '2026-09-13T01:00:00.000Z',
      mode: 'tts',
      params_json: '{}',
    },
    {
      id: 'rec-2',
      text: 'これは少し長めのセリフ文です。',
      path: '/path/2.wav',
      duration_sec: 4.2,
      timestamp: '2026-09-13T02:00:00.000Z',
      mode: 'tts',
      params_json: '{}',
    },
    {
      id: 'rec-3',
      text: '中くらいの長さの文章です',
      path: '/path/3.wav',
      duration_sec: 2.8,
      timestamp: '2026-09-13T01:30:00.000Z',
      mode: 'tts',
      params_json: '{}',
    },
  ];

  it('sorts by newest first by default', () => {
    const res = sortHistoryRecords(records, 'newest');
    expect(res.map((r) => r.id)).toEqual(['rec-2', 'rec-3', 'rec-1']);
  });

  it('sorts by oldest first', () => {
    const res = sortHistoryRecords(records, 'oldest');
    expect(res.map((r) => r.id)).toEqual(['rec-1', 'rec-3', 'rec-2']);
  });

  it('sorts by duration descending and ascending', () => {
    const desc = sortHistoryRecords(records, 'duration_desc');
    expect(desc.map((r) => r.id)).toEqual(['rec-2', 'rec-3', 'rec-1']);

    const asc = sortHistoryRecords(records, 'duration_asc');
    expect(asc.map((r) => r.id)).toEqual(['rec-1', 'rec-3', 'rec-2']);
  });

  it('sorts by text length descending and ascending', () => {
    const desc = sortHistoryRecords(records, 'length_desc');
    expect(desc.map((r) => r.id)).toEqual(['rec-2', 'rec-3', 'rec-1']);

    const asc = sortHistoryRecords(records, 'length_asc');
    expect(asc.map((r) => r.id)).toEqual(['rec-1', 'rec-3', 'rec-2']);
  });
});
