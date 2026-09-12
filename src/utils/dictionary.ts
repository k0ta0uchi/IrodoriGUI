/**
 * User Pronunciation Dictionary Utility
 */

export interface DictEntry {
  id: string;
  word: string;
  reading: string;
  enabled: boolean;
}

const STORAGE_KEY_DICT = 'irodori_user_dictionary';

export const DEFAULT_DICT_ENTRIES: DictEntry[] = [
  { id: 'dict_1', word: 'YMM4', reading: 'ワイエムエムフォー', enabled: true },
  { id: 'dict_2', word: '草', reading: 'わら', enabled: true },
  { id: 'dict_3', word: 'NPC', reading: 'エヌピーシー', enabled: true },
  { id: 'dict_4', word: 'AI', reading: 'エーアイ', enabled: true },
];

export function loadDictionary(): DictEntry[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_DICT);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('Failed to load user dictionary:', e);
  }
  return DEFAULT_DICT_ENTRIES;
}

export function saveDictionary(entries: DictEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_DICT, JSON.stringify(entries));
  } catch (e) {
    console.warn('Failed to save user dictionary:', e);
  }
}

/**
 * テキスト内の登録単語を、有効な「よみ」に安全に置換します。
 * 長い単語から優先して置換することで、部分一致による誤置換を防ぎます。
 */
export function applyDictionary(text: string, entries: DictEntry[]): string {
  if (!text || !entries || entries.length === 0) return text;

  // 有効なエントリのみ、単語長の降順でソート
  const activeEntries = entries
    .filter((e) => e.enabled && e.word && e.word.trim() && e.reading && e.reading.trim())
    .sort((a, b) => b.word.length - a.word.length);

  let result = text;
  for (const entry of activeEntries) {
    const escapedWord = entry.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escapedWord, 'g');
    result = result.replace(regex, entry.reading.trim());
  }

  return result;
}
