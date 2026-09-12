import { TextSegment, Character } from '../types';

/**
 * Generates plain text with one segment per line.
 */
export function generatePlainScriptText(segments: TextSegment[]): string {
  return segments
    .map((s) => s.text.trim())
    .filter((txt) => txt.length > 0)
    .join('\n');
}

/**
 * Generates formatted dialogue script with speaker names (e.g. 【アリス】こんにちは).
 */
export function generateDialogueScriptText(
  segments: TextSegment[],
  characters: Character[] = [],
  defaultSpeakerName: string = '話者'
): string {
  const charMap = new Map<number, string>();
  characters.forEach((c) => {
    charMap.set(c.speaker_id, c.name);
  });

  return segments
    .map((s) => {
      const text = s.text.trim();
      if (!text) return '';
      let speakerName = defaultSpeakerName;
      if (s.speakerId !== undefined && charMap.has(s.speakerId)) {
        speakerName = charMap.get(s.speakerId)!;
      }
      return `【${speakerName}】${text}`;
    })
    .filter((line) => line.length > 0)
    .join('\n');
}
