import { describe, it, expect, beforeEach } from 'vitest';
import {
  getPinnedCharacterIds,
  savePinnedCharacterIds,
  togglePinnedCharacterId,
  sortCharactersWithPins,
} from '../src/utils/characterFavorites';
import { Character } from '../src/types';

// Mock localStorage for test environment
const mockStorage: Record<string, string> = {};
global.localStorage = {
  getItem: (key: string) => mockStorage[key] || null,
  setItem: (key: string, value: string) => {
    mockStorage[key] = value;
  },
  removeItem: (key: string) => {
    delete mockStorage[key];
  },
  clear: () => {
    for (const k in mockStorage) delete mockStorage[k];
  },
  length: 0,
  key: () => null,
} as any;

describe('characterFavorites', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('gets and saves pinned ids correctly', () => {
    expect(getPinnedCharacterIds()).toEqual([]);
    savePinnedCharacterIds(['char1', 'char2']);
    expect(getPinnedCharacterIds()).toEqual(['char1', 'char2']);
  });

  it('toggles pinned character id correctly', () => {
    const res1 = togglePinnedCharacterId('char1');
    expect(res1).toContain('char1');
    const res2 = togglePinnedCharacterId('char1');
    expect(res2).not.toContain('char1');
  });

  it('sortCharactersWithPins puts pinned characters at front', () => {
    const chars: Character[] = [
      { id: 'c1', name: '通常1', speaker_id: 1, speaker_uuid: 'u1', ref_wavs: [] },
      { id: 'c2', name: 'お気に入り2', speaker_id: 2, speaker_uuid: 'u2', ref_wavs: [] },
      { id: 'c3', name: '通常3', speaker_id: 3, speaker_uuid: 'u3', ref_wavs: [] },
    ];
    const sorted = sortCharactersWithPins(chars, ['c2']);
    expect(sorted[0].id).toBe('c2');
    expect(sorted[1].id).toBe('c1');
    expect(sorted[2].id).toBe('c3');
  });
});
