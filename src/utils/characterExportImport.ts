import { Character } from '../types';

export interface CharacterBackupData {
  version: number;
  exportedAt: string;
  count: number;
  characters: Character[];
}

export type CharacterSortMode = 'pins' | 'name' | 'id' | 'hasAudio';

/**
 * Serialize character list to formatted JSON backup string
 */
export function exportCharactersToJson(characters: Character[]): string {
  const data: CharacterBackupData = {
    version: 1,
    exportedAt: new Date().toISOString(),
    count: characters.length,
    characters,
  };
  return JSON.stringify(data, null, 2);
}

/**
 * Parse and validate character JSON string
 */
export function parseCharactersFromJson(jsonStr: string): {
  success: boolean;
  characters?: Character[];
  error?: string;
} {
  try {
    const data = JSON.parse(jsonStr);
    let list: any[] = [];

    if (Array.isArray(data)) {
      list = data;
    } else if (data && Array.isArray(data.characters)) {
      list = data.characters;
    } else {
      return { success: false, error: '有効なキャラクター配列が見つかりません。' };
    }

    // Validate essential properties
    const validCharacters: Character[] = list.map((item: any, idx: number) => {
      const charId = item.id || Math.random().toString(36).substring(2, 9);
      return {
        id: String(charId),
        speaker_id: typeof item.speaker_id === 'number' ? item.speaker_id : idx,
        speaker_uuid: item.speaker_uuid || `f47ac10b-58cc-4372-a567-${Math.random().toString(16).substring(2, 14)}`,
        name: String(item.name || `キャラクター #${idx + 1}`),
        ref_wavs: Array.isArray(item.ref_wavs) ? item.ref_wavs.map(String) : [],
        speaker_embed: item.speaker_embed ? String(item.speaker_embed) : '',
        lora_adapter: item.lora_adapter ? String(item.lora_adapter) : '',
        caption: item.caption ? String(item.caption) : '',
      };
    });

    return { success: true, characters: validCharacters };
  } catch (err: any) {
    return { success: false, error: 'JSONの解析に失敗しました: ' + (err.message || String(err)) };
  }
}

/**
 * Sort characters by various sorting modes
 */
export function sortCharactersBy(
  characters: Character[],
  mode: CharacterSortMode,
  pinnedIds: string[]
): Character[] {
  const copy = [...characters];
  const pinSet = new Set(pinnedIds);

  switch (mode) {
    case 'pins':
      return copy.sort((a, b) => {
        const aPinned = pinSet.has(a.id);
        const bPinned = pinSet.has(b.id);
        if (aPinned && !bPinned) return -1;
        if (!aPinned && bPinned) return 1;
        return (a.speaker_id ?? 0) - (b.speaker_id ?? 0);
      });

    case 'name':
      return copy.sort((a, b) => a.name.localeCompare(b.name, 'ja'));

    case 'id':
      return copy.sort((a, b) => (a.speaker_id ?? 0) - (b.speaker_id ?? 0));

    case 'hasAudio':
      return copy.sort((a, b) => {
        const aHas = a.ref_wavs && a.ref_wavs.length > 0 ? 1 : 0;
        const bHas = b.ref_wavs && b.ref_wavs.length > 0 ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        return (a.speaker_id ?? 0) - (b.speaker_id ?? 0);
      });

    default:
      return copy;
  }
}

/**
 * Calculate character analytics and stats
 */
export function calculateCharacterStats(
  characters: Character[],
  pinnedIds: string[]
): {
  totalCount: number;
  pinnedCount: number;
  withAudioCount: number;
  withPromptCount: number;
} {
  const pinSet = new Set(pinnedIds);
  const totalCount = characters.length;
  let pinnedCount = 0;
  let withAudioCount = 0;
  let withPromptCount = 0;

  for (const c of characters) {
    if (pinSet.has(c.id)) pinnedCount++;
    if (c.ref_wavs && c.ref_wavs.length > 0) withAudioCount++;
    if (c.caption && c.caption.trim().length > 0) withPromptCount++;
  }

  return {
    totalCount,
    pinnedCount,
    withAudioCount,
    withPromptCount,
  };
}
