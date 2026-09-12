import { Character } from '../types';

export const PINNED_CHARACTERS_STORAGE_KEY = 'irodori_pinned_characters';

export function getPinnedCharacterIds(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PINNED_CHARACTERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('Failed to get pinned characters:', e);
  }
  return [];
}

export function savePinnedCharacterIds(ids: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PINNED_CHARACTERS_STORAGE_KEY, JSON.stringify(ids));
  } catch (e) {
    console.warn('Failed to save pinned characters:', e);
  }
}

export function togglePinnedCharacterId(id: string): string[] {
  const current = getPinnedCharacterIds();
  const next = current.includes(id) ? current.filter((cId) => cId !== id) : [id, ...current];
  savePinnedCharacterIds(next);
  return next;
}

/**
 * Sorts characters so that pinned characters appear first, preserving relative order.
 */
export function sortCharactersWithPins(characters: Character[], pinnedIds: string[]): Character[] {
  const pinnedSet = new Set(pinnedIds);
  const pinned = characters.filter((c) => pinnedSet.has(c.id));
  const normal = characters.filter((c) => !pinnedSet.has(c.id));
  return [...pinned, ...normal];
}
