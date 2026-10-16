/**
 * characterRegistration.ts
 * 生成した音声をキャラクターの参照音声に登録する処理（音声合成スタジオ・生成履歴で共通）と、
 * 登録後にキャラクター管理画面へ移動するかの設定。
 */
import { Character } from '../types';

export const NEW_CHARACTER_TARGET = '__new__';

export interface RegisterResult {
  characters: Character[];
  character: Character;
  created: boolean;
  /** 新たに追加された音声の数（登録済みの音声は重複して追加しない） */
  addedCount: number;
}

/**
 * `target` のキャラクター（`NEW_CHARACTER_TARGET` なら新規作成）の参照音声に `wavPaths` を追加した
 * 新しいキャラクター一覧を返す。名前が空、登録先が見つからない、音声が無いときは Error を投げる。
 */
export function registerWavsToCharacter(
  characters: Character[],
  target: string,
  wavPaths: string[],
  options: { newName?: string; caption?: string } = {}
): RegisterResult {
  const paths = Array.from(new Set(wavPaths.filter((p) => p && !p.startsWith('data:'))));
  if (paths.length === 0) throw new Error('登録できる音声がありません。');

  if (target === NEW_CHARACTER_TARGET) {
    const name = (options.newName ?? '').trim();
    if (!name) throw new Error('新規キャラクターの名前を入力してください。');
    const character: Character = {
      id: Math.random().toString(36).substring(2, 9),
      speaker_id: characters.reduce((max, c) => Math.max(max, c.speaker_id ?? 0), -1) + 1,
      speaker_uuid: crypto.randomUUID
        ? crypto.randomUUID()
        : 'f47ac10b-58cc-4372-a567-' + Math.random().toString(16).substring(2, 14),
      name,
      ref_wavs: paths,
      speaker_embed: '',
      lora_adapter: '',
      caption: options.caption ?? '',
    };
    return { characters: [...characters, character], character, created: true, addedCount: paths.length };
  }

  const current = characters.find((c) => c.id === target);
  if (!current) throw new Error('登録先のキャラクターを選択してください。');
  const added = paths.filter((p) => !current.ref_wavs.includes(p));
  const character = { ...current, ref_wavs: [...current.ref_wavs, ...added] };
  return {
    characters: characters.map((c) => (c.id === target ? character : c)),
    character,
    created: false,
    addedCount: added.length,
  };
}

export const NAVIGATE_AFTER_REGISTER_KEY = 'irodori_navigate_after_character_register';

/** 登録後にキャラクター管理画面へ移動するか。未設定は移動する。 */
export function getNavigateAfterRegister(): boolean {
  try {
    return localStorage.getItem(NAVIGATE_AFTER_REGISTER_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setNavigateAfterRegister(value: boolean): void {
  try {
    localStorage.setItem(NAVIGATE_AFTER_REGISTER_KEY, String(value));
  } catch {
    // 保存できない環境では既定値（移動する）のまま
  }
}
