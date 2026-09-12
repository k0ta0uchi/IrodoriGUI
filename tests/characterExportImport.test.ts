import { describe, it, expect } from 'vitest';
import {
  exportCharactersToJson,
  parseCharactersFromJson,
  sortCharactersBy,
  calculateCharacterStats,
} from '../src/utils/characterExportImport';
import { Character } from '../src/types';

describe('characterExportImport utility', () => {
  const mockCharacters: Character[] = [
    {
      id: 'char_b',
      speaker_id: 2,
      speaker_uuid: 'uuid-b',
      name: 'ボブ',
      ref_wavs: ['/path/to/bob.wav'],
      speaker_embed: '',
      lora_adapter: '',
      caption: '落ち着いた声',
    },
    {
      id: 'char_a',
      speaker_id: 1,
      speaker_uuid: 'uuid-a',
      name: 'アリス',
      ref_wavs: [],
      speaker_embed: '',
      lora_adapter: '',
      caption: '',
    },
    {
      id: 'char_c',
      speaker_id: 0,
      speaker_uuid: 'uuid-c',
      name: 'キャロル',
      ref_wavs: ['/path/to/c1.wav', '/path/to/c2.wav'],
      speaker_embed: '',
      lora_adapter: '',
      caption: '元気な声',
    },
  ];

  it('exports and parses characters JSON backup correctly', () => {
    const jsonStr = exportCharactersToJson(mockCharacters);
    expect(jsonStr).toContain('"version": 1');
    expect(jsonStr).toContain('"count": 3');

    const result = parseCharactersFromJson(jsonStr);
    expect(result.success).toBe(true);
    expect(result.characters).toHaveLength(3);
    expect(result.characters?.[0].name).toBe('ボブ');
    expect(result.characters?.[1].speaker_id).toBe(1);
  });

  it('handles invalid JSON gracefully', () => {
    const invalidResult = parseCharactersFromJson('not json');
    expect(invalidResult.success).toBe(false);
    expect(invalidResult.error).toBeDefined();

    const emptyObjResult = parseCharactersFromJson('{}');
    expect(emptyObjResult.success).toBe(false);
  });

  it('sorts characters by various modes', () => {
    // 1. By name
    const byName = sortCharactersBy(mockCharacters, 'name', []);
    expect(byName[0].name).toBe('アリス');
    expect(byName[1].name).toBe('キャロル');
    expect(byName[2].name).toBe('ボブ');

    // 2. By ID
    const byId = sortCharactersBy(mockCharacters, 'id', []);
    expect(byId[0].speaker_id).toBe(0); // キャロル
    expect(byId[1].speaker_id).toBe(1); // アリス
    expect(byId[2].speaker_id).toBe(2); // ボブ

    // 3. By Pins
    const byPins = sortCharactersBy(mockCharacters, 'pins', ['char_b']);
    expect(byPins[0].id).toBe('char_b'); // ボブ is pinned

    // 4. By hasAudio
    const byAudio = sortCharactersBy(mockCharacters, 'hasAudio', []);
    expect(byAudio[byAudio.length - 1].name).toBe('アリス'); // アリス has no audio
  });

  it('calculates character analytics correctly', () => {
    const stats = calculateCharacterStats(mockCharacters, ['char_b', 'char_c']);
    expect(stats.totalCount).toBe(3);
    expect(stats.pinnedCount).toBe(2);
    expect(stats.withAudioCount).toBe(2); // ボブ and キャロル
    expect(stats.withPromptCount).toBe(2); // ボブ and キャロル
  });
});
