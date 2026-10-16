import { describe, it, expect, beforeEach } from 'vitest';
import {
  NEW_CHARACTER_TARGET,
  getNavigateAfterRegister,
  registerWavsToCharacter,
  setNavigateAfterRegister,
} from '../src/utils/characterRegistration';
import { Character } from '../src/types';

const mockStorage: Record<string, string> = {};
global.localStorage = {
  getItem: (key: string) => (key in mockStorage ? mockStorage[key] : null),
  setItem: (key: string, value: string) => {
    mockStorage[key] = value;
  },
  removeItem: (key: string) => {
    delete mockStorage[key];
  },
  clear: () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  },
  key: () => null,
  length: 0,
} as Storage;

const alice: Character = { id: 'a', speaker_id: 3, speaker_uuid: 'u-a', name: 'アリス', ref_wavs: ['C:/out/1.wav'] };
const bob: Character = { id: 'b', speaker_id: 7, speaker_uuid: 'u-b', name: 'ボブ', ref_wavs: [] };

describe('registerWavsToCharacter', () => {
  it('adds only new voices to an existing character', () => {
    const res = registerWavsToCharacter([alice, bob], 'a', ['C:/out/1.wav', 'C:/out/2.wav', 'C:/out/2.wav']);
    expect(res.created).toBe(false);
    expect(res.addedCount).toBe(1);
    expect(res.characters[0].ref_wavs).toEqual(['C:/out/1.wav', 'C:/out/2.wav']);
    expect(res.characters[1]).toBe(bob);
    expect(alice.ref_wavs).toEqual(['C:/out/1.wav']);
  });

  it('creates a new character with the next speaker id', () => {
    const res = registerWavsToCharacter([alice, bob], NEW_CHARACTER_TARGET, ['C:/out/3.wav'], {
      newName: '  新キャラ ',
      caption: '落ち着いた声',
    });
    expect(res.created).toBe(true);
    expect(res.characters).toHaveLength(3);
    expect(res.character).toMatchObject({ name: '新キャラ', speaker_id: 8, ref_wavs: ['C:/out/3.wav'], caption: '落ち着いた声' });
    expect(res.character.speaker_uuid).not.toBe('');
  });

  it('rejects a missing name, an unknown target, and no usable audio', () => {
    expect(() => registerWavsToCharacter([alice], NEW_CHARACTER_TARGET, ['C:/out/3.wav'], { newName: ' ' })).toThrow();
    expect(() => registerWavsToCharacter([alice], 'zzz', ['C:/out/3.wav'])).toThrow();
    expect(() => registerWavsToCharacter([alice], 'a', ['data:audio/wav;base64,AAAA', ''])).toThrow();
  });
});

describe('navigate after register setting', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to navigating and remembers the choice', () => {
    expect(getNavigateAfterRegister()).toBe(true);
    setNavigateAfterRegister(false);
    expect(getNavigateAfterRegister()).toBe(false);
    setNavigateAfterRegister(true);
    expect(getNavigateAfterRegister()).toBe(true);
  });
});
