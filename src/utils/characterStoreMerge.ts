import { Character } from '../types';

/**
 * Merge characters loaded from the Rust StateStore with the copy kept in localStorage.
 *
 * The Rust store is the source of truth for which characters exist and their order.
 * Keys that are missing on the Rust side (e.g. `lora_adapter` dropped by an older build
 * whose Character struct did not model it) are restored from the matching local entry.
 */
export function mergeStoreCharacters(storeChars: Character[], localChars: Character[]): Character[] {
  const localById = new Map(localChars.map((c) => [c.id, c]));
  return storeChars.map((sc) => {
    const local = localById.get(sc.id);
    return local ? ({ ...local, ...sc } as Character) : sc;
  });
}
