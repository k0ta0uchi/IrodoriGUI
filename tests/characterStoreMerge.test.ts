import { describe, it, expect } from 'vitest';
import { mergeStoreCharacters } from '../src/utils/characterStoreMerge';
import { Character } from '../src/types';

const base: Character = {
  id: 'c1',
  speaker_id: 1,
  speaker_uuid: '',
  name: 'キャラ',
  ref_wavs: ['a.wav'],
  speaker_embed: '',
  lora_adapter: 'C:/lora/a.safetensors',
  caption: '明るく',
};

describe('mergeStoreCharacters', () => {
  it('restores keys dropped by the store from the local copy', () => {
    const { lora_adapter: _dropped, ...stored } = base;
    const merged = mergeStoreCharacters([stored as Character], [base]);
    expect(merged[0].lora_adapter).toBe('C:/lora/a.safetensors');
  });

  it('prefers store values for keys present on both sides', () => {
    const stored = { ...base, name: '更新後', lora_adapter: '' };
    const merged = mergeStoreCharacters([stored], [base]);
    expect(merged[0].name).toBe('更新後');
    expect(merged[0].lora_adapter).toBe('');
  });

  it('keeps the store list and order as the source of truth', () => {
    const c2: Character = { ...base, id: 'c2', name: '二人目' };
    const localOnly: Character = { ...base, id: 'local_only' };
    const merged = mergeStoreCharacters([c2, base], [base, localOnly]);
    expect(merged.map((c) => c.id)).toEqual(['c2', 'c1']);
  });
});
